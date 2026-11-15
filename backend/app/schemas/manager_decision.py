from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import Field, field_validator, model_validator

from app.schemas.project import ProjectSchema


class ManagerDecisionCreate(ProjectSchema):
    selected_alternative: str | None = Field(default=None, min_length=1, max_length=4_000)
    manager_decision: str | None = Field(default=None, min_length=1, max_length=5_000)
    manager_rationale: str | None = Field(default=None, max_length=5_000)
    consultation_question: str | None = Field(default=None, max_length=2_000)

    @field_validator(
        "selected_alternative", "manager_decision", "manager_rationale", "consultation_question",
        mode="before",
    )
    @classmethod
    def trim_optional_text(cls, value: Any) -> Any:
        if isinstance(value, str):
            return value.strip() or None
        return value

    @model_validator(mode="after")
    def require_a_manager_choice(self) -> "ManagerDecisionCreate":
        if self.selected_alternative is None and self.manager_decision is None:
            raise ValueError("Provide a selected alternative or a manager-written decision")
        return self


class ManagerDecisionRead(ProjectSchema):
    id: UUID
    project_id: UUID
    selected_alternative: str | None
    manager_decision: str | None
    manager_rationale: str | None
    consultation_question: str | None
    created_at: datetime
