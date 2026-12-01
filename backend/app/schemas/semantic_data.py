from typing import Literal
from uuid import UUID

from pydantic import Field, model_validator

from app.schemas.intelligence import StrictInput


class ColumnDefinition(StrictInput):
    column: int = Field(ge=1, le=200)
    role: Literal['dimension', 'measure']
    definition: str = Field(min_length=1, max_length=500)
    unit: Literal['count', 'rial', 'toman', 'percent', 'ratio', 'kg', 'g', 'liter', 'ml', 'none']
    scale: Literal[1, 1000, 1000000, 1000000000] = 1
    aggregation: Literal['additive', 'mean', 'weighted_mean', 'non_additive', 'unknown'] = 'unknown'
    denominator_column: int | None = Field(default=None, ge=1, le=200)
    calendar: Literal['jalali', 'gregorian'] | None = None
    frequency: Literal['monthly', 'quarterly', 'annual'] | None = None

    @model_validator(mode='after')
    def validate_semantics(self):
        if self.denominator_column == self.column or (
            self.aggregation == 'weighted_mean' and self.denominator_column is None
        ):
            raise ValueError('Specify a distinct confirmed weight column for a weighted mean')
        if self.unit in {'percent', 'ratio'} and (self.aggregation == 'additive' or self.scale != 1):
            raise ValueError('Ratio measures cannot be additive or scaled')
        if self.role == 'measure' and self.unit == 'none' and self.aggregation != 'unknown':
            raise ValueError('Confirm a unit before specifying measure aggregation')
        if (self.calendar is None) != (self.frequency is None):
            raise ValueError('Period definitions require both a calendar and a frequency')
        return self


class TableConfirmation(StrictInput):
    merge_columns: bool = False
    sheet_index: int = Field(ge=0, lt=30)
    first_row: int = Field(ge=1)
    header_row: int = Field(ge=1)
    entity: str = Field(min_length=1, max_length=200)
    granularity: str = Field(min_length=1, max_length=200)
    columns: list[ColumnDefinition] = Field(default_factory=list, max_length=200)
    rationale: str = Field(min_length=1, max_length=1000)

    @model_validator(mode='after')
    def unique_columns(self):
        if len({item.column for item in self.columns}) != len(self.columns):
            raise ValueError('Column definitions must be unique')
        return self


class SourceAuthority(StrictInput):
    declare_relationship: bool = False
    source_version_id: UUID
    competing_version_ids: list[UUID] = Field(min_length=1, max_length=30)
    rationale: str = Field(min_length=1, max_length=1000)


class ReconciliationRequest(StrictInput):
    table_id: UUID
    sheet_index: int = Field(ge=0, lt=30)
    relationship: Literal['quantity_times_unit_price', 'difference', 'ratio']
    reported_column: int = Field(ge=1, le=200)
    left_column: int = Field(ge=1, le=200)
    right_column: int = Field(ge=1, le=200)
    absolute_tolerance: float = Field(default=0, ge=0, le=1e12, allow_inf_nan=False)
    relative_tolerance: float = Field(default=0.01, ge=0, le=1, allow_inf_nan=False)
    rationale: str = Field(min_length=1, max_length=1000)

    @model_validator(mode='after')
    def distinct_columns(self):
        if len({self.reported_column, self.left_column, self.right_column}) != 3:
            raise ValueError('Reconciliation requires three distinct source columns')
        return self
