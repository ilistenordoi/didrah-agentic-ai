from datetime import UTC, datetime
from uuid import UUID, uuid4
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.models.dataset import Dataset

def list_datasets(session: Session, project_id: UUID, file_id: UUID) -> list[Dataset]:
    return list(session.scalars(select(Dataset).where(Dataset.project_id == project_id, Dataset.file_id == file_id).order_by(Dataset.sheet_index)).all())

def save_summaries(session: Session, project_id: UUID, file_id: UUID, summaries: list[dict]) -> list[Dataset]:
    existing = {item.sheet_index: item for item in list_datasets(session, project_id, file_id)}
    now = datetime.now(UTC)
    result = []
    for summary in summaries:
        index = summary['sheet_index']
        item = existing.get(index)
        if item is None:
            item = Dataset(id=uuid4(), project_id=project_id, file_id=file_id, sheet_index=index)
            session.add(item)
        for key, value in summary.items():
            setattr(item, key, value)
        item.processed_at = now
        item.outcome = 'processed'
        result.append(item)
    return result
