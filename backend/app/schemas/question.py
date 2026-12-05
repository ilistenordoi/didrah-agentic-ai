from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import ConfigDict, Field, computed_field, field_validator, model_validator

from app.schemas.intelligence import DecisionInput
from app.schemas.project import ProjectFileRead, ProjectSchema
from app.services.domains import DOMAINS

QuestionStatus = Literal['draft', 'active', 'decided', 'archived']


class QuestionInput(ProjectSchema):
    model_config = ConfigDict(extra='forbid')

    @field_validator('title', mode='before', check_fields=False)
    @classmethod
    def trim_title(cls, value):
        return value.strip() if isinstance(value, str) else value

    @field_validator('domain_id', check_fields=False)
    @classmethod
    def known_domain(cls, value):
        if value is not None and value not in DOMAINS:
            raise ValueError('Unknown strategic domain')
        return value


class QuestionCreate(QuestionInput):
    title: str = Field(min_length=1, max_length=300)
    domain_id: str
    framing: dict[str, Any]


class QuestionUpdate(QuestionInput):
    title: str | None = Field(default=None, min_length=1, max_length=300)
    domain_id: str | None = None
    framing: dict[str, Any] | None = None

    @model_validator(mode='after')
    def require_changes(self):
        if not self.model_fields_set or any(getattr(self, field) is None for field in self.model_fields_set):
            raise ValueError('Provide at least one non-null field and omit unchanged fields')
        return self


class QuestionRead(ProjectSchema):
    id: UUID
    project_id: UUID
    domain_id: str
    title: str
    framing: dict[str, Any]
    status: QuestionStatus
    created_by: str
    created_at: datetime
    updated_at: datetime
    archived_at: datetime | None
    archived_by: str | None
    backfilled: bool

    @computed_field
    @property
    def executable(self) -> bool:
        return DOMAINS[self.domain_id].status == 'reference_mvp'


class QuestionSourceCreate(ProjectSchema):
    model_config = ConfigDict(extra='forbid')
    file_id: UUID
    evidence_category: str | None = None


class QuestionBulkSource(ProjectSchema):
    model_config = ConfigDict(extra='forbid')
    file_id: UUID
    category: str | None = None


class QuestionSourceSuggestion(ProjectSchema):
    file_id: UUID
    file_name: str
    score: float = Field(ge=0, le=1)
    suggested_category: str | None
    reason_fa: str
    fills_missing: bool


class SourceVersionRead(ProjectSchema):
    id: UUID
    sha256: str
    created_at: datetime


class QuestionSourceRead(ProjectSchema):
    id: UUID
    project_id: UUID
    question_id: UUID
    file_id: UUID
    evidence_category: str | None
    attached_by: str
    attached_at: datetime
    detached_at: datetime | None
    file: ProjectFileRead
    latest_source_version: SourceVersionRead | None
    readiness_status: str | None


class EvidenceNeed(ProjectSchema):
    category: str
    attached: bool
    file_ids: list[UUID]


class MissingEvidence(ProjectSchema):
    code: Literal['missing_required_evidence'] = 'missing_required_evidence'
    category: str
    impact: str


class ReadinessReportSummary(ProjectSchema):
    status: str | None
    table_count: int


class QuestionFileReadiness(ProjectSchema):
    file_id: UUID
    file_type: str
    processing_status: str
    latest_readiness_report: ReadinessReportSummary | None
    readable: bool
    problems: list[str]


class QuestionReadiness(ProjectSchema):
    needed: dict[Literal['required', 'optional'], list[EvidenceNeed]]
    missing: list[MissingEvidence]
    files: list[QuestionFileReadiness]
    can_start: bool
    blocked_reason: str | None
    new_sources_since_latest_run: list[UUID]



class RunSourceSnapshot(ProjectSchema):
    file_id: UUID
    file_name: str
    short_hash: str


class QuestionRunHistory(ProjectSchema):
    id: UUID
    status: str
    run_reason: str | None
    previous_run_id: UUID | None
    created_at: datetime
    snapshot_status: str | None
    snapshot: list[RunSourceSnapshot]


class QuestionClarificationRead(ProjectSchema):
    id: UUID
    run_id: UUID
    clarification_id: UUID
    question_text: str
    answer: str
    actor_id: str
    answered_at: datetime
    still_valid: bool


class QuestionDecisionCreate(DecisionInput):
    run_id: UUID
    acknowledge_newer_run: bool = False


class QuestionDecisionRead(ProjectSchema):
    id: UUID
    project_id: UUID
    question_id: UUID
    run_id: UUID
    run_number: int
    alternative_id: UUID | None
    alternative_title: str | None
    domain_id: str
    actor_id: str
    content: dict[str, Any]
    approval_state: str
    created_at: datetime
    superseded_by_id: UUID | None
    superseded_at: datetime | None
    is_current: bool


class QuestionReview(ProjectSchema):
    new_sources: list[UUID]
    upstream_changed: bool
    newer_run_than_decision: bool
    needs_review: bool


class QuestionArtifactRead(ProjectSchema):
    id: UUID
    artifact_id: UUID
    decision_id: UUID
    run_id: UUID
    artifact_type: str
    version: int
    state: str
    actor_id: str
    created_at: datetime
    content: dict[str, Any]
    provenance: dict[str, Any]


class QuestionEventRead(ProjectSchema):
    id: UUID
    kind: Literal['question', 'run', 'artifact']
    action: str
    actor_id: str | None
    detail: dict[str, Any]
    created_at: datetime
