import test from "node:test";
import assert from "node:assert/strict";
import { createDidrahAdapter } from "../.api-test-build/port/components/didrah/data/api-adapter.js";

function adapterFor(payload, status = 200) {
  const calls = [];
  const adapter = createDidrahAdapter("http://localhost:8000/api/v1", async (url, init) => {
    calls.push({ path: new URL(url).pathname.replace("/api/v1/", ""), method: init?.method ?? "GET",
      body: init?.body ? JSON.parse(init.body) : undefined, signal: init?.signal });
    return new Response(status === 204 ? null : JSON.stringify(payload), { status });
  });
  return { adapter, calls };
}

test("project workspace preserves absent identity and rejects a different project", async () => {
  const { adapter, calls } = adapterFor({ id: "p", manager: null, today: null, questions: [],
    decisions: [], artifacts: [], history: [], sources: [{ id: "f", readiness: null }] });
  const result = await adapter.loadProject("p");
  assert.equal(result.manager, null);
  assert.equal(result.today, null);
  assert.equal(result.sources[0].readiness, "unknown");
  assert.equal(calls[0].path, "projects/p/workspace");
  await assert.rejects(adapter.loadProject("foreign"), { code: "invalid_response" });
});

test("question workspace localizes labels and keeps authoritative eligibility and provenance", async () => {
  const provenance = { fileId: "f", fileName: "sales.csv", usedRows: 2, sheetName: null };
  const { adapter, calls } = adapterFor({ question: { id: "q", context: [{ label: "timeFrame" }, { label: "custom" }] },
    numbers: { n: { id: "n", value: 7, unit: "percent", metric: "change", provenance } }, run: null,
    artifacts: [], options: [{ letter: null }, { letter: null }],
    runHistory: [{ startedAt: "2026-12-01T10:00:00Z", summary: "running" }],
    nextStep: { kind: "attach_sources" }, canStart: false, decisionEligibility: { eligible: false, reason: "pending" } });
  const result = await adapter.loadQuestion("p", "q");
  assert.equal(calls[0].path, "projects/p/questions/q/workspace");
  assert.deepEqual(result.question.context.map(item => item.label), ["بازه زمانی", "custom"]);
  assert.deepEqual(result.options.map(item => item.letter), ["A", "B"]);
  assert.notEqual(result.runHistory[0].summary, "running");
  assert.equal(result.nextStep.kind, "attach_sources");
  assert.equal(result.canStart, false);
  assert.equal(result.decisionEligibility.reason, "pending");
  assert.deepEqual(result.numbers.n.provenance.raw, provenance);
});

const q = "projects/p/questions/q";
const mutations = [
  ["create draft", a => a.createQuestion("p", { title: "Question", domainId: "brand", context: "Context" }),
    "projects/p/questions", "POST", { title: "Question", domainId: "brand", framing: { context: "Context" } }],
  ["attach", a => a.attachSource("p", "q", "f", "audience"), q + "/sources", "POST", { fileId: "f", evidenceCategory: "audience" }],
  ["detach", a => a.detachSource("p", "q", "f"), q + "/sources/f", "DELETE"],
  ["readiness", a => a.loadReadiness("p", "q"), q + "/readiness", "GET"],
  ["start", a => a.startAnalysis("p", "q", { adaptive: false }), q + "/analysis-runs", "POST", { adaptive: false }],
  ["continue", a => a.continueAnalysis("p", "q", "r", { clarificationId: "c", answer: "Answer" }),
    q + "/analysis-runs/r/continue", "POST", { clarificationId: "c", answer: "Answer" }],
  ["record decision", a => a.recordDecision("p", "q", { runId: "r", optionId: "o", rationale: "Reason", acknowledgeNewerRun: true }),
    q + "/decisions", "POST", { runId: "r", alternativeId: "o", rationale: "Reason", acknowledgeNewerRun: true }],
  ["approve version", a => a.approveArtifact("p", "v"), "projects/p/artifact-versions/v/approve", "POST", {}],
];

for (const [label, invoke, path, method, body] of mutations) {
  test(label + " uses its scoped API endpoint", async () => {
    const { adapter, calls } = adapterFor({ id: "q", projectId: "p", updatedAt: "2026-12-01" }, method === "DELETE" ? 204 : 200);
    await invoke(adapter);
    assert.deepEqual(calls, [{ path, method, body, signal: undefined }]);
  });
}

test("production adapter propagates API failure instead of returning demo data", async () => {
  const { adapter } = adapterFor({ code: "active_run_exists" }, 409);
  await assert.rejects(adapter.startAnalysis("p", "q"), { code: "active_run_exists" });
});
