/**
 * Domain types for the Didrah presentational layer.
 * Components receive these as props. A real integration maps API responses
 * into these shapes in an adapter; components never call the API themselves.
 * Fields marked "target" are not guaranteed by the current backend.
 */

export type DomainId =
  | "business_strategy"
  | "brand_strategy"
  | "integrated_communications"
  | "product_development"
  | "visual_identity";

export type DomainAvailability = "live" | "preview";

export interface Domain {
  id: DomainId;
  name: string; // Persian display name
  availability: DomainAvailability;
  contractNote?: string | null;
}

/** Kind of a statement. "unclassified" is the honest default when the backend gives no kind. */
export type TrustKind =
  | "fact"
  | "calculation"
  | "confirmation"
  | "assumption"
  | "interpretation" // target
  | "hypothesis" // target
  | "recommendation" // target
  | "unclassified";

export interface SourceRef {
  id: string;
  fileName: string; // original filename, never translated
  location?: string; // sheet › range, or page numbers
}

export interface Provenance {
  metric: string;
  operation: string;
  formula?: string; // shown with Latin digits
  unit: string | null;
  source: SourceRef;
  filters?: string;
  period: string | null; // Latin digits, e.g. 1404/01 – 1404/12
  coverage?: { covered: number; total: number; note?: string };
  series?: Array<{ label: string; value: number | null; group?: "a" | "b" }>;
  reconciled: boolean | null;
  raw?: Record<string, unknown>;
}

export interface NumberValue {
  id: string;
  /** How the number reads inside a Persian sentence (Persian digits). */
  readLabel: string;
  /** The checked value (Latin digits), e.g. "−18.0%". */
  checkValue: string;
  provenance: Provenance;
}

export type FindingStatus = "normal" | "provisional" | "superseded";

export interface Finding {
  id: string;
  kind: TrustKind;
  /** Text segments; a segment with numberId renders a NumberChip. */
  text: Array<{ t: string; numberId?: string }>;
  sources: SourceRef[];
  status: FindingStatus;
  provisionalReason?: string;
  validationNeed?: string;
  conflict?: string; // numerical claim conflicting with calculation provenance
  limitation?: string; // unresolved evidence limitation
  basedOn?: number; // count of findings it draws on
}

export type NeedsYouType = "unit" | "conflict" | "definition" | "domain" | "period";

export interface NeedsYouChoice {
  id: string;
  label: string;
  primary?: boolean;
}

export interface NeedsYouItem {
  id: string;
  type: NeedsYouType | null;
  responseType?: string | null;
  context: string | null; // e.g. file › sheet › column
  prompt: string;
  choices: NeedsYouChoice[];
  impact: string | null;
  /** Some resolution operations have no browser interface yet. */
  browserSupported: boolean;
  answer?: { choiceId: string; label: string; by: string; at: string };
}

export interface Criterion {
  id: string;
  label: string;
  source: "system" | "manager";
  help?: string;
}

export interface OptionCell {
  /** for system rows: display text; for manager rows: rating 1–5 or undefined */
  text?: string;
  rating?: number;
  tagKind?: TrustKind;
}

export interface StrategicOption {
  id: string;
  letter: string;
  title: string;
  summary: string;
  cells: Record<string, OptionCell>;
  evidenceWarning?: string;
  content?: { rationale?: string; risks?: string[] };
}

export type RunState = "running" | "complete" | "complete_limited" | "partial" | "failed" | "blocked";

export interface RunEvent {
  id: string;
  label: string;
  state: "done" | "active" | "waiting" | "failed";
}

export interface Run {
  id: string;
  number: number;
  startedAt: string; // Persian display
  state: RunState;
  events: RunEvent[];
  limitations: string[];
  subQuestions?: { answered: number; total: number };
}

export interface DecisionRecord {
  id: string;
  questionTitle: string;
  domainId: DomainId;
  choice: { kind: "option"; optionId: string; label: string } | { kind: "authored"; label: string };
  rationale: string | null;
  decidedBy: string | null;
  decidedAt: string;
  runNumber: number;
  evidenceCount: number | null;
  approval: "pending" | "approved";
  approvedAt?: string | null;
  version: number | null;
}

export interface ReportSection {
  key: string;
  label: string;
  kind: "fact" | "calculation" | "assumption" | "interpretation" | "recommendation";
  lines: string[];
  source_ids: string[];
  calculation_ids: string[];
}

export interface StrategicReport {
  format: "didrah-strategic-report-v1";
  sections: ReportSection[];
}

export interface ArtifactVersionDetail {
  dependencies: Array<{ upstreamId: string }>;
  events: Array<{ action: string; actorId: string; createdAt: string; detail: { reviewerNote?: string } }>;
}

export interface ArtifactVersion {
  artifactId?: string;
  artifactType?: string;
  isCurrent?: boolean;
  content?: StrategicReport;
  provenance?: {
    evidence?: Array<{ sourceId: string; fileName: string; pageNumber?: number | null; startLine?: number | null; sheetName?: string | null }>;
    calculationEvidence?: { calculationId: string; result: Record<string, unknown>; provenance: { fileName: string; sourceUnit?: string | null } } | null;
    assumptions?: string[];
    limitations?: string[];
  };
  decisionId?: string;
  id: string;
  title: string;
  version: number;
  status: "draft" | "approved" | "awaiting_review" | "needs_review" | "superseded";
  updatedAt: string;
  derivedFrom?: string; // title of the upstream artifact version
  domainId?: DomainId; // domain where this output is used
  reviewReason?: string;
  /** Key sections of the document, as structured text (never HTML). */
  sections?: Array<{ label: string; value: string; kind?: TrustKind; note?: string }>;
}

export interface QuestionSummary {
  id: string;
  title: string;
  domainId: DomainId;
  stateLabel: string;
  needsYou: number;
  updatedAt: string;
}

export type SpineSection = "overview" | "context" | "evidence" | "findings" | "options" | "decision" | "outputs";

/** The four plain-language stages a question moves through. Navigation stays non-linear. */
export type Stage = "frame" | "ground" | "weigh" | "commit";

export interface SpineItem {
  id: SpineSection;
  label: string;
  status: "done" | "open" | "attention" | "yours" | "locked";
  meta?: string;
  /** Absent for the overview, which sits above the stages. */
  stage?: Stage;
}

/**
 * Evidence map (target capability). Which findings a strategic option rests on,
 * and which evidence is missing. Draw only links the backend returns; never infer them in the UI.
 */
export interface EvidenceLink {
  findingId: string;
  optionId: string;
  relation: "supports" | "against";
}

/** Evidence the analysis needs but does not have, attached to the finding that needs it. */
export interface EvidenceGap {
  id: string;
  label: string;
  findingId: string;
}

export interface EvidenceFile {
  id: string;
  fileName: string;
  kind: "xlsx" | "csv" | "pdf" | "docx" | "txt" | "md";
  readiness: "ready" | "issues" | "checking" | "unsupported" | "unknown";
  detail: string | null;
  tables?: number;
  rows?: number;
}

export interface ChatTurn {
  id: string;
  role: "manager" | "didrah";
  text: string;
}
