import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, Index, String, Text, Uuid, func
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class Project(Base):
    __tablename__ = "projects"
    __table_args__ = (
        CheckConstraint(
            "strategy_path IN ('brand', 'business', 'communications', 'product', 'visual-identity')",
            name="ck_projects_strategy_path",
        ),
        CheckConstraint(
            "status IN ('draft', 'in-progress', 'completed')",
            name="ck_projects_status",
        ),
        Index("ix_projects_organization_created", "organization_id", "created_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    # Reserved scope for a future organization context; current routes only access unscoped records.
    organization_id: Mapped[uuid.UUID | None] = mapped_column(Uuid(as_uuid=True), nullable=True)
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    issue_description: Mapped[str] = mapped_column(Text, nullable=False)
    strategy_path: Mapped[str] = mapped_column(String(40), nullable=False, default="brand")
    status: Mapped[str] = mapped_column(String(40), nullable=False, default="draft")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )
