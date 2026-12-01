# Shared decision foundation — Phase 1B

## Implemented architecture

A modular monolith reuses the existing lexical retrieval, profiling, Pandas calculations, and three validated consultation stages. Five domains are registered. Brand Strategy is `reference_mvp`; other domains remain `contract_only` and cannot execute. Domain contracts are not evidence-category classifiers or complete methodology implementations.

```mermaid
flowchart TD
  API[All API requests] --> AUTH[Access middleware: local development or bearer identity]
  AUTH --> SCOPE[Project owner scope]
  SCOPE --> RUN[Persisted analysis run]
  RUN --> TOOLS[Typed allowlisted tools and budgets]
  TOOLS --> SOURCE[Original files and content-hash snapshots]
  RUN --> LLM[Assessment / critical analysis / alternatives]
  LLM --> VALIDATION[Existing citation, calculation and language validation]
  VALIDATION --> ALT[Persisted alternatives]
  ALT --> HUMAN[Explicit manager decision]
  HUMAN --> DRAFT[Immutable artifact content versions]
  DRAFT --> APPROVAL[Human approval events]
  DRAFT --> DEP[Version dependencies and transitive review invalidation]
```

## Authentication and authorization

`APP_ENVIRONMENT=development` and `ACCESS_MODE=local` preserve local single-user operation. All endpoints except health and CORS preflight now require either a loopback peer in local mode or a valid bearer token. Local mode rejects forwarded headers and unapproved browser Origins. Bind Uvicorn to `127.0.0.1` with `--no-proxy-headers`; never expose local mode through a reverse proxy/tunnel. A local proxy can conceal the original client. This mode is explicitly not authenticated multi-user access.

`APP_ENVIRONMENT=production` always requires bearer authentication, even if `ACCESS_MODE=local`. `ACCESS_MODE=token` also enables it in development. `ACCESS_TOKEN_HASHES` is backend-only JSON mapping SHA-256 token digests to UUID principal/owner scopes. Provision cryptographically random tokens out of band, give each user a separate owner UUID, distribute only over a secure channel, and revoke by removing the hash and restarting the backend. Tokens have no automatic expiration or refresh mechanism. Do not use passwords as bearer tokens. There is no user registration, login UI, membership sharing, enterprise identity or administrative ownership endpoint.

Each token principal owns a scope stored in the existing `projects.organization_id` column. Project creation stamps that scope; project list/get/modify and all nested routes enforce it through the request context and project repository. The frontend/model cannot choose the principal. Unassigned legacy rows remain visible only in local development mode; token users cannot see them. Assignment requires a separately approved operator action against explicitly selected project IDs and owner UUIDs. No existing project was assigned automatically. This is owner isolation, not a fully implemented organization/membership model.

The current browser app remains compatible in local mode. Token deployments must attach `Authorization: Bearer <token>` to all backend requests through a secure authentication integration; no frontend token-entry/login UI is implemented here. Never place tokens in `NEXT_PUBLIC_` configuration. CORS allows the Authorization header and preserves readable authentication failures for allowed origins.

## Persistence and migration

`0007_analysis_runs` adds analysis snapshots. `0008_shared_foundation` adds:

- `source_versions`: file identity, SHA-256 digest and unverified metadata snapshot.
- `tool_executions`: run, validated arguments, fingerprint, status, result/provenance, duration and safe failure code.
- `analysis_alternatives`: stable UUID per validated alternative in a run.
- `analysis_decisions`: exact run/alternative or explicit manager-written decision, actor, rationale, criteria and evidence snapshot.
- `strategic_artifacts`, `artifact_versions`: logical artifact identity and immutable content versions with mutable review state.
- `artifact_dependencies`, `artifact_events`: exact version links and approval/review history.

Composite foreign keys enforce project/run/alternative/decision/version consistency in the new tables. Existing file/run tables gain unique identity/project constraints to support those keys. Existing legacy rows are preserved. ORM declarations for three existing indexes were aligned with their already-existing migrations; no index was removed.

Migrations were applied only to disposable PostgreSQL databases on local port 55439, not `didrah_dev`. Verified both 0006→0007→0008 and empty→head. `alembic check` found no metadata drift. After confirming the intended development target and backups, inspect `alembic current`, review `alembic upgrade 0006_manager_decisions:head --sql`, then explicitly authorize and run `alembic upgrade head`. Do not use downgrade as a data-preserving rollback.

## Tools, budgets and source readiness

Tools have typed inputs/outputs and require an authorized running analysis. Argument schemas reject extra project IDs, code, paths and external URLs. The registry permits only:

- `evidence.search`: bounded lexical document/schema candidates.
- `datasets.inspect`: processed dataset metadata and structural readiness findings.
- `dataset.calculate`: existing typed row count, sum/mean/min/max, filtered/grouped aggregation and percentage change.
- `question.calculate`: existing conservative deterministic planner and calculation service.

The persistent workflow dispatches retrieval and supported automatic calculation through this registry. It still selects at most one automatic calculation. No LLM-generated tool execution exists; additional dispatcher calls must pass the same trusted run scope. The legacy consultation endpoint retains its existing direct bounded services for compatibility.

Defaults: 8 persisted tool executions/run, 3 provider calls/execution, 16 workflow iterations, 20 seconds cooperative tool duration, 2 MB tool result, 200 KB provider request. Identical operation fingerprints are rejected within a run. Provider timeouts retain `LLM_TIMEOUT_SECONDS`; file/parser limits remain active. Tool elapsed checks are cooperative and run after work, not hard process termination. The provider and iteration counters are in memory for one execution; explicit restart creates a different run. There are no automatic retries or provider switches.

Tool records preserve validated input, result and source hash references. Content hashes are computed lazily on source consumption, not backfilled for all uploads. Original bytes are never changed. Extraction/page/line/sheet metadata is retained through existing sources; known dates are not inferred. Readiness findings distinguish blocking/warning/informational categories, but automatic inspection currently reports structural findings and unvalidated metric definitions only. Semantic unit inference, cross-file reconciliation, source correction and security-content classification remain unimplemented. Contracts do not imply those capabilities exist.

Source and model content are untrusted. System instructions are separate from the JSON evidence context. Models have no authorization, approval, shell, SQL, arbitrary Python or arbitrary filesystem tool channel. Exact source/calculation reference validation remains active, OCR is excluded from consultation, and existence of a citation does not prove semantic support. Source hashes identify bytes, not real-world truth. No claim of comprehensive prompt-injection protection is made.

## Decisions and artifacts

Persisted decisions require a complete `awaiting_decision` run and either one alternative from that exact project/run or explicit manager-authored text. The actor is server-derived. Recording changes execution status to completed; this does not certify evidence or approve an artifact. Legacy `/decisions` rows/API remain manager-submitted text with no analysis-provenance claim and cannot serve as new artifact source decisions.

Draft artifacts derive source/evidence references from the persisted decision. Caller content is manager-authored structured material, not automatically verified facts. Only a separate authorized approval action can approve a current reviewable version. Approval requires all version-specific upstream dependencies to be current and approved. Content has no update endpoint: revision creates a new version. Review-state changes append events; historical content and approval events are preserved. Domain-specific strategic report generation is not implemented.

All seven artifact type identifiers are supported by the schema; permitted types are checked against the source decision's domain contract. Other domains cannot yet produce analyses through the public workflow.

Dependencies are project-local, version-specific and optional. Self-dependencies and cycles are rejected conservatively across the logical artifact graph, including historical links. A new revision invalidates affected current outputs transitively and records the trigger, without regeneration or approval. Granularity is whole-artifact; historical dependencies can conservatively over-invalidate outputs. There is no semantic field-level impact analysis. Reapproval of a dependent requires a new version referencing the current approved upstream.

## API additions

All paths below start with `/api/v1/projects/{project_id}`. Existing domain/run routes remain.

| Method | Suffix | Behavior |
|---|---|---|
| GET | `/tools` | Tool contracts |
| POST / GET | `/analysis-runs/{run_id}/tools` | Dispatch within a running run / execution history |
| GET | `/analysis-runs/{run_id}/alternatives` | Stable alternative records |
| POST | `/analysis-runs/{run_id}/decisions` | Persist human choice |
| GET | `/analysis-decisions` | Persisted analysis-linked decisions |
| POST / GET | `/artifacts` | Create draft / list logical artifacts |
| POST / GET | `/artifacts/{artifact_id}/versions` | Revise / list versions |
| GET | `/artifact-versions/{version_id}` | Content, dependencies, events and review state |
| POST | `/artifact-versions/{version_id}/approve` | Explicit human approval |
| POST | `/analysis-runs/{run_id}/recover` | Mark stale running run blocked/interrupted |
| POST | `/analysis-runs/{run_id}/cancel` | Cancel eligible execution |
| POST | `/analysis-runs/{run_id}/restart` | Explicit new run from original typed input |

New records use camelCase at the API boundary. Example decision body: `{"alternativeId":"<persisted UUID>","rationale":"Manager rationale","criteria":["feasibility"]}`. Manager-authored variant uses `managerDecision` instead of `alternativeId`.

Artifact body: `{"decisionId":"<UUID>","artifactType":"brand_strategy","content":{"positioning":"Manager-reviewed draft"},"assumptions":[],"limitations":[],"upstreamVersionIds":[]}`. New versions use the same body against the logical artifact URL. Evidence snapshots cannot be replaced by client-supplied evidence fields.

## Recovery and limitations

Recovery is explicit, not a background sweeper. `RUN_STALE_SECONDS` defaults to 900; stale running runs can be marked blocked with `interrupted`. Checkpoints remain readable. Restart performs a full new execution, may make provider calls, and requires explicit client action; it does not resume within a stage. One restart request per source run is admitted to reduce duplicate execution. If a restart crashes before linking its replacement, the source retains `restartRequested`; inspect history before operator intervention.

Cancellation is checked at persistence checkpoints and before provider calls. It cannot interrupt an already-running HTTP request or parser call. A cancelled/interrupted record cannot be overwritten by a later workflow transition. No distributed execution leases, durable scheduler, or hard process timeouts exist.

## Verification

Baseline: 239 backend tests, 38 frontend contracts. Real PostgreSQL integration tests use `DIDRAH_TEST_DATABASE_URL` and refuse database names outside `didrah_phase1b_*`; no destructive cleanup is run. Synthetic test rows remain in the disposable cluster. Tests mock all LLM calls and cover independent sessions, a fresh application process, rollback, composite FK scope, owner isolation, tools/provenance/budgets, provider failures, human decisions, historical versions, dependency invalidation, recovery and injection boundaries.

Run: `DIDRAH_TEST_DATABASE_URL=<dedicated disposable PostgreSQL URL> .venv/bin/python -m pytest -q` from backend. Apply migrations to that dedicated target first. The ordinary suite skips integration tests if the variable is absent. Do not point tests at organizational databases.

Next: frontend authentication and persistent-run UI integration; deployable identity lifecycle, membership and administrative ownership tooling; hard worker isolation and resumable execution; semantic readiness and field-level dependencies; then implement and evaluate one additional domain workflow. Four domain statuses remain contract-only.
