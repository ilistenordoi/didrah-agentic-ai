from typing import Any, Literal
from uuid import UUID

from pydantic import ConfigDict, Field, field_validator

from app.schemas.question_calculation import (
    CalculationPlan,
    QuestionCalculationProvenance,
    QuestionCalculationRequest,
)
from app.schemas.project import ProjectSchema
from app.services.claim_review import Claim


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
    cited_calculation_ids: list[str] = Field(default_factory=list, max_length=10)
    risks: list[str] = Field(max_length=10)


class ConsultationContradiction(ProjectSchema):
    model_config = ConfigDict(extra="forbid")
    description: str = Field(min_length=1, max_length=2000)
    source_ids: list[str] = Field(default_factory=list, max_length=10)
    calculation_ids: list[str] = Field(default_factory=list, max_length=10)


class StrategyConsultationContent(ProjectSchema):
    model_config = ConfigDict(extra="forbid")
    strategic_assessment: str = Field(min_length=1, max_length=6000)
    inferences: list[str] = Field(max_length=20)
    alternatives: list[StrategicAlternative] = Field(min_length=2, max_length=5)
    evidence_assessment: str = Field(min_length=1, max_length=3000)
    contradictions: list[ConsultationContradiction] = Field(max_length=10)
    assumptions: list[str] = Field(max_length=20)
    missing_information: list[str] = Field(max_length=20)
    limitations: list[str] = Field(max_length=19)


class StrategyConsultationModelOutput(StrategyConsultationContent):
    model_config = ConfigDict(extra="forbid")
    evidence_source_ids: list[str] = Field(max_length=30)
    calculation_ids: list[str] = Field(default_factory=list, max_length=10)


class AssessmentStageOutput(ProjectSchema):
    model_config = ConfigDict(extra="forbid")
    strategic_assessment: str = Field(min_length=1, max_length=6000)
    evidence_assessment: str = Field(min_length=1, max_length=3000)


class AssessmentStagePartialOutput(ProjectSchema):
    model_config = ConfigDict(extra="forbid")
    strategic_assessment: str | None = Field(default=None, min_length=1, max_length=6000)
    evidence_assessment: str | None = Field(default=None, min_length=1, max_length=3000)


class CriticalAnalysisStageOutput(ProjectSchema):
    evidence_assessment_recovery: str | None = Field(default=None, min_length=1, max_length=3000)
    claims_for_review: list[Claim] = Field(default_factory=list, max_length=6)
    model_config = ConfigDict(extra="forbid")
    evidence_source_ids: list[str] = Field(max_length=30)
    calculation_ids: list[str] = Field(max_length=10)
    assumptions: list[str] = Field(max_length=20)
    contradictions: list[ConsultationContradiction] = Field(max_length=10)
    inferences: list[str] = Field(max_length=20)
    missing_information: list[str] = Field(max_length=20)
    # Leave room in the public response for up to three backend-known caveats
    # and one citation-scope caveat without silently dropping validated items.
    limitations: list[str] = Field(default_factory=list, max_length=16)


class CriticalAnalysisStagePartialOutput(ProjectSchema):
    evidence_assessment_recovery: str | None = Field(default=None, min_length=1, max_length=3000)
    claims_for_review: list[Claim] = Field(default_factory=list, max_length=6)
    model_config = ConfigDict(extra="forbid")
    evidence_source_ids: list[str] | None = Field(default=None, max_length=30)
    calculation_ids: list[str] | None = Field(default=None, max_length=10)
    assumptions: list[str] | None = Field(default=None, max_length=20)
    contradictions: list[ConsultationContradiction] | None = Field(default=None, max_length=10)
    inferences: list[str] | None = Field(default=None, max_length=20)
    missing_information: list[str] | None = Field(default=None, max_length=20)
    limitations: list[str] | None = Field(default=None, max_length=16)


class AlternativesStageOutput(ProjectSchema):
    model_config = ConfigDict(extra="forbid")
    alternatives: list[StrategicAlternative] = Field(min_length=2, max_length=5)


class AlternativesStagePartialOutput(ProjectSchema):
    model_config = ConfigDict(extra="forbid")
    alternatives: list[StrategicAlternative] | None = Field(default=None, min_length=2, max_length=5)


class StrategyConsultationPartialModelOutput(ProjectSchema):
    """Validates fields a provider actually returned without filling omitted analysis."""
    model_config = ConfigDict(extra="forbid")
    strategic_assessment: str | None = Field(default=None, min_length=1, max_length=6000)
    inferences: list[str] | None = Field(default=None, max_length=20)
    alternatives: list[StrategicAlternative] | None = Field(default=None, min_length=2, max_length=5)
    evidence_assessment: str | None = Field(default=None, min_length=1, max_length=3000)
    contradictions: list[ConsultationContradiction] | None = Field(default=None, max_length=10)
    assumptions: list[str] | None = Field(default=None, max_length=20)
    missing_information: list[str] | None = Field(default=None, max_length=20)
    limitations: list[str] | None = Field(default=None, max_length=19)
    evidence_source_ids: list[str] | None = Field(default=None, max_length=30)
    calculation_ids: list[str] | None = Field(default=None, max_length=10)


class StrategyConsultationRequest(ProjectSchema):
    model_config = ConfigDict(extra="forbid")
    question: str = Field(min_length=1, max_length=2000)
    calculation_request: QuestionCalculationRequest | None = None

    @field_validator("question", mode="before")
    @classmethod
    def trim_question(cls, value: str):
        return value.strip() if isinstance(value, str) else value


class CalculationEvidence(ProjectSchema):
    calculation_id: str = Field(min_length=1, max_length=80)
    question: str
    plan: CalculationPlan
    result: dict[str, Any]
    provenance: QuestionCalculationProvenance


class StrategyConsultationRead(ProjectSchema):
    model_config = ConfigDict(extra="forbid")
    strategic_assessment: str | None = Field(default=None, min_length=1, max_length=6000)
    evidence: list[ConsultationEvidenceSource] = Field(max_length=30)
    inferences: list[str] = Field(max_length=20)
    alternatives: list[StrategicAlternative] = Field(max_length=5)
    evidence_assessment: str | None = Field(default=None, min_length=1, max_length=3000)
    contradictions: list[ConsultationContradiction] = Field(max_length=10)
    assumptions: list[str] = Field(max_length=20)
    missing_information: list[str] = Field(max_length=20)
    limitations: list[str] = Field(max_length=20)
    completeness_status: Literal["complete", "partial"] = "complete"
    partial_reason: Literal["invalid_script"] | None = None
    omitted_fields: list[str] = Field(default_factory=list, max_length=10)
    calculation_evidence: CalculationEvidence | None = None
    calculation_status: Literal["executed", "needs_clarification", "unsupported", "calculation_failed"]
    calculation_notes: list[str] = Field(default_factory=list, max_length=10)
