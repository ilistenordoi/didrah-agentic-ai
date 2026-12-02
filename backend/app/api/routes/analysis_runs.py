from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from app.core.access import LocalAccessContext, local_access, require_scoped_project
from app.core.config import get_settings
from app.db import get_db
from app.repositories.analysis_runs import get_run, list_runs
from app.schemas.analysis_run import AnalysisRunCreate, AnalysisRunRead, ContinueAnalysis
from app.schemas.domains import StrategicDomain
from app.services.domains import DOMAINS
from app.services.analysis_workflow import execute_run

router = APIRouter(tags=['decision intelligence'], dependencies=[Depends(local_access)])

@router.get('/strategic-domains', response_model=list[StrategicDomain])
def domains():
    return list(DOMAINS.values())

@router.post('/projects/{project_id}/analysis-runs', response_model=AnalysisRunRead, status_code=201)
def create(project_id: UUID, request: AnalysisRunCreate, session: Session = Depends(get_db),
           access: LocalAccessContext = Depends(local_access)):
    return execute_run(session, project_id, request, get_settings(), access)

@router.get('/projects/{project_id}/analysis-runs', response_model=list[AnalysisRunRead])
def listing(project_id: UUID, limit: int = Query(50, ge=1, le=100), session: Session = Depends(get_db),
            access: LocalAccessContext = Depends(local_access)):
    require_scoped_project(session, project_id, access)
    return list_runs(session, project_id, limit)

@router.get('/projects/{project_id}/analysis-runs/{run_id}', response_model=AnalysisRunRead)
def detail(project_id: UUID, run_id: UUID, session: Session = Depends(get_db),
           access: LocalAccessContext = Depends(local_access)):
    require_scoped_project(session, project_id, access)
    run = get_run(session, project_id, run_id)
    if run is None:
        raise HTTPException(404, 'Analysis run not found')
    return run


@router.post('/projects/{project_id}/analysis-runs/{run_id}/continue',
             response_model=AnalysisRunRead, status_code=201)
def continue_analysis(project_id: UUID, run_id: UUID, data: ContinueAnalysis,
                      session: Session = Depends(get_db), access: LocalAccessContext = Depends(local_access)):
    """Create one linked run per clarification under the locked parent row."""
    from datetime import datetime, timezone
    from uuid import uuid5

    from sqlalchemy import select

    from app.models.analysis_run import AnalysisRun

    require_scoped_project(session, project_id, access)
    query = select(AnalysisRun).where(AnalysisRun.id == run_id, AnalysisRun.project_id == project_id)
    parent = session.scalar(query)
    if parent is None:
        raise HTTPException(404, 'Analysis run not found')
    if parent.question_id is not None:
        from app.services.question_runs import continue_question_run
        from app.services.questions import require_question

        question_record = require_question(session, project_id, parent.question_id, lock=True)
        return AnalysisRunRead.model_validate(
            continue_question_run(session, question_record, run_id, data, get_settings(), access)
        )
    parent = session.scalar(query.with_for_update().execution_options(populate_existing=True))
    question = parent.results.get('investigation', {}).get('clarification')
    if parent.status != 'awaiting_clarification' or not isinstance(question, str) or not question:
        raise HTTPException(409, 'Analysis is not awaiting clarification')
    if data.clarification_id != uuid5(run_id, 'clarification'):
        raise HTTPException(404, 'Clarification not found')
    child = session.scalar(select(AnalysisRun.id).where(
        AnalysisRun.project_id == project_id,
        AnalysisRun.results['continuation']['originRunId'].as_string() == str(run_id)).limit(1))
    if child is not None:
        raise HTTPException(409, 'A continuation already exists; reopen the latest analysis')

    settings = get_settings()
    event = {
        'originRunId': str(run_id), 'clarificationId': str(data.clarification_id),
        'question': question, 'answer': data.answer, 'actorId': access.actor_id,
        'resolvedAt': datetime.now(timezone.utc).isoformat(),
        'status': 'answered', 'evidencePolicy': 'recompute_from_current_sources',
    }
    prior = parent.results.get('continuation')
    if prior:
        event['previousAnswers'] = [
            *prior.get('previousAnswers', []),
            {'question': prior['question'], 'answer': prior['answer']},
        ][-2:]
    if data.confirmation:
        event['readinessConfirmation'] = apply_confirmation(session, project_id, data.confirmation, settings, access)
    request = AnalysisRunCreate.model_validate(parent.results['input']).model_copy(update={'adaptive': True})
    return execute_run(session, project_id, request, settings, access, continuation=event)


def apply_confirmation(session, project_id, selection, settings, access):
    from app.api.routes.readiness import record_table_confirmation
    from app.models.intelligence import SourceVersion
    from app.repositories.project_files import get_project_file
    from app.services.dataset_processing import ProcessingError, original_path
    from app.services.semantic_readiness import ReadinessBlocked, source_digest

    file = get_project_file(session, project_id, selection.file_id)
    version = session.get(SourceVersion, selection.source_version_id)
    if file is None or version is None or version.project_id != project_id or version.file_id != file.id:
        raise HTTPException(404, 'Source version not found')
    try:
        path = original_path(file.storage_key, file.file_type, settings)
        if source_digest(path, settings.max_upload_size_bytes) != version.sha256:
            raise ReadinessBlocked('Inspect and confirm the current source version')
    except (OSError, ProcessingError, ReadinessBlocked):
        raise HTTPException(409, 'Inspect and confirm the current source version') from None
    confirmed = record_table_confirmation(session, project_id, file.id, version.id,
                                          selection.definition, access)
    return {
        'fileId': str(file.id), 'sourceVersionId': str(version.id),
        'confirmedAt': confirmed['confirmedAt'], 'sheetIndex': confirmed['sheetIndex'],
        'headerRow': confirmed['headerRow'],
    }
