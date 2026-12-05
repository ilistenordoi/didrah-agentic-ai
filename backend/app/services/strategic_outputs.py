"""Human-controlled decisions and immutable artifact content with review events."""
import json
from uuid import UUID
from fastapi import HTTPException
from sqlalchemy import select
from app.core.access import require_scoped_project
from app.models.analysis_run import AnalysisRun
from app.models.intelligence import PersistedAlternative, AnalysisDecision, Artifact, ArtifactVersion, ArtifactDependency, ArtifactEvent
from app.services.domains import DOMAINS
from app.schemas.report import REPORT_FORMAT


def scoped(session, model, project_id, record_id):
    record = session.scalar(select(model).where(model.id == record_id,model.project_id == project_id).with_for_update())
    if record is None: raise HTTPException(404,'Scoped record not found')
    return record


def record_decision(session, project_id, run_id, data, access, *, commit=True):
    require_scoped_project(session,project_id,access)
    run = scoped(session,AnalysisRun,project_id,run_id)
    response = run.results.get('response',{})
    if run.status != 'awaiting_decision' or response.get('completenessStatus') != 'complete':
        raise HTTPException(409,'Analysis is not eligible for a decision')
    selected = None
    if data.alternative_id:
        selected = scoped(session,PersistedAlternative,project_id,data.alternative_id)
        if selected.run_id != run.id: raise HTTPException(409,'Alternative belongs to another analysis')
    decision = AnalysisDecision(project_id=project_id,run_id=run.id,alternative_id=data.alternative_id,
        domain_id=run.domain_id,actor_id=access.actor_id,approval_state='recorded_by_manager',
        content={'kind':'selected_alternative' if selected else 'manager_authored',
                 'alternative':selected.content if selected else None, 'managerDecision':data.manager_decision,
                 'rationale':data.rationale,'criteria':data.criteria,
                 'evidence':response.get('evidence',[]),'calculationEvidence':response.get('calculationEvidence'),
                 'limitations':response.get('limitations',[])})
    session.add(decision)
    run.status = 'completed'
    run.current_stage = 'human_decision'
    if commit:
        session.commit()
        session.refresh(decision)
    else:
        session.flush()
    return decision


def event(session, version, actor, action, detail):
    session.add(ArtifactEvent(project_id=version.project_id, version_id=version.id,actor_id=actor,action=action,detail=detail))


def invalidate(session, project_id, changed_artifact, actor):
    # Conservative logical-artifact propagation through version-specific edges.
    versions = list(session.scalars(select(ArtifactVersion).where(ArtifactVersion.project_id == project_id)).all())
    by_id = {v.id:v for v in versions}
    edges = list(session.scalars(select(ArtifactDependency).where(ArtifactDependency.project_id == project_id)).all())
    artifacts = {a.id:a for a in session.scalars(select(Artifact).where(Artifact.project_id == project_id)).all()}
    todo, seen = [changed_artifact], {changed_artifact}
    while todo:
        upstream = todo.pop()
        for edge in edges:
            if by_id[edge.upstream_id].artifact_id != upstream: continue
            downstream = by_id[edge.downstream_id].artifact_id
            if downstream in seen: continue
            seen.add(downstream); todo.append(downstream)
            current = next(v for v in versions if v.artifact_id == downstream and v.version == artifacts[downstream].current_version)
            current.state = 'needs_review'
            event(session,current,actor,'upstream_changed',{'triggerArtifactId':str(changed_artifact),'upstreamVersionId':str(edge.upstream_id)})


def create_artifact(session, project_id, data, access, artifact_id=None, *, commit=True, trusted_report=False):
    # Project row serializes graph/version mutations, including competing approvals.
    project = require_scoped_project(session,project_id,access)
    session.refresh(project,with_for_update=True)
    decision = scoped(session,AnalysisDecision,project_id,data.decision_id)
    run = scoped(session,AnalysisRun,project_id,decision.run_id)
    if data.artifact_type not in DOMAINS[decision.domain_id].downstream_artifacts:
        raise HTTPException(409,'Artifact type does not match strategic domain')
    if len(json.dumps(data.content,ensure_ascii=False).encode()) > 200_000:
        raise HTTPException(422,'Artifact content exceeds limit')
    if artifact_id:
        artifact = scoped(session,Artifact,project_id,artifact_id)
        if artifact.domain_id != decision.domain_id or artifact.artifact_type != data.artifact_type:
            raise HTTPException(409,'Artifact identity cannot change between versions')
        if not trusted_report:
            from app.services.strategic_reports import validate_report_revision

            previous = session.scalar(select(ArtifactVersion).where(
                ArtifactVersion.project_id == project_id, ArtifactVersion.artifact_id == artifact.id,
                ArtifactVersion.version == artifact.current_version,
            ))
            if data.expected_version_id is not None and previous.id != data.expected_version_id:
                raise HTTPException(409, "نسخه جاری سند تغییر کرده است. صفحه را دوباره بارگیری کنید.")
            if previous.content.get("format") == REPORT_FORMAT:
                validate_report_revision(session, previous, data, decision)
            elif data.content.get("format") == REPORT_FORMAT:
                raise HTTPException(422, "سند راهبردی باید از مسیر پرسش ساخته شود.")
        artifact.current_version += 1
    else:
        if not trusted_report and data.content.get("format") == REPORT_FORMAT:
            raise HTTPException(422, "سند راهبردی باید از مسیر پرسش ساخته شود.")
        artifact = Artifact(project_id=project_id,domain_id=decision.domain_id,artifact_type=data.artifact_type,current_version=1)
        session.add(artifact); session.flush()
    upstreams = [scoped(session,ArtifactVersion,project_id,v) for v in set(data.upstream_version_ids)]
    if any(v.artifact_id == artifact.id for v in upstreams):
        raise HTTPException(409,'Self dependency is not permitted')
    # A new upstream may not already depend, transitively, on this logical artifact.
    versions = {v.id:v for v in session.scalars(select(ArtifactVersion).where(ArtifactVersion.project_id == project_id)).all()}
    edges = list(session.scalars(select(ArtifactDependency).where(ArtifactDependency.project_id == project_id)).all())
    reachable, todo = set(), [artifact.id]
    while todo:
        node = todo.pop()
        for edge in edges:
            if versions[edge.upstream_id].artifact_id == node:
                child = versions[edge.downstream_id].artifact_id
                if child not in reachable: reachable.add(child); todo.append(child)
    if any(v.artifact_id in reachable for v in upstreams):
        raise HTTPException(409,'Dependency cycle is not permitted')
    version = ArtifactVersion(project_id=project_id,artifact_id=artifact.id,run_id=run.id,decision_id=decision.id,
        version=artifact.current_version,state='draft',actor_id=access.actor_id,content=data.content,
        provenance={'evidence':decision.content.get('evidence',[]),'calculationEvidence':decision.content.get('calculationEvidence'),
                    'assumptions':data.assumptions,'limitations':data.limitations})
    session.add(version); session.flush()
    for upstream in upstreams:
        session.add(ArtifactDependency(project_id=project_id,upstream_id=upstream.id,downstream_id=version.id))
    session.flush()
    event(session,version,access.actor_id,'draft_created',{})
    if artifact_id: invalidate(session,project_id,artifact.id,access.actor_id)
    if commit:
        session.commit()
        session.refresh(version)
    return version


def approve_artifact(session, project_id, version_id, access, reviewer_note=None):
    project = require_scoped_project(session,project_id,access)
    session.refresh(project,with_for_update=True)
    version = scoped(session,ArtifactVersion,project_id,version_id)
    artifact = scoped(session,Artifact,project_id,version.artifact_id)
    if version.version != artifact.current_version or version.state not in {'draft','awaiting_review','needs_review'}:
        raise HTTPException(409,'Only a current reviewable version can be approved')
    if version.content.get("format") == REPORT_FORMAT:
        decision = scoped(session, AnalysisDecision, project_id, version.decision_id)
        if decision.superseded_by_id is not None:
            raise HTTPException(409, "این سند بر پایه تصمیم جاری نیست.")
    dependencies = session.scalars(select(ArtifactDependency).where(ArtifactDependency.downstream_id == version.id)).all()
    for dependency in dependencies:
        upstream = scoped(session,ArtifactVersion,project_id,dependency.upstream_id)
        logical = scoped(session,Artifact,project_id,upstream.artifact_id)
        if upstream.state != 'approved' or upstream.version != logical.current_version:
            raise HTTPException(409,'Upstream dependency must be current and approved')
    for previous in session.scalars(select(ArtifactVersion).where(ArtifactVersion.artifact_id == artifact.id,ArtifactVersion.state == 'approved')).all():
        previous.state = 'superseded'
        event(session,previous,access.actor_id,'superseded',{'replacementVersionId':str(version.id)})
    version.state = 'approved'
    event(session,version,access.actor_id,'approved',{'reviewerNote': reviewer_note} if reviewer_note else {})
    session.commit(); session.refresh(version)
    return version
