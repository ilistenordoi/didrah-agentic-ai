import type { Project, ProjectStatus, StrategyPath } from './projects';

export class ProjectApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(
    message: string,
    status: number,
    code: string,
  ) {
    super(message);
    this.name = 'ProjectApiError';
    this.status = status;
    this.code = code;
  }
}

export interface ProjectUpdateRequest {
  title?: string;
  issueDescription?: string;
  strategyPath?: StrategyPath;
  status?: ProjectStatus;
}

interface ApiErrorBody {
  error?: { code?: unknown; message?: unknown };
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

function errorMessage(code: string, status: number): string {
  if (code === 'database_unavailable' || status === 503) {
    return 'پایگاه داده یا سرویس دیدراه در دسترس نیست. اتصال backend را بررسی کنید.';
  }
  if (code === 'validation_error' || status === 422) return 'اطلاعات ارسالی معتبر نیست. شرح مسئله را بررسی کنید.';
  if (code === 'conflict' || status === 409) return 'این تغییر با اطلاعات ذخیره‌شده سازگار نیست.';
  if (status === 404) return 'پروژه موردنظر پیدا نشد.';
  return `ارتباط با سرویس دیدراه با خطا روبه‌رو شد (کد ${status}).`;
}

export function createProjectApi(baseUrl: string, fetcher: typeof fetch = fetch) {
  const normalizedBaseUrl = baseUrl.trim().replace(/\/+$/, '');

  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    if (!normalizedBaseUrl) {
      throw new ProjectApiError('نشانی API دیدراه تنظیم نشده است.', 0, 'configuration_error');
    }

    let response: Response;
    try {
      response = await fetcher(`${normalizedBaseUrl}/${path}`, {
        ...init,
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...init?.headers },
        cache: 'no-store',
      });
    } catch {
      throw new ProjectApiError(
        'به backend دیدراه وصل نشدیم. از روشن بودن سرویس API و نشانی آن مطمئن شوید.',
        0,
        'connection_error',
      );
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      body = undefined;
    }

    if (!response.ok) {
      const error = body && typeof body === 'object' ? (body as ApiErrorBody).error : undefined;
      const code = typeof error?.code === 'string' ? error.code : `http_${response.status}`;
      throw new ProjectApiError(errorMessage(code, response.status), response.status, code);
    }

    return body as T;
  }

  async function readProject(value: unknown): Promise<Project> {
    if (!isProject(value)) {
      throw new ProjectApiError('پاسخ backend با ساختار پروژه سازگار نیست.', 502, 'invalid_response');
    }
    return value;
  }

  return {
    async list(): Promise<Project[]> {
      const body = await request<unknown>('projects');
      if (!Array.isArray(body)) {
        throw new ProjectApiError('پاسخ backend برای فهرست پروژه‌ها معتبر نیست.', 502, 'invalid_response');
      }
      return Promise.all(body.map(readProject));
    },
    async get(id: string): Promise<Project> {
      const project = await readProject(await request<unknown>(`projects/${encodeURIComponent(id)}`));
      if (project.id !== id) {
        throw new ProjectApiError('پاسخ backend مربوط به این پروژه نیست.', 502, 'invalid_response');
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
