from datetime import UTC, datetime
from uuid import UUID, uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.document import DocumentExtraction, SourceSegment


def get_extraction(session: Session, project_id: UUID, file_id: UUID,
                   method: str = "standard") -> DocumentExtraction | None:
    return session.scalar(select(DocumentExtraction).where(
        DocumentExtraction.project_id == project_id, DocumentExtraction.file_id == file_id,
        DocumentExtraction.method == method))


def list_segments(session: Session, project_id: UUID, file_id: UUID,
                  method: str = "standard") -> list[SourceSegment]:
    return list(session.scalars(select(SourceSegment).where(
        SourceSegment.project_id == project_id, SourceSegment.file_id == file_id,
        SourceSegment.method == method).order_by(SourceSegment.ordinal)).all())


def save_extraction(session: Session, project_id: UUID, file_id: UUID,
                    segments: list[dict] | None, status: str, error_code: str | None = None,
                    method: str = "standard", quality_status: str = "unverified",
                    quality_warnings: list[str] | None = None) -> DocumentExtraction:
    extraction = get_extraction(session, project_id, file_id, method)
    if extraction is None:
        extraction = DocumentExtraction(id=uuid4(), project_id=project_id, file_id=file_id, method=method)
        session.add(extraction)
    now = datetime.now(UTC)
    extraction.status = status
    extraction.error_code = error_code
    extraction.quality_status = quality_status
    extraction.quality_warnings = quality_warnings or []
    extraction.extracted_at = now
    if segments is not None:
        existing = {item.ordinal: item for item in list_segments(session, project_id, file_id, method)}
        for segment in segments:
            item = existing.pop(segment["ordinal"], None)
            if item is None:
                item = SourceSegment(id=uuid4(), project_id=project_id, file_id=file_id,
                                     extraction_id=extraction.id, method=method, ordinal=segment["ordinal"])
                session.add(item)
            item.text = segment["text"]
            item.page_number = segment["page_number"]
            item.start_line = segment["start_line"]
            item.end_line = segment["end_line"]
            item.status = "extracted"
            item.extracted_at = now
        for stale in existing.values():
            session.delete(stale)
    return extraction


def result(session: Session, project_id: UUID, file_id: UUID, method: str = "standard") -> dict:
    extraction = get_extraction(session, project_id, file_id, method)
    segments = list_segments(session, project_id, file_id, method) if extraction else []
    return dict(id=extraction.id if extraction else None, project_id=project_id, file_id=file_id,
                method=method, status=extraction.status if extraction else "not_extracted",
                quality_status=extraction.quality_status if extraction else "unverified",
                quality_warnings=extraction.quality_warnings if extraction else [],
                error_code=extraction.error_code if extraction else None,
                extracted_at=extraction.extracted_at if extraction else None,
                segment_count=len(segments), segments=segments)
