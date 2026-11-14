# Architecture

## Current architecture

Didrah is a modular monolith with two independently runnable applications:

- `frontend/` is a Next.js App Router application using TypeScript, Tailwind CSS, and ESLint. When `NEXT_PUBLIC_DIDRAH_API_URL` is configured, the typed API client uses FastAPI; API failures remain visible and do not fall back to localStorage. When it is absent, the original browser repository remains available as a legacy mode. Existing `didrah.projects.v1` records are never modified or migrated automatically.
- `backend/` is a FastAPI application organized into API routes, Pydantic schemas, SQLAlchemy models, services, and repositories. PostgreSQL configuration is private to backend environment variables. Alembic migrations are explicitly run against an operator-selected database; application startup does not create or alter tables.

Project CRUD and project-scoped file upload/list endpoints are implemented. The additive `project_files` table stores metadata only; bytes are written in bounded chunks to a generated filename beneath `FILE_STORAGE_DIR` (default `backend/storage/uploads` when run from `backend/`). `MAX_UPLOAD_SIZE_BYTES` configures the per-file cap (default 10 MiB). The file upload migration is revision `0002_create_project_files`; run `alembic upgrade head` from `backend/` only after confirming the database target. Existing project rows are not rewritten.

The API accepts XLSX, CSV, PDF, TXT, and MD uploads, performs basic structure/encoding checks, and marks accepted files `uploaded`. File contents are untrusted and are never executed. Excel parsing, CSV preview, PDF extraction, analysis, deletion, and download are not implemented. Project-scoped queries check the parent project and filter by its ID, but without authentication this is not a complete security authorization boundary. Local disk is suitable only for this single-machine MVP, not multi-instance production use.

The frontend's File Library fetches metadata after opening a project and after uploads. Existing localStorage projects remain untouched; the File Library explains that uploads require backend mode for those projects.

## Local development

Start the FastAPI service from `backend/` after configuring `.env` and applying migrations to the confirmed development database. Set `FILE_STORAGE_DIR` and `MAX_UPLOAD_SIZE_BYTES` there if needed. In a second terminal, copy `frontend/.env.example` to `frontend/.env.local`, install dependencies, and run Next.js. See the root README for exact commands. Database credentials belong only in backend configuration, never in `NEXT_PUBLIC_` variables.

## Planned evolution

Legacy localStorage records need an explicit, user-controlled import flow before they enter PostgreSQL. Future work can add organization authentication and enforce organization-scoped access, file management improvements, Excel/CSV processing and preview, evidence/RAG, strategy workflows, approvals, reports, versioning, and monitoring. These are not implied by an uploaded status.
