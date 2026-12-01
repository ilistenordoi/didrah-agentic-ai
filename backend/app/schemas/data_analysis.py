from typing import Any, Literal
from uuid import UUID

from pydantic import Field, model_validator

from app.schemas.project import ProjectSchema


class AnalysisFilter(ProjectSchema):
    column: str = Field(min_length=1, max_length=255)
    operator: Literal["eq", "ne", "gt", "gte", "lt", "lte", "contains"]
    value: str | int | float | bool


class AnalysisRequest(ProjectSchema):
    sheet_index: int = Field(default=0, ge=0)
    table_id: UUID | None = None
    target_unit: Literal['rial', 'toman', 'count', 'kg', 'g', 'liter', 'ml', 'percent', 'ratio'] | None = None
    target_unit_scale: Literal[1, 1000, 1000000, 1000000000] = 1
    operation: Literal[
        "row_count", "sum", "mean", "min", "max", "group_by_sum",
        "group_by_mean", "filtered_aggregation", "percentage_change", "weighted_average", "aggregate_ratio",
    ]
    value_column: str | None = Field(default=None, min_length=1, max_length=255)
    denominator_column: str | None = Field(default=None, min_length=1, max_length=255)
    group_by_column: str | None = Field(default=None, min_length=1, max_length=255)
    filters: list[AnalysisFilter] = Field(default_factory=list, max_length=10)
    aggregation: Literal["sum", "mean", "min", "max"] | None = None
    comparison_column: str | None = Field(default=None, min_length=1, max_length=255)
    baseline_value: str | int | float | bool | None = None
    comparison_value: str | int | float | bool | None = None

    @model_validator(mode="after")
    def validate_operation_fields(self):
        if self.operation in {'weighted_average', 'aggregate_ratio'} and (
            not self.value_column or not self.denominator_column or self.value_column == self.denominator_column
        ):
            raise ValueError('Two distinct measure columns are required')
        if self.target_unit and self.operation not in {"sum", "mean", "min", "max", "filtered_aggregation"}:
            raise ValueError("Unit conversion requires a scalar aggregation")
        if self.operation in {"sum", "mean", "min", "max", "group_by_sum", "group_by_mean",
                              "filtered_aggregation", "percentage_change"} and not self.value_column:
            raise ValueError("value_column is required for this operation")
        if self.operation in {"group_by_sum", "group_by_mean"} and not self.group_by_column:
            raise ValueError("group_by_column is required for group-by operations")
        if self.operation == "filtered_aggregation":
            if not self.aggregation or not self.filters:
                raise ValueError("filtered_aggregation requires aggregation and at least one filter")
        if self.operation == "percentage_change":
            if not self.comparison_column or self.baseline_value is None or self.comparison_value is None:
                raise ValueError("percentage_change requires comparison_column and two comparison values")
            if self.baseline_value == self.comparison_value:
                raise ValueError("comparison values must be different")
            if self.aggregation not in {"sum", "mean"}:
                raise ValueError("percentage_change aggregation must be sum or mean")
        return self


class AnalysisProvenance(ProjectSchema):
    project_id: UUID
    file_id: UUID
    file_name: str
    sheet_index: int
    sheet_name: str | None
    operation: str
    value_column: str | None
    group_by_column: str | None
    filters: list[dict[str, Any]]
    aggregation: str | None
    source_row_count: int
    matched_row_count: int
    used_row_count: int
    source_sha256: str | None = None
    readiness_status: str | None = None
    source_version_id: UUID | None = None
    table_id: UUID | None = None
    source_header_row: int | None = None
    source_last_row: int | None = None
    source_columns: dict[str, int] | None = None
    matched_source_rows: list[int] | None = None
    matched_source_rows_truncated: bool = False
    denominator_column: str | None = None
    denominator_unit: str | None = None
    denominator_unit_scale: int | None = None
    metric_definition: str | None = None
    source_granularity: str | None = None
    source_unit: str | None = None
    source_unit_scale: int | None = None
    target_unit: str | None = None
    target_unit_scale: int | None = None


class AnalysisRead(ProjectSchema):
    result: dict[str, Any]
    provenance: AnalysisProvenance
