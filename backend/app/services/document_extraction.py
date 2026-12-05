"""Deterministic document extraction. Document text is untrusted source data."""
from pathlib import Path
import time
import zlib
from xml.parsers import expat
from zipfile import BadZipFile, ZipFile

from pypdf import PdfReader
from pypdf.errors import PdfReadError

from app.core.config import Settings
from app.services.dataset_processing import ProcessingError, original_path

SEGMENT_CHARACTERS = 4_000
MAX_SEGMENTS = 500
MAX_SECONDS = 20


class ExtractionError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


def source_path(storage_key: str, file_type: str, settings: Settings) -> Path:
    try:
        return original_path(storage_key, file_type, settings)
    except ProcessingError as exc:
        raise ExtractionError(exc.code, "Stored source file is unavailable") from exc


def _check_limits(started: float, characters: int, settings: Settings) -> None:
    if time.monotonic() - started > MAX_SECONDS:
        raise ExtractionError("processing_limit", "Document extraction time limit exceeded")
    if characters > settings.max_document_characters:
        raise ExtractionError("processing_limit", "Document text limit exceeded")


def _append_chunks(segments: list[dict], text: str, page: int | None,
                   start_line: int | None, end_line: int | None) -> None:
    if not text.strip():
        return
    for position in range(0, len(text), SEGMENT_CHARACTERS):
        if len(segments) >= MAX_SEGMENTS:
            raise ExtractionError("processing_limit", "Document segment limit exceeded")
        segments.append(dict(ordinal=len(segments), text=text[position:position + SEGMENT_CHARACTERS],
                             page_number=page, start_line=start_line, end_line=end_line))


def _extract_text_file(path: Path, settings: Settings, started: float) -> list[dict]:
    segments: list[dict] = []
    characters = 0
    buffer = ""
    first_line = 1
    with path.open("r", encoding="utf-8-sig", newline="") as source:
        for line_number, line in enumerate(source, 1):
            characters += len(line)
            _check_limits(started, characters, settings)
            if buffer and len(buffer) + len(line) > SEGMENT_CHARACTERS:
                _append_chunks(segments, buffer, None, first_line, line_number - 1)
                buffer = ""
            if not buffer:
                first_line = line_number
            if len(line) > SEGMENT_CHARACTERS:
                _append_chunks(segments, line, None, line_number, line_number)
                first_line = line_number + 1
            else:
                buffer += line
        if buffer:
            _append_chunks(segments, buffer, None, first_line, line_number)
    return segments


def _extract_pdf(path: Path, settings: Settings, started: float) -> list[dict]:
    segments: list[dict] = []
    characters = 0
    reader = PdfReader(path, strict=True)
    if reader.is_encrypted:
        raise ExtractionError("encrypted_pdf", "Encrypted PDF files are not supported")
    if len(reader.pages) > settings.max_document_pages:
        raise ExtractionError("processing_limit", "PDF page limit exceeded")
    for page_number, page in enumerate(reader.pages, 1):
        _check_limits(started, characters, settings)
        contents = page.get_contents()
        if contents is not None and len(contents.get_data()) > settings.max_pdf_page_stream_bytes:
            raise ExtractionError("processing_limit", "PDF page content limit exceeded")
        text = page.extract_text() or ""
        characters += len(text)
        _check_limits(started, characters, settings)
        _append_chunks(segments, text, page_number, None, None)
    return segments


def _extract_docx(path: Path, settings: Settings, started: float) -> list[dict]:
    max_xml_bytes = 4 * 1024 * 1024
    namespaces = (
        "http://schemas.openxmlformats.org/wordprocessingml/2006/main ",
        "http://purl.oclc.org/ooxml/wordprocessingml/main ",
    )
    documents, tabs, breaks, paragraphs, runs = ({ns + tag for ns in namespaces}
                                                for tag in ("document", "tab", "br", "p", "t"))
    text_parts: list[str] = []
    stack: list[str] = []
    characters = 0

    def append(text: str) -> None:
        nonlocal characters
        characters += len(text)
        _check_limits(started, characters, settings)
        text_parts.append(text)

    def start(name: str, _attributes: dict) -> None:
        _check_limits(started, characters, settings)
        if not stack and name not in documents:
            raise ExtractionError("unreadable_document", "Invalid DOCX main document")
        if len(stack) >= 128:
            raise ExtractionError("processing_limit", "DOCX nesting limit exceeded")
        stack.append(name)
        if name in tabs:
            append("\t")
        elif name in breaks:
            append("\n")

    def end(name: str) -> None:
        stack.pop()
        if name in paragraphs:
            append("\n")

    def text(data: str) -> None:
        if stack and stack[-1] in runs:
            append(data)

    def reject_doctype(*_args) -> None:
        raise ExtractionError("unreadable_document", "DOCX document type declarations are not supported")

    parser = expat.ParserCreate(namespace_separator=" ")
    parser.StartElementHandler = start
    parser.EndElementHandler = end
    parser.CharacterDataHandler = text
    parser.StartDoctypeDeclHandler = reject_doctype
    with ZipFile(path) as archive:
        member = archive.getinfo("word/document.xml")
        if member.file_size > max_xml_bytes:
            raise ExtractionError("processing_limit", "DOCX document content limit exceeded")
        with archive.open(member) as source:
            data = source.read(max_xml_bytes + 1)
        if len(data) > max_xml_bytes:
            raise ExtractionError("processing_limit", "DOCX document content limit exceeded")
        parser.Parse(data, True)

    segments: list[dict] = []
    _append_chunks(segments, "".join(text_parts), None, None, None)
    return segments


def extract_document(path: Path, file_type: str, settings: Settings) -> list[dict]:
    if file_type not in {"pdf", "docx", "txt", "md"}:
        raise ExtractionError("unsupported_type", "Only PDF, DOCX, TXT, and MD files can be extracted")
    started = time.monotonic()
    try:
        if path.stat().st_size > settings.max_upload_size_bytes:
            raise ExtractionError("processing_limit", "Document file size limit exceeded")
        parser = {"pdf": _extract_pdf, "docx": _extract_docx}.get(file_type, _extract_text_file)
        segments = parser(path, settings, started)
    except ExtractionError:
        raise
    except (PdfReadError, BadZipFile, expat.ExpatError, RuntimeError, UnicodeError, OSError, ValueError, KeyError, TypeError,
            NotImplementedError,
            IndexError, zlib.error) as exc:
        raise ExtractionError("unreadable_document", "Document text could not be read") from exc
    if not segments:
        raise ExtractionError("no_text", "No extractable text was found; OCR is not available")
    return segments
