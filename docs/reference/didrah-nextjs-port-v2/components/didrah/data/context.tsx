"use client";

/**
 * DidrahProvider: loads ProjectData + QuestionWorkspace through a DidrahAdapter, keeps view-only state, and turns the
 * manager's actions into adapter calls. Screens read everything through useDidrah(); they never call the API.
 * Findings view and focused option live in the URL (?view=map&focus=a); the open number lives in ?number=.
 */
import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { DomainId, QuestionSummary, SpineSection } from "@/lib/didrah/types";
import {
  applyRatings, deriveNext, deriveSpine, deriveStages, eligibilityFor, openNeeds,
  type ProjectData, type QuestionWorkspace,
} from "@/lib/didrah/workspace";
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
  | { type: "approve" }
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

  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    let live = true;
    adapter.loadProject(projectId).then(
      (data) => live && setProject({ status: "ready", data }),
      (e: unknown) => live && setProject({ status: "error", message: e instanceof Error ? e.message : "بارگذاری پروژه ناموفق بود." }),
    );
    return () => { live = false; };
  }, [adapter, projectId, tick]);

  const questionId = questionIdFromRoute ?? (project.status === "ready" ? project.data.focusQuestionId : null);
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
      case "pdf": return `${base}/questions/${q}/brief?view=print`;
      default: return `${base}/states`;
    }
  }, [base, questionId]);
  const go = useCallback((r: Route) => router.push(hrefFor(r)), [router, hrefFor]);
  const openQuestion = useCallback((id: string) => router.push(`${base}/questions/${id}?section=overview`), [router, base]);

  const w = ws?.status === "ready" ? ws.data : null;
  const run = useCallback(async (call: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try {
      await call();
      if (ok) setToast(ok);
      reload();
    } catch (e) {
      setToast(e instanceof Error ? e.message : "این کار انجام نشد. دوباره تلاش کنید.");
    } finally {
      setBusy(false);
    }
  }, [reload]);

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
      case "answer":
        if (a.choiceId === "defer") { setToast("این مورد باز ماند و یافته وابسته موقت می‌ماند."); return; }
        void run(() => adapter.answerClarification(projectId, qid, a.id, a.choiceId), "پاسخ شما به‌عنوان «تأیید مدیر» ثبت شد.");
        return;
      case "undo": void run(() => adapter.withdrawAnswer(projectId, qid, a.id)); return;
      case "rate": setRatings((r) => ({ ...r, [a.optionId]: { ...r[a.optionId], [a.criterionId]: a.rating } })); return;
      case "choose": setChosen(a.optionId); return;
      case "decide":
        if (a.optionId) setChosen(a.optionId);
        void run(() => adapter.recordDecision(projectId, qid, { optionId: a.optionId, authored: a.authored, rationale: a.rationale }), "تصمیم ثبت شد و نسخه تازه سند به‌صورت پیش‌نویس ساخته شد.");
        return;
      case "approve":
        if (w?.decision) void run(() => adapter.approveDecision(projectId, qid, w.decision!.id), "سند تأیید شد. خروجی‌های وابسته برای بازبینی علامت‌گذاری شدند.");
        return;
      case "retry": void run(() => adapter.retryRun(projectId, qid), "اجرای تازه شروع شد."); return;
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
    const next = deriveNext(w, chosenOptionId);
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
      options: applyRatings(w.options, ratings),
      criteria: w.criteria,
      artifacts: w.artifacts,
      eligibility: eligibilityFor(w.run),
      spine: deriveSpine(w, p.sources.length, chosenOptionId),
      decisions: p.decisions,
      questions: p.questions.map((q) => (q.id === w.question.id ? { ...q, needsYou: openNeeds(w.needs).length } : q)),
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
  }, [project, w, chosenOptionId, ratings]);

  const state = {
    decision: w?.decision ?? null,
    chosenOptionId,
    runState: w?.run.state ?? "complete",
    selectedNumberId: params.get("number"),
    askFindingId,
    toast,
    findingsView: (params.get("view") === "map" ? "map" : "list") as "list" | "map",
    focusOptionId: params.get("focus"),
    busy,
  };

  const status: Load<null> =
    project.status === "error" ? project
      : ws?.status === "error" ? ws
        : project.status === "loading" || (questionId && (!ws || ws.status === "loading")) ? { status: "loading" }
          : { status: "ready", data: null };

  return { status, derived, state, dispatch, go, hrefFor, openQuestion, createQuestion, reload, project: project.status === "ready" ? project.data : null, suggestDomain: adapter.suggestDomain };
}

type Ctx = ReturnType<typeof useDidrahValue>;
const DidrahCtx = createContext<Ctx | null>(null);

export function DidrahProvider({ adapter, projectId, base, questionId, children }: { adapter: DidrahAdapter; projectId: string; base: string; questionId: string | null; children: ReactNode }) {
  const value = useDidrahValue(adapter, projectId, base, questionId);
  return <DidrahCtx value={value}>{children}</DidrahCtx>;
}

export function useDidrahContext(): Ctx {
  const v = use(DidrahCtx);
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
