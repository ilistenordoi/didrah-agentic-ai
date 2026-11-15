import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, Text, Uuid, func
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class ManagerDecision(Base):
    __tablename__ = "manager_decisions"
    __table_args__ = (
        CheckConstraint(
            "selected_alternative IS NOT NULL OR manager_decision IS NOT NULL",
            name="ck_manager_decisions_choice_required",
        ),
        Index("ix_manager_decisions_project_created", "project_id", "created_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    project_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("projects.id"), nullable=False
    )
    selected_alternative: Mapped[str | None] = mapped_column(Text)
    manager_decision: Mapped[str | None] = mapped_column(Text)
    manager_rationale: Mapped[str | None] = mapped_column(Text)
    consultation_question: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
