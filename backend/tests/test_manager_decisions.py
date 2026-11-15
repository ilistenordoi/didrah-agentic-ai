import asyncio
import uuid
from datetime import UTC, datetime
from types import SimpleNamespace

import pytest
from httpx import ASGITransport, AsyncClient

from app.api.routes import projects
from app.db import get_db
from app.main import app
from app.models import ManagerDecision

PROJECT_A = uuid.UUID("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa")
PROJECT_B = uuid.UUID("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb")


class FakeResult:
    def __init__(self, rows):
        self.rows = rows

    def all(self):
        return self.rows


class FakeSession:
    def __init__(self):
        self.records: list[ManagerDecision] = []
        self.pending: list[ManagerDecision] = []

    def add(self, record):
        self.pending.append(record)

    def commit(self):
        for record in self.pending:
            if record.id is None:
                record.id = uuid.uuid4()
            if record.created_at is None:
                record.created_at = datetime.now(UTC)
        self.records.extend(self.pending)
        self.pending.clear()

    def refresh(self, record):
        return None

    def scalars(self, statement):
        project_id = next(value for value in statement.compile().params.values() if isinstance(value, uuid.UUID))
        return FakeResult([record for record in self.records if record.project_id == project_id])


def run_request(method, url, **kwargs):
    async def send():
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            return await client.request(method, url, **kwargs)

    return asyncio.run(send())


@pytest.fixture
def decision_api(monkeypatch):
    session = FakeSession()
    known_projects = {
        PROJECT_A: SimpleNamespace(strategy_path="brand"),
        PROJECT_B: SimpleNamespace(strategy_path="brand"),
        uuid.UUID("cccccccc-cccc-4ccc-8ccc-cccccccccccc"): SimpleNamespace(strategy_path="business"),
    }

    def override_db():
        yield session

    monkeypatch.setattr(projects, "get_project", lambda db, project_id, organization_id=None: known_projects.get(project_id))
    app.dependency_overrides[get_db] = override_db
    yield session, known_projects
    app.dependency_overrides.pop(get_db, None)


def test_create_and_list_manager_decision_survives_followup_request(decision_api):
    session, _ = decision_api
    created = run_request(
        "POST",
        f"/api/v1/projects/{PROJECT_A}/decisions",
        json={
            "selectedAlternative": "Run customer trust research",
            "managerRationale": "We need current evidence before repositioning.",
            "consultationQuestion": "How should we address declining brand trust?",
        },
    )
    listed = run_request("GET", f"/api/v1/projects/{PROJECT_A}/decisions")

    assert created.status_code == 201
    decision = created.json()
    assert decision["projectId"] == str(PROJECT_A)
    assert decision["selectedAlternative"] == "Run customer trust research"
    assert decision["managerDecision"] is None
    assert decision["managerRationale"] == "We need current evidence before repositioning."
    assert decision["consultationQuestion"] == "How should we address declining brand trust?"
    assert decision["createdAt"]
    assert listed.status_code == 200
    assert [item["id"] for item in listed.json()] == [decision["id"]]
    assert len(session.records) == 1


def test_manager_written_decision_is_supported_without_an_alternative(decision_api):
    response = run_request(
        "POST",
        f"/api/v1/projects/{PROJECT_A}/decisions",
        json={"managerDecision": "Keep the current positioning while gathering more evidence."},
    )
    assert response.status_code == 201
    assert response.json()["selectedAlternative"] is None
    assert response.json()["managerDecision"].startswith("Keep the current positioning")


@pytest.mark.parametrize(
    "payload",
    [
        {},
        {"selectedAlternative": "  "},
        {"managerDecision": "  "},
        {"selectedAlternative": 123},
        {"managerDecision": "x" * 5_001},
    ],
)
def test_invalid_decision_input_is_rejected_without_persisting(decision_api, payload):
    session, _ = decision_api
    response = run_request("POST", f"/api/v1/projects/{PROJECT_A}/decisions", json=payload)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "validation_error"
    assert session.records == []


def test_decision_list_is_isolated_to_requested_project(decision_api):
    session, _ = decision_api
    for project_id, text in ((PROJECT_A, "Decision A"), (PROJECT_B, "Decision B")):
        session.records.append(ManagerDecision(
            id=uuid.uuid4(), project_id=project_id, manager_decision=text,
            selected_alternative=None, manager_rationale=None, consultation_question=None,
            created_at=datetime.now(UTC),
        ))

    response = run_request("GET", f"/api/v1/projects/{PROJECT_A}/decisions")
    assert response.status_code == 200
    assert [item["managerDecision"] for item in response.json()] == ["Decision A"]


def test_missing_and_non_brand_projects_cannot_capture_decisions(decision_api):
    missing = run_request("GET", f"/api/v1/projects/{uuid.uuid4()}/decisions")
    non_brand_id = uuid.UUID("cccccccc-cccc-4ccc-8ccc-cccccccccccc")
    non_brand = run_request("POST", f"/api/v1/projects/{non_brand_id}/decisions", json={"managerDecision": "A human decision"})
    assert missing.status_code == 404
    assert non_brand.status_code == 409


def test_decision_capture_does_not_call_llm(decision_api, monkeypatch):
    monkeypatch.setattr(projects, "consult", lambda *a, **k: (_ for _ in ()).throw(AssertionError("LLM must not select decisions")))
    response = run_request("POST", f"/api/v1/projects/{PROJECT_A}/decisions", json={"managerDecision": "Manager-selected outcome"})
    assert response.status_code == 201
