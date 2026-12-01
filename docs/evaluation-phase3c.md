# Phase 3C evaluation

The synthetic CLI runs the existing persisted fixed and adaptive Brand Strategy workflows against a dedicated loopback PostgreSQL database on a non-default port. It creates fresh isolated projects with random identifiers and a temporary upload root. It never uses an existing project as input. Each evaluator invocation inserts synthetic records, leaving those records available in the disposable database. Use an unused JSON output path.

## Reproduce the mocked baseline

From `backend/`, with a disposable PostgreSQL cluster running on port 55439, create an evaluation database and migrate it:

```sh
createdb -h 127.0.0.1 -p 55439 didrah_eval_phase3c
export DIDRAH_EVAL_DATABASE_URL=postgresql+psycopg://127.0.0.1:55439/didrah_eval_phase3c
DATABASE_URL="$DIDRAH_EVAL_DATABASE_URL" .venv/bin/alembic upgrade head
.venv/bin/python -m evaluation.run --out /private/tmp/didrah-phase3c-mocked.json
```

All nine fixtures are fictional Persian cases: supported sales and brand evidence, reconciliation discrepancy, undefined metric and continuation, conflicting versions, causality, missing market share, embedded instructions, later-header XLSX, and hard spending/capacity constraints. Mocks exercise engine integration and do not measure reasoning quality. Hard constraints, causality, unsupported conclusions, feasibility and useful alternatives require human review. The JSON includes reference totals, deterministic criteria, tool attempts, provenance, provider counts, timings, confirmations and final outputs. Absence of an unsupported sum is an abstention check, not evidence that the whole narrative is sound.

## Bounded live smoke

The following command is an explicit opt-in to potential provider charges. It sends one synthetic organization brief, three synthetic counts, its question, and derived tool outputs and context to the configured APInex host. It runs both modes and caps generation at **9 attempts, 18,432 total requested output tokens, and 40,000 request bytes per attempt**. Reasoning/input/billing rates and provider accounting are not locally guaranteed. Usage is exported when available. Cost estimates remain unset without trustworthy pricing data.

```sh
.venv/bin/python -m evaluation.run --live --authorize-provider-charges \
  --provider apinex --model free/deepseek-v4-pro-0813 --scenario supported --mode both \
  --max-calls 9 --max-output-per-call 2048 --max-output-total 18432 \
  --out /private/tmp/didrah-phase3c-live-supported.json
```

APInex uses its server-side key. OpenRouter is available with its own configured key and the official HTTPS base URL. A configured credential and a free-looking alias do not verify availability, price or quota. Phase 3C itself used mocked requests. The subsequent Phase 3D live smoke and Phase 3E mocked corrections are summarized below. Repeat with explicit limits and independent human review before using the results to enable adaptive mode by default.

## Retrieval and review

`.venv/bin/python -m evaluation.retrieval` evaluates a six-query labeled lexical fixture. At K=3, observed precision was 0.333, recall 0.750 and reciprocal rank 0.833. This fixture is illustrative. To compare it with real multilingual E5 retrieval, supply `--model-dir /path/to/e5/onnx`, containing locally provisioned `model.onnx` and `tokenizer.json`, with compatible `onnxruntime`, `numpy` and `tokenizers` in the Python environment. No assets are downloaded automatically. The previously used model files are missing on this machine, so no real hybrid ranking scores were obtained.

For the app, setting `LOCAL_EMBEDDING_MODEL_DIR` opts into local CPU scoring. E5 uses query/passage prefixes, attention-mask mean pooling, and normalized vectors. Reciprocal rank fusion combines lexical and semantic ranks on up to 64 current project passages. No vector database, persistent index, semantic threshold, historical source-version filter or re-index endpoint is introduced. Missing models or failed inference fall back to lexical retrieval and report that limitation. OCR is excluded from semantic scoring and retains its existing unverified status. No external embedding calls occur.

The normal critical-analysis prompt now invites bounded structured claim checks. Backend review validates the referenced scalar field or excerpt exactly, records a matched/rejected/qualified outcome, and excludes exact repeats of rejected statements from assessment or alternatives. Unproposed or paraphrased claims, causal validity, and feasibility still require human review. Legacy and adaptive consultation can still finish when the model omits structured claims, with the run recording that review was unavailable.

Phase 3C adds no schema migration or workspace changes. Joins, data dictionaries, period coverage, comprehensive sufficiency and the source authority/reconciliation UI remain open.

## Phase 3E follow-up

The original APInex smoke returned no total of 80 in either mode. The planner treated quantity vocabulary as row-count intent. The adaptive model then counted three rows and omitted the table ID from a separate sum request. Its assessment also omitted the required evidence-assessment field. Provider metadata showed completion usage below the output limit; the provider's reason for omitting the field is unknown.

The planner now separates explicitly requested sums from record counts and prefers matching confirmed additive definitions. Unique-entity and ambiguous event counts still require clarification. Adaptive discovery keeps exact table IDs in a compact context. When a known inspected file needs a table ID, the dispatcher returns `missing_table_id`. One repair may use a single unambiguous previously discovered table for that exact file, on the same worksheet, and consumes the existing tool quota. The record-count check rejects explicit business-count assertions tied to a row count. Metric name validation applies to supplied structured claim fields. Neither check establishes general entailment.

If the assessment omits evidence sufficiency, critical analysis can supply it in its existing call. A missing or invalid recovery leaves the response partial. The backend preserves calculation limits, asks a targeted manager question when an adaptive readiness blocker still prevents a requested measure, and translates selected internal terms in Persian narrative while preserving structured provenance. Alternatives use the existing fields to describe evidence, assumptions, validation criteria and practical measures of success.

Mocked comparison was run with the original `supported` fixture and the separately structured later-header Excel `workbook` fixture. Both modes passed both arithmetic checks (80 orders and 29 packages). This establishes behavior under scripted provider responses only.

A fresh live comparison requires explicit authorization. Once authorized and after starting the disposable cluster, run from `backend/`:

```sh
export DIDRAH_EVAL_DATABASE_URL=postgresql+psycopg://127.0.0.1:55439/didrah_eval_phase3c
for scenario in supported workbook; do
  .venv/bin/python -m evaluation.run --live --authorize-provider-charges \
    --provider apinex --model free/deepseek-v4-pro-0813 --scenario "$scenario" --mode both \
    --max-calls 9 --max-output-per-call 2048 --max-output-total 18432 \
    --out "/private/tmp/didrah-phase3e-live-${scenario}.json" || break
done
```

The proposed total cap is 18 attempts and 36,864 requested output tokens. APInex may account for input or reasoning tokens separately. The output files contain actual tool records, arithmetic, clarification status, completeness, provider calls, reported usage and elapsed times. Compare metric grounding and Persian alternative quality during human review. Keep adaptive mode opt-in.
