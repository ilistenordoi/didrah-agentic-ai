from typing import Any, Literal
from uuid import UUID

from pydantic import ConfigDict, Field, field_validator

from app.schemas.data_analysis import AnalysisFilter, AnalysisProvenance
from app.schemas.project import ProjectSchema


class QuestionCalculationRequest(ProjectSchema):
    model_config = ConfigDict(extra="forbid")
    question: str = Field(min_length=2, max_length=2000)
    file_id: UUID | None = None
    value_column: str | None = Field(default=None, min_length=1, max_length=255)
    group_by_column: str | None = Field(default=None, min_length=1, max_length=255)
    comparison_column: str | None = Field(default=None, min_length=1, max_length=255)

    @field_validator("question", mode="before")
    @classmethod
    def trim_question(cls, value: Any) -> Any:
        return value.strip() if isinstance(value, str) else value


class CalculationPlan(ProjectSchema):
    file_id: UUID
    file_name: str
    table_id: UUID | None = None
    sheet_index: int
    sheet_name: str | None
    operation: Literal[
        "row_count", "sum", "mean", "min", "max", "group_by_sum",
        "group_by_mean", "percentage_change",
    ]
    value_column: str | None = None
    group_by_column: str | None = None
    comparison_column: str | None = None
    filters: list[AnalysisFilter] = Field(default_factory=list)
    aggregation: Literal["sum", "mean"] | None = None
    baseline_value: str | int | float | None = None
    comparison_value: str | int | float | None = None
    match_status: Literal["deterministic_match"] = "deterministic_match"
    reasons: list[str]


class CalculationCandidate(ProjectSchema):
    file_id: UUID
    file_name: str
    table_id: UUID | None = None
    sheet_index: int
    sheet_name: str | None
    row_count: int
    columns: list[dict[str, Any]]
    reason: str


class QuestionCalculationProvenance(AnalysisProvenance):
    comparison_column: str | None = None
    baseline_value: Any | None = None
    comparison_value: Any | None = None


class QuestionCalculationRead(ProjectSchema):
    status: Literal["executed", "needs_clarification", "unsupported", "calculation_failed"]
    question: str
    plan: CalculationPlan | None = None
    candidates: list[CalculationCandidate] = Field(default_factory=list)
    result: dict[str, Any] | None = None
    provenance: QuestionCalculationProvenance | None = None
    reasons: list[str] = Field(default_factory=list)
    error_code: str | None = None
