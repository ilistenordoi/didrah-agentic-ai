import { createApiRequest, DidrahApiError } from './api-http';
import { projectApiBaseUrl } from './project-api';

export type ProjectFileType = 'xlsx' | 'csv' | 'pdf' | 'docx' | 'txt' | 'md';
export type ProjectFileStatus = 'uploaded' | 'processing' | 'processed' | 'failed';

export interface ProjectFile {
  id: string;
  projectId: string;
  originalFilename: string;
  fileType: ProjectFileType;
  sizeBytes: number;
  uploadedAt: string;
  status: ProjectFileStatus;
}


export interface DatasetSummary {
  id: string; projectId: string; fileId: string; sheetIndex: number; sheetName: string | null;
  rowCount: number; columnCount: number; nullCount: number; duplicateRowCount: number;
  columns: { name: string; sourceColumnIndex: number; dataType: string; nullCount: number }[];
  observations: { code: string; row?: number; column?: number; name?: string }[];
  concerns: { code: string; column?: number; types?: string[] }[];
  processedAt: string; outcome: string;
}

export interface DocumentExtraction {
  id: string | null;
  projectId: string;
  fileId: string;
  method: 'standard' | 'ocr';
  status: 'not_extracted' | 'extracted' | 'empty' | 'failed';
  qualityStatus: 'unverified' | 'needs_review';
  qualityWarnings: string[];
  errorCode: string | null;
  extractedAt: string | null;
  segmentCount: number;
  segments: {
    id: string; projectId: string; fileId: string; ordinal: number;
    pageNumber: number | null; startLine: number | null; endLine: number | null;
    text: string; status: string; extractedAt: string;
  }[];
}

const supportedTypes: ProjectFileType[] = ['xlsx', 'csv', 'pdf', 'docx', 'txt', 'md'];
const statuses: ProjectFileStatus[] = ['uploaded', 'processing', 'processed', 'failed'];

function isProjectFile(value: unknown): value is ProjectFile {
  if (typeof value !== 'object' || value === null) return false;
  const file = value as Partial<ProjectFile>;
  return typeof file.id === 'string' && typeof file.projectId === 'string' &&
    typeof file.originalFilename === 'string' && supportedTypes.includes(file.fileType as ProjectFileType) &&
    typeof file.sizeBytes === 'number' && Number.isFinite(file.sizeBytes) &&
    typeof file.uploadedAt === 'string' && statuses.includes(file.status as ProjectFileStatus);
}

export function createProjectFileApi(baseUrl: string, fetcher: typeof fetch = fetch) {
  const request = createApiRequest(baseUrl, fetcher);

  return {
    async readiness(projectId: string, fileId: string) {
      const body = await request<unknown>(`projects/${encodeURIComponent(projectId)}/files/${encodeURIComponent(fileId)}/readiness`, { method: 'POST' }, 25000);
      if (typeof body !== 'object' || body === null || !('projectId' in body) || body.projectId !== projectId ||
          !('fileId' in body) || body.fileId !== fileId || !('status' in body) ||
          (body.status !== 'qualified' && body.status !== 'clarification_required') ||
          !('tables' in body) || !Array.isArray(body.tables)) {
        throw new DidrahApiError('گزارش آمادگی با فایل پروژه سازگار نیست.', 502, 'invalid_response');
      }
      return { status: body.status, tableCount: body.tables.length };
    },
    async extraction(projectId: string, fileId: string, method: 'standard' | 'ocr' = 'standard'): Promise<DocumentExtraction> {
      return request<DocumentExtraction>(`projects/${encodeURIComponent(projectId)}/files/${encodeURIComponent(fileId)}/extraction${method === 'ocr' ? '?method=ocr' : ''}`);
    },
    async extract(projectId: string, fileId: string, method: 'standard' | 'ocr' = 'standard'): Promise<DocumentExtraction> {
      return request<DocumentExtraction>(`projects/${encodeURIComponent(projectId)}/files/${encodeURIComponent(fileId)}/extract${method === 'ocr' ? '?method=ocr' : ''}`, { method: 'POST' });
    },
    async datasets(projectId: string, fileId: string): Promise<DatasetSummary[]> {
      return request<DatasetSummary[]>(`projects/${encodeURIComponent(projectId)}/files/${encodeURIComponent(fileId)}/datasets`);
    },
    async process(projectId: string, fileId: string): Promise<DatasetSummary[]> {
      return request<DatasetSummary[]>(`projects/${encodeURIComponent(projectId)}/files/${encodeURIComponent(fileId)}/process`, { method: 'POST' });
    },
    async prepare(projectId: string, file: ProjectFile): Promise<void> {
      if (file.projectId !== projectId) {
        throw new DidrahApiError('فایل به پروژه انتخاب‌شده تعلق ندارد.', 0, 'invalid_response');
      }
      if (file.fileType === 'csv' || file.fileType === 'xlsx') {
        const datasets = await request<DatasetSummary[]>(
          `projects/${encodeURIComponent(projectId)}/files/${encodeURIComponent(file.id)}/process`, { method: 'POST' });
        if (!Array.isArray(datasets) || !datasets.length) {
          throw new DidrahApiError('داده خوانایی در فایل پیدا نشد.', 422, 'empty_dataset');
        }
        return;
      }
      const result = await request<DocumentExtraction>(
        `projects/${encodeURIComponent(projectId)}/files/${encodeURIComponent(file.id)}/extract`, { method: 'POST' });
      if (result?.status !== 'extracted') {
        throw new DidrahApiError('متن خوانایی در فایل پیدا نشد.', 422, 'empty_extraction');
      }
    },
    async list(projectId: string): Promise<ProjectFile[]> {
      const body = await request<unknown>(`projects/${encodeURIComponent(projectId)}/files`);
      if (!Array.isArray(body) || !body.every(file => isProjectFile(file) && file.projectId === projectId)) {
        throw new DidrahApiError('فهرست فایل‌های دریافتی از backend معتبر نیست.', 502, 'invalid_response');
      }
      return body;
    },
    async upload(projectId: string, file: File): Promise<ProjectFile> {
      const data = new FormData();
      data.append('upload', file, file.name);
      const body = await request<unknown>(`projects/${encodeURIComponent(projectId)}/files`, {
        method: 'POST',
        body: data,
      });
      if (!isProjectFile(body) || body.projectId !== projectId) {
        throw new DidrahApiError('اطلاعات فایل با پروژه انتخاب‌شده سازگار نیست.', 502, 'invalid_response');
      }
      return body;
    },
  };
}

export const projectFileApi = createProjectFileApi(projectApiBaseUrl);
