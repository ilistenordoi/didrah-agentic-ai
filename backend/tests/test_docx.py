from io import BytesIO
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

import pytest
from fastapi import HTTPException

from app.services.document_extraction import ExtractionError, extract_document
from app.services.file_storage import validate_file_content
from tests.test_document_extraction import SETTINGS


def docx_bytes(xml: str) -> bytes:
    output = BytesIO()
    with ZipFile(output, "w", ZIP_DEFLATED) as archive:
        archive.writestr("[Content_Types].xml", "<Types/>")
        archive.writestr("word/document.xml", xml)
    return output.getvalue()


def test_docx_preserves_unicode_and_original(tmp_path: Path):
    path = tmp_path / "source.docx"
    original = docx_bytes(
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        '<w:body><w:p><w:r><w:t>سلام Didrah</w:t><w:tab/><w:t>شاهد</w:t></w:r></w:p></w:body></w:document>'
    )
    path.write_bytes(original)
    validate_file_content(path, ".docx", original[:8], original[-8:])
    segments = extract_document(path, "docx", SETTINGS)
    assert [segment["text"] for segment in segments] == ["سلام Didrah\tشاهد\n"]
    assert segments[0]["page_number"] is None
    assert path.read_bytes() == original


@pytest.mark.parametrize("xml", [
    "<broken>",
    '<!DOCTYPE document SYSTEM "file:///unexpected"><document />',
    "<workbook/>",
])
def test_docx_rejects_malformed_or_unsafe_xml(tmp_path: Path, xml: str):
    path = tmp_path / "source.docx"
    path.write_bytes(docx_bytes(xml))
    with pytest.raises(ExtractionError) as error:
        extract_document(path, "docx", SETTINGS)
    assert error.value.code == "unreadable_document"


def test_docx_upload_rejects_non_zip(tmp_path: Path):
    path = tmp_path / "source.docx"
    path.write_text("not a document")
    with pytest.raises(HTTPException) as error:
        validate_file_content(path, ".docx", b"not", b"")
    assert error.value.status_code == 400
