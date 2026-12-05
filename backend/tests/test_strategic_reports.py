from copy import deepcopy
import json
from unittest.mock import Mock

import pytest
import sqlalchemy as sa
from sqlalchemy.orm import Session

from app.models.analysis_run import AnalysisRun
from app.models.intelligence import ArtifactVersion
from app.services import strategic_reports
from test_question_decisions import decide, start
from test_question_runs import attach, run_workspace  # noqa: F401
from test_questions import engine  # noqa: F401


def model_output(text="Consider a small market pilot.", source_ids=(), calculation_ids=()):
    return json.dumps({key: {"text": text, "source_ids": list(source_ids), "calculation_ids": list(calculation_ids)}
                       for key in strategic_reports.GENERATED})


def record(run_workspace, *, title=None, calculation=None, engine=None):
    client, base, qid, file = run_workspace
    path = f"{base}/questions/{qid}"
    if title is not None:
        assert client.patch(path, json={"title": title}).status_code == 200
    attach(client, path, file("market.csv"))
    run = start(client, path)
    if calculation:
        table = AnalysisRun.__table__
        with engine.begin() as conn:
            data = conn.scalar(sa.select(table.c.results).where(table.c.id == run))
            data["response"]["calculationEvidence"] = calculation
            conn.execute(sa.update(table).where(table.c.id == run).values(results=data))
    response = decide(client, path, run, managerDecision="Manager-selected pilot")
    assert response.status_code == 201, response.text
    return client, base, path, response.json()


def revise(client, base, report, content=None):
    return client.post(f"{base}/artifacts/{report['artifactId']}/versions", json={
        "decisionId": report["decisionId"], "artifactType": "brand_strategy",
        "expectedVersionId": report["id"], "content": content or report["content"],
        "assumptions": report["provenance"]["assumptions"], "limitations": report["provenance"]["limitations"],
    })


def test_report_copies_decision_and_diagnosis_and_approval_persists(run_workspace, engine, monkeypatch):
    client, base, qid, _ = run_workspace
    path = f"{base}/questions/{qid}"
    provider = Mock(return_value=model_output())
    monkeypatch.setattr(strategic_reports, "complete_json", provider)
    assert client.post(path + "/report").status_code == 409
    provider.assert_not_called()
    client, base, path, decision = record(run_workspace)
    assert client.post(path + "/report/derive").status_code == 409
    response = client.post(path + "/report")
    assert response.status_code == 201, response.text
    report = response.json()
    assert report["state"] == "draft" and report["decisionId"] == decision["id"]
    sections = {section["key"]: section for section in report["content"]["sections"]}
    assert sections["positioning"]["lines"] == ["Manager-selected pilot"]
    assert sections["diagnosis"]["lines"][0] != "Consider a small market pilot."
    assert report["provenance"]["evidence"] == decision["content"]["evidence"]
    assert report["provenance"]["calculationEvidence"] == decision["content"]["calculationEvidence"]
    assert client.post(path + "/report").json()["id"] == report["id"]
    provider.assert_called_once()
    assert client.post(path + "/report/derive").status_code == 409

    version_path = f"{base}/artifact-versions/{report['id']}"
    response = client.post(version_path + "/approve", json={"reviewerNote": "Reviewed source limitations"})
    assert response.status_code == 200 and response.json()["state"] == "approved"
    # The GET uses an independent session; the event's note and actor come from persisted data.
    approved = client.get(version_path).json()
    event = next(item for item in approved["events"] if item["action"] == "approved")
    assert event["detail"] == {"reviewerNote": "Reviewed source limitations"}
    assert event["actorId"] == "local-development" and event["createdAt"]
    with Session(engine) as session:
        assert session.get(ArtifactVersion, report["id"]).state == "approved"

    response = client.post(path + "/report/derive")
    assert response.status_code == 201, response.text
    briefs = response.json()
    assert len(briefs) == 2 and all(brief["state"] == "draft" for brief in briefs)
    for brief in briefs:
        result = client.get(f"{base}/artifact-versions/{brief['id']}").json()
        assert [edge["upstreamId"] for edge in result["dependencies"]] == [report["id"]]
    assert client.post(path + "/report/derive").json() == briefs
    edited = deepcopy(report["content"])
    edited["sections"][0]["lines"] = ["Manager-edited executive summary"]
    invalid = deepcopy(edited)
    invalid["sections"][0]["lines"] = ["A target of 99 percent"]
    assert revise(client, base, report, invalid).status_code == 422
    response = revise(client, base, report, edited)
    assert response.status_code == 201, response.text
    assert response.json()["version"] == 2
    assert response.json()["content"] == edited
    assert revise(client, base, report).status_code == 409
    artifacts = client.get(path + "/workspace").json()["artifacts"]
    assert {item["artifactType"] for item in artifacts if item["status"] == "needs_review"} == {
        "communications_brief", "design_brief",
    }
    assert client.post(path + "/report/derive").status_code == 409


@pytest.mark.parametrize(("text", "sources", "calculations"), [
    ("A target of ۱۲٫۵ percent", (), ()),
    ("Consider a pilot.", ("fabricated-source",), ()),
    ("Consider a pilot.", (), ("calc:invented",)),
])
def test_report_rejects_unstored_numbers_or_references(run_workspace, monkeypatch, text, sources, calculations):
    client, _, path, _ = record(run_workspace)
    monkeypatch.setattr(strategic_reports, "complete_json", Mock(return_value=model_output(text, sources, calculations)))
    assert client.post(path + "/report").status_code == 422
    assert client.get(path + "/artifacts").json() == []


def test_report_accepts_only_cited_verified_numeric_values(run_workspace, engine, monkeypatch):
    calculation = {"calculationId": "calc:verified", "result": {"sum": 12.5},
                   "provenance": {"operation": "sum", "fileName": "raw.csv"}}
    client, _, path, _ = record(run_workspace, calculation=calculation, engine=engine)
    monkeypatch.setattr(strategic_reports, "complete_json", Mock(return_value=model_output(
        "The calculated sum is ۱۲٫۵.", calculation_ids=("calc:verified",),
    )))
    result = client.post(path + "/report")
    assert result.status_code == 201, result.text
    assert result.json()["provenance"]["calculationEvidence"] == calculation


def test_report_retries_persian_prose_once_and_preserves_a_safe_draft(run_workspace, engine, monkeypatch):
    # Record the fixture in English, then change only the persisted question title for report generation.
    client, _, path, _ = record(run_workspace)
    from app.models.question import StrategicQuestion

    with engine.begin() as conn:
        conn.execute(sa.update(StrategicQuestion).where(StrategicQuestion.id == path.rsplit("/", 1)[-1])
                     .values(title="چه جایگاهی برای برند مناسب است؟"))
    provider = Mock(return_value=model_output("برای تدوین سند 出指 بازخورد مشتری را بررسی کنید."))
    monkeypatch.setattr(strategic_reports, "complete_json", provider)
    result = client.post(path + "/report")
    assert result.status_code == 201, result.text
    assert provider.call_count == 2
    assert strategic_reports._PERSIAN_RETRY_LINE in provider.call_args.args[0][0]["content"]
    assert "出指" not in result.text
    assert strategic_reports._INVALID_SCRIPT_LIMITATION in result.json()["provenance"]["limitations"]


def test_new_report_uses_latest_decision(run_workspace, monkeypatch):
    client, _, path, old = record(run_workspace)
    new_run = start(client, path)
    new = decide(client, path, new_run, managerDecision="New decision")
    assert new.status_code == 201
    monkeypatch.setattr(strategic_reports, "complete_json", Mock(return_value=model_output()))
    result = client.post(path + "/report")
    assert result.status_code == 201, result.text
    assert result.json()["decisionId"] == new.json()["id"] != old["id"]
