# Didrah (دیدراه)

Didrah is a strategic decision-support workspace with a Persian RTL Brand Strategy project flow. The frontend can use either the FastAPI backend or the original browser-local repository. PostgreSQL is the source of truth when API mode is configured; API failures are shown to the user and never trigger a localStorage fallback.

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

Set `DATABASE_URL` in `backend/.env` to your confirmed PostgreSQL target (the development database is `didrah_dev`). Then, only after that target is provisioned and reviewed, apply the migration and start the API:

```sh
alembic upgrade head
uvicorn app.main:app --reload
```

The API listens at <http://127.0.0.1:8000>; docs are at `/docs`. Backend tests run with `pytest` from `backend/`.

## Start the frontend

In a second terminal:

```sh
cd frontend
[ -f .env ] || [ -f .env.local ] || cp .env.example .env.local
npm install
npm run dev
```

The safe example config sets `NEXT_PUBLIC_DIDRAH_API_URL=http://localhost:8000/api/v1`. This variable contains only the API URL; never put database credentials in a `NEXT_PUBLIC_` variable. If the API URL is unset, the frontend remains in legacy localStorage mode. Existing `didrah.projects.v1` records are preserved and are not imported or modified automatically.

Open <http://localhost:3000>. Run frontend checks from `frontend/`:

```sh
npm run lint
npx tsc --noEmit
npm run test:api
npm run build
```

## Current limitations

Live API CRUD verification requires the configured PostgreSQL service to be reachable. There is no authentication; backend queries currently cover only unassigned projects. Legacy browser records need a future explicit import process. No AI analysis, orchestration, monitoring, evidence/RAG, file processing, approvals, or reports are implemented.

See [docs/product.md](docs/product.md), [docs/architecture.md](docs/architecture.md), and [docs/roadmap.md](docs/roadmap.md).
