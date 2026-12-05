import codecs
import os
import tempfile
import unicodedata
import uuid
import zipfile
import zlib
from datetime import UTC, datetime
from pathlib import Path

from fastapi import HTTPException, UploadFile, status
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.models import ProjectFile

ALLOWED_TYPES = {".xlsx": "xlsx", ".csv": "csv", ".pdf": "pdf", ".docx": "docx", ".txt": "txt", ".md": "md"}
CHUNK_SIZE = 64 * 1024


def validate_original_filename(filename: str | None) -> tuple[str, str]:
    if not filename:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Filename is required")
    normalized = unicodedata.normalize("NFC", filename).strip()
    if (
        not normalized
        or "/" in normalized
        or "\\" in normalized
        or any(
            unicodedata.category(char) in {"Cc", "Cs"}
            or unicodedata.bidirectional(char) in {"LRE", "RLE", "LRO", "RLO", "PDF", "LRI", "RLI", "FSI", "PDI"}
            for char in normalized
        )
        or normalized in {".", ".."}
        or len(normalized) > 255
    ):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unsafe filename")
    extension = Path(normalized).suffix.lower()
    if extension not in ALLOWED_TYPES:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Unsupported file type",
        )
    return normalized, extension


def validate_file_content(file_path: Path, extension: str, prefix: bytes, tail: bytes) -> None:
    if extension == ".pdf":
        if not prefix.startswith(b"%PDF-") or b"%%EOF" not in tail:
            raise HTTPException(status_code=400, detail="Invalid PDF file structure")
        return

    if extension in {".xlsx", ".docx"}:
        document = "xl/workbook.xml" if extension == ".xlsx" else "word/document.xml"
        error = f"Invalid {extension[1:].upper()} file structure"
        if not prefix.startswith(b"PK"):
            raise HTTPException(status_code=400, detail=error)
        try:
            with zipfile.ZipFile(file_path) as archive:
                names = set(archive.namelist())
                if (
                    "[Content_Types].xml" not in names
                    or document not in names
                    or archive.namelist().count(document) != 1
                    or any(name.startswith("/") or ".." in Path(name).parts for name in names)
                ):
                    raise HTTPException(status_code=400, detail=error)
        except (zipfile.BadZipFile, zipfile.LargeZipFile, OSError, RuntimeError, zlib.error) as exc:
            raise HTTPException(status_code=400, detail=error) from exc
        return

    if not prefix and file_path.stat().st_size == 0:
        raise HTTPException(status_code=400, detail="Empty files are not supported")
    if b"\x00" in prefix:
        raise HTTPException(status_code=400, detail="Text file contains binary data")
    decoder = codecs.getincrementaldecoder("utf-8-sig")()
    try:
        with file_path.open("rb") as content:
            while chunk := content.read(CHUNK_SIZE):
                if b"\x00" in chunk:
                    raise HTTPException(status_code=400, detail="Text file contains binary data")
                decoder.decode(chunk)
        decoder.decode(b"", final=True)
    except UnicodeDecodeError as exc:
        raise HTTPException(status_code=400, detail="Text file must use UTF-8 encoding") from exc


async def store_project_upload(
    session: Session,
    project_id: uuid.UUID,
    upload: UploadFile,
    settings: Settings,
) -> ProjectFile:
    original_filename, extension = validate_original_filename(upload.filename)
    storage_dir = settings.file_storage_dir.expanduser().resolve()
    temporary_path: Path | None = None
    final_path: Path | None = None
    committed = False
    size_bytes = 0
    prefix = b""
    tail = b""
    try:
        storage_dir.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(
            mode="wb", prefix=".upload-", suffix=".part", dir=storage_dir, delete=False
        ) as temporary:
            temporary_path = Path(temporary.name)
            while chunk := await upload.read(CHUNK_SIZE):
                size_bytes += len(chunk)
                if size_bytes > settings.max_upload_size_bytes:
                    raise HTTPException(
                        status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                        detail="Upload exceeds the configured file size limit",
                    )
                if len(prefix) < 16:
                    prefix += chunk[: 16 - len(prefix)]
                tail = (tail + chunk)[-2048:]
                temporary.write(chunk)

        if size_bytes == 0:
            raise HTTPException(status_code=400, detail="Empty files are not supported")
        validate_file_content(temporary_path, extension, prefix, tail)

        storage_name = f"{uuid.uuid4().hex}{extension}"
        final_path = storage_dir / storage_name
        os.replace(temporary_path, final_path)
        temporary_path = None

        record = ProjectFile(
            id=uuid.uuid4(),
            project_id=project_id,
            original_filename=original_filename,
            file_type=ALLOWED_TYPES[extension],
            size_bytes=size_bytes,
            storage_key=storage_name,
            uploaded_at=datetime.now(UTC),
            status="uploaded",
        )
        session.add(record)
        session.commit()
        committed = True
        return record
    except HTTPException:
        session.rollback()
        raise
    except SQLAlchemyError:
        session.rollback()
        raise
    except OSError as exc:
        session.rollback()
        raise HTTPException(status_code=500, detail="File storage operation failed") from exc
    finally:
        try:
            await upload.close()
        finally:
            if not committed:
                for path in (temporary_path, final_path):
                    if path is not None:
                        try:
                            path.unlink(missing_ok=True)
                        except OSError:
                            pass
