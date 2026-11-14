import pytest
from pydantic import ValidationError

from app.repositories.projects import build_project_title
from app.schemas.project import ProjectCreate, ProjectStatus, ProjectUpdate, StrategyPath


def test_create_defaults_to_brand_and_trims_issue() -> None:
    project = ProjectCreate(issueDescription="  Improve brand recognition  ")

    assert project.issue_description == "Improve brand recognition"
    assert project.strategy_path == StrategyPath.BRAND


def test_create_rejects_blank_issue() -> None:
    with pytest.raises(ValidationError):
        ProjectCreate(issueDescription="   ")


def test_title_is_deterministic_and_compact() -> None:
    assert build_project_title("one two three") == "one two three"
    assert build_project_title("one two three four five six seven eight nine") == (
        "one two three four five six seven eight…"
    )


def test_update_rejects_empty_or_null_changes() -> None:
    with pytest.raises(ValidationError):
        ProjectUpdate()
    with pytest.raises(ValidationError):
        ProjectUpdate(status=None)


def test_update_accepts_supported_status() -> None:
    update = ProjectUpdate(status=ProjectStatus.IN_PROGRESS)

    assert update.model_dump(exclude_unset=True) == {"status": "in-progress"}
