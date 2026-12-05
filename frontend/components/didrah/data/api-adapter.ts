import { createApiRequest, DidrahApiError } from "../../../lib/api-http";
import { createProjectApi, projectApiBaseUrl } from "../../../lib/project-api";
import { listStrategicDomains, suggestStrategicDomain } from "../../../lib/strategic-domains";
import { analysisStatusLabel } from "../../../lib/workspace-navigation";
import { formatDate, formatNumber } from "../../../lib/didrah/format";
import type { ArtifactVersion, ArtifactVersionDetail, DecisionRecord, Domain, EvidenceFile, NumberValue, QuestionSummary, StrategicReport } from "../../../lib/didrah/types";
import type { ProjectData, QuestionReadiness, QuestionWorkspace, SourceAttachmentChoice, SourceSuggestion } from "../../../lib/didrah/workspace";
import type { DidrahAdapter } from "./adapter";

export interface FirstQuestionProgress {
  projectId: string | null;
  named: boolean;
}

export interface ContinueInput {
  clarificationId: string;
  answer: string;
  confirmation?: Record<string, unknown>;
}

type RawNumber = { id: string; value: number; unit: string | null; metric: string;
  provenance: Record<string, unknown> };
type RawDecision = Omit<DecisionRecord, "decidedBy" | "evidenceCount"> & {
  decidedBy: string; actorDisplayName?: string | null; runId?: string;
};
type RawReadiness = QuestionReadiness & { blockedCode?: string | null };
type RawQuestion = Omit<QuestionWorkspace, "numbers" | "decision" | "readiness"> & { numbers: Record<string, RawNumber>; decision: RawDecision | null; readiness?: RawReadiness };
type RawSource = Omit<EvidenceFile, "readiness"> & { readiness: EvidenceFile["readiness"] | null };
type RawProject = Omit<ProjectData, "sources" | "decisions"> & { sources: RawSource[]; decisions: RawDecision[] };

const framingLabels: Record<string, string> = {
  original: "متن اصلی", originalWording: "متن اصلی", context: "زمینه", timeFrame: "بازه زمانی",
  time_frame: "بازه زمانی", constraints: "محدودیت‌ها", successCriteria: "معیارهای موفقیت",
  success_criteria: "معیارهای موفقیت", source: "منشأ ثبت",
};

const readinessMessages = new Map([
  ["archived", "پرسش بایگانی شده است و بررسی آن امکان‌پذیر نیست."],
  ["domain_not_executable", "بررسی در این حوزه هنوز در دسترس نیست."],
  ["no_readable_source", "برای شروع بررسی، دست‌کم یک منبع خوانا به پرسش پیوست کنید."],
]);

// The current API sends these reasons as text; use stable codes when supplied.
const legacyReadinessCodes = new Map([
  ["Archived questions cannot start an analysis.", "archived"],
  ["This strategic domain is not executable.", "domain_not_executable"],
  ["Attach at least one readable source before starting.", "no_readable_source"],
]);

function localizeReadiness(readiness: RawReadiness): QuestionReadiness {
  const code = readiness.blockedCode ?? legacyReadinessCodes.get(readiness.blockedReason ?? "");
  return { ...readiness, blockedReason: readiness.canStart ? null : readinessMessages.get(code ?? "")
    ?? "امکان شروع بررسی وجود ندارد. وضعیت پرسش و منابع پیوست را بررسی کنید." };
}

function decisionRead(decision: RawDecision, evidenceCount: number | null = null): DecisionRecord {
  return { ...decision, evidenceCount,
    decidedBy: decision.actorDisplayName?.trim() || (decision.decidedBy === "local-development" ? "مدیر" : null),
    decidedAt: formatDate(decision.decidedAt),
    approvedAt: decision.approvedAt ? formatDate(decision.approvedAt) : null,
  };
}

function scoped(actual: string, expected: string) {
  if (actual !== expected) throw new DidrahApiError("پاسخ سرویس با شناسه درخواست سازگار نیست.", 0, "invalid_response");
}

const artifactLabels: Record<string, string> = {
  brand_strategy: "سند استراتژی برند", communications_brief: "بریف ارتباطات", design_brief: "بریف طراحی",
};

function artifactRead(artifact: ArtifactVersion): ArtifactVersion {
  return { ...artifact, title: artifactLabels[artifact.artifactType ?? ""] ?? artifact.title,
    updatedAt: formatDate(artifact.updatedAt) };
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
  const projects = createProjectApi(baseUrl, fetcher);
  const project = (id: string) => `projects/${encodeURIComponent(id)}`;
  const question = (id: string, qid: string) => `${project(id)}/questions/${encodeURIComponent(qid)}`;
  const post = (body: object) => ({ method: "POST", body: JSON.stringify(body) });
  const adapter = {
    listProjects: projects.list,
    createProject: projects.create,
    async listDomains(): Promise<Domain[]> {
      return (await listStrategicDomains(baseUrl, fetcher)).map(domain => ({
        id: domain.id, name: domain.label, availability: domain.status === "reference_mvp" ? "live" : "preview",
      }));
    },
    async saveFirstQuestion(progress: FirstQuestionProgress, input: {
      projectName: string; question: string; context?: string; domainId: Domain["id"] | null;
    }): Promise<{ projectId: string; questionId: string }> {
      if (!input.domainId) throw new Error("حوزه پرسش را انتخاب کنید.");
      const projectId = progress.projectId ?? (await projects.create(input.question)).id;
      progress.projectId = projectId;
      if (!progress.named) {
        await projects.update(projectId, { title: input.projectName });
        progress.named = true;
      }
      const question = await adapter.createQuestion(projectId, {
        title: input.question, domainId: input.domainId, context: input.context,
      });
      return { projectId, questionId: question.id };
    },
    async projectActivity(id: string) {
      const row = await request<{ id: string; questions: Array<{ status?: string; updatedAt: string }>;
        activity?: Array<{ at: string }> | null }>(project(id) + "/workspace", undefined, 15_000);
      scoped(row.id, id);
      return {
        openQuestions: row.questions.every(q => q.status)
          ? row.questions.filter(q => q.status === "draft" || q.status === "active").length : null,
        timestamps: [...row.questions.map(q => q.updatedAt), ...(row.activity ?? []).map(event => event.at)],
      };
    },
    async loadProject(id: string): Promise<ProjectData> {
      const row = await request<RawProject>(project(id) + "/workspace");
      scoped(row.id, id);
      return {
        ...row,
        questions: row.questions.map(q => ({ ...q, updatedAt: formatDate(q.updatedAt) })),
        decisions: row.decisions.map(d => decisionRead(d)),
        artifacts: row.artifacts.map(artifactRead),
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
        artifacts: row.artifacts.map(artifactRead),
        readiness: row.readiness && localizeReadiness(row.readiness),
        decision: row.decision ? decisionRead(row.decision, row.run && row.decision.runId === row.run.id ? row.findings.length : null) : null,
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
    loadSourceSuggestions(id: string, qid: string) {
      return request<SourceSuggestion[]>(question(id, qid) + "/source-suggestions", undefined, 15_000);
    },
    async attachSources(id: string, qid: string, sources: SourceAttachmentChoice[]) {
      await request(question(id, qid) + "/sources/bulk", post(sources));
    },
    async detachSource(id: string, qid: string, fileId: string) {
      await request(question(id, qid) + "/sources/" + encodeURIComponent(fileId), { method: "DELETE" });
    },
    async loadReadiness(id: string, qid: string) {
      return localizeReadiness(await request<RawReadiness>(question(id, qid) + "/readiness"));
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
    async approveArtifact(id: string, versionId: string, reviewerNote?: string) {
      await request(`${project(id)}/artifact-versions/${encodeURIComponent(versionId)}/approve`, post({ reviewerNote }));
    },
    async draftReport(id: string, qid: string) {
      await request(question(id, qid) + "/report", post({}));
    },
    async deriveBriefs(id: string, qid: string) {
      await request(question(id, qid) + "/report/derive", post({}));
    },
    async loadArtifactDetail(id: string, versionId: string): Promise<ArtifactVersionDetail> {
      const row = await request<ArtifactVersionDetail & { id: string; projectId: string }>(
        `${project(id)}/artifact-versions/${encodeURIComponent(versionId)}`, undefined, 15_000);
      scoped(row.id, versionId);
      scoped(row.projectId, id);
      return row;
    },
    async reviseReport(id: string, artifact: ArtifactVersion, content: StrategicReport, upstreamVersionIds: string[]) {
      if (!artifact.artifactId || !artifact.decisionId || !artifact.artifactType) throw new Error("نسخه سند معتبر نیست.");
      await request(`${project(id)}/artifacts/${encodeURIComponent(artifact.artifactId)}/versions`, post({
        artifactType: artifact.artifactType, decisionId: artifact.decisionId, expectedVersionId: artifact.id, content, upstreamVersionIds,
        assumptions: artifact.provenance?.assumptions ?? [], limitations: artifact.provenance?.limitations ?? [],
      }));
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
  };
  return adapter satisfies DidrahAdapter;
}

export const apiAdapter = createDidrahAdapter(projectApiBaseUrl);
