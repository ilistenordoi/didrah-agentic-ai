# Development roadmap

1. **Frontend Foundation — completed.** Next.js dashboard, RTL project creation/list/detail flow, and legacy localStorage persistence.
2. **Backend and PostgreSQL — implementation complete; live verification pending.** FastAPI, SQLAlchemy, Alembic, PostgreSQL project CRUD, and typed frontend API mode are implemented. CRUD verification requires the configured `didrah_dev` PostgreSQL service to be reachable.
3. **File Upload and Management — implementation and isolated tests in progress; live verification pending.** Project-scoped upload/list endpoints, local disk storage, metadata migration, and the project File Library are implemented. Do not mark complete until the additive migration and upload/list/reload flow are verified against the confirmed PostgreSQL target.
4. **Excel/CSV Processing and Preview — structural ingestion implemented; live database verification pending.** CSV and every XLSX sheet receive bounded, deterministic metadata and quality observations. Row preview and live verification remain pending.
5. **Evidence Library and RAG — document extraction foundation implemented; live database verification pending.** Project-scoped PDF/TXT/MD source segments and explicit PDF OCR comparison are implemented, with method-specific unverified quality status. Human review, trusted retrieval, embeddings, RAG, and AI analysis remain planned.
6. **Interactive Strategy Agent — planned.**
7. **Human Decision, Reports, and Versioning — planned.**
8. **Proactive Monitoring and Analytical Dashboard — planned.**
9. **Docker, Testing, and Demo Preparation — planned.**
