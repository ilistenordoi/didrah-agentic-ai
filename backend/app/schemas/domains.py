"""Domain contracts describe intended methodology, not completed capabilities."""
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field

class StrategicDomain(BaseModel):
    model_config = ConfigDict(frozen=True)
    id: str
    project_path: str
    name_fa: str
    name_en: str
    status: Literal['reference_mvp', 'contract_only']
    required_evidence: tuple[str, ...]
    optional_evidence: tuple[str, ...] = ()
    category_labels_fa: dict[str, str] = Field(default_factory=dict, exclude=True)
    required_context: tuple[str, ...] = ('objectives', 'constraints')
    capabilities: tuple[str, ...] = ()
    reasoning_instructions: str
    output_schema: str = 'StrategyConsultationRead'
    evaluation_criteria: tuple[str, ...] = ('traceability', 'limitations', 'human_decision')
    upstream_artifacts: tuple[str, ...] = ()
    downstream_artifacts: tuple[str, ...] = ()
    sufficiency_policy: str = 'Missing evidence qualifies findings; no confidence score or automatic approval.'
