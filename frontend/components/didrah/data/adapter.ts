import type { ArtifactVersion, ArtifactVersionDetail, Domain, QuestionSummary, StrategicReport } from "../../../lib/didrah/types";
import type { ProjectData, QuestionReadiness, QuestionWorkspace, SourceAttachmentChoice, SourceSuggestion } from "../../../lib/didrah/workspace";

/**
 * The only seam between the Didrah UI and the backend.
 * Implement it over the app's existing typed API client (see api-adapter.ts). Every method either resolves with real
 * data or rejects; the UI then shows an honest error. Never resolve with sample data.
 */
export interface DidrahAdapter {
  loadProject(projectId: string): Promise<ProjectData>;
  loadQuestion(projectId: string, questionId: string): Promise<QuestionWorkspace>;

  /** Manager answers a clarification ("needs you" item). Recorded as a manager confirmation. */
  answerClarification(projectId: string, questionId: string, itemId: string, choiceId: string): Promise<void>;
  /** Withdraw an answer, if the backend allows it. Reject with a reason if not. */
  withdrawAnswer(projectId: string, questionId: string, itemId: string): Promise<void>;

  /** Record the decision on a complete run. Exactly one of optionId / authored. */
  recordDecision(projectId: string, questionId: string, input: { runId?: string; acknowledgeNewerRun?: boolean; optionId?: string; authored?: string; rationale: string }): Promise<void>;
  /** Human approval of the drafted artifact version. */
  approveDecision(projectId: string, questionId: string, decisionId: string): Promise<void>;

  /** Start a new run after a failure (continuation keeps previous findings and answers). */
  retryRun(projectId: string, questionId: string): Promise<void>;

  /** Save a new question. The domain comes from the manager's choice, helped by suggestDomain(). */
  createQuestion(projectId: string, input: { title: string; domainId: Domain["id"]; context?: string }): Promise<QuestionSummary>;

  attachSource?(projectId: string, questionId: string, fileId: string, category?: string): Promise<void>;
  loadSourceSuggestions?(projectId: string, questionId: string): Promise<SourceSuggestion[]>;
  attachSources?(projectId: string, questionId: string, sources: SourceAttachmentChoice[]): Promise<void>;
  detachSource?(projectId: string, questionId: string, fileId: string): Promise<void>;
  loadReadiness?(projectId: string, questionId: string): Promise<QuestionReadiness>;
  startAnalysis?(projectId: string, questionId: string, input?: { adaptive?: boolean; reason?: "retry" }): Promise<void>;
  continueAnalysis?(projectId: string, questionId: string, runId: string, input: { clarificationId: string; answer: string }): Promise<void>;
  approveArtifact?(projectId: string, versionId: string, reviewerNote?: string): Promise<void>;
  draftReport?(projectId: string, questionId: string): Promise<void>;
  deriveBriefs?(projectId: string, questionId: string): Promise<void>;
  loadArtifactDetail?(projectId: string, versionId: string): Promise<ArtifactVersionDetail>;
  reviseReport?(projectId: string, artifact: ArtifactVersion, content: StrategicReport, upstreamVersionIds: string[]): Promise<void>;

  /** Rule-based domain suggestion (the existing frontend already has one in lib/strategic-domains.ts). Not AI. */
  suggestDomain(text: string): { kind: "single"; domainId: Domain["id"]; reason: string } | { kind: "ambiguous"; options: Array<{ domainId: Domain["id"]; reason: string }> } | null;
}

export class NotIntegratedError extends Error {
  constructor(what: string) {
    super(`${what}: هنوز به سرویس دیدراه وصل نشده است.`);
    this.name = "NotIntegratedError";
  }
}
