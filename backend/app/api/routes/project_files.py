from uuid import UUID
from typing import Literal

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.repositories.datasets import list_datasets, save_summaries
from app.repositories.document_extractions import result as extraction_result, save_extraction
from app.services.dataset_processing import ProcessingError, inspect_file, original_path
from app.services.document_extraction import ExtractionError, extract_document, source_path
from app.services.pdf_ocr import ocr_pdf
from app.services.extraction_quality import assess_quality
from app.db import get_db
from app.repositories.project_files import get_project_file, list_project_files
from app.repositories.projects import get_project
from app.schemas.project import DatasetRead, DocumentExtractionRead, ProjectFileRead
from app.services.file_storage import store_project_upload

router = APIRouter(prefix="/projects", tags=["project files"])


def require_project(session: Session, project_id: UUID) -> None:
    # This query scopes by parent project, but is not an authorization boundary without auth.
    if get_project(session, project_id, organization_id=None) is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")


@router.post(
    "/{project_id}/files",
    response_model=ProjectFileRead,
    status_code=status.HTTP_201_CREATED,
)
async def upload_project_file(
    project_id: UUID,
    upload: UploadFile = File(...),
    session: Session = Depends(get_db),
) -> ProjectFileRead:
    require_project(session, project_id)
    return await store_project_upload(session, project_id, upload, get_settings())


@router.get("/{project_id}/files", response_model=list[ProjectFileRead])
def get_project_files(
    project_id: UUID, session: Session = Depends(get_db)
) -> list[ProjectFileRead]:
    require_project(session, project_id)
    return list_project_files(session, project_id)


@router.get("/{project_id}/files/{file_id}/datasets", response_model=list[DatasetRead])
def get_file_datasets(project_id: UUID, file_id: UUID, session: Session = Depends(get_db)):
    require_project(session, project_id)
    if get_project_file(session, project_id, file_id) is None:
        raise HTTPException(status_code=404, detail="File not found")
    return list_datasets(session, project_id, file_id)


@router.post("/{project_id}/files/{file_id}/process", response_model=list[DatasetRead])
def process_project_file(project_id: UUID, file_id: UUID, session: Session = Depends(get_db)):
    require_project(session, project_id)
    record = get_project_file(session, project_id, file_id)
    if record is None:
        raise HTTPException(status_code=404, detail="File not found")
    if record.file_type not in {"csv", "xlsx"}:
        raise HTTPException(status_code=415, detail="Only CSV and XLSX files are supported")
    try:
        path = original_path(record.storage_key, record.file_type, get_settings())
        summaries = inspect_file(path, record.file_type, get_settings())
        result = save_summaries(session, project_id, file_id, summaries)
        record.status = "processed"
        session.commit()
        return result
    except ProcessingError as exc:
        session.rollback()
        record.status = "failed"
        session.commit()
        raise HTTPException(status_code=422 if exc.code != "source_unavailable" else 404,
                            detail=str(exc)) from exc


@router.get("/{project_id}/files/{file_id}/extraction", response_model=DocumentExtractionRead)
def get_document_extraction(project_id: UUID, file_id: UUID,
                            method: Literal["standard", "ocr"] = "standard",
                            session: Session = Depends(get_db)):
    require_project(session, project_id)
    record = get_project_file(session, project_id, file_id)
    if record is None:
        raise HTTPException(status_code=404, detail="File not found")
    if record.file_type not in {"pdf", "docx", "txt", "md"}:
        raise HTTPException(status_code=415, detail="Only PDF, DOCX, TXT, and MD files are supported")
    if method == "ocr" and record.file_type != "pdf":
        raise HTTPException(status_code=415, detail="OCR is available only for PDF files")
    return extraction_result(session, project_id, file_id, method)


@router.post("/{project_id}/files/{file_id}/extract", response_model=DocumentExtractionRead)
def extract_project_document(project_id: UUID, file_id: UUID,
                             method: Literal["standard", "ocr"] = "standard",
                             session: Session = Depends(get_db)):
    require_project(session, project_id)
    record = get_project_file(session, project_id, file_id)
    if record is None:
        raise HTTPException(status_code=404, detail="File not found")
    if record.file_type not in {"pdf", "docx", "txt", "md"}:
        raise HTTPException(status_code=415, detail="Only PDF, DOCX, TXT, and MD files are supported")
    if method == "ocr" and record.file_type != "pdf":
        raise HTTPException(status_code=415, detail="OCR is available only for PDF files")
    settings = get_settings()
    try:
        path = source_path(record.storage_key, record.file_type, settings)
        segments = (ocr_pdf(path, settings) if method == "ocr"
                    else extract_document(path, record.file_type, settings))
        quality_status, warnings = assess_quality(method, segments)
        save_extraction(session, project_id, file_id, segments, "extracted",
                        method=method, quality_status=quality_status, quality_warnings=warnings)
        session.commit()
        return extraction_result(session, project_id, file_id, method)
    except ExtractionError as exc:
        session.rollback()
        save_extraction(session, project_id, file_id, None,
                        "empty" if exc.code == "no_text" else "failed", exc.code,
                        method=method, quality_status="needs_review")
        session.commit()
        raise HTTPException(status_code=404 if exc.code == "source_unavailable" else 422,
                            detail=str(exc)) from exc
