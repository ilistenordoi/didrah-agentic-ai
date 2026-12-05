import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { fa } from "../.api-test-build/port/lib/didrah/format.js";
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
  const picker = readFileSync(new URL("../components/didrah/DomainPicker.tsx", import.meta.url), "utf8");
  assert.match(screen, /\{text\.trim\(\) && <DomainPicker/);
  assert.match(picker, /حوزه‌ای پیشنهاد نشد؛ خودتان انتخاب کنید/);
  assert.match(picker, /choices\.map[\s\S]*type="radio"[\s\S]*onSelect\(domain\.id\)/);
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

test("home creates and names the project before saving the selected first draft", async () => {
  const calls = [];
  const adapter = createDidrahAdapter("http://localhost:8000/api/v1", async (url, init) => {
    const path = new URL(url).pathname;
    const body = JSON.parse(init.body);
    calls.push([path, init.method, body]);
    return new Response(JSON.stringify(path.endsWith("/questions")
      ? { id: "q", projectId: "p", title: body.title, domainId: body.domainId, updatedAt: "2026-12-01" }
      : { id: "p", title: "Test", issueDescription: "Question", strategyPath: "brand",
        status: "draft", createdAt: "2026-12-01", updatedAt: "2026-12-01" }));
  });
  const progress = { projectId: null, named: false };
  assert.deepEqual(await adapter.saveFirstQuestion(progress, {
    projectName: "Test", question: "Question", context: "Context", domainId: "brand_strategy",
  }), { projectId: "p", questionId: "q" });
  assert.deepEqual(calls, [
    ["/api/v1/projects", "POST", { issueDescription: "Question" }],
    ["/api/v1/projects/p", "PATCH", { title: "Test" }],
    ["/api/v1/projects/p/questions", "POST", { title: "Question", domainId: "brand_strategy", framing: { context: "Context" } }],
  ]);
});

test("home never silently chooses a domain and retries a failed draft in the same project", async () => {
  const calls = [];
  let fail = true;
  const adapter = createDidrahAdapter("http://localhost:8000/api/v1", async (url, init) => {
    const path = new URL(url).pathname;
    calls.push([path, init.method]);
    if (path.endsWith("/questions")) {
      return fail ? new Response("{}", { status: 422 }) : Response.json({
        id: "q", projectId: "p", title: "Brand question", domainId: "brand_strategy", updatedAt: "2026-12-01",
      });
    }
    return Response.json({ id: "p", title: "Test", issueDescription: "Brand question", strategyPath: "brand",
      status: "draft", createdAt: "2026-12-01", updatedAt: "2026-12-01" });
  });
  const progress = { projectId: null, named: false };
  const input = { projectName: "Test", question: "Brand question", domainId: null };
  assert.equal(adapter.suggestDomain(input.question).domainId, "brand_strategy");
  await assert.rejects(adapter.saveFirstQuestion(progress, input), /حوزه پرسش را انتخاب کنید/);
  assert.deepEqual(calls, []);

  const selected = { ...input, domainId: "brand_strategy" };
  await assert.rejects(adapter.saveFirstQuestion(progress, selected), /اطلاعات ارسالی معتبر نیست/);
  assert.deepEqual(progress, { projectId: "p", named: true });
  fail = false;
  await adapter.saveFirstQuestion(progress, selected);
  assert.deepEqual(calls, [
    ["/api/v1/projects", "POST"], ["/api/v1/projects/p", "PATCH"],
    ["/api/v1/projects/p/questions", "POST"], ["/api/v1/projects/p/questions", "POST"],
  ]);
  const screen = readFileSync(new URL("../components/didrah/screens/Projects.tsx", import.meta.url), "utf8");
  assert.match(screen, /role="alert"[^>]*>\{saveError\}/);
  assert.match(screen, /saveError \? "تلاش دوباره"/);
  assert.match(screen, /\?section=evidence/);
});

test("new upload selects the file for attachment and only successful attachment clears it", () => {
  const evidence = readFileSync(new URL("../components/didrah/screens/Question.tsx", import.meta.url), "utf8");
  const readiness = readFileSync(new URL("../components/didrah/QuestionReadiness.tsx", import.meta.url), "utf8");
  assert.match(evidence, /onUploaded=\{file => setFileId\(file.id\)\}/);
  assert.match(readiness, /هنوز فایلی در این پروژه نیست؛ اول بارگذاری کنید/);
  assert.match(readiness, /ابتدا یک فایل را از فهرست انتخاب کنید/);
  assert.match(readiness, /unavailableReason=\{attachReason\}/);
  assert.match(readiness, /if \(await attachSource\(fileId, category \|\| undefined\)\) setFileId\(""\)/);
});

test("partial options expose a retry and keep decision actions unavailable", async () => {
  const view = readFileSync(new URL("../components/didrah/screens/Question.tsx", import.meta.url), "utf8");
  const context = readFileSync(new URL("../components/didrah/data/context.tsx", import.meta.url), "utf8");
  assert.match(view, /این اجرا کامل نشد؛ گزینه‌ها فقط برای مطالعه‌اند\. برای ثبت تصمیم، بررسی را دوباره اجرا کنید\./);
  assert.match(view, /dispatch\(\{ type: "retry" \}\)\}>اجرای دوباره/);
  assert.match(view, /\{!partial && <OptionBoard.Actions/);
  assert.match(context, /adapter\.startAnalysis\(projectId, qid, \{ reason: "retry" \}\)/);
  const { adapter, calls } = adapterFor({});
  await adapter.startAnalysis("p", "q", { reason: "retry" });
  assert.deepEqual(calls[0].body, { reason: "retry" });
});

test("Findings renders collapsed run limitations even when no numbers were calculated", async () => {
  const view = readFileSync(new URL("../components/didrah/screens/Question.tsx", import.meta.url), "utf8");
  const source = ts.createSourceFile("Question.tsx", view, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const component = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === "FindingsSection");
  assert.ok(component);
  const { outputText } = ts.transpileModule(component.getText(source), {
    compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022 },
  });
  const limitation = "بخشی از متن مدل نویسه‌های نامعتبر داشت";
  const { adapter } = adapterFor({
    question: { id: "q", context: [] }, needs: [], findings: [], numbers: {}, options: [], artifacts: [],
    evidenceLinks: null, runHistory: [], run: { id: "r", startedAt: "2026-12-01", limitations: [limitation] },
    assumptions: ["فرض نمونه"], missingInformation: ["داده نمونه"],
  });
  const workspace = await adapter.loadQuestion("p", "q");
  assert.deepEqual(workspace.numbers, {});
  const FindingsSection = runInNewContext(outputText + "\nFindingsSection", {
    React, fa, useStore: () => ({ ...workspace, state: {}, hasEvidenceLinks: false }),
    SectionTitle: ({ children }) => children, TrustLegend: () => null, Button: ({ children }) => children,
  });
  const html = renderToStaticMarkup(React.createElement(FindingsSection, { go: () => {} }));
  assert.doesNotMatch(html, /محاسبات ثبت‌شده/);
  assert.match(html, /فرض‌ها/);
  assert.match(html, /داده‌هایی که کم است/);
  assert.match(html, /<details class="[^"]+"><summary[^>]*>محدودیت‌های این اجرا \(۱\)<\/summary>/);
  assert.match(html, new RegExp(limitation));
});

test("strategic report operations reuse scoped question and artifact endpoints", async () => {
  const { adapter, calls } = adapterFor({ id: "v", projectId: "p", dependencies: [], events: [] });
  const content = { format: "didrah-strategic-report-v1", sections: [] };
  await adapter.draftReport("p", "q");
  await adapter.loadArtifactDetail("p", "v");
  await adapter.reviseReport("p", { id: "v", artifactId: "a", artifactType: "brand_strategy", decisionId: "d",
    provenance: { assumptions: ["Copy"], limitations: ["Copy"] } }, content, []);
  await adapter.approveArtifact("p", "v", "Reviewed evidence");
  await adapter.deriveBriefs("p", "q");
  assert.deepEqual(calls.map(call => call.path), [
    "projects/p/questions/q/report", "projects/p/artifact-versions/v", "projects/p/artifacts/a/versions",
    "projects/p/artifact-versions/v/approve", "projects/p/questions/q/report/derive",
  ]);
  assert.deepEqual(calls[2].body, { artifactType: "brand_strategy", decisionId: "d", expectedVersionId: "v",
    content, upstreamVersionIds: [], assumptions: ["Copy"], limitations: ["Copy"] });
  assert.deepEqual(calls[3].body, { reviewerNote: "Reviewed evidence" });
  await assert.rejects(adapter.loadArtifactDetail("other", "v"), { code: "invalid_response" });
});

test("strategic report print document escapes model text and uses Latin numeric cells", () => {
  const view = readFileSync(new URL("../components/didrah/BriefDocument.tsx", import.meta.url), "utf8");
  const source = ts.createSourceFile("BriefDocument.tsx", view, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const component = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === "StrategicReportDocument");
  assert.ok(component);
  const helpers = view.slice(view.indexOf("const proseDigits"), view.indexOf("function StrategicReportDocument"));
  const { outputText } = ts.transpileModule(helpers + component.getText(source), {
    compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022 },
  });
  const Document = runInNewContext(outputText + "\nStrategicReportDocument", {
    React, fa, reportStatusLabel: { draft: "پیش‌نویس" }, TrustTag: () => null,
  });
  const html = renderToStaticMarkup(React.createElement(Document, {
    orgName: "شرکت 12", question: "نمونه", report: {
      title: "سند", version: 1, status: "draft",
      content: { sections: [{ key: "summary", label: "خلاصه", kind: "interpretation", lines: ["<script>12</script>"],
        source_ids: ["s"], calculation_ids: [] }] },
      provenance: { evidence: [{ sourceId: "s", fileName: "source.csv" }],
        calculationEvidence: { calculationId: "c", result: { sum: 12 }, provenance: { fileName: "source.csv" } } },
    },
  }));
  assert.match(html, /dir="rtl"/);
  assert.match(html, /شرکت ۱۲/);
  assert.match(html, /&lt;script&gt;۱۲&lt;\/script&gt;/);
  assert.match(html, /<td[^>]*><bdi dir="ltr">12<\/bdi><\/td>/);
  assert.match(html, /تهیه‌شده با دیدراه · نیازمند قضاوت مدیر/);
  assert.doesNotMatch(html, /<script>/);
});

test("suggestions pre-check missing categories and strong matches without attaching files", async () => {
  const { defaultSourceSelection } = await import("../.api-test-build/port/lib/didrah/workspace.js");
  const suggestion = { fileId: "f", fileName: "audience.csv", score: 0.3,
    suggestedCategory: "audience", reasonFa: "منبع مخاطبان", fillsMissing: true };
  assert.deepEqual(defaultSourceSelection(suggestion), { selected: true, category: "audience" });
  assert.equal(defaultSourceSelection({ ...suggestion, fillsMissing: false, score: 0.5 }).selected, true);
  assert.equal(defaultSourceSelection({ ...suggestion, fillsMissing: false, score: 0.49 }).selected, false);

  const { adapter, calls } = adapterFor([suggestion]);
  assert.deepEqual(await adapter.loadSourceSuggestions("p", "q"), [suggestion]);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], { path: "projects/p/questions/q/source-suggestions", method: "GET",
    body: undefined, signal: calls[0].signal });
  assert.ok(calls[0].signal instanceof AbortSignal);
  await adapter.attachSources("p", "q", [{ fileId: "f", category: "audience" }]);
  assert.deepEqual(calls[1], { path: "projects/p/questions/q/sources/bulk", method: "POST",
    body: [{ fileId: "f", category: "audience" }], signal: undefined });
});
