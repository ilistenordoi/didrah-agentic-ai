# Didrah (دیدراه)

Didrah is a strategic decision-support workspace. The current frontend provides a Persian RTL Brand Strategy project flow. A separate FastAPI/PostgreSQL backend foundation now provides project CRUD routes; the frontend remains on localStorage and does not call the API yet.

## Frontend

Requirements: Node.js 20.9 or newer and npm.

```sh
cd frontend
npm install
npm run dev
```

Open <http://localhost:3000>. Run checks from `frontend/` with `npm run lint` and `npm run build`.

## Backend

Requirements: Python 3.11 or newer and a PostgreSQL server/database you have provisioned and selected. PostgreSQL was not found installed or listening on the checked local port in the development environment used for this task. No database or schema was created.

```sh
cd backend
python3 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
python -m pip install -e ".[dev]"
cp .env.example .env
```

Edit `backend/.env` with the URL for your intended PostgreSQL database. Review the target carefully; the app never creates a database. After PostgreSQL is installed/configured and the dedicated target database exists, run from `backend/`:

```sh
alembic upgrade head
uvicorn app.main:app --reload
```

The API runs at <http://127.0.0.1:8000>; OpenAPI docs are at `/docs`. Its health route is `GET /api/v1/health`; project CRUD routes are under `/api/v1/projects`. Backend checks run with `pytest` from `backend/`.

## Current limitations

The browser dashboard still persists only to localStorage. Backend API behavior has not yet been verified against PostgreSQL because PostgreSQL is unavailable in the current environment. There is no authentication; current backend project queries are restricted to rows without an organization assignment, which is only a foundation for later organization scoping. No AI analysis, orchestration, monitoring, evidence/RAG, file processing, approval workflow, or reporting is implemented.

See [docs/product.md](docs/product.md), [docs/architecture.md](docs/architecture.md), and [docs/roadmap.md](docs/roadmap.md).
