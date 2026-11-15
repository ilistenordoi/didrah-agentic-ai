import { createApiRequest, DidrahApiError } from './api-http';

export interface ConsultationAlternative {
  title: string;
  description: string;
  rationale: string;
  citedSourceIds: string[];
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
  strategicAssessment: string;
  evidence: ConsultationEvidence[];
  inferences: string[];
  alternatives: ConsultationAlternative[];
  assumptions: string[];
  missingInformation: string[];
  limitations: string[];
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

function invalidResponse(): never {
  throw new DidrahApiError('پاسخ مشاوره یا تصمیم از backend ناقص یا نامعتبر است.', 502, 'invalid_response');
}

function readAlternative(value: unknown): ConsultationAlternative {
  if (!isObject(value) || !isString(value.title) || !isString(value.description) ||
      !isString(value.rationale) || !isStringArray(value.citedSourceIds) || !isStringArray(value.risks)) {
    return invalidResponse();
  }
  return value as unknown as ConsultationAlternative;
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

export function parseStrategyConsultation(value: unknown, projectId: string): StrategyConsultation {
  if (!isObject(value) || !isString(value.strategicAssessment) ||
      !Array.isArray(value.evidence) || !isStringArray(value.inferences) ||
      !Array.isArray(value.alternatives) || value.alternatives.length < 1 ||
      !isStringArray(value.assumptions) || !isStringArray(value.missingInformation) ||
      !isStringArray(value.limitations)) {
    return invalidResponse();
  }
  return {
    strategicAssessment: value.strategicAssessment,
    evidence: value.evidence.map(item => readEvidence(item, projectId)),
    inferences: value.inferences,
    alternatives: value.alternatives.map(readAlternative),
    assumptions: value.assumptions,
    missingInformation: value.missingInformation,
    limitations: value.limitations,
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

export function createStrategyApi(baseUrl: string, fetcher: typeof fetch = fetch) {
  const request = createApiRequest(baseUrl, fetcher);
  return {
    async consult(projectId: string, question: string): Promise<StrategyConsultation> {
      const body = await request<unknown>(`projects/${encodeURIComponent(projectId)}/strategy/consult`, {
        method: 'POST', body: JSON.stringify({ question }),
      });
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
