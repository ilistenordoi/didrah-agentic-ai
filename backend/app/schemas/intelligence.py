from typing import Any, Literal
from uuid import UUID
from pydantic import ConfigDict, Field, model_validator
from app.schemas.project import ProjectSchema

class StrictInput(ProjectSchema):
    model_config = ConfigDict(extra='forbid')

class ToolRequest(StrictInput):
    tool_id: str = Field(max_length=60)
    arguments: dict[str, Any]

class DecisionInput(StrictInput):
    alternative_id: UUID | None = None
    manager_decision: str | None = Field(default=None, min_length=1, max_length=5000)
    rationale: str | None = Field(default=None, max_length=5000)
    criteria: list[str] = Field(default_factory=list, max_length=20)
    @model_validator(mode='after')
    def one_choice(self):
        if bool(self.alternative_id) == bool(self.manager_decision and self.manager_decision.strip()):
            raise ValueError('Choose an alternative or provide a manager-written decision')
        return self

ArtifactType = Literal['business_strategy','brand_strategy','communications_strategy','product_development_strategy','visual_identity_strategy','communications_brief','design_brief']
class ArtifactInput(StrictInput):
    expected_version_id: UUID | None = None
    decision_id: UUID
    artifact_type: ArtifactType
    content: dict[str, Any]
    assumptions: list[str] = Field(default_factory=list, max_length=30)
    limitations: list[str] = Field(default_factory=list, max_length=30)
    upstream_version_ids: list[UUID] = Field(default_factory=list, max_length=20)
