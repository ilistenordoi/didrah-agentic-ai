"""Structured, text-only output for strategic reports."""
from typing import Annotated, Literal

from pydantic import Field, StringConstraints

from app.schemas.intelligence import StrictInput

REPORT_FORMAT = "didrah-strategic-report-v1"


class ReportText(StrictInput):
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2500)]
    source_ids: list[str] = Field(max_length=20)
    calculation_ids: list[str] = Field(max_length=10)


class ReportDraftOutput(StrictInput):
    executive_summary: ReportText
    value_proposition: ReportText
    brand_architecture: ReportText
    brand_principles: ReportText
    proof_points: ReportText
    kpis: ReportText


class ArtifactApproval(StrictInput):
    reviewer_note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)] | None = None
