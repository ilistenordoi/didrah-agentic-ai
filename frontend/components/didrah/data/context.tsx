"use client";

/**
 * DidrahProvider: loads ProjectData + QuestionWorkspace through a DidrahAdapter, keeps view-only state, and turns the
 * manager's actions into adapter calls. Screens read everything through useDidrah(); they never call the API.
 * Findings view and focused option live in the URL (?view=map&focus=a); the open number lives in ?number=.
 */
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { ArtifactVersion, DomainId, QuestionSummary, SpineSection, StrategicReport } from "@/lib/didrah/types";
import {
  applyRatings, deriveNext, deriveSpine, deriveStages, eligibilityFor, openNeeds,
  type ProjectData, type QuestionWorkspace, type SourceAttachmentChoice,
} from "@/lib/didrah/workspace";
import { DidrahApiError } from "@/lib/api-http";
import type { DidrahAdapter } from "./adapter";

export type Route =
  | "desk" | "new" | "ledger" | "map" | "library" | "meeting" | "phone" | "pdf" | "states"
  | `q-${SpineSection}`;

export type Action =
  | { type: "answer"; id: string; choiceId: string }
  | { type: "undo"; id: string }
  | { type: "rate"; optionId: string; criterionId: string; rating: number }
  | { type: "choose"; optionId: string }
  | { type: "decide"; optionId?: string; authored?: string; rationale: string }
  | { type: "approve"; versionId?: string; reviewerNote?: string }
  | { type: "draftReport" }
  | { type: "deriveBriefs" }
  | { type: "start"; adaptive: boolean }
  | { type: "continue"; clarificationId: string; answer: string }
  | { type: "detach"; fileId: string }
  | { type: "retry" }
  | { type: "selectNumber"; id: string | null }
  | { type: "ask"; findingId: string | null }
  | { type: "toast"; text: string | null }
  | { type: "view"; view: "list" | "map" }
  | { type: "focus"; optionId: string | null };

type Load<T> = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: T };

function useDidrahValue(adapter: DidrahAdapter, projectId: string, base: string, questionIdFromRoute: string | null) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [project, setProject] = useState<Load<ProjectData>>({ status: "loading" });
  const [wsState, setWs] = useState<{ id: string; load: Load<QuestionWorkspace> } | null>(null);
  const [tick, setTick] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [askFindingId, setAsk] = useState<string | null>(null);
  const [chosenOptionId, setChosen] = useState<string | undefined>();
  const [ratings, setRatings] = useState<Record<string, Record<string, number>>>({});
  const [busy, setBusy] = useState(false);
  const [runningRequest, setRunningRequest] = useState(false);
  const [reportDrafting, setReportDrafting] = useState(false);
  const lock = useRef(false);

  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    let live = true;
    adapter.loadProject(projectId).then(
      (data) => live && setProject({ status: "ready", data }),
      (e: unknown) => live && setProject({ status: "error", message: e instanceof Error ? e.message : "بارگذاری پروژه ناموفق بود." }),
    );
    return () => { live = false; };
  }, [adapter, projectId, tick]);

  const questionId = questionIdFromRoute ?? (project.status === "ready" ? (project.data.focusQuestionId ?? project.data.questions[0]?.id ?? null) : null);
  useEffect(() => {
    if (!questionId) return;
    let live = true;
    adapter.loadQuestion(projectId, questionId).then(
      (data) => live && setWs({ id: questionId, load: { status: "ready", data } }),
      (e: unknown) => live && setWs({ id: questionId, load: { status: "error", message: e instanceof Error ? e.message : "بارگذاری پرسش ناموفق بود." } }),
    );
    return () => { live = false; };
  }, [adapter, projectId, questionId, tick]);
  // The workspace for the current question only; a stale one from another question reads as loading.
  const ws: Load<QuestionWorkspace> | null = !questionId ? null : wsState?.id === questionId ? wsState.load : { status: "loading" };

  const setQuery = useCallback((patch: Record<string, string | null>) => {
    const q = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) { if (v === null) q.delete(k); else q.set(k, v); }
    router.replace(`${pathname}?${q.toString()}`, { scroll: false });
  }, [params, pathname, router]);

  const hrefFor = useCallback((r: Route): string => {
    const q = questionId ?? "";
    if (r.startsWith("q-")) return `${base}/questions/${q}?section=${r.slice(2)}`;
    switch (r) {
      case "desk": return `${base}/desk`;
      case "new": return `${base}/questions/new`;
      case "ledger": return `${base}/ledger`;
      case "map": return `${base}/map`;
      case "library": return `${base}/sources`;
      case "meeting": return `${base}/questions/${q}/brief?view=meeting`;
      case "phone": return `${base}/questions/${q}/brief?view=phone`;
      case "pdf": return `${base}/questions/${q}/brief?view=${base === "/didrah-preview" ? "print" : "report"}`;
      default: return `${base}/states`;
    }
  }, [base, questionId]);
  const go = useCallback((r: Route) => router.push(hrefFor(r)), [router, hrefFor]);
  const openQuestion = useCallback((id: string) => router.push(`${base}/questions/${id}?section=overview`), [router, base]);

  const w = ws?.status === "ready" ? ws.data : null;
  const serverRunning = w?.run?.state === "running";
  useEffect(() => {
    if (!serverRunning || runningRequest || project.status !== "ready" || project.data.isSample) return;
    const timer = window.setTimeout(reload, 5_000);
    return () => window.clearTimeout(timer);
  }, [project, reload, runningRequest, serverRunning, w]);

  const run = useCallback(async (call: () => Promise<unknown>, ok?: string, startsRun = false) => {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    if (startsRun) setRunningRequest(true);
    try {
      await call();
      if (ok) setToast(ok);
      return true;
    } catch (e) {
      setToast(e instanceof Error ? e.message : "این کار انجام نشد. دوباره تلاش کنید.");
      return false;
    } finally {
      if (startsRun && questionId) {
        try {
          const data = await adapter.loadQuestion(projectId, questionId);
          setWs({ id: questionId, load: { status: "ready", data } });
        } catch {
          setToast("وضعیت اجرا تأیید نشد. صفحه را دوباره بارگیری کنید.");
        }
      }
      reload();
      setRunningRequest(false);
      lock.current = false;
      setBusy(false);
    }
  }, [adapter, projectId, questionId, reload]);

  const attachSource = useCallback(async (fileId: string, category?: string) => {
    const attach = adapter.attachSource;
    if (!questionId || !attach) return false;
    return run(() => attach(projectId, questionId, fileId, category));
  }, [adapter, projectId, questionId, run]);

  const loadSourceSuggestions = useCallback(() => {
    if (!questionId || !adapter.loadSourceSuggestions) return Promise.resolve([]);
    return adapter.loadSourceSuggestions(projectId, questionId);
  }, [adapter, projectId, questionId]);

  const attachSources = useCallback((sources: SourceAttachmentChoice[]) => {
    const attach = adapter.attachSources;
    if (!questionId || !attach) return Promise.resolve(false);
    return run(() => attach(projectId, questionId, sources), "منابع انتخاب‌شده پیوست شدند.");
  }, [adapter, projectId, questionId, run]);

  const loadArtifactDetail = useCallback((versionId: string) => {
    if (!adapter.loadArtifactDetail) throw new Error("جزئیات سند در دسترس نیست.");
    return adapter.loadArtifactDetail(projectId, versionId);
  }, [adapter, projectId]);

  const reviseReport = useCallback((artifact: ArtifactVersion, content: StrategicReport, upstreamIds: string[]) => {
    if (!adapter.reviseReport) return Promise.resolve(false);
    return run(() => adapter.reviseReport!(projectId, artifact, content, upstreamIds), "نسخه تازه ذخیره شد.");
  }, [adapter, projectId, run]);

  /** Saves a question and resolves with it (null on failure, with the error shown as a toast). */
  const createQuestion = useCallback(async (title: string, domainId: DomainId, context?: string): Promise<QuestionSummary | null> => {
    setBusy(true);
    try {
      const q = await adapter.createQuestion(projectId, { title, domainId, context });
      reload();
      return q;
    } catch (e) {
      setToast(e instanceof Error ? e.message : "ذخیره پرسش ناموفق بود.");
      return null;
    } finally {
      setBusy(false);
    }
  }, [adapter, projectId, reload]);

  const dispatch = useCallback((a: Action) => {
    const qid = questionId ?? "";
    switch (a.type) {
      case "start": {
        if (w?.canStart && adapter.startAnalysis) {
          void run(() => adapter.startAnalysis!(projectId, qid, { adaptive: a.adaptive }), undefined, true);
        }
        return;
      }
      case "continue":
        if (w?.run && adapter.continueAnalysis) {
          const runId = w.run.id;
          void run(() => adapter.continueAnalysis!(projectId, qid, runId,
            { clarificationId: a.clarificationId, answer: a.answer }), undefined, true);
        }
        return;
      case "detach":
        if (adapter.detachSource) void run(() => adapter.detachSource!(projectId, qid, a.fileId));
        return;
      case "answer":
        if (a.choiceId === "defer") { setToast("این مورد باز ماند و یافته وابسته موقت می‌ماند."); return; }
        void run(() => adapter.answerClarification(projectId, qid, a.id, a.choiceId), "پاسخ شما به‌عنوان «تأیید مدیر» ثبت شد.");
        return;
      case "undo": void run(() => adapter.withdrawAnswer(projectId, qid, a.id)); return;
      case "rate": setRatings((r) => ({ ...r, [a.optionId]: { ...r[a.optionId], [a.criterionId]: a.rating } })); return;
      case "choose": setChosen(a.optionId); return;
      case "decide":
        if (a.optionId) setChosen(a.optionId);
        void run(async () => {
          const input = { runId: w?.run?.id, optionId: a.optionId, authored: a.authored, rationale: a.rationale };
          try {
            await adapter.recordDecision(projectId, qid, input);
          } catch (error) {
            if (!(error instanceof DidrahApiError) || error.code !== "newer_run_available" ||
                !window.confirm("اجرای جدیدتری آماده است. تصمیم را بر اساس اجرای قدیمی ثبت می‌کنید؟")) throw error;
            await adapter.recordDecision(projectId, qid, { ...input, acknowledgeNewerRun: true });
          }
        }, "تصمیم ثبت شد.");
        return;
      case "approve":
        if (a.versionId && adapter.approveArtifact) {
          const versionId = a.versionId;
          void run(() => adapter.approveArtifact!(projectId, versionId, a.reviewerNote), "نسخه سند تأیید شد.");
        } else if (w?.decision && !adapter.approveArtifact) {
          void run(() => adapter.approveDecision(projectId, qid, w.decision!.id), "سند تأیید شد.");
        }
        return;
      case "draftReport":
        if (!lock.current && adapter.draftReport && w?.decision) {
          setReportDrafting(true);
          void run(() => adapter.draftReport!(projectId, qid), "پیش‌نویس سند آماده شد.", true)
            .finally(() => setReportDrafting(false));
        }
        return;
      case "deriveBriefs":
        if (adapter.deriveBriefs) {
          void run(() => adapter.deriveBriefs!(projectId, qid), "پیش‌نویس بریف‌ها آماده شد.");
        }
        return;
      case "retry":
        if (w?.canStart !== false) void run(
          () => adapter.startAnalysis ? adapter.startAnalysis(projectId, qid, { reason: "retry" }) : adapter.retryRun(projectId, qid),
          undefined, true,
        );
        return;
      case "selectNumber": setQuery({ number: a.id }); return;
      case "ask": setAsk(a.findingId); return;
      case "toast": setToast(a.text); return;
      case "view": setQuery({ view: a.view === "map" ? "map" : null }); return;
      case "focus": setQuery({ focus: a.optionId }); return;
    }
  }, [adapter, projectId, questionId, run, setQuery, w]);

  const derived = useMemo(() => {
    if (project.status !== "ready" || !w) return null;
    const p = project.data;
    const next = runningRequest ? { kind: "running" as const } : w.nextStep ?? deriveNext(w, chosenOptionId);
    return {
      project: p,
      question: w.question,
      next,
      stageStates: deriveStages(next),
      evidenceLinks: w.evidenceLinks ?? [],
      evidenceGaps: w.evidenceGaps ?? [],
      hasEvidenceLinks: w.evidenceLinks !== null,
      run: w.run,
      needs: w.needs,
      findings: w.findings,
      assumptions: w.assumptions ?? [],
      missingInformation: w.missingInformation ?? [],
      options: applyRatings(w.options, ratings),
      criteria: w.criteria,
      artifacts: w.artifacts,
      eligibility: runningRequest ? { eligible: false as const, reason: "در حال بررسی است." }
        : w.decisionEligibility ?? eligibilityFor(w.run),
      canStart: w.canStart === true && !runningRequest,
      readiness: w.readiness,
      review: w.review,
      spine: deriveSpine(w, p.sources.length, chosenOptionId),
      decisions: p.decisions,
      questions: p.questions.map((q) => (q.id === w.question.id ? { ...q, needsYou: w.nextStep ? q.needsYou : openNeeds(w.needs).length } : q)),
      numbers: w.numbers,
      briefSources: w.briefSources,
      chat: w.chat,
      runHistory: w.runHistory,
      sourcePreview: w.sourcePreview,
      domains: p.domains,
      sources: p.sources,
      history: p.history,
      activity: p.activity,
    };
  }, [project, w, chosenOptionId, ratings, runningRequest]);

  const state = {
    decision: w?.decision ?? null,
    chosenOptionId,
    runState: w?.run?.state ?? null,
    selectedNumberId: params.get("number"),
    askFindingId,
    toast,
    findingsView: (params.get("view") === "map" ? "map" : "list") as "list" | "map",
    focusOptionId: params.get("focus"),
    busy,
    reportDrafting,
  };

  const status: Load<null> =
    project.status === "error" ? project
      : ws?.status === "error" ? ws
        : project.status === "loading" || (questionId && (!ws || ws.status === "loading")) ? { status: "loading" }
          : { status: "ready", data: null };

  return { status, derived, state, dispatch, go, hrefFor, openQuestion, createQuestion, attachSource, attachSources, loadSourceSuggestions, sourceRefresh: tick, loadArtifactDetail, reviseReport, reload, project: project.status === "ready" ? project.data : null, suggestDomain: adapter.suggestDomain };
}

type Ctx = ReturnType<typeof useDidrahValue>;
const DidrahCtx = createContext<Ctx | null>(null);

export function DidrahProvider({ adapter, projectId, base, questionId, children }: { adapter: DidrahAdapter; projectId: string; base: string; questionId: string | null; children: ReactNode }) {
  const value = useDidrahValue(adapter, projectId, base, questionId);
  return <DidrahCtx value={value}>{children}</DidrahCtx>;
}

export function useOptionalDidrahContext() {
  return use(DidrahCtx);
}

export function useDidrahContext(): Ctx {
  const v = useOptionalDidrahContext();
  if (!v) throw new Error("useDidrah must be used inside <DidrahProvider>");
  return v;
}

/** For screens: everything ready to render. Only call below <DidrahGate>, which handles loading and errors. */
export function useDidrah() {
  const c = useDidrahContext();
  if (!c.derived) throw new Error("useDidrah called before data was ready; wrap the screen in <DidrahGate>");
  return { ...c.derived, state: c.state, dispatch: c.dispatch, go: c.go, hrefFor: c.hrefFor, openQuestion: c.openQuestion, suggestDomain: c.suggestDomain };
}

export type { QuestionSummary };
