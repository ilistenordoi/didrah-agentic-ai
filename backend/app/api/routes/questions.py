from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Body, Depends, Response
from sqlalchemy.orm import Session

from app.core.access import local_access, require_scoped_project
from app.core.config import Settings, get_settings
from app.core.principal import AccessContext
from app.db import get_db
from app.repositories import questions as repository
from app.schemas.analysis_run import ContinueAnalysis, QuestionRunRead, QuestionRunStart
from app.schemas.question import (
    QuestionArtifactRead, QuestionClarificationRead, QuestionCreate, QuestionDecisionCreate, QuestionDecisionRead,
    QuestionEventRead, QuestionRead, QuestionReadiness, QuestionReview, QuestionRunHistory,
    QuestionBulkSource, QuestionSourceCreate, QuestionSourceRead, QuestionSourceSuggestion, QuestionStatus, QuestionUpdate,
)
from app.services import question_decisions, question_runs, source_suggestions, strategic_reports
from app.api.routes.intelligence import encode
from app.services import questions as service

router = APIRouter(prefix='/projects/{project_id}/questions', tags=['strategic questions'])


@router.post('', response_model=QuestionRead, status_code=201)
def create(project_id: UUID, data: QuestionCreate, session: Session = Depends(get_db), access: AccessContext = Depends(local_access)):
    require_scoped_project(session, project_id, access)
    return service.create_question(session, project_id, access.actor_id, data)


@router.get('', response_model=list[QuestionRead])
def listing(project_id: UUID, status: QuestionStatus | None = None,
            session: Session = Depends(get_db), access: AccessContext = Depends(local_access)):
    require_scoped_project(session, project_id, access)
    return repository.list_questions(session, project_id, status)


@router.get('/{question_id}', response_model=QuestionRead)
def detail(project_id: UUID, question_id: UUID, session: Session = Depends(get_db), access: AccessContext = Depends(local_access)):
    require_scoped_project(session, project_id, access)
    return service.require_question(session, project_id, question_id)


@router.patch('/{question_id}', response_model=QuestionRead)
def update(project_id: UUID, question_id: UUID, data: QuestionUpdate,
           session: Session = Depends(get_db), access: AccessContext = Depends(local_access)):
    require_scoped_project(session, project_id, access)
    question = service.require_question(session, project_id, question_id, lock=True)
    return service.update_question(session, question, access.actor_id, data)


@router.post('/{question_id}/archive', response_model=QuestionRead)
def archive(project_id: UUID, question_id: UUID, session: Session = Depends(get_db), access: AccessContext = Depends(local_access)):
    require_scoped_project(session, project_id, access)
    question = service.require_question(session, project_id, question_id, lock=True)
    return service.archive_question(session, question, access.actor_id)


@router.post('/{question_id}/sources', response_model=QuestionSourceRead, status_code=201)
def attach(project_id: UUID, question_id: UUID, data: QuestionSourceCreate,
           session: Session = Depends(get_db), access: AccessContext = Depends(local_access)):
    require_scoped_project(session, project_id, access)
    question = service.require_question(session, project_id, question_id, lock=True)
    return service.attach_source(session, question, access.actor_id, data)


@router.post('/{question_id}/sources/bulk', response_model=list[QuestionSourceRead], status_code=201)
def attach_bulk(project_id: UUID, question_id: UUID,
                data: Annotated[list[QuestionBulkSource], Body(min_length=1, max_length=100)],
                session: Session = Depends(get_db), access: AccessContext = Depends(local_access)):
    require_scoped_project(session, project_id, access)
    question = service.require_question(session, project_id, question_id, lock=True)
    return service.attach_sources(session, question, access.actor_id, data)


@router.get('/{question_id}/source-suggestions', response_model=list[QuestionSourceSuggestion])
def suggestions(project_id: UUID, question_id: UUID, session: Session = Depends(get_db),
                access: AccessContext = Depends(local_access)):
    require_scoped_project(session, project_id, access)
    question = service.require_question(session, project_id, question_id)
    return source_suggestions.suggest_sources(session, question)


@router.delete('/{question_id}/sources/{file_id}', status_code=204)
def detach(project_id: UUID, question_id: UUID, file_id: UUID,
           session: Session = Depends(get_db), access: AccessContext = Depends(local_access)):
    require_scoped_project(session, project_id, access)
    question = service.require_question(session, project_id, question_id, lock=True)
    service.detach_source(session, question, access.actor_id, file_id)
    return Response(status_code=204)


@router.get('/{question_id}/sources', response_model=list[QuestionSourceRead])
def sources(project_id: UUID, question_id: UUID, session: Session = Depends(get_db), access: AccessContext = Depends(local_access)):
    require_scoped_project(session, project_id, access)
    service.require_question(session, project_id, question_id)
    return [service.source_read(row) for row in repository.list_sources(session, project_id, question_id)]


@router.get('/{question_id}/readiness', response_model=QuestionReadiness)
def readiness(project_id: UUID, question_id: UUID, session: Session = Depends(get_db),
              access: AccessContext = Depends(local_access), settings: Settings = Depends(get_settings)):
    require_scoped_project(session, project_id, access)
    question = service.require_question(session, project_id, question_id)
    return question_runs.readiness(session, question, settings, repository.list_sources(session, project_id, question_id))


@router.post('/{question_id}/analysis-runs', response_model=QuestionRunRead, status_code=201)
def start_run(project_id: UUID, question_id: UUID, data: QuestionRunStart,
              session: Session = Depends(get_db), access: AccessContext = Depends(local_access),
              settings: Settings = Depends(get_settings)):
    require_scoped_project(session, project_id, access)
    question = service.require_question(session, project_id, question_id, lock=True)
    return question_runs.start_question_run(session, question, settings, access, data)


@router.post('/{question_id}/analysis-runs/{run_id}/continue', response_model=QuestionRunRead, status_code=201)
def continue_run(project_id: UUID, question_id: UUID, run_id: UUID, data: ContinueAnalysis,
                 session: Session = Depends(get_db), access: AccessContext = Depends(local_access),
                 settings: Settings = Depends(get_settings)):
    require_scoped_project(session, project_id, access)
    question = service.require_question(session, project_id, question_id, lock=True)
    return question_runs.continue_question_run(session, question, run_id, data, settings, access)


@router.get('/{question_id}/analysis-runs', response_model=list[QuestionRunHistory])
def run_history(project_id: UUID, question_id: UUID, session: Session = Depends(get_db),
                access: AccessContext = Depends(local_access)):
    require_scoped_project(session, project_id, access)
    return question_runs.history(session, service.require_question(session, project_id, question_id))


@router.get('/{question_id}/clarifications', response_model=list[QuestionClarificationRead])
def clarification_history(project_id: UUID, question_id: UUID, session: Session = Depends(get_db),
                          access: AccessContext = Depends(local_access)):
    require_scoped_project(session, project_id, access)
    question = service.require_question(session, project_id, question_id)
    return list(session.scalars(question_runs.list_clarifications(session, question)))


@router.post('/{question_id}/clarifications/{clarification_id}/invalidate', response_model=QuestionClarificationRead)
def invalidate_clarification(project_id: UUID, question_id: UUID, clarification_id: UUID,
                             session: Session = Depends(get_db), access: AccessContext = Depends(local_access)):
    require_scoped_project(session, project_id, access)
    question = service.require_question(session, project_id, question_id, lock=True)
    return question_runs.invalidate_clarification(session, question, clarification_id, access)


@router.post('/{question_id}/decisions', response_model=QuestionDecisionRead, status_code=201)
def decide(project_id: UUID, question_id: UUID, data: QuestionDecisionCreate, session: Session = Depends(get_db),
           access: AccessContext = Depends(local_access)):
    require_scoped_project(session, project_id, access)
    question = service.require_question(session, project_id, question_id, lock=True)
    decision = question_decisions.decide_question(session, question, data.run_id, data, access)
    return question_decisions.decision_read(decision, question_decisions.run_numbers(session, question)[decision.run_id],
                                            question_decisions.current_decision(session, question) is decision)


@router.get('/{question_id}/decisions', response_model=list[QuestionDecisionRead])
def decisions(project_id: UUID, question_id: UUID, session: Session = Depends(get_db),
              access: AccessContext = Depends(local_access)):
    require_scoped_project(session, project_id, access)
    return question_decisions.list_decisions(session, service.require_question(session, project_id, question_id))


@router.get('/{question_id}/review', response_model=QuestionReview)
def review(project_id: UUID, question_id: UUID, session: Session = Depends(get_db),
           access: AccessContext = Depends(local_access)):
    require_scoped_project(session, project_id, access)
    return question_decisions.review(session, service.require_question(session, project_id, question_id))


@router.get('/{question_id}/artifacts', response_model=list[QuestionArtifactRead])
def artifacts(project_id: UUID, question_id: UUID, session: Session = Depends(get_db),
              access: AccessContext = Depends(local_access)):
    require_scoped_project(session, project_id, access)
    return question_decisions.list_artifacts(session, service.require_question(session, project_id, question_id))


@router.get('/{question_id}/events', response_model=list[QuestionEventRead])
def events(project_id: UUID, question_id: UUID, session: Session = Depends(get_db),
           access: AccessContext = Depends(local_access)):
    require_scoped_project(session, project_id, access)
    return question_decisions.events(session, service.require_question(session, project_id, question_id))

@router.post('/{question_id}/report', status_code=201)
def draft_report(project_id: UUID, question_id: UUID, session: Session = Depends(get_db),
                 access: AccessContext = Depends(local_access), settings: Settings = Depends(get_settings)):
    require_scoped_project(session, project_id, access)
    question = service.require_question(session, project_id, question_id)
    return encode(strategic_reports.draft_report(session, question, settings, access))


@router.post('/{question_id}/report/derive', status_code=201)
def derive_report(project_id: UUID, question_id: UUID, session: Session = Depends(get_db),
                  access: AccessContext = Depends(local_access)):
    require_scoped_project(session, project_id, access)
    question = service.require_question(session, project_id, question_id, lock=True)
    return [encode(item) for item in strategic_reports.derive_briefs(session, question, access)]
