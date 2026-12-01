# Didrah Backend

A modular-monolith FastAPI API backed by PostgreSQL. The backend is independent of the existing Next.js frontend, which continues to use localStorage in legacy mode.

## Requirements

- Python 3.11 or newer
- A PostgreSQL server and a dedicated development database/user configured by you
- No database is created automatically by this application

## Local setup

From the repository root:

```sh
cd backend
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -e ".[dev]"
[ -f .env ] || cp .env.example .env
```

Edit `.env` and set `DATABASE_URL` to the PostgreSQL database you intend to use. The example uses placeholder local development values. Set `FILE_STORAGE_DIR` to a local disk directory (default: `storage/uploads`, relative to the backend working directory) and `MAX_UPLOAD_SIZE_BYTES` to the maximum per-file size (default: `10485760`, or 10 MiB). The storage directory is ignored by Git. Do not point migrations at a shared or existing database until you have confirmed the target and its safety.

After confirming a dedicated target database, apply the additive migrations and run the API:

```sh
alembic upgrade head
uvicorn app.main:app --reload
```

No migration has to be executed at application startup. The migration adds the `project_files` metadata table and preserves existing project rows.

## Implemented endpoints

- `GET /api/v1/health`: process health (does not imply database readiness)
- `POST /api/v1/projects`: create a Brand Strategy draft
- `GET /api/v1/projects`: list unassigned projects
- `GET /api/v1/projects/{id}`: retrieve a project
- `PATCH /api/v1/projects/{id}`: update project fields
- `POST /api/v1/projects/{id}/files`: upload one multipart file
- `GET /api/v1/projects/{id}/files`: list that project's file metadata

Uploads accept `.xlsx`, `.csv`, `.pdf`, `.txt`, and `.md`, enforce a configurable per-file size limit, and validate basic file structure/encoding. Files are stored using generated names; the original filename is metadata only. Bytes are written in bounded chunks to local disk, then metadata is committed. If validation or the metadata commit fails, temporary/final bytes are cleaned up. Files are initially marked `uploaded`; CSV/XLSX structure processing and PDF/TXT/MD extraction require explicit requests. No AI analysis occurs. There is no file deletion or download endpoint yet.

Project-scoped routes check the parent project and query file metadata by project ID. With no authentication, project scope is not a complete authorization boundary. Local disk is for this single-machine MVP, not shared or durable production storage. Treat all uploaded contents as untrusted data; the application does not execute them.

Backend checks run with `pytest` from `backend/`. Frontend/API startup instructions are in the root README.

## Structured data processing

Run `alembic upgrade head` only after confirming the PostgreSQL target. Revision `0003_create_datasets` adds the `datasets` metadata table without changing originals or existing project records. Use `POST /api/v1/projects/{id}/files/{file_id}/process` to inspect an uploaded CSV/XLSX on request, and `GET /api/v1/projects/{id}/files/{file_id}/datasets` to retrieve summaries. Processing is idempotent by file ID and worksheet index.

CSV accepts UTF-8 (with optional BOM). XLSX worksheets are read independently using cached values, with external links disabled. No macros or formulas run. The original file remains in `FILE_STORAGE_DIR`; summaries store row/column counts, inferred types, nulls, duplicate rows, structural observations, and possible concerns with source column/row references. Default bounds are 30 sheets, 50,000 data rows per sheet, 200 columns, 500,000 cells, 10,000 characters per cell, and 15 seconds for row reading. The three dataset size limits are configurable through `MAX_DATASET_ROWS`, `MAX_DATASET_COLUMNS`, and `MAX_DATASET_CELLS`. No row preview, AI analysis, or embeddings are implemented.

## Document extraction

After checking `DATABASE_URL`, run `alembic upgrade head` to apply additive revision `0004_create_document_extractions`. It creates `document_extractions` and `source_segments` while preserving original files and existing records. `POST /api/v1/projects/{id}/files/{file_id}/extract` extracts a PDF, TXT, or MD file; `GET /api/v1/projects/{id}/files/{file_id}/extraction` returns status, segment count, text, and page/line references. Both routes check the parent project and file scope. Reprocessing reuses record IDs.

Extraction reads UTF-8 text or text-based PDF only. There is no automatic OCR, password decryption, semantic search, or AI analysis. Explicit PDF OCR is available as a separate unverified candidate. Defaults: 100 PDF pages, 500,000 characters, 8 MiB decoded PDF page content, 500 segments, 4,000 characters per segment, and a cooperative 20-second limit. Set `MAX_DOCUMENT_PAGES`, `MAX_DOCUMENT_CHARACTERS`, and `MAX_PDF_PAGE_STREAM_BYTES` in `.env` as needed. pypdf may allocate memory before a decoded-stream or time limit can be checked; full parser isolation is future work. Original bytes remain in `FILE_STORAGE_DIR`.

## Optional explicit PDF OCR

Install the declared PyMuPDF dependency in `backend/.venv` and install local Tesseract with `fas` and `eng` trained data. Check with `tesseract --list-langs`. Use `POST /api/v1/projects/{id}/files/{file_id}/extract?method=ocr` for PDF only and `GET /api/v1/projects/{id}/files/{file_id}/extraction?method=ocr` to retrieve its separate result. The default method is `standard` (pypdf). Revision `0005_hybrid_pdf_extraction` adds method-specific uniqueness and quality fields after the original 0004 schema; apply it only after confirming the database target. Existing project rows, file bytes, and CSV/XLSX processing are unchanged.

OCR renders each page at 300 DPI in memory and passes it to Tesseract `fas+eng` with PSM 3. Limits: 10 pages, 12 million pixels/page, 20 seconds per OCR call, 90 seconds cooperative total, and the existing upload/character limits. No OCR output is verified or eligible for trusted evidence retrieval. Corruption warnings are conservative and never rewrite text. OCR can miss or invent words and flatten tables; inspect each page visually before relying on it.

## Project-scoped evidence discovery

`GET /api/v1/projects/{project_id}/evidence/search?q=...&limit=10` returns document passages and structured dataset candidates from only that project. Matching is deterministic token overlap with lowercase and Yeh/Kaf variant folding; it is not semantic search and cannot infer synonyms, intent, calculations, or links between datasets. Results include matched terms, source IDs, file names, page/line or worksheet references, inferred columns, and quality metadata. Standard and OCR passages remain separate. Every result has `retrievalEligible=false`: no extraction is treated as verified evidence. Future agents can use the dataset metadata and controlled project-scoped file storage service to reopen originals; human verification, decision-specific sufficiency analysis, and trusted evidence retrieval are not implemented. Project ID filtering does not replace authentication.

`POST /api/v1/projects/{project_id}/strategy/consult` provides Brand Strategy consultation. Provider selection is backend-only through `LLM_PROVIDER` (`openrouter` by default or `apinex`). For OpenRouter, configure `LLM_API_KEY`, `LLM_MODEL`, and optionally `LLM_BASE_URL` (retains the existing default `https://api.openai.com/v1`). For APInex, set `LLM_PROVIDER=apinex`, `APINEX_API_KEY`, and optionally `APINEX_MODEL` (default `free/deepseek-v4.1-flash`; `free/gemini-3.8-flash` is another tested choice). APInex uses the fixed base URL `https://api.apinex.bond/v1`. `LLM_TIMEOUT_SECONDS` applies to either provider. `LLM_MAX_OUTPUT_TOKENS` defaults to 4096 and is bounded to 512–8192. Provider keys are isolated: the selected provider's own key is required, and there is no automatic fallback. Unknown provider values fail settings validation at startup. See `.env.example` for the variable names; never put a provider key in frontend configuration. To roll back, set `LLM_PROVIDER=openrouter` and restore the existing OpenRouter key/model/base URL values; the APInex key may remain locally configured but is ignored.

Both provider routes currently use Chat Completions JSON-object mode. The consultation prompt includes the Pydantic-generated output schema plus an explicit list of every required key; the backend still performs complete schema, language, source-ID, and calculation-ID validation. Strict JSON Schema enforcement is not enabled because it has not been verified for the configured APInex model route.

The endpoint validates response shape and retrieved citation IDs, then attaches exact authoritative source excerpts. OCR is excluded; standard text remains unverified, and structured candidates expose metadata only. The prompt follows the dominant Persian or English script of the question and directs the model to treat user-supplied statements and document claims as unverified, present causality as a hypothesis unless established, and distinguish percentage-point from relative percentage changes. A simple script-ratio check rejects clearly wrong-language output; it does not automatically retry, to avoid unexpected provider calls or charges, and cannot guarantee translation quality. The Persian frontend renders the real response in page memory; refreshing clears it. Consultation history is not persisted. Provider errors and invalid output are returned as structured API errors; no mock answer is substituted. APInex's free model IDs and availability are provider-controlled and may change; project data is sent to the selected external provider, so review its current data-handling terms before use.

## Manager decisions

Brand Strategy manager decisions are created with `POST /api/v1/projects/{project_id}/decisions` and listed with `GET /api/v1/projects/{project_id}/decisions`. A record must contain either `selectedAlternative` or `managerDecision`; rationale and `consultationQuestion` are optional. The route takes project scope from the URL, verifies the project exists and uses the Brand Strategy path, and persists through SQLAlchemy. The LLM is not called and cannot select or create a decision. Because consultation results are not persisted yet, selected alternative text is manager-submitted and is not validated against an earlier generated response. No evidence references are invented or stored.

Revision `0006_manager_decisions` creates the additive `manager_decisions` table and project/creation-time index. It has not been applied automatically. Before applying, set `DATABASE_URL` in `backend/.env` to the confirmed `didrah_dev` target, inspect the current Alembic revision with `alembic current`, and confirm it is `0005_hybrid_pdf_extraction`. Then run `alembic upgrade 0006_manager_decisions` from `backend/`. This migration does not alter existing project, upload, dataset, or extraction rows. Project-scoped access is not a complete authorization boundary without authentication.


## Shared decision foundation

Local-only strategic-domain discovery and persistent analysis-run endpoints are implemented as an additive API. Migration `0007_analysis_runs` remains unapplied and live database persistence is unverified. The existing frontend still uses the original consultation endpoint. See [the foundation contract](../docs/shared-decision-foundation.md) for request examples, statuses, security limits, and operator steps.

## Phase 1B access and persistence update

All routes now pass the shared access middleware (except health and OPTIONS). Local development requires loopback and an approved Origin; use `uvicorn app.main:app --host 127.0.0.1 --no-proxy-headers`. Production (`APP_ENVIRONMENT=production`) always requires bearer authentication backed by `ACCESS_TOKEN_HASHES`, a backend-only mapping of token SHA-256 hashes to UUID owner scopes. Unassigned legacy projects are never silently assigned to token users. Token provisioning and ownership assignment are operator responsibilities; no login UI exists yet.

Migration `0008_shared_foundation` adds tools, source hashes, alternatives, analysis-linked decisions, artifact versions, dependencies and approval events. 0007/0008 were verified against disposable PostgreSQL only; `didrah_dev` was not modified. See [the complete Phase 1B contract](../docs/shared-decision-foundation.md) for precise API, migration, authentication, budget and recovery semantics. Earlier local-only and pending-test notes describe the preceding increment and are superseded by that document.

For Phase 2 inspection, migration 0009, and persistent browser setup, see [Data readiness](../docs/data-readiness.md).
