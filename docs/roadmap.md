# Development roadmap

| Area | Current state |
|---|---|
| Frontend and PostgreSQL foundation | RTL project workspace, project CRUD, file uploads, document extraction and structured ingestion. Legacy localStorage projects require an explicit import. |
| Shared decision foundation | Persistent Brand Strategy runs, scoped access, evidence snapshots, manager decisions and versioned artifacts. Four other domain contracts have no executable workflows. |
| Analytical data foundation | Table discovery, readiness reports, confirmed metric semantics, bounded Pandas calculations and deterministic Persian/English planning. Arbitrary joins, broad natural-language planning and full spreadsheet preview remain open. |
| Evidence and reasoning | Project-scoped lexical evidence discovery, bounded staged consultation and opt-in adaptive investigation. OCR remains excluded from consultation. Model interpretations and document claims remain distinct from deterministic arithmetic. |
| Manager decision and UI | The current workspace supports persistent runs, clarification and manager decisions. The legacy consultation API remains ephemeral. Artifact management UI and production identity lifecycle remain open. |
| Operations and future domains | Broader live evaluation, proactive monitoring, organization-wide analytics, additional strategic domains and deployment preparation remain open. |

Migrations through 0009 and persisted runs were exercised on disposable PostgreSQL. This checkpoint does not apply migrations to the development database. The Phase 3D live smoke exposed calculation and response-completeness failures. Phase 3E corrected the reproduced paths in mocked evaluations; the follow-up with a live model still needs explicit authorization. Adaptive mode remains opt-in.

See [architecture](architecture.md), [data readiness](data-readiness.md) and [evaluation](evaluation-phase3c.md).
