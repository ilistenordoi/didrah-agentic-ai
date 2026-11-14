import asyncio
import csv
import io
import uuid
from pathlib import Path
from unittest.mock import Mock
import pytest
from httpx import ASGITransport, AsyncClient
from openpyxl import Workbook
from app.core.config import Settings
from app.services.dataset_processing import ProcessingError, inspect_file, original_path
from app.repositories.datasets import save_summaries
from app.api.routes import project_files as routes
from app.db import get_db
from app.main import app

SETTINGS = Settings(database_url='postgresql+psycopg://unused:unused@localhost/test',
                    max_dataset_rows=20, max_dataset_columns=10, max_dataset_cells=100)
P1, P2, F1 = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()

def test_csv_missing_duplicates_headers_and_types(tmp_path):
    path = tmp_path / 'source.csv'
    path.write_text('name,name,,value\na,a,,1\na,a,,1\nb,b,,text\n', encoding='utf-8')
    original = path.read_bytes()
    result = inspect_file(path, 'csv', SETTINGS)[0]
    assert (result['row_count'], result['column_count']) == (3, 4)
    assert result['null_count'] == 3
    assert result['duplicate_row_count'] == 1
    assert {x['code'] for x in result['observations']} >= {'repeated_header', 'unnamed_header'}
    assert any(x['code'] == 'mixed_types' for x in result['concerns'])
    assert result['columns'][0]['sourceColumnIndex'] == 1
    assert path.read_bytes() == original

def test_multisheet_xlsx_and_empty_sheet(tmp_path):
    path = tmp_path / 'source.xlsx'
    wb = Workbook()
    ws = wb.active
    ws.title = 'Sales'
    ws.append(['brand', 'count'])
    ws.append(['A', 2])
    wb.create_sheet('Empty')
    wb.save(path)
    original = path.read_bytes()
    results = inspect_file(path, 'xlsx', SETTINGS)
    assert [(x['sheet_index'], x['sheet_name'], x['row_count']) for x in results] == [(0, 'Sales', 1), (1, 'Empty', 0)]
    assert results[1]['observations'][0]['code'] == 'empty_dataset'
    assert path.read_bytes() == original

def test_malformed_and_resource_limits(tmp_path):
    bad = tmp_path / 'bad.csv'
    bad.write_bytes(b'\xff\xfe')
    with pytest.raises(ProcessingError) as exc:
        inspect_file(bad, 'csv', SETTINGS)
    assert exc.value.code == 'unreadable_data'
    with pytest.raises(ProcessingError) as exc:
        inspect_file(bad, 'pdf', SETTINGS)
    assert exc.value.code == 'unsupported_type'
    huge = tmp_path / 'huge.csv'
    huge.write_text('a\n' + '1\n' * 30)
    with pytest.raises(ProcessingError) as exc:
        inspect_file(huge, 'csv', SETTINGS)
    assert exc.value.code == 'processing_limit'

def test_original_path_rejects_traversal(tmp_path):
    settings = Settings(database_url='postgresql+psycopg://unused:unused@localhost/test', file_storage_dir=tmp_path)
    with pytest.raises(ProcessingError):
        original_path('../secret.csv', 'csv', settings)

def test_reprocessing_reuses_dataset_id(monkeypatch):
    stored = []
    session = Mock()
    session.add.side_effect = stored.append
    monkeypatch.setattr('app.repositories.datasets.list_datasets', lambda *args: stored)
    summary = dict(sheet_index=0, sheet_name=None, row_count=1, column_count=1,
                   null_count=0, duplicate_row_count=0, columns=[], observations=[], concerns=[])
    first = save_summaries(session, P1, F1, [summary])[0]
    second = save_summaries(session, P1, F1, [summary])[0]
    assert first.id == second.id
    assert len(stored) == 1

def test_processing_endpoints_enforce_project_and_file_scope(monkeypatch):
    session = Mock()
    app.dependency_overrides[get_db] = lambda: session
    monkeypatch.setattr(routes, 'get_project', lambda db, pid, organization_id=None: object() if pid in {P1,P2} else None)
    monkeypatch.setattr(routes, 'get_project_file', lambda db, pid, fid: object() if pid == P1 and fid == F1 else None)
    async def request(path, method='GET'):
        async with AsyncClient(transport=ASGITransport(app=app), base_url='http://test') as client:
            return await client.request(method, path)
    try:
        assert asyncio.run(request(f'/api/v1/projects/{P2}/files/{F1}/datasets')).status_code == 404
        assert asyncio.run(request(f'/api/v1/projects/{P2}/files/{F1}/process', 'POST')).status_code == 404
        assert asyncio.run(request(f'/api/v1/projects/not-a-uuid/files/{F1}/datasets')).status_code == 422
        assert asyncio.run(request(f'/api/v1/projects/{uuid.uuid4()}/files/{F1}/datasets')).status_code == 404
    finally:
        app.dependency_overrides.pop(get_db, None)

def test_processing_error_returns_safe_message_and_failed_status(monkeypatch):
    session = Mock()
    record = Mock(file_type='csv', storage_key='missing.csv', status='uploaded')
    app.dependency_overrides[get_db] = lambda: session
    monkeypatch.setattr(routes, 'get_project', lambda *args, **kwargs: object())
    monkeypatch.setattr(routes, 'get_project_file', lambda *args: record)
    monkeypatch.setattr(routes, 'original_path', lambda *args: (_ for _ in ()).throw(
        ProcessingError('source_unavailable', 'Stored source file is unavailable')))
    async def request():
        async with AsyncClient(transport=ASGITransport(app=app), base_url='http://test') as client:
            return await client.post(f'/api/v1/projects/{P1}/files/{F1}/process')
    try:
        response = asyncio.run(request())
        assert response.status_code == 404
        assert response.json()['error']['message'] == 'Stored source file is unavailable'
        assert record.status == 'failed'
        session.rollback.assert_called_once()
        session.commit.assert_called_once()
    finally:
        app.dependency_overrides.pop(get_db, None)
