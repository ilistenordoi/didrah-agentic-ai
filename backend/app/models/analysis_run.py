from sqlalchemy import CheckConstraint, ForeignKeyConstraint, Index, UniqueConstraint, text
import uuid
from datetime import datetime
from sqlalchemy import DateTime, ForeignKey, String, Text, Uuid, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column
from app.models.base import Base

class AnalysisRun(Base):
    __tablename__ = 'analysis_runs'
    __table_args__ = (
        UniqueConstraint('id', 'project_id', name='uq_analysis_runs_id_project'),
        ForeignKeyConstraint(['question_id', 'project_id'], ['strategic_questions.id', 'strategic_questions.project_id'],
                             name='fk_analysis_runs_question'),
        CheckConstraint("run_reason IN ('initial','new_data','clarification','retry','upstream_change','manual_review')",
                        name='ck_analysis_runs_reason'),
        CheckConstraint("snapshot_status IN ('complete','incomplete','unavailable')",
                        name='ck_analysis_runs_snapshot_status'),
        Index('uq_analysis_runs_active_question', 'question_id', unique=True,
              postgresql_where=text("question_id IS NOT NULL AND status IN ('pending','running','awaiting_clarification')")),
    )
    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    project_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), ForeignKey('projects.id'), index=True)
    domain_id: Mapped[str] = mapped_column(String(50))
    question: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(30), default='pending')
    current_stage: Mapped[str] = mapped_column(String(50), default='pending')
    results: Mapped[dict] = mapped_column(JSONB, default=dict)
    error_code: Mapped[str | None] = mapped_column(String(80))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
    question_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)
    previous_run_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey('analysis_runs.id', name='fk_analysis_runs_previous'))
    run_reason: Mapped[str | None] = mapped_column(String(30))
    snapshot_status: Mapped[str | None] = mapped_column(String(30))
