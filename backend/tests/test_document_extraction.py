import asyncio
import uuid
from datetime import UTC, datetime
from unittest.mock import Mock

import pytest
from httpx import ASGITransport, AsyncClient
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

from app.api.routes import project_files as routes
from app.core.config import Settings
from app.db import get_db
from app.main import app
from app.repositories.document_extractions import save_extraction
from app.services.document_extraction import ExtractionError, extract_document, source_path

SETTINGS = Settings(database_url='postgresql+psycopg://unused:unused@localhost/test')
P1, P2, F1 = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()


def make_pdf(path, words):
    writer = PdfWriter()
    font = writer._add_object(DictionaryObject({
        NameObject('/Type'): NameObject('/Font'),
        NameObject('/Subtype'): NameObject('/Type1'),
        NameObject('/BaseFont'): NameObject('/Helvetica'),
    }))
    for word in words:
        page = writer.add_blank_page(width=100, height=100)
        page[NameObject('/Resources')] = DictionaryObject({
            NameObject('/Font'): DictionaryObject({NameObject('/F1'): font})})
        stream = DecodedStreamObject()
        stream.set_data(f'BT /F1 12 Tf 10 10 Td ({word}) Tj ET'.encode())
        page[NameObject('/Contents')] = writer._add_object(stream)
    with path.open('wb') as output:
        writer.write(output)


def test_pdf_pages_and_original_preserved(tmp_path):
    path = tmp_path / 'source.pdf'
    make_pdf(path, ['First page', 'Second page'])
    original = path.read_bytes()
    segments = extract_document(path, 'pdf', SETTINGS)
    assert [(s['page_number'], s['text'].strip()) for s in segments] == [(1, 'First page'), (2, 'Second page')]
    assert all(s['start_line'] is None for s in segments)
    assert path.read_bytes() == original


def test_unicode_text_line_references_and_original_preserved(tmp_path):
    for suffix in ('txt', 'md'):
        path = tmp_path / f'source.{suffix}'
        path.write_text('سلام دیدراه\nشاهد دوم\n', encoding='utf-8')
        original = path.read_bytes()
        segments = extract_document(path, suffix, SETTINGS)
        assert [(s['start_line'], s['end_line']) for s in segments] == [(1, 2)]
        assert ''.join(s['text'] for s in segments) == 'سلام دیدراه\nشاهد دوم\n'
        assert path.read_bytes() == original


def test_empty_image_only_encrypted_and_corrupt_pdf(tmp_path):
    image_only = tmp_path / 'image.pdf'
    writer = PdfWriter()
    writer.add_blank_page(width=100, height=100)
    with image_only.open('wb') as output:
        writer.write(output)
    with pytest.raises(ExtractionError, match='No extractable text') as exc:
        extract_document(image_only, 'pdf', SETTINGS)
    assert exc.value.code == 'no_text'
    writer.encrypt('secret')
    encrypted = tmp_path / 'encrypted.pdf'
    with encrypted.open('wb') as output:
        writer.write(output)
    with pytest.raises(ExtractionError) as exc:
        extract_document(encrypted, 'pdf', SETTINGS)
    assert exc.value.code == 'encrypted_pdf'
    corrupt = tmp_path / 'corrupt.pdf'
    corrupt.write_bytes(b'%PDF-1.7\nnot a real PDF\n%%EOF')
    with pytest.raises(ExtractionError) as exc:
        extract_document(corrupt, 'pdf', SETTINGS)
    assert exc.value.code == 'unreadable_document'


def test_limits_and_unsupported_type(tmp_path):
    path = tmp_path / 'source.txt'
    path.write_text('a' * 50, encoding='utf-8')
    limited = Settings(database_url=SETTINGS.database_url, max_document_characters=20)
    with pytest.raises(ExtractionError) as exc:
        extract_document(path, 'txt', limited)
    assert exc.value.code == 'processing_limit'
    with pytest.raises(ExtractionError) as exc:
        extract_document(path, 'csv', SETTINGS)
    assert exc.value.code == 'unsupported_type'


def test_source_path_rejects_traversal(tmp_path):
    settings = Settings(database_url=SETTINGS.database_url, file_storage_dir=tmp_path)
    with pytest.raises(ExtractionError):
        source_path('../secret.pdf', 'pdf', settings)


def test_reprocessing_reuses_segment_ids(monkeypatch):
    stored = []
    extraction = []
    session = Mock()
    def add(item):
        if item.__class__.__name__ == 'SourceSegment': stored.append(item)
        else: extraction.append(item)
    session.add.side_effect = add
    monkeypatch.setattr('app.repositories.document_extractions.get_extraction',
                        lambda *args: extraction[0] if extraction else None)
    monkeypatch.setattr('app.repositories.document_extractions.list_segments', lambda *args: stored)
    payload = [dict(ordinal=0, text='Evidence', page_number=1, start_line=None, end_line=None)]
    first = save_extraction(session, P1, F1, payload, 'extracted')
    old_id = stored[0].id
    second = save_extraction(session, P1, F1, payload, 'extracted')
    assert first.id == second.id
    assert len(stored) == 1 and stored[0].id == old_id


def test_endpoints_reject_invalid_and_cross_project_ids(monkeypatch):
    session = Mock()
    app.dependency_overrides[get_db] = lambda: session
    monkeypatch.setattr(routes, 'get_project', lambda db, pid, organization_id=None: object() if pid in {P1, P2} else None)
    monkeypatch.setattr(routes, 'get_project_file', lambda db, pid, fid: Mock(file_type='pdf') if pid == P1 and fid == F1 else None)
    async def request(path, method='GET'):
        async with AsyncClient(transport=ASGITransport(app=app), base_url='http://test') as client:
            return await client.request(method, path)
    try:
        assert asyncio.run(request(f'/api/v1/projects/{P2}/files/{F1}/extraction')).status_code == 404
        assert asyncio.run(request(f'/api/v1/projects/{P2}/files/{F1}/extract', 'POST')).status_code == 404
        assert asyncio.run(request(f'/api/v1/projects/{P2}/files/{F1}/extract?method=ocr', 'POST')).status_code == 404
        assert asyncio.run(request(f'/api/v1/projects/{P2}/files/{F1}/extraction?method=ocr')).status_code == 404
        assert asyncio.run(request(f'/api/v1/projects/nope/files/{F1}/extract', 'POST')).status_code == 422
        assert asyncio.run(request(f'/api/v1/projects/{P1}/files/{uuid.uuid4()}/extract', 'POST')).status_code == 404
    finally:
        app.dependency_overrides.pop(get_db, None)


def test_extraction_failure_is_safe_and_recorded(monkeypatch):
    session = Mock()
    app.dependency_overrides[get_db] = lambda: session
    monkeypatch.setattr(routes, 'get_project', lambda *args, **kwargs: object())
    monkeypatch.setattr(routes, 'get_project_file', lambda *args: Mock(file_type='pdf', storage_key='missing.pdf'))
    monkeypatch.setattr(routes, 'source_path', lambda *args: (_ for _ in ()).throw(
        ExtractionError('source_unavailable', 'Stored source file is unavailable')))
    save = Mock()
    monkeypatch.setattr(routes, 'save_extraction', save)
    async def request():
        async with AsyncClient(transport=ASGITransport(app=app), base_url='http://test') as client:
            return await client.post(f'/api/v1/projects/{P1}/files/{F1}/extract')
    try:
        response = asyncio.run(request())
        assert response.status_code == 404
        assert response.json()['error']['message'] == 'Stored source file is unavailable'
        save.assert_called_once_with(session, P1, F1, None, 'failed', 'source_unavailable',
                                     method='standard', quality_status='needs_review')
        session.rollback.assert_called_once()
        session.commit.assert_called_once()
    finally:
        app.dependency_overrides.pop(get_db, None)


def test_successful_extraction_endpoint_persists_scoped_result(monkeypatch):
    session = Mock()
    app.dependency_overrides[get_db] = lambda: session
    monkeypatch.setattr(routes, 'get_project', lambda *args, **kwargs: object())
    monkeypatch.setattr(routes, 'get_project_file', lambda *args: Mock(file_type='txt', storage_key='source.txt'))
    monkeypatch.setattr(routes, 'source_path', lambda *args: 'source.txt')
    payload = [dict(ordinal=0, text='سلام', page_number=None, start_line=1, end_line=1)]
    monkeypatch.setattr(routes, 'extract_document', lambda *args: payload)
    save = Mock()
    monkeypatch.setattr(routes, 'save_extraction', save)
    timestamp = datetime.now(UTC)
    monkeypatch.setattr(routes, 'extraction_result', lambda *args: dict(
        id=uuid.uuid4(), project_id=P1, file_id=F1, method='standard', status='extracted',
        quality_status='unverified', quality_warnings=[], error_code=None,
        extracted_at=timestamp, segment_count=1,
        segments=[dict(id=uuid.uuid4(), project_id=P1, file_id=F1, ordinal=0,
                       page_number=None, start_line=1, end_line=1, text='سلام',
                       status='extracted', extracted_at=timestamp)]))
    async def request():
        async with AsyncClient(transport=ASGITransport(app=app), base_url='http://test') as client:
            return await client.post(f'/api/v1/projects/{P1}/files/{F1}/extract')
    try:
        response = asyncio.run(request())
        assert response.status_code == 200
        assert response.json()['segments'][0]['startLine'] == 1
        save.assert_called_once_with(session, P1, F1, payload, 'extracted',
                                     method='standard', quality_status='unverified', quality_warnings=[])
        session.commit.assert_called_once()
    finally:
        app.dependency_overrides.pop(get_db, None)
