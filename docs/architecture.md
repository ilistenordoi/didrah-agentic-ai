# Architecture

## Current

`frontend/` contains a Next.js App Router application using TypeScript, Tailwind CSS, and ESLint. Shared shell and project UI are reusable React components; project types, formatting, strategy metadata, and persistence live in `frontend/lib/projects.ts`. The repository abstraction reads and writes the namespaced `didrah.projects.v1` key in browser localStorage only. Storage and malformed-data errors are handled at that boundary. This is temporary, browser-local persistence and is not shared across users or devices.

## Planned evolution

When backend work is authorized, the persistence boundary can be replaced with API calls to a FastAPI service. PostgreSQL can then own durable projects and version history. Authentication, orchestration, analysis, monitoring, and approvals are future scope and are not part of the current frontend.
