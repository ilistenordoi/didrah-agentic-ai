"""Question decision history and read-only review signals."""

from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy import and_, select, tuple_
from sqlalchemy.orm import aliased

from app.models.analysis_run import AnalysisRun
from app.models.intelligence import AnalysisDecision, Artifact, ArtifactDependency, ArtifactEvent, ArtifactVersion
from app.models.question import QuestionEvent
from app.repositories.analysis_runs import record_run_status
from app.repositories.questions import list_sources
from app.schemas.question import QuestionDecisionRead, QuestionReview
from app.services.question_runs import new_sources, question_runs, require_run
from app.services.questions import record_event
from app.services.strategic_outputs import record_decision


def decision_query(question):
    return select(AnalysisDecision).where(
        AnalysisDecision.project_id == question.project_id, AnalysisDecision.question_id == question.id,
    ).order_by(AnalysisDecision.created_at.desc(), AnalysisDecision.id.desc())


def current_decision(session, question):
    return session.scalar(decision_query(question).where(AnalysisDecision.superseded_by_id.is_(None)).limit(1))


def newer_runs(session, question, run, statuses):
    return question_runs(session, question).where(
        AnalysisRun.status.in_(statuses),
        tuple_(AnalysisRun.created_at, AnalysisRun.id) > (run.created_at, run.id),
    )


def decision_is_eligible(run):
    return run is not None and run.status == 'awaiting_decision' and (
        run.results.get('response', {}).get('completenessStatus') == 'complete'
    )


def decide_question(session, question, run_id, data, access):
    run = require_run(session, question, run_id)
    if question.status == 'archived':
        raise HTTPException(409, 'Archived questions cannot record decisions')
    acknowledge = getattr(data, 'acknowledge_newer_run', False)
    if decision_is_eligible(run):
        newer = session.scalar(newer_runs(session, question, run, ('awaiting_decision',)).where(
            AnalysisRun.results['response']['completenessStatus'].as_string() == 'complete',
        ).limit(1))
        if newer is not None and not acknowledge:
            raise HTTPException(409, {'code': 'newer_run_available', 'runId': str(newer.id)})
    previous = list(session.scalars(decision_query(question).where(AnalysisDecision.superseded_by_id.is_(None))))
    previous_status = run.status
    decision = record_decision(session, question.project_id, run_id, data, access, commit=False)
    decision.question_id = question.id
    if acknowledge:
        decision.content = {**decision.content, 'acknowledgeNewerRun': True}
    for superseded in previous:
        superseded.superseded_by_id = decision.id
        superseded.superseded_at = datetime.now(timezone.utc)
    record_run_status(session, run, previous_status, access.actor_id)
    question.status = 'decided'
    record_event(session, question, access.actor_id, 'decision_recorded', {
        'decisionId': str(decision.id), 'runId': str(run_id),
        'supersededDecisionIds': [str(item.id) for item in previous],
    })
    return decision


def decision_read(decision, run_number, is_current):
    alternative = decision.content.get('alternative')
    return QuestionDecisionRead(
        id=decision.id, project_id=decision.project_id, question_id=decision.question_id,
        run_id=decision.run_id, run_number=run_number, alternative_id=decision.alternative_id,
        alternative_title=alternative.get('title') if isinstance(alternative, dict) else None,
        domain_id=decision.domain_id, actor_id=decision.actor_id, content=decision.content,
        approval_state=decision.approval_state, created_at=decision.created_at,
        superseded_by_id=decision.superseded_by_id, superseded_at=decision.superseded_at, is_current=is_current,
    )


def run_numbers(session, question):
    runs = list(session.scalars(question_runs(session, question)))
    return {run.id: index for index, run in enumerate(reversed(runs), 1)}


def list_decisions(session, question):
    items = list(session.scalars(decision_query(question)))
    current = next((item for item in items if item.superseded_by_id is None), None)
    if current is not None:
        items.remove(current)
        items.insert(0, current)
    numbers = run_numbers(session, question)
    return [decision_read(item, numbers[item.run_id], item is current) for item in items]


def artifact_query(question):
    return select(ArtifactVersion, Artifact.artifact_type).join(
        AnalysisDecision, and_(AnalysisDecision.id == ArtifactVersion.decision_id,
                               AnalysisDecision.project_id == ArtifactVersion.project_id),
    ).join(Artifact, and_(Artifact.id == ArtifactVersion.artifact_id, Artifact.project_id == ArtifactVersion.project_id)
           ).where(AnalysisDecision.question_id == question.id, ArtifactVersion.project_id == question.project_id)


def list_artifacts(session, question):
    rows = session.execute(artifact_query(question).add_columns(Artifact.current_version).order_by(ArtifactVersion.created_at.desc(), ArtifactVersion.id.desc()))
    return [{
        'id': version.id, 'artifactId': version.artifact_id, 'decisionId': version.decision_id, 'runId': version.run_id,
        'artifactType': kind, 'version': version.version, 'state': version.state, 'actorId': version.actor_id,
        'createdAt': version.created_at, 'content': version.content, 'provenance': version.provenance,
        'isCurrent': version.version == current,
    } for version, kind, current in rows]


def upstream_changed(session, question, decision_id):
    # Historical versions remain readable. Review follows current outputs so a replacement can resolve a flag.
    outputs = list(session.scalars(artifact_query(question).where(
        ArtifactVersion.decision_id == decision_id, ArtifactVersion.version == Artifact.current_version,
    )))
    if any(output.state == 'needs_review' for output in outputs):
        return True
    upstream = aliased(ArtifactVersion)
    newer = aliased(ArtifactVersion)
    return bool(session.scalar(select(select(ArtifactDependency.id).join(
        upstream, and_(upstream.id == ArtifactDependency.upstream_id, upstream.project_id == ArtifactDependency.project_id),
    ).join(newer, and_(newer.artifact_id == upstream.artifact_id, newer.project_id == upstream.project_id,
                      newer.version > upstream.version, newer.state == 'approved')).where(
        ArtifactDependency.project_id == question.project_id,
        ArtifactDependency.downstream_id.in_([output.id for output in outputs]),
    ).exists())))


def review(session, question):
    fresh_sources = new_sources(session, question, list_sources(session, question.project_id, question.id))
    decision = current_decision(session, question)
    changed = newer = False
    if decision is not None:
        changed = upstream_changed(session, question, decision.id)
        decided_run = session.scalar(question_runs(session, question).where(AnalysisRun.id == decision.run_id))
        newer = decided_run is not None and session.scalar(newer_runs(
            session, question, decided_run, ('awaiting_decision', 'completed', 'partial'),
        ).limit(1)) is not None
    return QuestionReview(new_sources=fresh_sources, upstream_changed=changed, newer_run_than_decision=newer,
                          needs_review=bool(fresh_sources or changed or newer))


def events(session, question):
    question_events = list(session.scalars(select(QuestionEvent).where(
        QuestionEvent.project_id == question.project_id, QuestionEvent.question_id == question.id,
    )))
    entries = [{
        'id': item.id, 'kind': 'run' if item.action == 'run_status_changed' else 'question',
        'action': item.action, 'actorId': item.actor_id, 'detail': item.detail, 'createdAt': item.created_at,
    } for item in question_events]
    recorded = {(item.detail.get('runId'), item.detail.get('status')) for item in question_events
                if item.action == 'run_status_changed'}
    for run in session.scalars(question_runs(session, question)):
        if (str(run.id), run.status) not in recorded:
            entries.append({
                'id': run.id, 'kind': 'run', 'action': 'run_status_snapshot', 'actorId': None,
                'detail': {'runId': str(run.id), 'status': run.status, 'stage': run.current_stage},
                'createdAt': run.updated_at,
            })
    versions = artifact_query(question).with_only_columns(ArtifactVersion.id)
    for item in session.scalars(select(ArtifactEvent).where(
        ArtifactEvent.project_id == question.project_id, ArtifactEvent.version_id.in_(versions),
    )):
        entries.append({
            'id': item.id, 'kind': 'artifact', 'action': item.action, 'actorId': item.actor_id,
            'detail': {**item.detail, 'artifactVersionId': str(item.version_id)}, 'createdAt': item.created_at,
        })
    return sorted(entries, key=lambda item: (item['createdAt'], str(item['id'])), reverse=True)
