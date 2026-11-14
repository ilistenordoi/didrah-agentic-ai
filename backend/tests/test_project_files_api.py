import asyncio
import io
import uuid
import zipfile
from datetime import UTC, datetime

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy.exc import SQLAlchemyError

from app.api.routes import project_files as file_routes
from app.core.config import Settings
from app.db import get_db
from app.main import app
from app.models import ProjectFile

PROJECT_A = uuid.UUID("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa")
PROJECT_B = uuid.UUID("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb")


class FakeResult:
    def __init__(self, rows):
        self.rows = rows

    def all(self):
        return self.rows


class FakeSession:
    def __init__(self, *, fail_commit: bool = False):
        self.records: list[ProjectFile] = []
        self.pending: list[ProjectFile] = []
        self.fail_commit = fail_commit
        self.rollback_count = 0

    def add(self, record: ProjectFile) -> None:
        self.pending.append(record)

    def commit(self) -> None:
        if self.fail_commit:
            raise SQLAlchemyError("simulated commit failure")
        self.records.extend(self.pending)
        self.pending.clear()

    def rollback(self) -> None:
        self.pending.clear()
        self.rollback_count += 1

    def scalars(self, statement):
        project_id = statement.whereclause.right.value
        return FakeResult([record for record in self.records if record.project_id == project_id])


def run_request(method: str, url: str, **kwargs):
    async def send():
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            return await client.request(method, url, **kwargs)

    return asyncio.run(send())


def xlsx_bytes() -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("[Content_Types].xml", "<Types/>")
        archive.writestr("xl/workbook.xml", "<workbook/>")
    return buffer.getvalue()


@pytest.fixture

def upload_api(monkeypatch, tmp_path):
    session = FakeSession()
    known_projects = {PROJECT_A: object(), PROJECT_B: object()}
    settings = Settings(
        database_url="postgresql+psycopg://not-used:unused@127.0.0.1/didrah_test",
        file_storage_dir=tmp_path,
        max_upload_size_bytes=10 * 1024 * 1024,
    )

    def override_db():
        yield session

    monkeypatch.setattr(
        file_routes,
        "get_project",
        lambda db, project_id, organization_id=None: known_projects.get(project_id),
    )
    monkeypatch.setattr(file_routes, "get_settings", lambda: settings)
    app.dependency_overrides[get_db] = override_db
    yield session, settings, known_projects
    app.dependency_overrides.pop(get_db, None)


@pytest.mark.parametrize(
    ("filename", "content"),
    [
        ("report.csv", b"name,value\nbrand,42\n"),
        ("notes.txt", "plain text".encode()),
        ("readme.md", "# Strategy".encode()),
        ("brief.pdf", b"%PDF-1.4\nexample\n%%EOF"),
        ("workbook.xlsx", xlsx_bytes()),
    ],
)
def test_valid_supported_files_are_saved_with_uploaded_metadata(upload_api, filename, content):
    session, settings, _ = upload_api
    response = run_request(
        "POST",
        f"/api/v1/projects/{PROJECT_A}/files",
        files={"upload": (filename, content, "application/octet-stream")},
    )

    assert response.status_code == 201
    body = response.json()
    assert body["projectId"] == str(PROJECT_A)
    assert body["originalFilename"] == filename
    assert body["fileType"] == filename.rsplit(".", 1)[1]
    assert body["sizeBytes"] == len(content)
    assert body["status"] == "uploaded"
    assert len(session.records) == 1
    storage_file = settings.file_storage_dir / session.records[0].storage_key
    assert storage_file.read_bytes() == content


def test_invalid_extensions_and_traversal_names_are_rejected(upload_api):
    session, settings, _ = upload_api
    unsupported = run_request(
        "POST", f"/api/v1/projects/{PROJECT_A}/files",
        files={"upload": ("payload.exe", b"data", "text/plain")},
    )
    traversal = run_request(
        "POST", f"/api/v1/projects/{PROJECT_A}/files",
        files={"upload": ("../notes.csv", b"a,b\n1,2", "text/csv")},
    )

    assert unsupported.status_code == 415
    assert traversal.status_code == 400
    assert session.records == []
    assert list(settings.file_storage_dir.iterdir()) == []


@pytest.mark.parametrize(
    ("filename", "content"),
    [
        ("broken.pdf", b"%PDF-1.4 but no end marker"),
        ("broken.xlsx", b"PK not a zip archive"),
        ("broken.csv", b"\xff\xfe\x00"),
        ("empty.txt", b""),
    ],
)
def test_malformed_files_are_rejected_and_temporary_bytes_removed(
    upload_api, filename, content
):
    session, settings, _ = upload_api
    response = run_request(
        "POST", f"/api/v1/projects/{PROJECT_A}/files",
        files={"upload": (filename, content, "application/octet-stream")},
    )

    assert response.status_code == 400
    assert session.records == []
    assert list(settings.file_storage_dir.iterdir()) == []


def test_configured_file_size_limit_is_enforced(upload_api):
    session, settings, _ = upload_api
    settings.max_upload_size_bytes = 8
    response = run_request(
        "POST", f"/api/v1/projects/{PROJECT_A}/files",
        files={"upload": ("large.csv", b"a,b\n123456", "text/csv")},
    )

    assert response.status_code == 413
    assert session.records == []
    assert list(settings.file_storage_dir.iterdir()) == []


def test_nonexistent_project_is_rejected_before_storage(upload_api):
    session, settings, _ = upload_api
    response = run_request(
        "POST", f"/api/v1/projects/{uuid.uuid4()}/files",
        files={"upload": ("notes.txt", b"hello", "text/plain")},
    )

    assert response.status_code == 404
    assert session.records == []
    assert list(settings.file_storage_dir.iterdir()) == []


def test_file_listing_is_scoped_to_the_requested_project(upload_api):
    session, _, _ = upload_api
    session.records.extend([
        ProjectFile(
            id=uuid.uuid4(), project_id=PROJECT_A, original_filename="a.txt", file_type="txt",
            size_bytes=1, storage_key="a.txt", uploaded_at=datetime.now(UTC), status="uploaded",
        ),
        ProjectFile(
            id=uuid.uuid4(), project_id=PROJECT_B, original_filename="b.txt", file_type="txt",
            size_bytes=1, storage_key="b.txt", uploaded_at=datetime.now(UTC), status="uploaded",
        ),
    ])

    response = run_request("GET", f"/api/v1/projects/{PROJECT_A}/files")

    assert response.status_code == 200
    assert [entry["originalFilename"] for entry in response.json()] == ["a.txt"]


def test_metadata_is_listed_after_a_new_request(upload_api):
    session, _, _ = upload_api
    uploaded = run_request(
        "POST", f"/api/v1/projects/{PROJECT_A}/files",
        files={"upload": ("strategy.md", b"# Plan", "text/markdown")},
    )
    refreshed = run_request("GET", f"/api/v1/projects/{PROJECT_A}/files")

    assert uploaded.status_code == 201
    assert refreshed.status_code == 200
    assert refreshed.json()[0]["id"] == uploaded.json()["id"]
    assert len(session.records) == 1


def test_database_commit_failure_removes_stored_file(upload_api):
    session, settings, _ = upload_api
    session.fail_commit = True
    response = run_request(
        "POST", f"/api/v1/projects/{PROJECT_A}/files",
        files={"upload": ("strategy.txt", b"hello", "text/plain")},
    )

    assert response.status_code == 503
    assert session.records == []
    assert session.rollback_count == 1
    assert list(settings.file_storage_dir.iterdir()) == []
