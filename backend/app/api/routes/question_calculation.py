from app.services.question_calculation import prefer_discovered_contexts
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db import get_db
from app.repositories.projects import get_project
from app.schemas.question_calculation import QuestionCalculationRead, QuestionCalculationRequest
from app.services.question_calculation import plan_and_execute, project_dataset_contexts

router = APIRouter(prefix="/projects", tags=["question calculation planning"])


@router.post("/{project_id}/question-calculations", response_model=QuestionCalculationRead)
def question_calculation(project_id: UUID, request: QuestionCalculationRequest,
                         session: Session = Depends(get_db)) -> QuestionCalculationRead:
    if get_project(session, project_id, organization_id=None) is None:
        raise HTTPException(status_code=404, detail="Project not found")

    settings = get_settings()
    contexts = prefer_discovered_contexts(session, project_id, settings,
                                          project_dataset_contexts(session, project_id), request.file_id)

    if request.file_id and not any(context.file.id == request.file_id for context in contexts):
        # Do not reveal whether an ID exists in a different project.
        raise HTTPException(status_code=404, detail="Processed dataset file not found")
    return plan_and_execute(request, contexts, settings)
