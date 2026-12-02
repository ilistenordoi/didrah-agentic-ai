from uuid import UUID

from sqlalchemy import and_, select
from sqlalchemy.orm import Session, aliased

from app.models.intelligence import SourceVersion
from app.models.project_file import ProjectFile
from app.models.question import QuestionSource, StrategicQuestion
from app.models.readiness import ReadinessReport


def get_question(session: Session, project_id: UUID, question_id: UUID, *, lock: bool = False):
    query = select(StrategicQuestion).where(
        StrategicQuestion.project_id == project_id, StrategicQuestion.id == question_id,
    )
    return session.scalar(query.with_for_update() if lock else query)


def list_questions(session: Session, project_id: UUID, status: str | None):
    state = StrategicQuestion.status == status if status is not None else StrategicQuestion.status != 'archived'
    return list(session.scalars(select(StrategicQuestion).where(
        StrategicQuestion.project_id == project_id, state,
    ).order_by(StrategicQuestion.updated_at.desc(), StrategicQuestion.id)))


def active_sources(project_id: UUID, question_id: UUID):
    return (
        QuestionSource.project_id == project_id,
        QuestionSource.question_id == question_id,
        QuestionSource.detached_at.is_(None),
    )


def get_attachment(session: Session, project_id: UUID, question_id: UUID, file_id: UUID):
    return session.scalar(select(QuestionSource).where(
        *active_sources(project_id, question_id), QuestionSource.file_id == file_id,
    ))


def list_sources(session: Session, project_id: UUID, question_id: UUID, file_id: UUID | None = None):
    latest = aliased(SourceVersion, select(SourceVersion).where(
        SourceVersion.project_id == QuestionSource.project_id, SourceVersion.file_id == QuestionSource.file_id,
    ).correlate(QuestionSource).order_by(SourceVersion.created_at.desc(), SourceVersion.id.desc()).limit(1).lateral())
    query = (
        select(QuestionSource, ProjectFile, latest, ReadinessReport.report['status'].as_string())
        .select_from(QuestionSource)
        .join(ProjectFile, and_(ProjectFile.id == QuestionSource.file_id, ProjectFile.project_id == project_id))
        .outerjoin(latest, latest.project_id == project_id)
        .outerjoin(ReadinessReport, and_(
            ReadinessReport.source_version_id == latest.id,
            ReadinessReport.project_id == project_id,
            ReadinessReport.file_id == QuestionSource.file_id,
        ))
        .where(*active_sources(project_id, question_id))
        .order_by(QuestionSource.attached_at, QuestionSource.id)
    )
    if file_id is not None:
        query = query.where(QuestionSource.file_id == file_id)
    return session.execute(query).all()
