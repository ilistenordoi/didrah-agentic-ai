import { createApiRequest, DidrahApiError } from './api-http';

export interface ConsultationAlternative {
  title: string;
  description: string;
  rationale: string;
  citedSourceIds: string[];
  citedCalculationIds: string[];
  risks: string[];
}

export interface ConsultationEvidence {
  sourceId: string;
  projectId: string;
  fileId: string;
  fileName: string;
  kind: 'document_passage' | 'dataset_schema';
  matchedTerms: string[];
  excerpt: string | null;
  method: string | null;
  qualityStatus: string | null;
  qualityWarnings: string[];
  pageNumber: number | null;
  startLine: number | null;
  endLine: number | null;
  sheetIndex: number | null;
  sheetName: string | null;
  rowCount: number | null;
  columnCount: number | null;
  columns: Record<string, unknown>[] | null;
  observations: Record<string, unknown>[] | null;
  concerns: Record<string, unknown>[] | null;
  verified: false;
  retrievalEligible: false;
}

export interface StrategyConsultation {
  strategicAssessment: string | null;
  evidenceAssessment: string | null;
  evidence: ConsultationEvidence[];
  contradictions: { description: string; sourceIds: string[]; calculationIds: string[] }[];
  inferences: string[];
  alternatives: ConsultationAlternative[];
  assumptions: string[];
  missingInformation: string[];
  limitations: string[];
  completenessStatus: 'complete' | 'partial';
  partialReason?: 'invalid_script' | null;
  omittedFields: string[];
  calculationEvidence: CalculationEvidence | null;
  calculationStatus: 'executed' | 'needs_clarification' | 'unsupported' | 'calculation_failed';
  calculationNotes: string[];
}

export interface CalculationRequest {
  question: string;
  fileId?: string;
  valueColumn?: string;
  groupByColumn?: string;
  comparisonColumn?: string;
}

export interface CalculationEvidence {
  calculationId: string;
  question: string;
  plan: Record<string, unknown>;
  result: Record<string, unknown>;
  provenance: Record<string, unknown>;
}

export interface CalculationOutcome {
  status: 'needs_clarification' | 'unsupported' | 'calculation_failed';
  question: string;
  reasons: string[];
  candidates: Record<string, unknown>[];
  errorCode: string | null;
}

export interface ManagerDecision {
  id: string;
  projectId: string;
  selectedAlternative: string | null;
  managerDecision: string | null;
  managerRationale: string | null;
  consultationQuestion: string | null;
  createdAt: string;
}

export interface CreateManagerDecision {
  selectedAlternative?: string;
  managerDecision?: string;
  managerRationale?: string;
  consultationQuestion?: string;
}

type JsonObject = Record<string, unknown>;
const isObject = (value: unknown): value is JsonObject => typeof value === 'object' && value !== null && !Array.isArray(value);
const isString = (value: unknown): value is string => typeof value === 'string';
const isStringArray = (value: unknown): value is string[] => Array.isArray(value) && value.every(isString);
const isNullableString = (value: unknown): value is string | null => value === null || isString(value);
const isNullableNumber = (value: unknown): value is number | null => value === null || (typeof value === 'number' && Number.isFinite(value));
const isObjectArray = (value: unknown): value is JsonObject[] => Array.isArray(value) && value.every(isObject);
const consultationFields = new Set([
  'strategic_assessment', 'inferences', 'alternatives', 'evidence_assessment', 'contradictions',
  'assumptions', 'missing_information', 'limitations', 'evidence_source_ids', 'calculation_ids',
]);

function invalidResponse(): never {
  throw new DidrahApiError('پاسخ مشاوره یا تصمیم از backend ناقص یا نامعتبر است.', 502, 'invalid_response');
}

function readAlternative(value: unknown): ConsultationAlternative {
  if (!isObject(value) || !isString(value.title) || !isString(value.description) ||
      !isString(value.rationale) || !isStringArray(value.citedSourceIds) ||
      !(value.citedCalculationIds === undefined || isStringArray(value.citedCalculationIds)) || !isStringArray(value.risks)) {
    return invalidResponse();
  }
  return { ...value, citedCalculationIds: isStringArray(value.citedCalculationIds) ? value.citedCalculationIds : [] } as unknown as ConsultationAlternative;
}

function readCalculationEvidence(value: unknown, projectId: string): CalculationEvidence | null {
  if (value === null || value === undefined) return null;
  if (!isObject(value) || !isString(value.calculationId) || !isString(value.question) ||
      !isObject(value.plan) || !isObject(value.result) || !isObject(value.provenance) ||
      value.provenance.projectId !== projectId || !isString(value.provenance.fileId) ||
      value.plan.fileId !== value.provenance.fileId || !isString(value.plan.fileName) ||
      !isString(value.provenance.fileName) || !isString(value.plan.operation) ||
      !Number.isInteger(value.provenance.usedRowCount) || Number(value.provenance.usedRowCount) < 0 ||
      !Number.isInteger(value.provenance.sourceRowCount) || Number(value.provenance.sourceRowCount) < 0 ||
      !Number.isInteger(value.provenance.matchedRowCount) || Number(value.provenance.matchedRowCount) < 0) return invalidResponse();
  return value as unknown as CalculationEvidence;
}

export function parseCalculationOutcome(value: unknown): CalculationOutcome {
  if (!isObject(value) || !['needs_clarification', 'unsupported', 'calculation_failed'].includes(String(value.status)) ||
      !isString(value.question) || !isStringArray(value.reasons) || !Array.isArray(value.candidates) ||
      !value.candidates.every(isObject) || !(value.errorCode === null || isString(value.errorCode))) return invalidResponse();
  return value as unknown as CalculationOutcome;
}

function readEvidence(value: unknown, projectId: string): ConsultationEvidence {
  if (!isObject(value) || !isString(value.sourceId) || !isString(value.projectId) ||
      value.projectId.toLowerCase() !== projectId.toLowerCase() || !isString(value.fileId) ||
      !isString(value.fileName) || (value.kind !== 'document_passage' && value.kind !== 'dataset_schema') ||
      !isStringArray(value.matchedTerms) || !isNullableString(value.excerpt) ||
      !isNullableString(value.method) || !isNullableString(value.qualityStatus) ||
      !isStringArray(value.qualityWarnings) || !isNullableNumber(value.pageNumber) ||
      !isNullableNumber(value.startLine) || !isNullableNumber(value.endLine) ||
      !isNullableNumber(value.sheetIndex) || !isNullableString(value.sheetName) ||
      !isNullableNumber(value.rowCount) || !isNullableNumber(value.columnCount) ||
      !(value.columns === null || isObjectArray(value.columns)) ||
      !(value.observations === null || isObjectArray(value.observations)) ||
      !(value.concerns === null || isObjectArray(value.concerns)) ||
      value.verified !== false || value.retrievalEligible !== false) {
    return invalidResponse();
  }
  return value as unknown as ConsultationEvidence;
}

function readContradiction(value: unknown): StrategyConsultation['contradictions'][number] {
  if (!isObject(value) || !isString(value.description) || !isStringArray(value.sourceIds) ||
      !isStringArray(value.calculationIds) || (!value.sourceIds.length && !value.calculationIds.length)) return invalidResponse();
  return value as StrategyConsultation['contradictions'][number];
}

export function parseStrategyConsultation(value: unknown, projectId: string): StrategyConsultation {
  if (!isObject(value) || !isNullableString(value.strategicAssessment) ||
      !isNullableString(value.evidenceAssessment) ||
      !Array.isArray(value.evidence) || !isStringArray(value.inferences) ||
      !Array.isArray(value.alternatives) ||
      !Array.isArray(value.contradictions) || !isStringArray(value.calculationNotes) ||
      !['executed', 'needs_clarification', 'unsupported', 'calculation_failed'].includes(String(value.calculationStatus)) ||
      !isStringArray(value.assumptions) || !isStringArray(value.missingInformation) ||
      !isStringArray(value.limitations) ||
      !['complete', 'partial'].includes(String(value.completenessStatus)) ||
      (value.partialReason != null && (value.completenessStatus !== 'partial' || value.partialReason !== 'invalid_script')) ||
      !isStringArray(value.omittedFields) ||
      value.omittedFields.some(field => !consultationFields.has(field)) ||
      new Set(value.omittedFields).size !== value.omittedFields.length ||
      (value.completenessStatus === 'complete' && (value.alternatives.length < 2 || value.omittedFields.length > 0)) ||
      (value.completenessStatus === 'complete' && !isString(value.strategicAssessment)) ||
      (value.completenessStatus === 'partial' && ((value.omittedFields.length === 0 && value.partialReason !== 'invalid_script') || value.alternatives.length === 1))) {
    return invalidResponse();
  }
  const calculationEvidence = readCalculationEvidence(value.calculationEvidence, projectId);
  const allowedCalculationIds = new Set(calculationEvidence ? [calculationEvidence.calculationId] : []);
  const alternatives = value.alternatives.map(readAlternative);
  const contradictions = value.contradictions.map(readContradiction);
  const evidence = value.evidence.map(item => readEvidence(item, projectId));
  const allowedSourceIds = new Set(evidence.map(item => item.sourceId));
  if (alternatives.some(alternative => alternative.citedCalculationIds.some(id => !allowedCalculationIds.has(id))) ||
      contradictions.some(item => item.calculationIds.some(id => !allowedCalculationIds.has(id)) ||
        item.sourceIds.some(id => !allowedSourceIds.has(id))) ||
      (value.calculationStatus === 'executed') !== (calculationEvidence !== null)) return invalidResponse();
  return {
    strategicAssessment: value.strategicAssessment,
    evidenceAssessment: value.evidenceAssessment,
    evidence,
    contradictions,
    inferences: value.inferences,
    alternatives,
    assumptions: value.assumptions,
    missingInformation: value.missingInformation,
    limitations: value.limitations,
    completenessStatus: value.completenessStatus as StrategyConsultation['completenessStatus'],
    partialReason: value.partialReason === 'invalid_script' ? value.partialReason : null,
    omittedFields: value.omittedFields,
    calculationEvidence,
    calculationStatus: value.calculationStatus as StrategyConsultation['calculationStatus'],
    calculationNotes: value.calculationNotes,
  };
}

function readDecision(value: unknown, projectId: string): ManagerDecision {
  if (!isObject(value) || !isString(value.id) || !isString(value.projectId) ||
      value.projectId.toLowerCase() !== projectId.toLowerCase() ||
      !isNullableString(value.selectedAlternative) || !isNullableString(value.managerDecision) ||
      !isNullableString(value.managerRationale) || !isNullableString(value.consultationQuestion) ||
      !isString(value.createdAt) || !Number.isFinite(Date.parse(value.createdAt)) ||
      (!value.selectedAlternative && !value.managerDecision)) {
    return invalidResponse();
  }
  return value as unknown as ManagerDecision;
}

export interface ContinuationConfirmation {
  fileId: string;
  sourceVersionId: string;
  definition: {
    sheetIndex: number; firstRow: number; headerRow: number; entity: string;
    granularity: string; rationale: string; mergeColumns: boolean;
    columns: { column: number; role: 'measure'; definition: string; unit: string;
      scale: number; aggregation: string }[];
  };
}

export interface PersistentRun {
  id: string;
  question: string;
  status: string;
  response: StrategyConsultation | null;
  errorCode: string | null;
  clarificationId: string | null;
  originRunId: string | null;
  investigation: { clarification: string | null; steps: { tool?: string; status: string; code?: string }[];
    calculations: { id: string; values: Record<string, number>; provenance: Record<string, unknown> }[] } | null;
}

function readRun(value: unknown, projectId: string): PersistentRun {
  if (!isObject(value) || !isString(value.id) || !isString(value.question) ||
      value.projectId !== projectId || !isString(value.status) || !isObject(value.results)) {
    return invalidResponse();
  }
  const response = value.results.response;
  const investigation = value.results.investigation;
  const summary = isObject(investigation) ? {
    clarification: isString(investigation.clarification) ? investigation.clarification : null,
    calculations: Array.isArray(investigation.verifiedCalculations) ? investigation.verifiedCalculations.flatMap(item => {
      if (!isObject(item) || !isString(item.executionId) || !isObject(item.result) ||
          !isObject(item.provenance) || item.provenance.projectId !== projectId) return [];
      const values = Object.fromEntries(Object.entries(item.result)
        .filter((entry): entry is [string, number] => typeof entry[1] === 'number' && Number.isFinite(entry[1])));
      return [{ id: item.executionId, values, provenance: item.provenance }];
    }) : [],
    steps: Array.isArray(investigation.steps) ? investigation.steps.flatMap(item =>
      isObject(item) && isString(item.status) ? [{
        status: item.status,
        tool: isString(item.tool) ? item.tool : undefined,
        code: isString(item.code) ? item.code : undefined,
      }] : []) : [],
  } : null;
  const clarification = value.results.clarificationRequest;
  const continuation = value.results.continuation;
  return { id: value.id, question: value.question, status: value.status, investigation: summary,
    errorCode: isString(value.errorCode) ? value.errorCode : null,
    clarificationId: isObject(clarification) && isString(clarification.id) ? clarification.id : null,
    originRunId: isObject(continuation) && isString(continuation.originRunId) ? continuation.originRunId : null,
    response: isObject(response) && 'completenessStatus' in response ? parseStrategyConsultation(response, projectId) : null };
}

export function createStrategyApi(baseUrl: string, fetcher: typeof fetch = fetch) {
  const request = createApiRequest(baseUrl, fetcher);
  const runs = (id: string) => 'projects/' + encodeURIComponent(id) + '/analysis-runs';
  return {
    async startRun(projectId: string, question: string, adaptive = false) {
      return readRun(await request<unknown>(runs(projectId), {
        method: 'POST', body: JSON.stringify({ question, ...(adaptive ? { adaptive: true } : {}) }),
      }), projectId);
    },
    async continueRun(projectId: string, runId: string, clarificationId: string, answer: string, confirmation?: ContinuationConfirmation) {
      return readRun(await request<unknown>(runs(projectId) + '/' + encodeURIComponent(runId) + '/continue', {
        method: 'POST', body: JSON.stringify({ clarificationId, answer, ...(confirmation ? { confirmation } : {}) }),
      }), projectId);
    },
    async reopenRun(projectId: string) {
      const items = await request<unknown>(runs(projectId) + '?limit=1', undefined, 12000);
      if (!Array.isArray(items)) return invalidResponse();
      if (!items.length) return null;
      const run = readRun(items[0], projectId);
      return run;
    },
    async listRuns(projectId: string) {
      const items = await request<unknown>(runs(projectId) + '?limit=20', undefined, 12000);
      if (!Array.isArray(items)) return invalidResponse();
      return items.map(item => readRun(item, projectId));
    },
    async listArtifacts(projectId: string) {
      const items = await request<unknown>('projects/' + encodeURIComponent(projectId) + '/artifacts', undefined, 12000);
      if (!Array.isArray(items)) return invalidResponse();
      return items.map(item => {
        if (!isObject(item) || item.projectId !== projectId || !isString(item.id) ||
            !isString(item.artifactType) || typeof item.currentVersion !== 'number' ||
            !Number.isInteger(item.currentVersion) || item.currentVersion < 1) return invalidResponse();
        return { id: item.id, type: item.artifactType, version: item.currentVersion };
      });
    },
    async saveRunDecision(projectId: string, runId: string, choice: number | 'custom', decision: string, rationale: string) {
      const path = runs(projectId) + '/' + encodeURIComponent(runId);
      let body: Record<string, string> = { rationale };
      if (choice === 'custom') body = { ...body, managerDecision: decision };
      else {
        const items = await request<unknown>(path + '/alternatives');
        if (!Array.isArray(items)) return invalidResponse();
        const item = items.find(value => isObject(value) && value.ordinal === choice &&
          value.runId === runId && value.projectId === projectId);
        if (!item || !isString(item.id)) return invalidResponse();
        body = { ...body, alternativeId: item.id };
      }
      await request<unknown>(path + '/decisions', { method: 'POST', body: JSON.stringify(body) });
    },
    async listRunDecisions(projectId: string): Promise<ManagerDecision[]> {
      const prefix = 'projects/' + encodeURIComponent(projectId);
      const items = await request<unknown>(prefix + '/analysis-decisions');
      if (!Array.isArray(items)) return invalidResponse();
      return items.map(item => {
        if (!isObject(item) || !isObject(item.content)) return invalidResponse();
        return readDecision({
          id: item.id, projectId: item.projectId, createdAt: item.createdAt,
          selectedAlternative: isObject(item.content.alternative) ? item.content.alternative.title : null,
          managerDecision: item.content.managerDecision ?? null,
          managerRationale: item.content.rationale ?? null,
          consultationQuestion: null,
        }, projectId);
      });
    },
    async consult(projectId: string, question: string, calculationRequest?: CalculationRequest): Promise<StrategyConsultation | CalculationOutcome> {
      const body = await request<unknown>(`projects/${encodeURIComponent(projectId)}/strategy/consult`, {
        method: 'POST', body: JSON.stringify({ question, ...(calculationRequest ? { calculationRequest } : {}) }),
      });
      if (isObject(body) && body.status !== undefined) return parseCalculationOutcome(body);
      return parseStrategyConsultation(body, projectId);
    },
    async listDecisions(projectId: string): Promise<ManagerDecision[]> {
      const body = await request<unknown>(`projects/${encodeURIComponent(projectId)}/decisions`);
      if (!Array.isArray(body)) return invalidResponse();
      return body.map(item => readDecision(item, projectId));
    },
    async createDecision(projectId: string, decision: CreateManagerDecision): Promise<ManagerDecision> {
      const body = await request<unknown>(`projects/${encodeURIComponent(projectId)}/decisions`, {
        method: 'POST', body: JSON.stringify(decision),
      });
      return readDecision(body, projectId);
    },
  };
}

export { DidrahApiError } from './api-http';
