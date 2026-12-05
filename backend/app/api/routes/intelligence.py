from datetime import datetime, timezone
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session
from fastapi.encoders import jsonable_encoder
from app.core.access import local_access, require_scoped_project
from app.core.config import get_settings
from app.db import get_db
from app.models.analysis_run import AnalysisRun
from app.models.intelligence import ToolExecution, PersistedAlternative, AnalysisDecision, Artifact, ArtifactVersion, ArtifactDependency, ArtifactEvent
from app.repositories.analysis_runs import record_run_status
from app.schemas.project import to_camel
from app.schemas.report import ArtifactApproval
from app.schemas.intelligence import ToolRequest, DecisionInput, ArtifactInput
from app.schemas.analysis_run import AnalysisRunCreate
from app.services.analytical_tools import dispatch, TOOLS, BudgetExceeded
from app.services.analysis_workflow import execute_run
from app.services.strategic_outputs import scoped, record_decision, create_artifact, approve_artifact

router = APIRouter(prefix='/projects/{project_id}', tags=['shared intelligence'])

def encode(item):
    # Legacy routes keep their pre-question response fields.
    excluded = {
        AnalysisRun: {'question_id', 'previous_run_id', 'run_reason', 'snapshot_status'},
        AnalysisDecision: {'question_id', 'superseded_by_id', 'superseded_at'},
    }.get(type(item), set())
    return jsonable_encoder({
        to_camel(column.name): getattr(item, column.name)
        for column in item.__table__.columns if column.name not in excluded
    })

@router.get('/tools')
def tools(project_id: UUID, session: Session=Depends(get_db), access=Depends(local_access)):
    require_scoped_project(session,project_id,access)
    return [{'id':k,'description':v[1],'inputSchema':v[0].model_json_schema(),'outputSchema':v[2].model_json_schema(),
             'permission':'project_owner','restriction':'running_run_only; no code or arbitrary paths'} for k,v in TOOLS.items()]

@router.post('/analysis-runs/{run_id}/tools')
def execute_tool(project_id: UUID, run_id: UUID, data: ToolRequest, session: Session=Depends(get_db), access=Depends(local_access)):
    require_scoped_project(session,project_id,access)
    run = scoped(session,AnalysisRun,project_id,run_id)
    try: return encode(dispatch(session,run,data.tool_id,data.arguments,get_settings(),access))
    except BudgetExceeded: raise HTTPException(409,'Execution budget exhausted') from None

@router.get('/analysis-runs/{run_id}/tools')
def executions(project_id: UUID, run_id: UUID, session: Session=Depends(get_db), access=Depends(local_access)):
    require_scoped_project(session,project_id,access); scoped(session,AnalysisRun,project_id,run_id)
    return [encode(r) for r in session.scalars(select(ToolExecution).where(ToolExecution.project_id==project_id,ToolExecution.run_id==run_id)).all()]

@router.get('/analysis-runs/{run_id}/alternatives')
def alternatives(project_id: UUID, run_id: UUID, session: Session=Depends(get_db), access=Depends(local_access)):
    require_scoped_project(session,project_id,access); scoped(session,AnalysisRun,project_id,run_id)
    return [encode(r) for r in session.scalars(select(PersistedAlternative).where(PersistedAlternative.project_id==project_id,PersistedAlternative.run_id==run_id).order_by(PersistedAlternative.ordinal)).all()]

@router.post('/analysis-runs/{run_id}/decisions', status_code=201)
def decide(project_id: UUID, run_id: UUID, data: DecisionInput, session: Session=Depends(get_db), access=Depends(local_access)):
    require_scoped_project(session, project_id, access)
    run = session.scalar(select(AnalysisRun).where(AnalysisRun.id == run_id, AnalysisRun.project_id == project_id))
    if run is not None and run.question_id is not None:
        from app.services.question_decisions import decide_question
        from app.services.questions import require_question

        question = require_question(session, project_id, run.question_id, lock=True)
        return encode(decide_question(session, question, run_id, data, access))
    return encode(record_decision(session,project_id,run_id,data,access))

@router.get('/analysis-decisions')
def decisions(project_id: UUID, session: Session=Depends(get_db), access=Depends(local_access)):
    require_scoped_project(session,project_id,access)
    return [encode(r) for r in session.scalars(select(AnalysisDecision).where(AnalysisDecision.project_id==project_id).order_by(AnalysisDecision.created_at.desc()).limit(100)).all()]

@router.post('/artifacts', status_code=201)
def draft(project_id: UUID, data: ArtifactInput, session: Session=Depends(get_db), access=Depends(local_access)):
    return encode(create_artifact(session,project_id,data,access))

@router.post('/artifacts/{artifact_id}/versions', status_code=201)
def revise(project_id: UUID, artifact_id: UUID, data: ArtifactInput, session: Session=Depends(get_db), access=Depends(local_access)):
    return encode(create_artifact(session,project_id,data,access,artifact_id))

@router.get('/artifacts')
def artifacts(project_id: UUID, session: Session=Depends(get_db), access=Depends(local_access)):
    require_scoped_project(session,project_id,access)
    return [encode(r) for r in session.scalars(select(Artifact).where(Artifact.project_id==project_id).limit(100)).all()]

@router.get('/artifacts/{artifact_id}/versions')
def versions(project_id: UUID, artifact_id: UUID, session: Session=Depends(get_db), access=Depends(local_access)):
    require_scoped_project(session,project_id,access); scoped(session,Artifact,project_id,artifact_id)
    return [encode(r) for r in session.scalars(select(ArtifactVersion).where(ArtifactVersion.project_id==project_id,ArtifactVersion.artifact_id==artifact_id).order_by(ArtifactVersion.version)).all()]

@router.get('/artifact-versions/{version_id}')
def version(project_id: UUID, version_id: UUID, session: Session=Depends(get_db), access=Depends(local_access)):
    require_scoped_project(session,project_id,access)
    value = scoped(session,ArtifactVersion,project_id,version_id)
    return {**encode(value), 'dependencies':[encode(r) for r in session.scalars(select(ArtifactDependency).where(ArtifactDependency.project_id==project_id,ArtifactDependency.downstream_id==version_id)).all()],
            'events':[encode(r) for r in session.scalars(select(ArtifactEvent).where(ArtifactEvent.project_id==project_id,ArtifactEvent.version_id==version_id).order_by(ArtifactEvent.created_at)).all()]}

@router.post('/artifact-versions/{version_id}/approve')
def approve(project_id: UUID, version_id: UUID, data: ArtifactApproval | None = None, session: Session=Depends(get_db), access=Depends(local_access)):
    return encode(approve_artifact(session,project_id,version_id,access, data.reviewer_note if data else None))

@router.post('/analysis-runs/{run_id}/recover')
def recover(project_id: UUID, run_id: UUID, session: Session=Depends(get_db), access=Depends(local_access)):
    require_scoped_project(session,project_id,access)
    run = scoped(session,AnalysisRun,project_id,run_id)
    if run.status != 'running' or (datetime.now(timezone.utc)-run.updated_at).total_seconds() < get_settings().run_stale_seconds:
        raise HTTPException(409,'Run is not stale')
    previous = run.status
    run.status='blocked'; run.error_code='interrupted'; run.current_stage='interrupted'
    record_run_status(session, run, previous, access.actor_id)
    session.commit(); return encode(run)

@router.post('/analysis-runs/{run_id}/cancel')
def cancel(project_id: UUID, run_id: UUID, session: Session=Depends(get_db), access=Depends(local_access)):
    require_scoped_project(session,project_id,access)
    run = scoped(session,AnalysisRun,project_id,run_id)
    if run.status not in {'pending','running','partial','blocked','awaiting_clarification','awaiting_decision'}:
        raise HTTPException(409,'Run cannot be cancelled')
    previous = run.status
    run.status='cancelled'; run.current_stage='cancelled'
    record_run_status(session, run, previous, access.actor_id)
    session.commit(); return encode(run)

@router.post('/analysis-runs/{run_id}/restart', status_code=201)
def restart(project_id: UUID, run_id: UUID, session: Session=Depends(get_db), access=Depends(local_access)):
    require_scoped_project(session,project_id,access)
    run = session.scalar(select(AnalysisRun).where(AnalysisRun.id == run_id, AnalysisRun.project_id == project_id))
    if run is None:
        raise HTTPException(404, 'Scoped record not found')
    if run.question_id is not None:
        from app.services.question_runs import restart_question_run
        from app.services.questions import require_question

        question = require_question(session, project_id, run.question_id, lock=True)
        return encode(restart_question_run(session, question, run_id, get_settings(), access))
    session.refresh(run, with_for_update=True)
    if run.status not in {'failed','partial','blocked','cancelled','awaiting_clarification'}:
        raise HTTPException(409,'Run cannot be restarted')
    if run.results.get('restartRequested'):
        raise HTTPException(409,'A restart was already requested; inspect the run history')
    request = AnalysisRunCreate.model_validate(run.results['input'])
    run.results = {**run.results, 'restartRequested':True}
    session.commit()
    replacement = execute_run(session,project_id,request,get_settings(),access)
    run.results = {**run.results, 'restartRunId':str(replacement.id)}
    session.commit()
    return encode(replacement)
