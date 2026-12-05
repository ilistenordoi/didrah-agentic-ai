from datetime import datetime
from enum import StrEnum
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


def to_camel(value: str) -> str:
    first, *rest = value.split("_")
    return first + "".join(part.capitalize() for part in rest)


class StrategyPath(StrEnum):
    BRAND = "brand"
    BUSINESS = "business"
    COMMUNICATIONS = "communications"
    PRODUCT = "product"
    VISUAL_IDENTITY = "visual-identity"


class ProjectStatus(StrEnum):
    DRAFT = "draft"
    IN_PROGRESS = "in-progress"
    COMPLETED = "completed"


class ProjectSchema(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        from_attributes=True,
        use_enum_values=True,
    )


class ProjectCreate(ProjectSchema):
    issue_description: str = Field(min_length=1, max_length=20_000)
    strategy_path: StrategyPath = StrategyPath.BRAND

    @field_validator("issue_description", mode="before")
    @classmethod
    def trim_issue_description(cls, value: Any) -> Any:
        return value.strip() if isinstance(value, str) else value


class ProjectUpdate(ProjectSchema):
    title: str | None = Field(default=None, min_length=1, max_length=160)
    issue_description: str | None = Field(default=None, min_length=1, max_length=20_000)
    strategy_path: StrategyPath | None = None
    status: ProjectStatus | None = None

    @field_validator("title", "issue_description", mode="before")
    @classmethod
    def trim_text(cls, value: Any) -> Any:
        return value.strip() if isinstance(value, str) else value

    @model_validator(mode="after")
    def reject_null_updates(self) -> "ProjectUpdate":
        for field_name in self.model_fields_set:
            if getattr(self, field_name) is None:
                raise ValueError(f"{field_name} cannot be null")
        if not self.model_fields_set:
            raise ValueError("At least one field must be provided")
        return self


class ProjectRead(ProjectSchema):
    id: UUID
    title: str
    issue_description: str
    strategy_path: StrategyPath
    status: ProjectStatus
    created_at: datetime
    updated_at: datetime


class ProjectFileStatus(StrEnum):
    UPLOADED = "uploaded"
    PROCESSING = "processing"
    PROCESSED = "processed"
    FAILED = "failed"


class ProjectFileType(StrEnum):
    XLSX = "xlsx"
    CSV = "csv"
    PDF = "pdf"
    DOCX = "docx"
    TXT = "txt"
    MD = "md"


class ProjectFileRead(ProjectSchema):
    id: UUID
    project_id: UUID
    original_filename: str
    file_type: ProjectFileType
    size_bytes: int
    uploaded_at: datetime
    status: ProjectFileStatus


class DatasetRead(ProjectSchema):
    id: UUID
    project_id: UUID
    file_id: UUID
    sheet_index: int
    sheet_name: str | None
    row_count: int
    column_count: int
    null_count: int
    duplicate_row_count: int
    columns: list[dict[str, Any]]
    observations: list[dict[str, Any]]
    concerns: list[dict[str, Any]]
    processed_at: datetime
    outcome: str


class SourceSegmentRead(ProjectSchema):
    id: UUID
    project_id: UUID
    file_id: UUID
    ordinal: int
    page_number: int | None
    start_line: int | None
    end_line: int | None
    text: str
    status: str
    extracted_at: datetime


class DocumentExtractionRead(ProjectSchema):
    id: UUID | None
    project_id: UUID
    file_id: UUID
    method: str
    status: str
    quality_status: str
    quality_warnings: list[str]
    error_code: str | None
    extracted_at: datetime | None
    segment_count: int
    segments: list[SourceSegmentRead]


class EvidenceDocumentMatch(ProjectSchema):
    kind: str
    file_id: UUID
    file_name: str
    method: str
    quality_status: str
    quality_warnings: list[str]
    page_number: int | None
    start_line: int | None
    end_line: int | None
    segment_id: UUID
    text: str
    matched_terms: list[str]
    retrieval_eligible: bool
    eligibility_reason: str


class EvidenceDatasetCandidate(ProjectSchema):
    kind: str
    dataset_id: UUID
    file_id: UUID
    file_name: str
    sheet_index: int
    sheet_name: str | None
    row_count: int
    column_count: int
    columns: list[dict[str, Any]]
    observations: list[dict[str, Any]]
    concerns: list[dict[str, Any]]
    matched_terms: list[str]
    retrieval_eligible: bool
    eligibility_reason: str


class EvidenceSearchRead(ProjectSchema):
    query: str
    matching: str
    limitations: list[str]
    documents: list[EvidenceDocumentMatch]
    structured_data: list[EvidenceDatasetCandidate]
