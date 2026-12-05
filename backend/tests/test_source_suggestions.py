from types import SimpleNamespace
from uuid import uuid4

import sqlalchemy as sa

from app.models import Dataset, Project, ProjectFile
from app.models.document import SourceSegment
from app.services import evidence_search
from test_question_runs import attach, run_workspace  # noqa: F401
from test_questions import engine  # noqa: F401


def question(client, base, title, framing=None):
    response = client.post(base + "/questions", json={
        "title": title, "domainId": "brand_strategy", "framing": framing or {},
    })
    assert response.status_code == 201, response.text
    return base + "/questions/" + response.json()["id"]


def test_suggests_sales_by_sheet_or_column_and_excludes_other_projects_and_attached(
    run_workspace, engine,
):
    client, base, _, file = run_workspace
    path = question(client, base, "علت افت فروش")
    sales = file("monthly.csv")
    foreign = file("foreign-sales.csv")
    file("sales_pending.csv", processed=False)
    with engine.begin() as conn:
        for record in (sales, foreign):
            conn.execute(sa.update(Dataset).where(Dataset.file_id == record.id).values(
                columns=[{"name": "monthly_sales", "dataType": "number"}],
            ))
        another = uuid4()
        conn.execute(sa.insert(Project).values(
            id=another, title="Separate project", issue_description="Synthetic", strategy_path="brand", status="draft",
        ))
        conn.execute(sa.update(Dataset).where(Dataset.file_id == foreign.id).values(project_id=another))
        conn.execute(sa.update(ProjectFile).where(ProjectFile.id == foreign.id).values(project_id=another))

    response = client.get(path + "/source-suggestions")
    assert response.status_code == 200, response.text
    result = response.json()
    assert [row["fileId"] for row in result] == [str(sales.id)]
    assert result[0]["suggestedCategory"] == "performance"
    assert 0 < result[0]["score"] <= 1
    assert "ستون" in result[0]["reasonFa"] and not result[0]["fillsMissing"]
    # GET never attaches the file or changes the run snapshot.
    assert client.get(path + "/sources").json() == []
    attach(client, path, sales)
    assert client.get(path + "/source-suggestions").json() == []


def test_competitor_document_matches_manager_context_and_required_category_ranks_first(run_workspace, engine, monkeypatch):
    client, base, _, file = run_workspace
    path = question(client, base, "چه راهی مناسب است؟", {"context": "بررسی رقیب و مخاطبان"})
    competitor = file("competitor.txt", document=True)
    audience = file("audience.txt", document=True)
    with engine.begin() as conn:
        conn.execute(sa.update(SourceSegment).where(SourceSegment.file_id == competitor.id)
                     .values(text="رقبا،\nرقیب، در بازار حضور دارد."))
        conn.execute(sa.update(SourceSegment).where(SourceSegment.file_id == audience.id)
                     .values(text="مخاطبان\nنیازهای مخاطب را بررسی کنید."))
    def no_embedding(*args, **kwargs):
        raise AssertionError("source suggestions must use lexical retrieval only")
    monkeypatch.setattr(evidence_search, "local_scores", no_embedding)
    monkeypatch.setattr(evidence_search, "get_settings", lambda: SimpleNamespace(local_embedding_model_dir="configured"))
    response = client.get(path + "/source-suggestions")
    assert response.status_code == 200, response.text
    rows = response.json()
    assert [(row["fileId"], row["suggestedCategory"], row["fillsMissing"]) for row in rows] == [
        (str(audience.id), "audience", True), (str(competitor.id), "competitors", False),
    ]
    assert "بخش" in rows[0]["reasonFa"]


def test_weak_fallback_is_bounded_and_does_not_invent_category(run_workspace):
    client, base, _, file = run_workspace
    path = question(client, base, "بررسی نمونه نامرتبط")
    for index in range(4):
        file(f"notes-{index}.csv")
    rows = client.get(path + "/source-suggestions").json()
    assert len(rows) == 3
    assert all(row["reasonFa"].startswith("ارتباط ضعیف") and row["score"] == 0
               and row["suggestedCategory"] is None for row in rows)


def test_bulk_attach_rolls_back_on_conflict_and_records_each_attachment(run_workspace):
    client, base, original_qid, file = run_workspace
    path = f"{base}/questions/{original_qid}"
    first, second = file("first.csv"), file("second.csv")
    attach(client, path, second)
    response = client.post(path + "/sources/bulk", json=[
        {"fileId": str(first.id), "category": "performance"}, {"fileId": str(second.id), "category": None},
    ])
    assert response.status_code == 409, response.text
    assert [item["fileId"] for item in client.get(path + "/sources").json()] == [str(second.id)]
    assert len([item for item in client.get(path + "/events").json() if item["action"] == "source_attached"]) == 1

    third = file("third.csv")
    response = client.post(path + "/sources/bulk", json=[
        {"fileId": str(first.id), "category": "performance"}, {"fileId": str(third.id), "category": "audience"},
    ])
    assert response.status_code == 201, response.text
    assert {item["fileId"] for item in response.json()} == {str(first.id), str(third.id)}
    assert len([item for item in client.get(path + "/events").json() if item["action"] == "source_attached"]) == 3
    needed = client.get(path + "/readiness").json()["needed"]["required"]
    assert next(item for item in needed if item["category"] == "audience")["attached"] is True
