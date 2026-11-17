import { createApiRequest, DidrahApiError } from './api-http';
import type { Project, ProjectStatus, StrategyPath } from './projects';

export { DidrahApiError } from './api-http';
export type { Project } from './projects';

export interface ProjectUpdateRequest {
  title?: string;
  issueDescription?: string;
  strategyPath?: StrategyPath;
  status?: ProjectStatus;
}

const strategyPaths: StrategyPath[] = [
  'brand', 'business', 'communications', 'product', 'visual-identity',
];
const projectStatuses: ProjectStatus[] = ['draft', 'in-progress', 'completed'];

function isProject(value: unknown): value is Project {
  if (typeof value !== 'object' || value === null) return false;
  const project = value as Partial<Project>;
  return typeof project.id === 'string' && typeof project.title === 'string' &&
    typeof project.issueDescription === 'string' && strategyPaths.includes(project.strategyPath as StrategyPath) &&
    projectStatuses.includes(project.status as ProjectStatus) && typeof project.createdAt === 'string' &&
    typeof project.updatedAt === 'string';
}

export function createProjectApi(baseUrl: string, fetcher: typeof fetch = fetch, listTimeoutMs = 15_000) {
  const request = createApiRequest(baseUrl, fetcher);

  function readProject(value: unknown): Project {
    if (!isProject(value)) {
      throw new DidrahApiError('پاسخ backend با ساختار پروژه سازگار نیست.', 502, 'invalid_response');
    }
    return value;
  }

  return {
    async list(): Promise<Project[]> {
      const body = await request<unknown>('projects', undefined, listTimeoutMs);
      if (!Array.isArray(body)) {
        throw new DidrahApiError('پاسخ backend برای فهرست پروژه‌ها معتبر نیست.', 502, 'invalid_response');
      }
      return body.map(readProject);
    },
    async get(id: string): Promise<Project> {
      const project = readProject(await request<unknown>(`projects/${encodeURIComponent(id)}`));
      if (project.id !== id) {
        throw new DidrahApiError('پاسخ backend مربوط به این پروژه نیست.', 502, 'invalid_response');
      }
      return project;
    },
    async create(issueDescription: string): Promise<Project> {
      return readProject(await request<unknown>('projects', {
        method: 'POST',
        body: JSON.stringify({ issueDescription }),
      }));
    },
    async update(id: string, changes: ProjectUpdateRequest): Promise<Project> {
      return readProject(await request<unknown>(`projects/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(changes),
      }));
    },
  };
}

export const projectApiBaseUrl = process.env.NEXT_PUBLIC_DIDRAH_API_URL?.trim() ?? '';
export const isBackendModeEnabled = projectApiBaseUrl.length > 0;
export const projectApi = createProjectApi(projectApiBaseUrl);
