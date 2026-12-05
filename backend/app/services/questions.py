from datetime import datetime, timezone
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.question import QuestionEvent, QuestionSource, StrategicQuestion
from app.repositories import questions
from app.repositories.project_files import get_project_file
from app.schemas.project import to_camel
from app.schemas.question import QuestionCreate, QuestionSourceCreate, QuestionSourceRead, QuestionUpdate
from app.services.domains import DOMAINS


def require_question(session: Session, project_id: UUID, question_id: UUID, *, lock: bool = False):
    question = questions.get_question(session, project_id, question_id, lock=lock)
    if question is None:
        raise HTTPException(404, 'Strategic question not found')
    return question


def record_event(session: Session, question: StrategicQuestion, actor_id: str, action: str, detail: dict, *, commit: bool = True):
    question.updated_at = datetime.now(timezone.utc)
    session.add(QuestionEvent(
        project_id=question.project_id, question_id=question.id, actor_id=actor_id, action=action, detail=detail,
    ))
    if commit:
        session.commit()


def create_question(session: Session, project_id: UUID, actor_id: str, data: QuestionCreate):
    question = StrategicQuestion(project_id=project_id, created_by=actor_id, **data.model_dump())
    session.add(question)
    session.flush()
    record_event(session, question, actor_id, 'created', {'new': data.model_dump(by_alias=True)})
    return question


def evidence_categories(domain_id: str):
    domain = DOMAINS[domain_id]
    return set(domain.required_evidence) | set(domain.optional_evidence)


def update_question(session: Session, question: StrategicQuestion, actor_id: str, data: QuestionUpdate):
    if question.status not in {'draft', 'active'}:
        raise HTTPException(409, 'This question cannot be edited')
    changes = data.model_dump(exclude_unset=True)
    if 'domain_id' in changes:
        if question.status != 'draft':
            raise HTTPException(409, 'Only draft questions can change domain')
        allowed = evidence_categories(changes['domain_id'])
        if any(
            source.evidence_category is not None and source.evidence_category not in allowed
            for source, *_ in questions.list_sources(session, question.project_id, question.id)
        ):
            raise HTTPException(409, 'Detach sources with incompatible categories before changing the domain')
    previous = {field: getattr(question, field) for field in changes}
    for field, value in changes.items():
        setattr(question, field, value)
    record_event(session, question, actor_id, 'updated', {
        'old': {to_camel(field): value for field, value in previous.items()},
        'new': data.model_dump(exclude_unset=True, by_alias=True),
    })
    return question


def archive_question(session: Session, question: StrategicQuestion, actor_id: str):
    if question.status != 'archived':
        previous = question.status
        question.status = 'archived'
        question.archived_at = datetime.now(timezone.utc)
        question.archived_by = actor_id
        record_event(session, question, actor_id, 'archived', {'old': {'status': previous}, 'new': {'status': 'archived'}})
    return question


def source_read(row):
    attachment, file, version, readiness = row
    return QuestionSourceRead(
        id=attachment.id, project_id=attachment.project_id, question_id=attachment.question_id,
        file_id=attachment.file_id, evidence_category=attachment.evidence_category,
        attached_by=attachment.attached_by, attached_at=attachment.attached_at,
        detached_at=attachment.detached_at, file=file, latest_source_version=version,
        readiness_status=readiness.get('status') if readiness else None,
    )


def attach_source(session: Session, question: StrategicQuestion, actor_id: str, data: QuestionSourceCreate, *, commit: bool = True):
    if get_project_file(session, question.project_id, data.file_id) is None:
        raise HTTPException(404, 'Project file not found')
    if question.status == 'archived':
        raise HTTPException(409, 'Archived questions cannot change sources')
    if data.evidence_category is not None and data.evidence_category not in evidence_categories(question.domain_id):
        raise HTTPException(422, 'Evidence category is not supported by this strategic domain')
    if questions.get_attachment(session, question.project_id, question.id, data.file_id) is not None:
        raise HTTPException(409, 'File is already attached')
    session.add(QuestionSource(
        project_id=question.project_id, question_id=question.id, attached_by=actor_id, **data.model_dump(),
    ))
    try:
        session.flush()
    except IntegrityError as exc:
        session.rollback()
        if getattr(getattr(exc.orig, 'diag', None), 'constraint_name', None) == 'uq_question_sources_active':
            raise HTTPException(409, 'File is already attached') from None
        raise
    response = source_read(questions.list_sources(session, question.project_id, question.id, data.file_id)[0])
    record_event(session, question, actor_id, 'source_attached', data.model_dump(mode='json', by_alias=True), commit=commit)
    return response


def attach_sources(session, question, actor_id, sources):
    try:
        attached = [
            attach_source(session, question, actor_id, QuestionSourceCreate(
                file_id=item.file_id, evidence_category=item.category,
            ), commit=False)
            for item in sources
        ]
        session.commit()
    except Exception:
        session.rollback()
        raise
    return attached


def detach_source(session: Session, question: StrategicQuestion, actor_id: str, file_id: UUID):
    attachment = questions.get_attachment(session, question.project_id, question.id, file_id)
    if attachment is None:
        raise HTTPException(404, 'Question source not found')
    if question.status == 'archived':
        raise HTTPException(409, 'Archived questions cannot change sources')
    attachment.detached_at = datetime.now(timezone.utc)
    record_event(session, question, actor_id, 'source_detached', {'fileId': str(file_id)})
