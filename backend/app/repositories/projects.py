from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Project
from app.core.principal import current_access
from app.schemas.project import ProjectCreate, ProjectUpdate


def build_project_title(issue_description: str) -> str:
    """Produce a compact deterministic title from the original issue text."""
    words = issue_description.split()
    title = " ".join(words[:8]) + ("…" if len(words) > 8 else "")
    return title[:160]


def list_projects(
    session: Session, *, organization_id: UUID | None = None, offset: int = 0, limit: int = 50
) -> list[Project]:
    access = current_access.get()
    if access is not None:
        organization_id = access.organization_id
    statement = (
        select(Project)
        .where(Project.organization_id == organization_id)
        .order_by(Project.created_at.desc(), Project.id)
        .offset(offset)
        .limit(limit)
    )
    return list(session.scalars(statement).all())


def get_project(
    session: Session, project_id: UUID, *, organization_id: UUID | None = None
) -> Project | None:
    access = current_access.get()
    if access is not None:
        organization_id = access.organization_id
    statement = select(Project).where(
        Project.id == project_id, Project.organization_id == organization_id
    )
    return session.scalar(statement)


def create_project(
    session: Session, data: ProjectCreate, *, organization_id: UUID | None = None
) -> Project:
    access = current_access.get()
    if access is not None:
        organization_id = access.organization_id
    project = Project(
        organization_id=organization_id,
        title=build_project_title(data.issue_description),
        issue_description=data.issue_description,
        strategy_path=data.strategy_path,
        status="draft",
    )
    session.add(project)
    session.commit()
    session.refresh(project)
    return project


def update_project(session: Session, project: Project, data: ProjectUpdate) -> Project:
    for field_name, value in data.model_dump(exclude_unset=True).items():
        setattr(project, field_name, value)
    session.commit()
    session.refresh(project)
    return project
