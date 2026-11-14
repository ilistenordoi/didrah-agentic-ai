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

## Structured data assessment

`POST /api/v1/projects/{project_id}/files/{file_id}/process` explicitly inspects an uploaded CSV or XLSX. `GET /api/v1/projects/{project_id}/files/{file_id}/datasets` returns persisted summaries. Both require the file to belong to the requested project. Revision `0003_create_datasets` adds the `datasets` table with a unique file ID and sheet index, project ID, sheet name, factual counts, per-column type/null metadata, source column indexes, structural observations, possible concerns, processing time, and outcome. Reprocessing updates the same dataset IDs. The original file bytes and project records remain unchanged.

CSV input uses UTF-8 or UTF-8 with BOM; other encodings are reported as unreadable. XLSX uses openpyxl in read-only, cached-value mode with external links disabled. Macros and formulas are never executed. Formula cells without cached values may appear as missing. Every worksheet receives its own summary, including empty sheets. Pandas is used only for deterministic duplicate-row calculation, not forecasting or strategic interpretation.

Synchronous processing is limited to 10 MiB uploaded files, 30 sheets, 50,000 data rows per sheet, 200 columns, 500,000 cells, 10,000 characters per cell, and a 15-second row-reading limit. These settings are intended for a local 8 GB machine; row, column, and cell limits are configurable in `backend/.env`. The stored summaries contain no full dataset rows. Future agent tools may discover schemas through the project-scoped metadata repository and reopen originals only through the controlled storage path helper. No automatic file selection, embeddings, or AI analysis exists.
