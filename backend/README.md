# Didrah Backend

A modular-monolith FastAPI API backed by PostgreSQL. The backend is independent of the existing Next.js frontend, which continues to use localStorage.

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
python -m pip install --upgrade pip
python -m pip install -e ".[dev]"
[ -f .env ] || cp .env.example .env
```

Edit `.env` and set `DATABASE_URL` to the PostgreSQL database you intend to use. The example uses placeholder local development values. Install/configure PostgreSQL separately if needed; do not point migrations at a shared or existing database until you have confirmed the target and its safety.

Once a dedicated database exists and the URL is correct, apply the migration and start the API:

```sh
alembic upgrade head
uvicorn app.main:app --reload
```

The API is available at <http://127.0.0.1:8000>; interactive docs are at `/docs`. CORS allows `http://localhost:3000` by default. Set comma-separated local origins in `CORS_ORIGINS` if needed.

## Implemented endpoints

- `GET /api/v1/health`: process health (does not imply database readiness)
- `POST /api/v1/projects`: create a Brand Strategy draft from `issueDescription`; accepts optional `strategyPath`
- `GET /api/v1/projects?offset=0&limit=50`: list unassigned projects
- `GET /api/v1/projects/{id}`: retrieve a project by UUID
- `PATCH /api/v1/projects/{id}`: update title, issue description, path, and/or status

Responses use the frontend's camelCase field names and ISO-8601 timestamps. Errors use an `{ "error": { "code", "message", "details?" } }` envelope. Project queries are scoped to `organization_id IS NULL` until authentication supplies an organization context. The nullable organization key and repository scope are foundations for future isolation, not an authentication boundary.

## Checks

```sh
pytest
```

No frontend API integration, authentication, AI, file processing, or production deployment configuration is included.
