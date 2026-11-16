from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db import get_db
from app.repositories.datasets import list_datasets
from app.repositories.project_files import list_project_files
from app.repositories.projects import get_project
from app.schemas.question_calculation import QuestionCalculationRead, QuestionCalculationRequest
from app.services.question_calculation import DatasetContext, plan_and_execute

router = APIRouter(prefix="/projects", tags=["question calculation planning"])


@router.post("/{project_id}/question-calculations", response_model=QuestionCalculationRead)
def question_calculation(project_id: UUID, request: QuestionCalculationRequest,
                         session: Session = Depends(get_db)) -> QuestionCalculationRead:
    if get_project(session, project_id, organization_id=None) is None:
        raise HTTPException(status_code=404, detail="Project not found")

    contexts = []
    for file in list_project_files(session, project_id):
        if file.file_type not in {"csv", "xlsx"} or file.status != "processed":
            continue
        for dataset in list_datasets(session, project_id, file.id):
            if dataset.project_id == project_id and dataset.file_id == file.id and dataset.outcome == "processed":
                contexts.append(DatasetContext(file=file, dataset=dataset))

    if request.file_id and not any(context.file.id == request.file_id for context in contexts):
        # Do not reveal whether an ID exists in a different project.
        raise HTTPException(status_code=404, detail="Processed dataset file not found")
    return plan_and_execute(request, contexts, get_settings())
