"""Project-scoped strategic questions and their provenance records."""

import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, ForeignKeyConstraint, Index, String, Text, UniqueConstraint, Uuid, func, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class StrategicQuestion(Base):
    __tablename__ = 'strategic_questions'
    __table_args__ = (
        UniqueConstraint('id', 'project_id', name='uq_strategic_questions_id_project'),
        CheckConstraint(
            "domain_id IN ('business_strategy','brand_strategy','integrated_communications','product_development','visual_identity')",
            name='ck_strategic_question_domain',
        ),
        CheckConstraint('char_length(title) BETWEEN 1 AND 300', name='ck_strategic_question_title'),
        CheckConstraint("status IN ('draft','active','decided','archived')", name='ck_strategic_question_status'),
        Index('ix_strategic_questions_project_status_updated', 'project_id', 'status', 'updated_at'),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey('projects.id'))
    domain_id: Mapped[str] = mapped_column(String(50))
    title: Mapped[str] = mapped_column(Text)
    framing: Mapped[dict] = mapped_column(JSONB, default=dict, server_default=text("'{}'::jsonb"))
    status: Mapped[str] = mapped_column(String(30), server_default='draft')
    created_by: Mapped[str] = mapped_column(String(80))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    archived_by: Mapped[str | None] = mapped_column(String(80))
    backfilled: Mapped[bool] = mapped_column(server_default=text('false'))


class QuestionSource(Base):
    __tablename__ = 'question_sources'
    __table_args__ = (
        ForeignKeyConstraint(['question_id', 'project_id'], ['strategic_questions.id', 'strategic_questions.project_id']),
        ForeignKeyConstraint(['file_id', 'project_id'], ['project_files.id', 'project_files.project_id']),
        Index('uq_question_sources_active', 'question_id', 'file_id', unique=True,
              postgresql_where=text('detached_at IS NULL')),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    project_id: Mapped[uuid.UUID] = mapped_column(Uuid)
    question_id: Mapped[uuid.UUID] = mapped_column(Uuid)
    file_id: Mapped[uuid.UUID] = mapped_column(Uuid)
    evidence_category: Mapped[str | None] = mapped_column(Text)
    attached_by: Mapped[str] = mapped_column(String(80))
    attached_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    detached_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class AnalysisRunSource(Base):
    __tablename__ = 'analysis_run_sources'
    __table_args__ = (
        ForeignKeyConstraint(['run_id', 'project_id'], ['analysis_runs.id', 'analysis_runs.project_id']),
        ForeignKeyConstraint(['file_id', 'project_id'], ['project_files.id', 'project_files.project_id']),
        UniqueConstraint('run_id', 'source_version_id', name='uq_analysis_run_source_version'),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    project_id: Mapped[uuid.UUID] = mapped_column(Uuid)
    run_id: Mapped[uuid.UUID] = mapped_column(Uuid)
    file_id: Mapped[uuid.UUID] = mapped_column(Uuid)
    source_version_id: Mapped[uuid.UUID] = mapped_column(ForeignKey('source_versions.id'))
    sha256: Mapped[str] = mapped_column(String(64))
    evidence_category: Mapped[str | None] = mapped_column(Text)
    captured_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class QuestionEvent(Base):
    __tablename__ = 'question_events'
    __table_args__ = (
        ForeignKeyConstraint(['question_id', 'project_id'], ['strategic_questions.id', 'strategic_questions.project_id']),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    project_id: Mapped[uuid.UUID] = mapped_column(Uuid)
    question_id: Mapped[uuid.UUID] = mapped_column(Uuid)
    actor_id: Mapped[str] = mapped_column(String(80))
    action: Mapped[str] = mapped_column(Text)
    detail: Mapped[dict] = mapped_column(JSONB, default=dict, server_default=text("'{}'::jsonb"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class QuestionClarification(Base):
    __tablename__ = 'question_clarifications'
    __table_args__ = (
        ForeignKeyConstraint(['question_id', 'project_id'], ['strategic_questions.id', 'strategic_questions.project_id']),
        ForeignKeyConstraint(['run_id', 'project_id'], ['analysis_runs.id', 'analysis_runs.project_id']),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    project_id: Mapped[uuid.UUID] = mapped_column(Uuid)
    question_id: Mapped[uuid.UUID] = mapped_column(Uuid)
    run_id: Mapped[uuid.UUID] = mapped_column(Uuid)
    clarification_id: Mapped[uuid.UUID] = mapped_column(Uuid)
    question_text: Mapped[str] = mapped_column(Text)
    answer: Mapped[str] = mapped_column(Text)
    actor_id: Mapped[str] = mapped_column(String(80))
    answered_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    still_valid: Mapped[bool] = mapped_column(server_default=text('true'))
