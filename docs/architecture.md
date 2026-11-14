# Architecture

## Current architecture

Didrah is a modular monolith with two independently runnable applications:

- `frontend/` is a Next.js App Router application using TypeScript, Tailwind CSS, and ESLint. Its repository abstraction currently stores the browser's projects under `didrah.projects.v1` in localStorage. That data remains intact and is not synchronized with the backend.
- `backend/` is a FastAPI application organized into API routes, Pydantic schemas, SQLAlchemy models, and a repository layer. It uses PostgreSQL through an environment-configured SQLAlchemy URL and Alembic migrations. No schema is created at application startup; a migration must be explicitly run against a database selected by the operator.

The backend currently exposes a process health endpoint and project create/list/retrieve/update endpoints. Project fields and JSON camelCase names align with the current frontend model. Data access is scoped to rows with no organization assigned; a nullable organization ID and scoped repository functions establish an extension point for future authenticated organization context, but do not provide authentication or isolation between users yet. The health endpoint does not test database readiness.

## Planned evolution

The API and PostgreSQL repository are the intended durable persistence boundary. Frontend migration to that API is deferred until a PostgreSQL-backed API has been configured and verified. Future work can add organization authentication and enforce organization-scoped access, file management, evidence/RAG, strategy workflows, approvals, reports, versioning, and monitoring. These features are not implemented in the current backend.
