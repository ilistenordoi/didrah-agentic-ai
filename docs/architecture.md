# Architecture

## Current architecture

Didrah is a modular monolith with two independently runnable applications:

- `frontend/` is a Next.js App Router application using TypeScript, Tailwind CSS, and ESLint. When `NEXT_PUBLIC_DIDRAH_API_URL` is configured, the typed API client uses FastAPI; API failures remain visible and do not fall back to localStorage. When it is absent, the original browser repository remains available as a legacy mode. Existing `didrah.projects.v1` records are never modified or migrated automatically.
- `backend/` is a FastAPI application organized into API routes, Pydantic schemas, SQLAlchemy models, services, and repositories. PostgreSQL configuration is private to backend environment variables. Alembic migrations are explicitly run against an operator-selected database; application startup does not create or alter tables.

Project CRUD and project-scoped file upload/list endpoints are implemented. The additive `project_files` table stores metadata only; bytes are written in bounded chunks to a generated filename beneath `FILE_STORAGE_DIR` (default `backend/storage/uploads` when run from `backend/`). `MAX_UPLOAD_SIZE_BYTES` configures the per-file cap (default 10 MiB). The file upload migration is revision `0002_create_project_files`; run `alembic upgrade head` from `backend/` only after confirming the database target. Existing project rows are not rewritten.

The API accepts XLSX, CSV, PDF, TXT, and MD uploads, performs basic structure/encoding checks, and marks accepted files `uploaded`. File contents are untrusted and are never executed. CSV/XLSX structural assessment and PDF/TXT/MD text extraction are implemented on explicit request. Full spreadsheet preview, automatic OCR, analysis, deletion, and download are not implemented. PDF OCR is available only by explicit user action. Project-scoped queries check the parent project and filter by its ID, but without authentication this is not a complete security authorization boundary. Local disk is suitable only for this single-machine MVP, not multi-instance production use.

The frontend's File Library fetches metadata after opening a project and after uploads. Existing localStorage projects remain untouched; the File Library explains that uploads require backend mode for those projects.

## Local development

Start the FastAPI service from `backend/` after configuring `.env` and applying migrations to the confirmed development database. Set `FILE_STORAGE_DIR` and `MAX_UPLOAD_SIZE_BYTES` there if needed. In a second terminal, copy `frontend/.env.example` to `frontend/.env.local`, install dependencies, and run Next.js. See the root README for exact commands. Database credentials belong only in backend configuration, never in `NEXT_PUBLIC_` variables.

## Planned evolution

Legacy localStorage records need an explicit, user-controlled import flow before they enter PostgreSQL. Future work can add organization authentication and enforce organization-scoped access, file management improvements, spreadsheet row preview, evidence retrieval/RAG, strategy workflows, approvals, reports, versioning, and monitoring. These are not implied by an uploaded status.

## Structured data assessment

`POST /api/v1/projects/{project_id}/files/{file_id}/process` explicitly inspects an uploaded CSV or XLSX. `GET /api/v1/projects/{project_id}/files/{file_id}/datasets` returns persisted summaries. Both require the file to belong to the requested project. Revision `0003_create_datasets` adds the `datasets` table with a unique file ID and sheet index, project ID, sheet name, factual counts, per-column type/null metadata, source column indexes, structural observations, possible concerns, processing time, and outcome. Reprocessing updates the same dataset IDs. The original file bytes and project records remain unchanged.

CSV input uses UTF-8 or UTF-8 with BOM; other encodings are reported as unreadable. XLSX uses openpyxl in read-only, cached-value mode with external links disabled. Macros and formulas are never executed. Formula cells without cached values may appear as missing. Every worksheet receives its own summary, including empty sheets. Pandas is used only for deterministic duplicate-row calculation, not forecasting or strategic interpretation.

Synchronous processing is limited to 10 MiB uploaded files, 30 sheets, 50,000 data rows per sheet, 200 columns, 500,000 cells, 10,000 characters per cell, and a 15-second row-reading limit. These settings are intended for a local 8 GB machine; row, column, and cell limits are configurable in `backend/.env`. The stored summaries contain no full dataset rows. Future agent tools may discover schemas through the project-scoped metadata repository and reopen originals only through the controlled storage path helper. No automatic file selection, embeddings, or AI analysis exists.

## Document extraction and source provenance

`POST /api/v1/projects/{project_id}/files/{file_id}/extract` extracts text only for PDF, TXT, and MD; `GET /api/v1/projects/{project_id}/files/{file_id}/extraction` returns the status and project-scoped segments. Revision `0004_create_document_extractions` adds `document_extractions` (one result per uploaded file and method) and `source_segments` (stable file/method/ordinal IDs). Each segment retains the project/file IDs, source page or text line range, literal extracted text, status, and timestamp. Reprocessing updates the same segment IDs and removes stale segment metadata; it never changes original bytes. A failed or empty extraction is recorded with a safe error code. Prior segments can remain after a later failed retry; the extraction status identifies that failure.

TXT and MD use UTF-8, optionally with a BOM, and preserve line boundaries. PDF extraction uses pypdf page by page; page numbers are 1-based. Segmentation is deterministic at up to 4,000 characters per segment without rewriting text. PDF text order reflects the PDF's encoded content and may differ from visual reading order. Image-only/scanned pages yield no text in the standard method; the explicit OCR method may recover text. Encrypted PDFs are rejected. Limits are 10 MiB uploaded file size by default, 100 PDF pages, 500,000 extracted characters, 8 MiB decoded page content stream, 500 segments, and a 20-second cooperative processing limit. The decoded-stream check and time check are not hard memory or wall-clock isolation for hostile PDFs; such isolation will require a worker process in a later stage.

Document text is untrusted source data and is never executed or treated as application instructions. Future retrieval tools should query only project-scoped segments and use the recorded file/page/line provenance; authentication and authorization are required before this is a security boundary. No embeddings, vector index, or semantic retrieval is implemented.

## Hybrid PDF extraction candidates

The existing `extract` and `extraction` routes accept `method=standard` (default) or `method=ocr` for PDF only. The pending, unapplied revision `0004_create_document_extractions` stores method and quality fields with separate file/method uniqueness; it does not alter project files or original bytes. Standard pypdf and OCR results never overwrite each other. TXT/MD continue to use standard extraction. Both methods are `unverified` by default; OCR always has `needs_review`, and obvious replacement, dotless-beh, or private-use characters trigger a conservative `suspect_characters` warning. Presentation forms alone are not treated as corruption. These flags do not certify any text. Prior segments may remain after a failed retry, with the current extraction status identifying failure.

OCR uses the locally installed `tesseract` executable and both `fas` and `eng` language data. PyMuPDF renders one page at 300 DPI; image bytes pass to Tesseract by standard input without writing a temporary document. Bounds: 10 pages per request, 12 million pixels/page, 20 seconds/Tesseract page, 90 seconds total cooperative limit, existing upload and extracted-character limits. Complex tables, diagrams, mixed-language text, and OCR guesses remain unreliable. No OCR output is eligible for future trusted-evidence retrieval by default. A later human review workflow must explicitly approve passages before retrieval can treat them as verified; none exists now. Project scoping does not replace authentication.

## Project evidence discovery

`GET /api/v1/projects/{project_id}/evidence/search?q=...&limit=10` searches document segments and CSV/XLSX dataset metadata within one project. Matching uses case-insensitive token overlap, folds Persian/Arabic Yeh and Kaf variants, and sorts by matched-token count then stable source identifiers. Matched terms are returned to explain inclusion. This is lexical discovery only: no synonyms, semantic intent, calculations, or cross-dataset relationships are inferred. Document methods remain independent. Every candidate has `retrievalEligible: false`; extraction quality and warnings are preserved, and no result is trusted by default. Future Agent tools can use scoped dataset metadata and the existing controlled original-file path service to inspect source data, then compute actual values. Decision-specific data sufficiency and evidence classification remain future Agent responsibilities. Project scoping is not authentication.

## Strategy consultation (initial backend slice)

`POST /api/v1/projects/{project_id}/strategy/consult` accepts a question for Brand Strategy projects, retrieves candidates through lexical Evidence Discovery, and calls a configured OpenAI-compatible chat-completions endpoint. Configure `LLM_API_KEY`, `LLM_BASE_URL` (default `https://api.openai.com/v1`), `LLM_MODEL`, and optionally `LLM_TIMEOUT_SECONDS` in backend-only `.env`. No provider SDK or frontend credential is used. The response schema separates assessment, quoted/cited observations, inferences, alternatives, assumptions, missing information, and limitations. Source IDs must come from this project's retrieved candidates, and evidence quotes must be exact substrings of their source.

OCR passages are excluded from model context. Standard document passages remain unverified; dataset candidates contain schema metadata only, not rows or calculations. The model is instructed to treat source content as untrusted data and cannot execute tools or code. Provider output is validated and invalid output fails visibly. Consultations and manager decisions are not persisted in this slice; there is no frontend consultation UI, human verification workflow, or authentication boundary yet.
