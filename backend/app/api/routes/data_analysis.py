from types import SimpleNamespace
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db import get_db
from app.models.dataset import Dataset
from app.repositories.datasets import list_datasets
from app.repositories.project_files import get_project_file
from app.repositories.projects import get_project
from app.schemas.data_analysis import AnalysisRead, AnalysisRequest
from app.services.data_analysis import AnalysisError, analyze_dataset

router = APIRouter(prefix="/projects", tags=["data analysis"])


@router.post("/{project_id}/files/{file_id}/analyze", response_model=AnalysisRead)
def analyze_project_dataset(project_id: UUID, file_id: UUID, request: AnalysisRequest,
                            session: Session = Depends(get_db)) -> AnalysisRead:
    if get_project(session, project_id, organization_id=None) is None:
        raise HTTPException(status_code=404, detail="Project not found")
    file = get_project_file(session, project_id, file_id)
    if file is None:
        raise HTTPException(status_code=404, detail="File not found")
    datasets = list_datasets(session, project_id, file_id)
    dataset: Dataset | None = next((item for item in datasets if item.sheet_index == request.sheet_index), None)
    if dataset is None and request.table_id:
        dataset = SimpleNamespace(project_id=project_id, file_id=file_id, sheet_index=request.sheet_index)
    if dataset is None:
        raise HTTPException(status_code=409, detail="Dataset structure has not been processed for this worksheet")
    try:
        result, provenance = analyze_dataset(file, dataset, get_settings(), request)
        return AnalysisRead(result=result, provenance=provenance)
    except AnalysisError as exc:
        if exc.code == 'readiness_blocked':
            raise HTTPException(409, {'code': exc.code, 'message': str(exc)}) from exc
        status_code = 404 if exc.code == "source_unavailable" else 422
        raise HTTPException(status_code=status_code, detail=str(exc)) from exc
