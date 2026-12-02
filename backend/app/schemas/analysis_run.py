from datetime import datetime
from typing import Any, Literal
from uuid import UUID
from pydantic import ConfigDict, Field, field_validator
from app.schemas.question_calculation import QuestionCalculationRequest
from app.schemas.strategy import StrategyConsultationRequest
from app.schemas.project import ProjectSchema
from app.schemas.intelligence import StrictInput
from app.schemas.semantic_data import TableConfirmation

RunStatus = Literal['pending', 'running', 'awaiting_clarification', 'continued', 'partial', 'blocked', 'awaiting_decision', 'completed', 'failed', 'cancelled']

class AnalysisRunCreate(StrategyConsultationRequest):
    domain_id: str = 'brand_strategy'
    adaptive: bool = False

class ClarificationConfirmation(StrictInput):
    file_id: UUID
    source_version_id: UUID
    definition: TableConfirmation


class ContinueAnalysis(StrictInput):
    clarification_id: UUID
    answer: str = Field(min_length=1, max_length=1200)
    confirmation: ClarificationConfirmation | None = None

    @field_validator('answer', mode='before')
    @classmethod
    def trim_answer(cls, value):
        return value.strip() if isinstance(value, str) else value


class AnalysisRunRead(ProjectSchema):
    model_config = ConfigDict(extra='forbid')
    id: UUID
    project_id: UUID
    domain_id: str
    question: str
    status: RunStatus
    current_stage: str
    results: dict[str, Any]
    error_code: str | None
    created_at: datetime
    updated_at: datetime


class QuestionRunStart(StrictInput):
    reason: Literal['initial', 'new_data', 'retry', 'manual_review'] | None = None
    adaptive: bool = False
    calculation_request: QuestionCalculationRequest | None = None


class QuestionRunRead(AnalysisRunRead):
    question_id: UUID
    previous_run_id: UUID | None
    run_reason: str
    snapshot_status: str
