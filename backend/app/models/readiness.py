from datetime import datetime
from uuid import UUID

from sqlalchemy import DateTime, ForeignKey, ForeignKeyConstraint, Uuid, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class ReadinessReport(Base):
    __tablename__ = 'readiness_reports'
    __table_args__ = (
        ForeignKeyConstraint(['file_id', 'project_id'], ['project_files.id', 'project_files.project_id']),
    )
    source_version_id: Mapped[UUID] = mapped_column(Uuid, ForeignKey('source_versions.id'), primary_key=True)
    file_id: Mapped[UUID] = mapped_column(Uuid)
    project_id: Mapped[UUID] = mapped_column(Uuid)
    report: Mapped[dict] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
