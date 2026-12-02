from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import ProjectFile


def list_project_files(session: Session, project_id: UUID, *, allowed_file_ids: set[UUID] | None = None) -> list[ProjectFile]:
    statement = (
        select(ProjectFile)
        .where(ProjectFile.project_id == project_id)
        .order_by(ProjectFile.uploaded_at.desc(), ProjectFile.id)
    )
    if allowed_file_ids is not None:
        statement = statement.where(ProjectFile.id.in_(allowed_file_ids))
    return list(session.scalars(statement).all())


def get_project_file(session: Session, project_id: UUID, file_id: UUID) -> ProjectFile | None:
    return session.scalar(select(ProjectFile).where(ProjectFile.project_id == project_id, ProjectFile.id == file_id))
