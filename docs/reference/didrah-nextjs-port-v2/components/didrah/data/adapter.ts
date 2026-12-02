import type { Domain, QuestionSummary } from "@/lib/didrah/types";
import type { ProjectData, QuestionWorkspace } from "@/lib/didrah/workspace";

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
  recordDecision(projectId: string, questionId: string, input: { optionId?: string; authored?: string; rationale: string }): Promise<void>;
  /** Human approval of the drafted artifact version. */
  approveDecision(projectId: string, questionId: string, decisionId: string): Promise<void>;

  /** Start a new run after a failure (continuation keeps previous findings and answers). */
  retryRun(projectId: string, questionId: string): Promise<void>;

  /** Save a new question. The domain comes from the manager's choice, helped by suggestDomain(). */
  createQuestion(projectId: string, input: { title: string; domainId: Domain["id"]; context?: string }): Promise<QuestionSummary>;

  /** Rule-based domain suggestion (the existing frontend already has one in lib/strategic-domains.ts). Not AI. */
  suggestDomain(text: string): { kind: "single"; domainId: Domain["id"]; reason: string } | { kind: "ambiguous"; options: Array<{ domainId: Domain["id"]; reason: string }> } | null;
}

export class NotIntegratedError extends Error {
  constructor(what: string) {
    super(`${what}: هنوز به سرویس دیدراه وصل نشده است.`);
    this.name = "NotIntegratedError";
  }
}
