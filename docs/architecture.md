# Architecture

## Current architecture

Didrah is a modular monolith with two independently runnable applications:

- `frontend/` is a Next.js App Router application using TypeScript, Tailwind CSS, and ESLint. When `NEXT_PUBLIC_DIDRAH_API_URL` is configured, the typed project API client uses FastAPI for creation, listing, and retrieval. API errors remain visible and do not fall back to localStorage. When the variable is absent, the original browser repository remains available as a legacy local mode. Existing `didrah.projects.v1` records are never modified or migrated by enabling API mode.
- `backend/` is a FastAPI application organized into API routes, Pydantic schemas, SQLAlchemy models, and a repository layer. It uses PostgreSQL through a private environment-configured SQLAlchemy URL and Alembic migrations. No schema is created at application startup; a migration must be explicitly run against a database selected by the operator.

The backend exposes process health and project create/list/retrieve/update endpoints. API JSON uses camelCase fields matching the frontend `Project` type. PostgreSQL is the source of truth in configured API mode. The API base URL is public configuration only; database credentials remain in backend environment configuration. Project queries currently scope to rows with no organization assigned; a nullable organization ID and scoped repository functions are an extension point, not an authentication boundary. The health endpoint does not test database readiness.

## Local development

Start the FastAPI service from `backend/` after configuring `.env` and applying the migration to the intended development database. In a second terminal, copy `frontend/.env.example` to `frontend/.env.local`, install the frontend dependencies, and run Next.js. The example points to `http://localhost:8000/api/v1`. If the frontend variable is unset, it uses the existing localStorage mode. See the root README for commands.

## Planned evolution

Legacy localStorage records remain untouched and are not automatically imported. A future, explicitly scoped import flow can validate and migrate those records into PostgreSQL. Future work can add organization authentication and enforce organization-scoped access, file management, evidence/RAG, strategy workflows, approvals, reports, versioning, and monitoring. These features are not implemented.
