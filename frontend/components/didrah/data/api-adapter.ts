import { createApiRequest, DidrahApiError } from "../../../lib/api-http";
import { projectApiBaseUrl } from "../../../lib/project-api";
import { suggestStrategicDomain } from "../../../lib/strategic-domains";
import { analysisStatusLabel } from "../../../lib/workspace-navigation";
import { formatDate, formatNumber } from "../../../lib/didrah/format";
import type { Domain, EvidenceFile, NumberValue, QuestionSummary } from "../../../lib/didrah/types";
import type { ProjectData, QuestionReadiness, QuestionWorkspace } from "../../../lib/didrah/workspace";
import type { DidrahAdapter } from "./adapter";

export interface ContinueInput {
  clarificationId: string;
  answer: string;
  confirmation?: Record<string, unknown>;
}

type RawNumber = { id: string; value: number; unit: string | null; metric: string;
  provenance: Record<string, unknown> };
type RawQuestion = Omit<QuestionWorkspace, "numbers"> & { numbers: Record<string, RawNumber> };
type RawSource = Omit<EvidenceFile, "readiness"> & { readiness: EvidenceFile["readiness"] | null };
type RawProject = Omit<ProjectData, "sources"> & { sources: RawSource[] };

const framingLabels: Record<string, string> = {
  original: "متن اصلی", originalWording: "متن اصلی", context: "زمینه", timeFrame: "بازه زمانی",
  time_frame: "بازه زمانی", constraints: "محدودیت‌ها", successCriteria: "معیارهای موفقیت",
  success_criteria: "معیارهای موفقیت", source: "منشأ ثبت",
};

function scoped(actual: string, expected: string) {
  if (actual !== expected) throw new DidrahApiError("پاسخ سرویس با شناسه درخواست سازگار نیست.", 0, "invalid_response");
}

function numberRead(item: RawNumber): NumberValue | null {
  const p = item.provenance;
  if (!Number.isFinite(item.value) || typeof p.fileName !== "string" || typeof p.fileId !== "string") return null;
  const percent = item.unit === "percent";
  return {
    id: item.id,
    readLabel: formatNumber(item.value, { mode: "read", percent }),
    checkValue: formatNumber(item.value, { mode: "check", percent }),
    provenance: {
      metric: typeof p.metricDefinition === "string" ? p.metricDefinition : item.metric,
      unit: item.unit, operation: typeof p.operation === "string" ? p.operation : "",
      source: { id: p.fileId, fileName: p.fileName, location: typeof p.sheetName === "string" ? p.sheetName : undefined },
      filters: Array.isArray(p.filters) && p.filters.length ? JSON.stringify(p.filters) : undefined,
      period: typeof p.period === "string" ? p.period : null, reconciled: null, raw: p,
    },
  };
}

export function createDidrahAdapter(baseUrl: string, fetcher: typeof fetch = fetch) {
  const request = createApiRequest(baseUrl, fetcher);
  const project = (id: string) => `projects/${encodeURIComponent(id)}`;
  const question = (id: string, qid: string) => `${project(id)}/questions/${encodeURIComponent(qid)}`;
  const post = (body: object) => ({ method: "POST", body: JSON.stringify(body) });
  return {
    async loadProject(id: string): Promise<ProjectData> {
      const row = await request<RawProject>(project(id) + "/workspace");
      scoped(row.id, id);
      return {
        ...row,
        questions: row.questions.map(q => ({ ...q, updatedAt: formatDate(q.updatedAt) })),
        decisions: row.decisions.map(d => ({ ...d, decidedAt: formatDate(d.decidedAt),
          approvedAt: d.approvedAt ? formatDate(d.approvedAt) : null })),
        artifacts: row.artifacts.map(a => ({ ...a, updatedAt: formatDate(a.updatedAt) })),
        activity: row.activity?.map(a => ({ ...a, at: formatDate(a.at) })) ?? null,
        history: row.history.map(h => ({ ...h, date: formatDate(h.date) })),
        sources: row.sources.map(source => ({ ...source, readiness: source.readiness ?? "unknown" })),
      };
    },
    async loadQuestion(id: string, qid: string): Promise<QuestionWorkspace> {
      const row = await request<RawQuestion>(question(id, qid) + "/workspace");
      scoped(row.question.id, qid);
      const numbers = Object.fromEntries(Object.entries(row.numbers).flatMap(([key, item]) => {
        const value = numberRead(item);
        return value ? [[key, value]] : [];
      }));
      return {
        ...row, numbers, run: row.run ? { ...row.run, startedAt: formatDate(row.run.startedAt) } : null,
        question: { ...row.question, context: row.question.context.map(item => ({
          ...item, label: Object.hasOwn(framingLabels, item.label) ? framingLabels[item.label] : item.label,
        })) },
        runHistory: row.runHistory.map(run => ({ ...run, startedAt: formatDate(run.startedAt),
          summary: analysisStatusLabel(run.summary) })),
        options: row.options.map((option, index) => ({ ...option, letter: option.letter ?? String.fromCharCode(65 + index) })),
        artifacts: row.artifacts.map(a => ({ ...a, updatedAt: formatDate(a.updatedAt) })),
        decision: row.decision ? { ...row.decision, decidedAt: formatDate(row.decision.decidedAt),
          approvedAt: row.decision.approvedAt ? formatDate(row.decision.approvedAt) : null } : null,
      };
    },
    async createQuestion(id: string, input: { title: string; domainId: Domain["id"]; context?: string }): Promise<QuestionSummary> {
      const row = await request<{ id: string; projectId: string; title: string; domainId: Domain["id"]; updatedAt: string }>(
        project(id) + "/questions", post({ title: input.title, domainId: input.domainId,
          framing: input.context ? { context: input.context } : {} }));
      scoped(row.projectId, id);
      return { id: row.id, title: row.title, domainId: row.domainId, stateLabel: "پیش‌نویس",
        needsYou: 0, updatedAt: formatDate(row.updatedAt) };
    },
    async attachSource(id: string, qid: string, fileId: string, evidenceCategory?: string) {
      await request(question(id, qid) + "/sources", post({ fileId, evidenceCategory }));
    },
    async detachSource(id: string, qid: string, fileId: string) {
      await request(question(id, qid) + "/sources/" + encodeURIComponent(fileId), { method: "DELETE" });
    },
    loadReadiness(id: string, qid: string) {
      return request<QuestionReadiness>(question(id, qid) + "/readiness");
    },
    async startAnalysis(id: string, qid: string, input: { adaptive?: boolean; reason?: "initial" | "new_data" | "retry" | "manual_review"; calculationRequest?: object } = {}) {
      await request(question(id, qid) + "/analysis-runs", post(input));
    },
    async continueAnalysis(id: string, qid: string, runId: string, data: ContinueInput) {
      await request(`${question(id, qid)}/analysis-runs/${encodeURIComponent(runId)}/continue`, post(data));
    },
    async recordDecision(id: string, qid: string, input: { runId?: string; optionId?: string; authored?: string; rationale: string; acknowledgeNewerRun?: boolean }) {
      if (!input.runId) throw new Error("اجرایی برای ثبت تصمیم انتخاب نشده است.");
      await request(question(id, qid) + "/decisions", post({
        runId: input.runId, alternativeId: input.optionId, managerDecision: input.authored, rationale: input.rationale,
        acknowledgeNewerRun: input.acknowledgeNewerRun,
      }));
    },
    async approveArtifact(id: string, versionId: string) {
      await request(`${project(id)}/artifact-versions/${encodeURIComponent(versionId)}/approve`, post({}));
    },
    async answerClarification() { throw new Error("پاسخ توضیحی را در فرم بررسی وارد کنید."); },
    async withdrawAnswer() { throw new Error("لغو پاسخ در این نما در دسترس نیست."); },
    async approveDecision() { throw new Error("نسخه سند را برای تأیید انتخاب کنید."); },
    async retryRun(id: string, qid: string) {
      await request(question(id, qid) + "/analysis-runs", post({ reason: "retry" }));
    },
    suggestDomain(text: string) {
      const domainId = suggestStrategicDomain(text);
      return domainId ? { kind: "single" as const, domainId, reason: "پیشنهاد بر اساس واژه‌های پرسش" } : null;
    },
  } satisfies DidrahAdapter;
}

export const apiAdapter = createDidrahAdapter(projectApiBaseUrl);
