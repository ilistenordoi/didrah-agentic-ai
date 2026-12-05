# Didrah (دیدراه)

Didrah is a strategic decision-support workspace with a Persian RTL Brand Strategy project flow. The frontend can use either the FastAPI backend or the original browser-local repository. PostgreSQL is the source of truth when API mode is configured; API failures are shown to the user and never trigger a localStorage fallback.

## اجرا با Docker / Run with Docker

1. Copy the template with `cp .env.docker.example .env.docker`.
2. Run `python3 scripts/make_token.py`, set the token hashes and a local PostgreSQL password in `.env.docker`, and get the APInex key privately from EDU.
3. Run `docker compose --env-file .env.docker up -d --build`, then `docker compose --env-file .env.docker run --rm backend alembic upgrade head`.

See the [Docker setup guide](docs/docker.md) for token sign-in and verification.

## Requirements

- Node.js 20.9 or newer and npm
- Python 3.11 or newer
- A PostgreSQL development server and a dedicated database you have provisioned and selected

No application startup command creates a database or changes the schema automatically. Confirm the database target before applying Alembic migrations.

## Start the backend

From the repository root, configure the backend and start it in one terminal:

```sh
cd backend
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -e ".[dev]"
[ -f .env ] || cp .env.example .env
```

Set `DATABASE_URL` in `backend/.env` to your confirmed PostgreSQL target (the development database is `didrah_dev`). The example also sets `FILE_STORAGE_DIR=storage/uploads` and `MAX_UPLOAD_SIZE_BYTES=10485760` (10 MiB per file). You may change either setting; keep storage on a local disk and outside source-controlled paths. Then, only after that target is provisioned and reviewed, apply the additive migrations and start the API:

```sh
alembic upgrade head
uvicorn app.main:app --reload
```

The API listens at <http://127.0.0.1:8000>; docs are at `/docs`. Project files are uploaded with `POST /api/v1/projects/{id}/files` and listed with `GET /api/v1/projects/{id}/files`. Accepted types are XLSX, CSV, PDF, DOCX, TXT, and MD. DOCX requires migration `0011_project_file_docx` on the confirmed PostgreSQL target. Metadata is stored in PostgreSQL; bytes use generated names under `FILE_STORAGE_DIR`. Manager decisions use `POST` and `GET /api/v1/projects/{id}/decisions`; additive revision `0006_manager_decisions` must be applied to the confirmed database before those endpoints can persist records. Backend tests run with `pytest` from `backend/`.

## Start the frontend

In a second terminal:

```sh
cd frontend
[ -f .env ] || [ -f .env.local ] || cp .env.example .env.local
npm install
npm run dev
```

The safe example config sets `NEXT_PUBLIC_DIDRAH_API_URL=http://localhost:8000/api/v1`. This variable contains only the API URL; never put database credentials in a `NEXT_PUBLIC_` variable. The v2 project index at `/` and `/projects` requires the API URL. Legacy localStorage is accessible via `/legacy/dashboard` and `/legacy/projects`. Existing `didrah.projects.v1` records are preserved and are not imported or modified automatically.

Open <http://localhost:3000>. Run frontend checks from `frontend/`:

```sh
npm run lint
npx tsc --noEmit
npm run test:api
npm run build
```

## Current limitations

Live API and file upload verification requires the configured PostgreSQL service to be reachable. Project scoping is not a complete authorization boundary without authentication. The v2 workspace prepares newly uploaded files with CSV/XLSX structure checks or PDF/DOCX/TXT/MD text extraction. PDF OCR remains a separate explicit action. DOCX extracts bounded main-document text without page positions, images, headers, footers, or links. No spreadsheet row preview, automatic OCR, file deletion, or download is implemented. Local disk storage is for the single-machine MVP. Backend queries currently cover only unassigned projects; without authentication this is not a complete authorization boundary. Legacy browser records need a future explicit import process. The v2 Brand Strategy workspace persists analysis runs and manager decisions. After a decision, open «خروجی‌ها» to draft a strategic report, edit a version, approve it with a reviewer note, print it as an A4 PDF in the browser, and derive communications and design briefs. Live consultation on the legacy screen is transient. Apply revision `0006_manager_decisions` to the confirmed database before using persistent decision capture.

See [docs/product.md](docs/product.md), [docs/architecture.md](docs/architecture.md), and [docs/roadmap.md](docs/roadmap.md).

## Structured data assessment

After applying additive migration `0003_create_datasets` to the confirmed PostgreSQL target, open a project File Library and choose **بررسی ساختار داده** for an uploaded CSV or XLSX file. The API processes only on that request and stores one dataset summary per CSV or worksheet. To inspect it later, choose **نمایش خلاصه**. Original files remain unchanged.

From `backend/`, after confirming `DATABASE_URL` targets the intended database:

```sh
alembic upgrade head
```

This creates `datasets` and preserves existing tables and file bytes. CSV supports UTF-8 and UTF-8 with BOM. The limits are 30 sheets, 50,000 rows per sheet, 200 columns, 500,000 cells, 10,000 characters per cell, and 15 seconds for row reading; `MAX_DATASET_ROWS`, `MAX_DATASET_COLUMNS`, and `MAX_DATASET_CELLS` can be set in `backend/.env`. Summaries contain counts, column types, header/row observations, and possible type concerns. They contain no strategic conclusions or full row preview. Formulas are read only from cached values and are never executed; unavailable cached values may be counted as missing.

## Document text extraction

After confirming the PostgreSQL target, apply the additive migration from `backend/` with `alembic upgrade head`. Revision `0004_create_document_extractions` creates `document_extractions` and `source_segments`; it does not change existing project/file rows or original bytes. Start backend with `uvicorn app.main:app --reload` and frontend with `npm run dev` from their respective directories. In a backend-connected project File Library, upload a PDF, TXT, or MD file and choose **استخراج متن**. The status, segment count, and page/line references remain available after refresh. Repeating extraction updates the same records.

The backend accepts UTF-8 text (optional BOM), extracts text-based PDF pages without OCR, and keeps exact source references where possible. Encrypted, damaged, empty, and image-only PDFs receive explicit failure/empty states. Configurable limits in `backend/.env` include `MAX_DOCUMENT_PAGES`, `MAX_DOCUMENT_CHARACTERS`, and `MAX_PDF_PAGE_STREAM_BYTES`; the default uploaded-file limit is 10 MiB. Extraction is synchronous, and its 20-second cooperative limit is not a hard kill switch for a PDF parser call. Source text is untrusted data. No document is summarized or analyzed by AI.

## Compare PDF text and OCR

Install Tesseract locally with both `fas` and `eng` language data before using OCR; verify with `tesseract --list-langs`. The backend also needs the declared PyMuPDF Python package (`pip install -e '.[dev]'` in its virtual environment). After confirming `DATABASE_URL` and applying the pending additive `0004_create_document_extractions` migration with `alembic upgrade head`, start backend and frontend as above. Upload or open a PDF in a backend-connected project, select **استخراج متن PDF** and **استخراج با OCR** separately, then open each method's page-referenced preview. Reload to confirm both results persist; retry either method to confirm it updates only its own record. TXT/MD retain **استخراج متن**.

OCR is explicit, not an automatic fallback. It uses 300 DPI, at most 10 pages, 12 million pixels/page, 20 seconds per OCR page, and a 90-second cooperative total limit. Results are unverified or need review, especially for tables and mixed Persian/English text. Neither method is trusted evidence or AI analysis. A future human review step is required before these passages could be used as verified evidence.

## Search project sources

In a backend-connected project, use **جست‌وجوی منابع** to find candidate document passages and CSV/XLSX worksheet metadata. The versioned endpoint is `GET /api/v1/projects/{project_id}/evidence/search?q=...&limit=10`. It uses simple Persian/English token overlap, reports matched terms and source references, and returns honest empty results. OCR and standard passages retain separate provenance and warnings. All candidates remain unverified and ineligible as trusted evidence by default. Search does not infer strategy, calculate data, or decide data sufficiency.
