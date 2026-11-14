"""Deterministic document extraction. Document text is untrusted source data."""
from pathlib import Path
import time
import zlib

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


def extract_document(path: Path, file_type: str, settings: Settings) -> list[dict]:
    if file_type not in {"pdf", "txt", "md"}:
        raise ExtractionError("unsupported_type", "Only PDF, TXT, and MD files can be extracted")
    started = time.monotonic()
    try:
        if path.stat().st_size > settings.max_upload_size_bytes:
            raise ExtractionError("processing_limit", "Document file size limit exceeded")
        segments = (_extract_pdf(path, settings, started) if file_type == "pdf"
                    else _extract_text_file(path, settings, started))
    except ExtractionError:
        raise
    except (PdfReadError, UnicodeError, OSError, ValueError, KeyError, TypeError,
            NotImplementedError,
            IndexError, zlib.error) as exc:
        raise ExtractionError("unreadable_document", "Document text could not be read") from exc
    if not segments:
        raise ExtractionError("no_text", "No extractable text was found; OCR is not available")
    return segments
