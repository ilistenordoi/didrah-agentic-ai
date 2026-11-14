# Development rules

- Keep Didrah a Persian, right-to-left strategic decision-support workspace. The Brand Strategy project flow is the frontend MVP.
- Keep UI copy honest: mark unfinished paths as Demo or planned. Do not imply AI analysis, monitoring, approvals, reports, or backend integration exists unless implemented.
- Keep the frontend and backend independently runnable. Do not replace localStorage persistence or route the frontend to the API without an explicitly requested, verified migration.
- Keep backend API, schemas, persistence models, and repository logic in their respective modules. PostgreSQL configuration comes from environment variables; do not silently substitute SQLite.
- Never create a database, run a schema migration, or modify an existing database without confirming its target and safety. Do not delete localStorage data.
- Prefer small typed components, accessible RTL UI, and minimal dependencies. Keep documentation aligned with implemented behavior and planned scope.
- Never commit or push without explicit user permission. Do not reset or force Git operations. Preserve existing user files and work.
