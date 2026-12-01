from typing import Any, Literal
from uuid import UUID
from pydantic import Field
from app.schemas.intelligence import StrictInput

class ReadinessFinding(StrictInput):
    severity: Literal['blocking','warning','informational']
    category: Literal['missing_information','ambiguous_units','undefined_metric','conflicting_versions','structural_anomaly','suspected_contradiction','security_concern','unsupported_request']
    detail: dict[str, Any]

class EvidenceReference(StrictInput):
    project_id: UUID
    file_id: UUID
    source_version_id: UUID
    sha256: str = Field(pattern=r'^[a-f0-9]{64}$')
    source_date: str | None = None
    extraction_method: str | None = None
    location: dict[str, Any] = Field(default_factory=dict)
    verification_status: Literal['unverified','computed_from_source'] = 'unverified'
    findings: list[ReadinessFinding] = Field(default_factory=list)
