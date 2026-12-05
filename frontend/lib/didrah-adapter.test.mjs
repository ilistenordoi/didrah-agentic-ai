import { readFileSync } from "node:fs";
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

test("readiness localizes known reasons and never displays unknown server text", async () => {
  for (const [serverReason, blockedCode, expected] of [
    ["Attach at least one readable source before starting.", undefined, /منبع خوانا/],
    ["Archived questions cannot start an analysis.", undefined, /بایگانی/],
    ["This strategic domain is not executable.", undefined, /حوزه هنوز/],
    ["opaque reason", "no_readable_source", /منبع خوانا/],
    ["unknown English reason", "future_code", /وضعیت پرسش و منابع پیوست/],
  ]) {
    const { adapter } = adapterFor({ canStart: false, blockedReason: serverReason, blockedCode });
    assert.match((await adapter.loadReadiness("p", "q")).blockedReason, expected);
  }
  const { adapter } = adapterFor({ question: { id: "q", context: [] }, numbers: {}, runHistory: [],
    artifacts: [], options: [], readiness: { canStart: false, blockedReason: "Attach at least one readable source before starting." } });
  assert.match((await adapter.loadQuestion("p", "q")).readiness.blockedReason, /منبع خوانا/);
});

test("decision card counts the same findings as its run and localizes the actor", async () => {
  const payload = { question: { id: "q", context: [] }, numbers: {}, runHistory: [],
    artifacts: [], options: [], findings: Array.from({ length: 8 }, (_, id) => ({ id })),
    run: { id: "r", startedAt: "2026-12-01" }, decision: { runId: "r", decidedBy: "local-development",
      evidenceCount: 0, decidedAt: "2026-12-01" } };
  const result = await adapterFor(payload).adapter.loadQuestion("p", "q");
  assert.equal(result.decision.evidenceCount, result.findings.length);
  assert.equal(result.decision.decidedBy, "مدیر");

  const earlier = await adapterFor({ ...payload, decision: { ...payload.decision, runId: "older",
    decidedBy: "opaque-actor-id", actorDisplayName: "مریم رضایی" } }).adapter.loadQuestion("p", "q");
  assert.equal(earlier.decision.evidenceCount, null);
  assert.equal(earlier.decision.decidedBy, "مریم رضایی");
});

test("workspace spine uses attached files and completed findings", async () => {
  const { deriveSpine } = await import("../.api-test-build/port/lib/didrah/workspace.js");
  const item = (workspace, id) => deriveSpine(workspace, 2).find(section => section.id === id);
  const draft = { needs: [], findings: [], options: [], readiness: { files: [] } };
  assert.equal(item(draft, "evidence").meta, "۰ منبع");
  assert.equal(item(draft, "evidence").status, "open");
  assert.equal(item(draft, "findings").status, "open");
  const running = { ...draft, readiness: { files: [{ readable: true }] }, findings: [{}], run: { state: "running" } };
  assert.equal(item(running, "evidence").meta, "۱ منبع");
  assert.equal(item(running, "findings").status, "open");
  assert.equal(item({ ...running, run: { state: "complete" } }, "findings").status, "done");
});

test("an unscripted question without a domain suggestion still exposes all domain choices", () => {
  const { adapter } = adapterFor({});
  assert.equal(adapter.suggestDomain("آیا قیمت را نسبت به رقیب ارزان‌تر کاهش دهیم؟"), null);
  const screen = readFileSync(new URL("../components/didrah/screens/NewQuestion.tsx", import.meta.url), "utf8");
  assert.match(screen, /\{text\.trim\(\) && \(\s*<Card/);
  assert.match(screen, /حوزه‌ای پیشنهاد نشد؛ خودتان انتخاب کنید/);
  assert.match(screen, /role="radiogroup"[\s\S]*choices\.map[\s\S]*setPicked\(domain\.id\)/);
});

test("home project activity counts open questions using authoritative statuses", async () => {
  const { adapter, calls } = adapterFor({ id: "p", questions: [
    { status: "draft", updatedAt: "2026-12-01" }, { status: "active", updatedAt: "2026-12-02" },
    { status: "decided", updatedAt: "2026-12-03" }, { status: "archived", updatedAt: "2026-12-04" },
  ], activity: [{ at: "2026-12-05" }] });
  const result = await adapter.projectActivity("p");
  assert.equal(calls[0].path, "projects/p/workspace");
  assert.equal(result.openQuestions, 2);
  assert.equal(result.timestamps.at(-1), "2026-12-05");
  const incomplete = adapterFor({ id: "p", questions: [{ updatedAt: "2026-12-01" }] });
  assert.equal((await incomplete.adapter.projectActivity("p")).openQuestions, null);
});

test("v2 landing routes share the project index and project entry goes to the desk", () => {
  const file = path => readFileSync(new URL(path, import.meta.url), "utf8");
  assert.match(file("../app/page.tsx"), /<DidrahShell><ProjectsScreen/);
  assert.match(file("../app/projects/page.tsx"), /from "\.\.\/page"/);
  const entry = file("../app/projects/[id]/page.tsx");
  assert.match(entry, /redirect\([^\n]*\/desk/);
  assert.doesNotMatch(entry, /legacy|searchParams/);
  assert.match(file("../components/didrah/Shell.tsx"), /hrefFor && primaryNav\.map/);
});
