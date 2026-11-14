"""Explicit, bounded OCR candidate. OCR text is unverified source data."""
import shutil
import subprocess
import time
from pathlib import Path

import pymupdf

from app.core.config import Settings
from app.services.document_extraction import ExtractionError, _append_chunks

OCR_DPI = 300
OCR_MAX_PAGES = 10
OCR_MAX_PIXELS = 12_000_000
OCR_MAX_SECONDS = 90
OCR_PAGE_TIMEOUT = 20


def check_tesseract() -> str:
    executable = shutil.which("tesseract")
    if not executable:
        raise ExtractionError("ocr_unavailable", "Tesseract OCR is not installed")
    try:
        result = subprocess.run([executable, "--list-langs"], capture_output=True,
                                text=True, timeout=5, check=False)
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise ExtractionError("ocr_unavailable", "Tesseract OCR is unavailable") from exc
    languages = set(result.stdout.splitlines()) | set(result.stderr.splitlines())
    if result.returncode != 0 or not {"fas", "eng"} <= languages:
        raise ExtractionError("ocr_languages_missing", "Tesseract fas and eng language data are required")
    return executable


def ocr_pdf(path: Path, settings: Settings) -> list[dict]:
    executable = check_tesseract()
    started = time.monotonic()
    segments: list[dict] = []
    characters = 0
    try:
        if path.stat().st_size > settings.max_upload_size_bytes:
            raise ExtractionError("processing_limit", "PDF file size limit exceeded")
        with pymupdf.open(path) as document:
            if document.is_encrypted:
                raise ExtractionError("encrypted_pdf", "Encrypted PDF files are not supported")
            if document.page_count > min(settings.max_document_pages, OCR_MAX_PAGES):
                raise ExtractionError("processing_limit", "OCR page limit exceeded")
            for index in range(document.page_count):
                remaining = OCR_MAX_SECONDS - (time.monotonic() - started)
                if remaining <= 0:
                    raise ExtractionError("ocr_timeout", "OCR time limit exceeded")
                page = document[index]
                width = round(page.rect.width * OCR_DPI / 72)
                height = round(page.rect.height * OCR_DPI / 72)
                if width * height > OCR_MAX_PIXELS:
                    raise ExtractionError("processing_limit", "Rendered PDF page is too large")
                pixmap = page.get_pixmap(matrix=pymupdf.Matrix(OCR_DPI / 72, OCR_DPI / 72),
                                         alpha=False, colorspace=pymupdf.csRGB)
                image = pixmap.tobytes("png")
                if len(image) > settings.max_upload_size_bytes:
                    raise ExtractionError("processing_limit", "Rendered PDF page is too large")
                try:
                    run = subprocess.run([executable, "stdin", "stdout", "-l", "fas+eng", "--psm", "3"],
                                         input=image, capture_output=True,
                                         timeout=min(OCR_PAGE_TIMEOUT, remaining), check=False)
                except subprocess.TimeoutExpired as exc:
                    raise ExtractionError("ocr_timeout", "OCR page timed out") from exc
                if run.returncode != 0:
                    raise ExtractionError("ocr_failed", "OCR could not read this PDF page")
                text = run.stdout.decode("utf-8", errors="strict")
                characters += len(text)
                if characters > settings.max_document_characters:
                    raise ExtractionError("processing_limit", "OCR text limit exceeded")
                _append_chunks(segments, text, index + 1, None, None)
    except ExtractionError:
        raise
    except (OSError, ValueError, RuntimeError, UnicodeError, pymupdf.FileDataError) as exc:
        raise ExtractionError("ocr_failed", "OCR could not read the PDF") from exc
    if not segments:
        raise ExtractionError("no_text", "OCR found no text")
    return segments
