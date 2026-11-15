from typing import Any, Literal
from uuid import UUID

from pydantic import ConfigDict, Field, field_validator

from app.schemas.project import ProjectSchema


class ConsultationEvidenceSource(ProjectSchema):
    model_config = ConfigDict(extra="forbid")
    source_id: str = Field(min_length=1, max_length=80)
    project_id: UUID
    file_id: UUID
    file_name: str
    kind: Literal["document_passage", "dataset_schema"]
    matched_terms: list[str] = Field(default_factory=list)
    excerpt: str | None = None
    method: str | None = None
    quality_status: str | None = None
    quality_warnings: list[str] = Field(default_factory=list)
    page_number: int | None = None
    start_line: int | None = None
    end_line: int | None = None
    sheet_index: int | None = None
    sheet_name: str | None = None
    row_count: int | None = None
    column_count: int | None = None
    columns: list[dict[str, Any]] | None = None
    observations: list[dict[str, Any]] | None = None
    concerns: list[dict[str, Any]] | None = None
    verified: Literal[False] = False
    retrieval_eligible: Literal[False] = False


class StrategicAlternative(ProjectSchema):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(min_length=1, max_length=160)
    description: str = Field(min_length=1, max_length=3000)
    rationale: str = Field(min_length=1, max_length=2000)
    cited_source_ids: list[str] = Field(max_length=20)
    risks: list[str] = Field(max_length=10)


class StrategyConsultationContent(ProjectSchema):
    model_config = ConfigDict(extra="forbid")
    strategic_assessment: str = Field(min_length=1, max_length=6000)
    inferences: list[str] = Field(max_length=20)
    alternatives: list[StrategicAlternative] = Field(min_length=1, max_length=5)
    assumptions: list[str] = Field(max_length=20)
    missing_information: list[str] = Field(max_length=20)
    limitations: list[str] = Field(max_length=19)


class StrategyConsultationModelOutput(StrategyConsultationContent):
    model_config = ConfigDict(extra="forbid")
    evidence_source_ids: list[str] = Field(max_length=30)


class StrategyConsultationRequest(ProjectSchema):
    model_config = ConfigDict(extra="forbid")
    question: str = Field(min_length=1, max_length=2000)

    @field_validator("question", mode="before")
    @classmethod
    def trim_question(cls, value: str):
        return value.strip() if isinstance(value, str) else value


class StrategyConsultationRead(ProjectSchema):
    model_config = ConfigDict(extra="forbid")
    strategic_assessment: str = Field(min_length=1, max_length=6000)
    evidence: list[ConsultationEvidenceSource] = Field(max_length=30)
    inferences: list[str] = Field(max_length=20)
    alternatives: list[StrategicAlternative] = Field(min_length=1, max_length=5)
    assumptions: list[str] = Field(max_length=20)
    missing_information: list[str] = Field(max_length=20)
    limitations: list[str] = Field(max_length=20)
