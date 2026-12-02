/**
 * Production adapter skeleton. Wire each method to the app's existing typed API client and map responses into
 * lib/didrah/types.ts shapes. Until a method is wired it rejects with NotIntegratedError, and the UI shows an
 * honest error state. It must never fall back to sample data.
 *
 * Mapping notes (verify against the real contracts before wiring):
 * - loadProject: project + authorized domains (registry-backed availability), question list, decision ledger,
 *   artifact versions with review flags, sources with readiness. `activity` stays null until there is an event/audit feed.
 * - loadQuestion: latest run (state, events, limitations), clarifications, findings with statement kind
 *   (use kind "unclassified" when the backend has none), per-number provenance, persisted alternatives, decision.
 *   `evidenceLinks`/`evidenceGaps` stay null until the backend returns option↔finding links.
 * - answerClarification / retryRun: the existing clarification and linked-continuation APIs.
 * - recordDecision / approveDecision: the existing decision gating and human approval APIs.
 */
import type { DidrahAdapter } from "./adapter";
import { NotIntegratedError } from "./adapter";
import { suggestDomain } from "./suggest-domain";

const todo = (what: string) => () => Promise.reject(new NotIntegratedError(what));

export const apiAdapter: DidrahAdapter = {
  loadProject: todo("بارگذاری پروژه"),
  loadQuestion: todo("بارگذاری پرسش"),
  answerClarification: todo("ثبت پاسخ"),
  withdrawAnswer: todo("لغو پاسخ"),
  recordDecision: todo("ثبت تصمیم"),
  approveDecision: todo("تأیید"),
  retryRun: todo("اجرای دوباره"),
  createQuestion: todo("ساخت پرسش"),
  suggestDomain,
};
