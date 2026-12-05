/**
 * Didrah data contract and pure derivations.
 *
 * The UI renders a ProjectData + QuestionWorkspace. A DidrahAdapter (components/didrah/data/adapter.ts) loads them from
 * the backend; nothing here calls the network. Everything derived for the manager (next step, stage states, section list,
 * decision eligibility) is computed here from that data, so it can be unit-tested and reused on the server.
 */
import type {
  ArtifactVersion, ChatTurn, Criterion, DecisionRecord, Domain, EvidenceFile, EvidenceGap, EvidenceLink, Finding,
  NeedsYouItem, NumberValue, QuestionSummary, Run, SourceRef, SpineItem, Stage, StrategicOption,
} from "./types";
import { fa } from "./format";

export interface ActivityItem { id: string; at: string; text: string; tone?: "attention" | "verified" }
export interface HistoryEvent { id: string; day: number | null; date: string; kind: "decision" | "approved" | "derived"; title: string; meta: string }

export interface ProjectData {
  id: string;
  name: string;
  /** True only for the design preview. Real projects are never sample data. */
  isSample: boolean;
  manager?: { name: string; initials: string } | null;
  /** Today as a day of the solar year (1–365) and as a Persian label, from the server clock. */
  today?: { day: number; label: string } | null;
  domains: Domain[];
  questions: QuestionSummary[];
  decisions: DecisionRecord[];
  history: HistoryEvent[];
  /** Run events and audit log since the last visit. Null when the backend has no feed yet: the desk card is hidden. */
  activity: ActivityItem[] | null;
  sources: EvidenceFile[];
  artifacts: ArtifactVersion[];
  /** The question the desk leads with (most recent open question), if any. */
  focusQuestionId: string | null;
}

export interface QuestionWorkspace {
  question: { id: string; title: string; /** Short name for sentences, e.g. «جایگاه برند نیلا». Falls back to the title. */ shortTitle?: string; domainId: Domain["id"]; context: Array<{ label: string; value: string }>; /** Upstream input this question relies on, if any. */ upstream?: string };
  run: Run | null;
  nextStep?: NextStep;
  decisionEligibility?: Eligibility;
  canStart?: boolean;
  review?: { newSources: string[]; upstreamChanged: boolean; newerRunThanDecision: boolean; needsReview: boolean };
  readiness?: QuestionReadiness;
  needs: NeedsYouItem[];
  findings: Finding[];
  assumptions?: string[];
  missingInformation?: string[];
  numbers: Record<string, NumberValue>;
  criteria: Criterion[];
  options: StrategicOption[];
  /** Null when the backend does not return option↔finding links yet: the map and «مستندات گزینه» are hidden. */
  evidenceLinks: EvidenceLink[] | null;
  evidenceGaps: EvidenceGap[] | null;
  decision: DecisionRecord | null;
  artifacts: ArtifactVersion[];
  /** Earlier runs of this question, newest first, excluding the current run. */
  runHistory: Array<{ number: number; startedAt: string; summary: string }>;
  chat: ChatTurn[];
  /** Raw rows from the main source, exactly as in the file. Null hides the preview. */
  sourcePreview: { file: string; sheet: string; headers: string[]; rows: string[][]; totalRows: number; flaggedColumns?: Record<string, string> } | null;
  briefSources: SourceRef[];
}

export interface SourceSuggestion {
  fileId: string;
  fileName: string;
  score: number;
  suggestedCategory: string | null;
  reasonFa: string;
  fillsMissing: boolean;
}

export interface SourceAttachmentChoice {
  fileId: string;
  category: string | null;
}

export function defaultSourceSelection(suggestion: SourceSuggestion) {
  return { selected: suggestion.fillsMissing || suggestion.score >= 0.5, category: suggestion.suggestedCategory };
}

export interface QuestionReadiness {
  needed: Record<"required" | "optional", Array<{ category: string; attached: boolean; fileIds: string[] }>>;
  missing: Array<{ code: string; category: string; impact: string }>;
  files: Array<{ fileId: string; readable: boolean; problems: string[] }>;
  canStart: boolean;
  blockedReason: string | null;
}

export type StageState = "done" | "current" | "todo";

/** The single next step for the manager. Order: run problems, open questions, compare, decide, approve. */
export type NextStep =
  | { kind: "start" | "attach_sources" | "archived" }
  | { kind: "running" }
  | { kind: "failed" }
  | { kind: "answer"; item: NeedsYouItem; remaining: number }
  | { kind: "compare" }
  | { kind: "decide"; optionId?: string }
  | { kind: "approve" }
  | { kind: "done" };

export type Eligibility = { eligible: true } | { eligible: false; reason: string };

export const openNeeds = (needs: NeedsYouItem[]) => needs.filter((n) => !n.answer && n.browserSupported);

export function deriveNext(w: Pick<QuestionWorkspace, "run" | "needs" | "decision">, chosenOptionId?: string): NextStep {
  if (w.run?.state === "running") return { kind: "running" };
  if (w.run?.state === "failed") return { kind: "failed" };
  const open = openNeeds(w.needs);
  if (open.length) return { kind: "answer", item: open[0]!, remaining: open.length };
  if (!w.decision && !chosenOptionId) return { kind: "compare" };
  if (!w.decision) return { kind: "decide", optionId: chosenOptionId };
  if (w.decision.approval === "pending") return { kind: "approve" };
  return { kind: "done" };
}

const stageOf: Record<NextStep["kind"], Stage> = { start: "ground", attach_sources: "ground", archived: "frame", running: "ground", failed: "ground", answer: "ground", compare: "weigh", decide: "commit", approve: "commit", done: "commit" };

export function deriveStages(next: NextStep): Record<Stage, StageState> {
  const order: Stage[] = ["frame", "ground", "weigh", "commit"];
  const cur = order.indexOf(stageOf[next.kind]);
  const all = next.kind === "done";
  return Object.fromEntries(order.map((st, i) => [st, all || i < cur ? "done" : i === cur ? "current" : "todo"])) as Record<Stage, StageState>;
}

export function eligibilityFor(run: Run | null): Eligibility {
  if (!run) return { eligible: false, reason: "هنوز تحلیلی ثبت نشده است." };
  switch (run.state) {
    case "complete":
    case "complete_limited":
      return { eligible: true };
    case "partial":
      return { eligible: false, reason: "این اجرا جزئی است و قابل ثبت به‌عنوان تصمیم نیست." };
    case "running":
      return { eligible: false, reason: `اجرای ${fa(run.number)} هنوز تمام نشده است.` };
    case "failed":
      return { eligible: false, reason: "اجرای آخر ناموفق بود؛ تصمیم باید بر پایه یک اجرای کامل باشد." };
    case "blocked":
      return { eligible: false, reason: "اجرا منتظر پاسخ شماست." };
  }
}

export function deriveSpine(w: QuestionWorkspace, sourceCount: number, chosenOptionId?: string): SpineItem[] {
  const open = w.needs.filter(item => !item.answer && (item.browserSupported || item.responseType === "manager_context")).length;
  const attachedCount = w.readiness?.files.length ?? sourceCount;
  const ready = w.readiness ? w.readiness.files.some(file => file.readable) : attachedCount > 0;
  const findingsReady = w.findings.length > 0 && (w.run?.state === "complete" || w.run?.state === "complete_limited");
  const d = w.decision;
  return [
    { id: "overview", label: "نمای کلی", status: "open" },
    { id: "context", label: "پرسش و زمینه", status: "done", stage: "frame" },
    { id: "evidence", label: "منابع و پرسش‌ها", status: open ? "attention" : ready ? "done" : "open", meta: open ? `${fa(open)} مورد باز` : `${fa(attachedCount)} منبع`, stage: "ground" },
    { id: "findings", label: "یافته‌ها", status: !open && findingsReady ? "done" : "open", meta: fa(w.findings.length), stage: "ground" },
    { id: "options", label: "گزینه‌ها", status: chosenOptionId || d ? "done" : "open", meta: fa(w.options.length), stage: "weigh" },
    { id: "decision", label: "ثبت تصمیم", status: d ? "done" : "yours", meta: d ? "ثبت شد" : "با شما", stage: "commit" },
    { id: "outputs", label: "خروجی‌ها", status: !d ? "locked" : d.approval === "approved" ? "done" : "yours", meta: !d ? "پس از تصمیم" : d.approval === "approved" ? "تأییدشده" : "منتظر تأیید شما", stage: "commit" },
  ];
}

/** Manager ratings are kept in the browser until the backend persists them (see START_HERE: backend gaps). */
export function applyRatings(options: StrategicOption[], ratings: Record<string, Record<string, number>>): StrategicOption[] {
  return options.map((o) => {
    const r = ratings[o.id];
    if (!r) return o;
    const cells = { ...o.cells };
    for (const [k, v] of Object.entries(r)) cells[k] = { ...cells[k], rating: v };
    return { ...o, cells };
  });
}
