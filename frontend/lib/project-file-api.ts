import { createApiRequest, DidrahApiError } from './api-http';
import { projectApiBaseUrl } from './project-api';

export type ProjectFileType = 'xlsx' | 'csv' | 'pdf' | 'txt' | 'md';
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

const supportedTypes: ProjectFileType[] = ['xlsx', 'csv', 'pdf', 'txt', 'md'];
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
    async datasets(projectId: string, fileId: string): Promise<DatasetSummary[]> {
      return request<DatasetSummary[]>(`projects/${encodeURIComponent(projectId)}/files/${encodeURIComponent(fileId)}/datasets`);
    },
    async process(projectId: string, fileId: string): Promise<DatasetSummary[]> {
      return request<DatasetSummary[]>(`projects/${encodeURIComponent(projectId)}/files/${encodeURIComponent(fileId)}/process`, { method: 'POST' });
    },
    async list(projectId: string): Promise<ProjectFile[]> {
      const body = await request<unknown>(`projects/${encodeURIComponent(projectId)}/files`);
      if (!Array.isArray(body) || !body.every(isProjectFile)) {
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
