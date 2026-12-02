/**
 * DESIGN PREVIEW ONLY. An in-memory DidrahAdapter over fictional data, used by /didrah-preview so the design can be
 * reviewed without a backend. Production routes use api-adapter.ts. Never import this from production code.
 */
import type { DecisionRecord, NeedsYouItem, QuestionSummary, Run } from "@/lib/didrah/types";
import type { ProjectData, QuestionWorkspace } from "@/lib/didrah/workspace";
import type { DidrahAdapter } from "./adapter";
import { suggestDomain } from "./suggest-domain";
import {
  SAMPLE_ORG, TODAY_DAY, activity, baseArtifacts, baseFindings, baseNeeds, baseOptions, chatSample, criteria, domains,
  evidenceFiles, evidenceGaps, evidenceLinks, history, makeRun, numbers, otherQuestions, pastDecisions, question, salesPreview, sources,
} from "./sample-fixtures";

const MANAGER = "مریم رضایی";
const NOW = "۱۱ آذر ۱۴۰۵، ۱۵:۰۵";

interface SampleState {
  answers: Record<string, { choiceId: string; label: string; at: string }>;
  decision: DecisionRecord | null;
  runState: Run["state"];
  extraQuestions: QuestionSummary[];
}

const fresh = (): SampleState => ({ answers: {}, decision: null, runState: "complete_limited", extraQuestions: [] });
let s: SampleState = fresh();
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());
const later = <T,>(v: T) => new Promise<T>((r) => setTimeout(() => r(v), 120));

/** Preview controls (the dark bar on /didrah-preview). */
export const samplePreview = {
  getRunState: () => s.runState,
  setRunState(state: Run["state"]) { s = { ...s, runState: state }; changed(); },
  reset() { s = fresh(); changed(); },
  subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; },
};

function needs(): NeedsYouItem[] {
  return baseNeeds.map((n) => {
    const a = s.answers[n.id];
    return a ? { ...n, answer: { choiceId: a.choiceId, label: a.label, by: MANAGER, at: a.at } } : n;
  });
}

function findings() {
  const unit = s.answers["n1"]?.choiceId;
  return baseFindings.map((f) => {
    if (f.id !== "f2") return f;
    if (unit === "packages") return { ...f, status: "normal" as const, provisionalReason: undefined, text: [{ t: "در ۱۴۰۴، " }, { t: "", numberId: "packages" }, { t: " به‌صورت آنلاین فروخته شده است، در " }, { t: "", numberId: "rows" }, { t: "." }] };
    if (unit === "rows") return { ...f, status: "normal" as const, provisionalReason: undefined, limitation: "ستون «تعداد» تعداد ردیف است؛ تعداد کالای فروخته‌شده از این فایل قابل محاسبه نیست.", text: [{ t: "در ۱۴۰۴، " }, { t: "", numberId: "rows" }, { t: " آنلاین ثبت شده است." }] };
    return f;
  });
}

function artifacts() {
  const d = s.decision;
  if (!d) return baseArtifacts;
  const approved = d.approval === "approved";
  return [
    { id: "art-brand-4", title: "سند استراتژی برند", version: 4, status: approved ? ("approved" as const) : ("draft" as const), updatedAt: approved ? d.approvedAt ?? NOW : NOW,
      sections: [
        { label: "بیانیه جایگاه", value: "برای خریداران آنلاینی که اصالت برایشان مهم است، نیلا چایی است که می‌دانید از کدام باغ آمده." },
        { label: "ارزش پیشنهادی", value: "منشأ مشخص، طعم ثابت، روایت قابل اعتماد." },
        { label: "شاخص‌های کلیدی", value: "سهم فروش آنلاین، نرخ خرید دوباره، آگاهی از منشأ", note: "خط پایه هنوز اندازه‌گیری نشده" },
        { label: "پرسش‌های باز", value: "حساسیت خریداران به منشأ", kind: "hypothesis" as const },
      ] },
    { ...baseArtifacts[0]!, status: approved ? ("superseded" as const) : ("approved" as const) },
    ...baseArtifacts.slice(1).map((a) => (approved ? { ...a, status: "needs_review" as const, reviewReason: "سند استراتژی برند از نسخه ۳ به ۴ تغییر کرد" } : a)),
  ];
}

export const sampleAdapter: DidrahAdapter = {
  loadProject: () => {
    const open = needs().filter((n) => !n.answer && n.browserSupported).length;
    const d = s.decision;
    const data: ProjectData = {
      id: "sample",
      name: SAMPLE_ORG,
      isSample: true,
      manager: { name: MANAGER, initials: "م‌ر" },
      today: { day: TODAY_DAY, label: "سه‌شنبه ۱۱ آذر ۱۴۰۵" },
      domains,
      questions: [
        { id: question.id, title: question.title, domainId: question.domainId, stateLabel: d ? (d.approval === "approved" ? "تصمیم تأییدشده" : "تصمیم ثبت شد · منتظر تأیید") : "آماده تصمیم", needsYou: open, updatedAt: "امروز" },
        ...s.extraQuestions,
        ...otherQuestions,
      ],
      decisions: d ? [d, ...pastDecisions] : pastDecisions,
      history,
      activity,
      sources: evidenceFiles,
      artifacts: artifacts(),
      focusQuestionId: question.id,
    };
    return later(data);
  },
  loadQuestion: (_p, qid) => {
    if (qid !== question.id) return Promise.reject(new Error("این پرسش در داده نمونه نیست."));
    const ws: QuestionWorkspace = {
      question,
      run: makeRun(s.runState),
      needs: needs(),
      findings: findings(),
      numbers,
      criteria,
      options: baseOptions,
      evidenceLinks,
      evidenceGaps,
      decision: s.decision,
      artifacts: artifacts(),
      runHistory: [{ number: 2, startedAt: "۸ آذر ۱۴۰۵", summary: "کامل · پایه تصمیم معماری برند" }, { number: 1, startedAt: "۸ آذر ۱۴۰۵", summary: "ناموفق (فایل فروش خوانا نبود)" }],
      chat: chatSample,
      sourcePreview: salesPreview,
      briefSources: [sources.sales!, sources.salesQty!, sources.comp!, sources.salesAll!],
    };
    return later(ws);
  },
  answerClarification: (_p, _q, itemId, choiceId) => {
    const label = baseNeeds.find((n) => n.id === itemId)?.choices.find((c) => c.id === choiceId)?.label ?? "";
    s = { ...s, answers: { ...s.answers, [itemId]: { choiceId, label, at: NOW } } };
    return later(undefined);
  },
  withdrawAnswer: (_p, _q, itemId) => {
    const { [itemId]: _gone, ...rest } = s.answers;
    void _gone;
    s = { ...s, answers: rest };
    return later(undefined);
  },
  recordDecision: (_p, _q, input) => {
    const opt = baseOptions.find((o) => o.id === input.optionId);
    s = {
      ...s,
      decision: {
        id: "d1", questionTitle: question.title, domainId: "brand_strategy",
        choice: opt ? { kind: "option", optionId: opt.id, label: `${opt.letter} · ${opt.title}` } : { kind: "authored", label: input.authored ?? "" },
        rationale: input.rationale, decidedBy: MANAGER, decidedAt: NOW, runNumber: 3, evidenceCount: 5, approval: "pending", version: 4,
      },
    };
    return later(undefined);
  },
  approveDecision: () => {
    if (s.decision) s = { ...s, decision: { ...s.decision, approval: "approved", approvedAt: NOW } };
    return later(undefined);
  },
  retryRun: () => {
    s = { ...s, runState: "running" };
    return later(undefined);
  },
  createQuestion: (_p, input) => {
    const q: QuestionSummary = { id: `q${Date.now()}`, title: input.title, domainId: input.domainId, stateLabel: "ذخیره شده · حوزه هنوز اجرا نمی‌شود", needsYou: 0, updatedAt: "اکنون" };
    s = { ...s, extraQuestions: [q, ...s.extraQuestions] };
    return later(q);
  },
  suggestDomain,
};
