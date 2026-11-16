import asyncio
import uuid
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from httpx import ASGITransport, AsyncClient
from openpyxl import Workbook

from app.api.routes import data_analysis as routes
from app.core.config import Settings
from app.db import get_db
from app.main import app
from app.schemas.data_analysis import AnalysisRequest
from app.services.data_analysis import AnalysisError, analyze_dataset

P1, P2, F1 = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
SETTINGS = Settings(database_url="postgresql+psycopg://unused:unused@localhost/test",
                    max_dataset_rows=20, max_dataset_columns=10, max_dataset_cells=100)


def _records(project_id, file_id, filename, file_type, storage_key, rows, columns, sheet_name=None):
    file = SimpleNamespace(project_id=project_id, id=file_id, original_filename=filename,
                           file_type=file_type, storage_key=storage_key)
    dataset = SimpleNamespace(project_id=project_id, file_id=file_id, sheet_index=0,
                              sheet_name=sheet_name, row_count=rows, column_count=len(columns),
                              columns=[{"name": name, "sourceColumnIndex": index + 1, "dataType": kind}
                                       for index, (name, kind) in enumerate(columns)])
    return file, dataset


def test_csv_group_sum_and_filtered_aggregation_are_accurate_and_provenanced(tmp_path):
    path = tmp_path / "unfamiliar.csv"
    path.write_text("territory,amount,period\nNorth,10,2025\nSouth,5,2025\nNorth,20,2026\n", encoding="utf-8")
    original = path.read_bytes()
    file, dataset = _records(P1, F1, "unfamiliar.csv", "csv", path.name, 3,
                             [("territory", "text"), ("amount", "number"), ("period", "number")])
    settings = Settings(database_url="postgresql+psycopg://unused:unused@localhost/test", file_storage_dir=tmp_path)
    request = AnalysisRequest(operation="group_by_sum", group_by_column="territory", value_column="amount")
    result, provenance = analyze_dataset(file, dataset, settings, request)
    assert result == {"groups": [{"value": "North", "sum": 30}, {"value": "South", "sum": 5}]}
    assert (provenance["file_id"], provenance["file_name"], provenance["used_row_count"]) == (F1, "unfamiliar.csv", 3)

    filtered = AnalysisRequest(operation="filtered_aggregation", aggregation="mean", value_column="amount",
                               filters=[{"column": "period", "operator": "eq", "value": 2026}])
    result, provenance = analyze_dataset(file, dataset, settings, filtered)
    assert result == {"mean": 20}
    assert provenance["matched_row_count"] == 1
    assert path.read_bytes() == original


def test_xlsx_sheet_selection_and_percentage_change_use_actual_rows(tmp_path):
    path = tmp_path / "mixed-schema.xlsx"
    workbook = Workbook()
    first = workbook.active
    first.title = "Costs"
    first.append(["channel", "cost"])
    first.append(["Search", 100])
    first.append(["Social", 150])
    second = workbook.create_sheet("Orders")
    second.append(["period", "orders"])
    second.append(["2024", 40])
    second.append(["2025", 50])
    workbook.save(path)
    file, dataset = _records(P1, F1, "mixed-schema.xlsx", "xlsx", path.name, 2,
                             [("period", "number"), ("orders", "number")], "Orders")
    dataset.sheet_index = 1
    settings = Settings(database_url="postgresql+psycopg://unused:unused@localhost/test", file_storage_dir=tmp_path)
    request = AnalysisRequest(operation="percentage_change", value_column="orders", comparison_column="period",
                              baseline_value="2024", comparison_value="2025", aggregation="sum")
    result, provenance = analyze_dataset(file, dataset, settings, request)
    assert result["percentageChange"] == 25
    assert result["baseline"]["aggregate"] == 40
    assert provenance["sheet_name"] == "Orders"
    assert path.exists()


def test_missing_values_ambiguous_columns_and_zero_baseline_fail_closed(tmp_path):
    path = tmp_path / "quality.csv"
    path.write_text("metric,metric,group\n2,3,A\n,4,B\n", encoding="utf-8")
    file, dataset = _records(P1, F1, "quality.csv", "csv", path.name, 2,
                             [("metric", "number"), ("metric", "number"), ("group", "text")])
    settings = Settings(database_url="postgresql+psycopg://unused:unused@localhost/test", file_storage_dir=tmp_path)
    with pytest.raises(AnalysisError, match="occurs more than once"):
        analyze_dataset(file, dataset, settings, AnalysisRequest(operation="sum", value_column="metric"))

    unique_path = tmp_path / "missing.csv"
    unique_path.write_text("metric,group\n2,A\n,B\n", encoding="utf-8")
    file, dataset = _records(P1, F1, "missing.csv", "csv", unique_path.name, 2,
                             [("metric", "number"), ("group", "text")])
    with pytest.raises(AnalysisError, match="missing values"):
        analyze_dataset(file, dataset, settings, AnalysisRequest(operation="sum", value_column="metric"))

    zero = tmp_path / "zero.csv"
    zero.write_text("period,value\nold,0\nnew,4\n", encoding="utf-8")
    file, dataset = _records(P1, F1, "zero.csv", "csv", zero.name, 2,
                             [("period", "text"), ("value", "number")])
    req = AnalysisRequest(operation="percentage_change", value_column="value", comparison_column="period",
                          baseline_value="old", comparison_value="new", aggregation="sum")
    with pytest.raises(AnalysisError, match="zero baseline"):
        analyze_dataset(file, dataset, settings, req)


def test_analysis_endpoint_enforces_project_file_scope_and_requires_dataset(monkeypatch):
    session = Mock()
    app.dependency_overrides[get_db] = lambda: session
    monkeypatch.setattr(routes, "get_project", lambda db, project_id, organization_id=None: object() if project_id in {P1, P2} else None)
    monkeypatch.setattr(routes, "get_project_file", lambda db, project_id, file_id: object() if project_id == P1 and file_id == F1 else None)
    monkeypatch.setattr(routes, "list_datasets", lambda *args: [])

    async def post(project_id, file_id):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            return await client.post(f"/api/v1/projects/{project_id}/files/{file_id}/analyze",
                                     json={"operation": "row_count"})
    try:
        assert asyncio.run(post(P2, F1)).status_code == 404
        assert asyncio.run(post(P1, F1)).status_code == 409
        assert asyncio.run(post(uuid.uuid4(), F1)).status_code == 404
    finally:
        app.dependency_overrides.pop(get_db, None)


def test_analysis_endpoint_serializes_result_and_provenance(monkeypatch):
    session = Mock()
    file = SimpleNamespace(project_id=P1, id=F1, original_filename="source.csv")
    dataset = SimpleNamespace(sheet_index=0)
    app.dependency_overrides[get_db] = lambda: session
    monkeypatch.setattr(routes, "get_project", lambda *args, **kwargs: object())
    monkeypatch.setattr(routes, "get_project_file", lambda *args: file)
    monkeypatch.setattr(routes, "list_datasets", lambda *args: [dataset])
    monkeypatch.setattr(routes, "get_settings", lambda: SETTINGS)
    monkeypatch.setattr(routes, "analyze_dataset", lambda *args: (
        {"count": 2}, {"project_id": P1, "file_id": F1, "file_name": "source.csv",
                        "sheet_index": 0, "sheet_name": None, "operation": "row_count",
                        "value_column": None, "group_by_column": None, "filters": [],
                        "aggregation": None, "source_row_count": 2, "matched_row_count": 2,
                        "used_row_count": 2}))

    async def post():
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            return await client.post(f"/api/v1/projects/{P1}/files/{F1}/analyze",
                                     json={"operation": "row_count"})
    try:
        response = asyncio.run(post())
        assert response.status_code == 200
        assert response.json()["result"] == {"count": 2}
        assert response.json()["provenance"]["fileId"] == str(F1)
        assert response.json()["provenance"]["usedRowCount"] == 2
    finally:
        app.dependency_overrides.pop(get_db, None)


def test_analysis_schema_rejects_incomplete_operations():
    with pytest.raises(ValueError):
        AnalysisRequest(operation="filtered_aggregation", value_column="amount", aggregation="sum")
    with pytest.raises(ValueError):
        AnalysisRequest(operation="percentage_change", value_column="amount", comparison_column="period",
                        baseline_value="2024", comparison_value="2025")
