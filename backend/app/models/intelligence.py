"""Additive provenance, execution and human-controlled output records."""
import uuid
from datetime import datetime
from sqlalchemy import DateTime, ForeignKey, ForeignKeyConstraint, Integer, String, UniqueConstraint, Uuid, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column
from app.models.base import Base

class Record:
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    project_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey('projects.id'), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

class SourceVersion(Record, Base):
    __tablename__ = 'source_versions'
    __table_args__ = (UniqueConstraint('file_id','sha256'), ForeignKeyConstraint(['file_id','project_id'],['project_files.id','project_files.project_id']))
    file_id: Mapped[uuid.UUID] = mapped_column(Uuid)
    sha256: Mapped[str] = mapped_column(String(64))
    metadata_snapshot: Mapped[dict] = mapped_column(JSONB)

class ToolExecution(Record, Base):
    __tablename__ = 'tool_executions'
    __table_args__ = (ForeignKeyConstraint(['run_id','project_id'],['analysis_runs.id','analysis_runs.project_id']),)
    run_id: Mapped[uuid.UUID] = mapped_column(Uuid)
    tool_id: Mapped[str] = mapped_column(String(60))
    fingerprint: Mapped[str] = mapped_column(String(64))
    arguments: Mapped[dict] = mapped_column(JSONB)
    status: Mapped[str] = mapped_column(String(20))
    result: Mapped[dict] = mapped_column(JSONB, default=dict)
    error_code: Mapped[str | None] = mapped_column(String(80))
    duration_ms: Mapped[int] = mapped_column(Integer, default=0)

class PersistedAlternative(Record, Base):
    __tablename__ = 'analysis_alternatives'
    __table_args__ = (UniqueConstraint('id','run_id','project_id'), UniqueConstraint('run_id','ordinal'), ForeignKeyConstraint(['run_id','project_id'],['analysis_runs.id','analysis_runs.project_id']))
    run_id: Mapped[uuid.UUID] = mapped_column(Uuid)
    ordinal: Mapped[int] = mapped_column(Integer)
    content: Mapped[dict] = mapped_column(JSONB)

class AnalysisDecision(Record, Base):
    __tablename__ = 'analysis_decisions'
    __table_args__ = (UniqueConstraint('id','run_id','project_id'), ForeignKeyConstraint(['run_id','project_id'],['analysis_runs.id','analysis_runs.project_id']), ForeignKeyConstraint(['alternative_id','run_id','project_id'],['analysis_alternatives.id','analysis_alternatives.run_id','analysis_alternatives.project_id']),
                      ForeignKeyConstraint(['question_id','project_id'], ['strategic_questions.id','strategic_questions.project_id'],
                                           name='fk_analysis_decisions_question'))
    run_id: Mapped[uuid.UUID] = mapped_column(Uuid)
    alternative_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)
    domain_id: Mapped[str] = mapped_column(String(50))
    actor_id: Mapped[str] = mapped_column(String(80))
    content: Mapped[dict] = mapped_column(JSONB)
    approval_state: Mapped[str] = mapped_column(String(30), default='recorded_by_manager')
    question_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)
    superseded_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey('analysis_decisions.id', name='fk_analysis_decisions_superseded_by'))
    superseded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

class Artifact(Record, Base):
    __tablename__ = 'strategic_artifacts'
    __table_args__ = (UniqueConstraint('id','project_id'),)
    domain_id: Mapped[str] = mapped_column(String(50))
    artifact_type: Mapped[str] = mapped_column(String(60))
    current_version: Mapped[int] = mapped_column(Integer, default=1)

class ArtifactVersion(Record, Base):
    __tablename__ = 'artifact_versions'
    __table_args__ = (UniqueConstraint('id','project_id'), UniqueConstraint('artifact_id','version'), ForeignKeyConstraint(['artifact_id','project_id'],['strategic_artifacts.id','strategic_artifacts.project_id']), ForeignKeyConstraint(['decision_id','run_id','project_id'],['analysis_decisions.id','analysis_decisions.run_id','analysis_decisions.project_id']))
    artifact_id: Mapped[uuid.UUID] = mapped_column(Uuid)
    run_id: Mapped[uuid.UUID] = mapped_column(Uuid)
    decision_id: Mapped[uuid.UUID] = mapped_column(Uuid)
    version: Mapped[int] = mapped_column(Integer)
    state: Mapped[str] = mapped_column(String(30), default='draft')
    content: Mapped[dict] = mapped_column(JSONB)
    provenance: Mapped[dict] = mapped_column(JSONB)
    actor_id: Mapped[str] = mapped_column(String(80))

class ArtifactDependency(Record, Base):
    __tablename__ = 'artifact_dependencies'
    __table_args__ = (UniqueConstraint('upstream_id','downstream_id'), ForeignKeyConstraint(['upstream_id','project_id'],['artifact_versions.id','artifact_versions.project_id']), ForeignKeyConstraint(['downstream_id','project_id'],['artifact_versions.id','artifact_versions.project_id']))
    upstream_id: Mapped[uuid.UUID] = mapped_column(Uuid)
    downstream_id: Mapped[uuid.UUID] = mapped_column(Uuid)

class ArtifactEvent(Record, Base):
    __tablename__ = 'artifact_events'
    __table_args__ = (ForeignKeyConstraint(['version_id','project_id'],['artifact_versions.id','artifact_versions.project_id']),)
    version_id: Mapped[uuid.UUID] = mapped_column(Uuid)
    actor_id: Mapped[str] = mapped_column(String(80))
    action: Mapped[str] = mapped_column(String(40))
    detail: Mapped[dict] = mapped_column(JSONB)
