import subprocess
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock

import pytest

from app.core.config import Settings
from app.repositories.document_extractions import save_extraction
from app.services.document_extraction import ExtractionError
from app.services.extraction_quality import assess_quality
from app.services.pdf_ocr import check_tesseract, ocr_pdf
from tests.test_document_extraction import make_pdf, P1, F1

SETTINGS = Settings(database_url='postgresql+psycopg://unused:unused@localhost/test')


def test_missing_engine_and_languages(monkeypatch):
    monkeypatch.setattr('app.services.pdf_ocr.shutil.which', lambda _: None)
    with pytest.raises(ExtractionError) as exc:
        check_tesseract()
    assert exc.value.code == 'ocr_unavailable'
    monkeypatch.setattr('app.services.pdf_ocr.shutil.which', lambda _: '/usr/bin/tesseract')
    monkeypatch.setattr('app.services.pdf_ocr.subprocess.run', lambda *a, **k: SimpleNamespace(
        returncode=0, stdout='List of available languages:\neng\n', stderr=''))
    with pytest.raises(ExtractionError) as exc:
        check_tesseract()
    assert exc.value.code == 'ocr_languages_missing'


def test_ocr_page_references_and_preserves_original(monkeypatch, tmp_path):
    path = tmp_path / 'source.pdf'
    make_pdf(path, ['A', 'B'])
    original = path.read_bytes()
    monkeypatch.setattr('app.services.pdf_ocr.check_tesseract', lambda: '/usr/bin/tesseract')
    calls = []
    def fake_run(args, **kwargs):
        calls.append((args, kwargs))
        return SimpleNamespace(returncode=0, stdout=('صفحه ' + str(len(calls))).encode())
    monkeypatch.setattr('app.services.pdf_ocr.subprocess.run', fake_run)
    result = ocr_pdf(path, SETTINGS)
    assert [(s['page_number'], s['text']) for s in result] == [(1, 'صفحه 1'), (2, 'صفحه 2')]
    assert all(call[0][-2:] == ['--psm', '3'] for call in calls)
    assert all(call[0][4] == 'fas+eng' for call in calls)
    assert path.read_bytes() == original


def test_ocr_timeout_and_failure(monkeypatch, tmp_path):
    path = tmp_path / 'source.pdf'
    make_pdf(path, ['A'])
    monkeypatch.setattr('app.services.pdf_ocr.check_tesseract', lambda: '/usr/bin/tesseract')
    def timeout(*args, **kwargs):
        raise subprocess.TimeoutExpired('tesseract', 1)
    monkeypatch.setattr('app.services.pdf_ocr.subprocess.run', timeout)
    with pytest.raises(ExtractionError) as exc:
        ocr_pdf(path, SETTINGS)
    assert exc.value.code == 'ocr_timeout'
    monkeypatch.setattr('app.services.pdf_ocr.subprocess.run', lambda *a, **k: SimpleNamespace(returncode=1, stdout=b''))
    with pytest.raises(ExtractionError) as exc:
        ocr_pdf(path, SETTINGS)
    assert exc.value.code == 'ocr_failed'


def test_quality_flags_are_conservative():
    assert assess_quality('standard', [dict(text='سلام')]) == ('unverified', [])
    assert assess_quality('standard', [dict(text='دٮ%ﺪراه')]) == ('needs_review', ['suspect_characters'])
    assert assess_quality('standard', [dict(text='ﺑﺮﻧﺪ')]) == ('unverified', [])
    assert assess_quality('ocr', [dict(text='سلام')]) == ('needs_review', ['ocr_requires_review'])


def test_methods_have_independent_records_and_stable_ids(monkeypatch):
    records = {}
    segments = {'standard': [], 'ocr': []}
    session = Mock()
    def add(item):
        if item.__class__.__name__ == 'DocumentExtraction': records[item.method] = item
        else: segments[item.method].append(item)
    session.add.side_effect = add
    monkeypatch.setattr('app.repositories.document_extractions.get_extraction',
                        lambda db, project, file, method='standard': records.get(method))
    monkeypatch.setattr('app.repositories.document_extractions.list_segments',
                        lambda db, project, file, method='standard': segments[method])
    payload = [dict(ordinal=0, text='سلام', page_number=1, start_line=None, end_line=None)]
    standard = save_extraction(session, P1, F1, payload, 'extracted', method='standard')
    ocr = save_extraction(session, P1, F1, payload, 'extracted', method='ocr', quality_status='needs_review')
    assert standard.id != ocr.id
    old = segments['ocr'][0].id
    save_extraction(session, P1, F1, payload, 'extracted', method='ocr', quality_status='needs_review')
    assert len(segments['standard']) == len(segments['ocr']) == 1
    assert segments['ocr'][0].id == old
