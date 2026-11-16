export type StrategyPath = 'brand' | 'business' | 'communications' | 'product' | 'visual-identity';
export type ProjectStatus = 'draft' | 'in-progress' | 'completed';
export interface Project {
  id: string;
  title: string;
  issueDescription: string;
  strategyPath: StrategyPath;
  status: ProjectStatus;
  createdAt: string;
  updatedAt: string;
}

const STORAGE_KEY = 'didrah.projects.v1';
const PROJECTS_CHANGED_EVENT = 'didrah:projects-changed';
const EMPTY_PROJECTS: Project[] = [];
let projectsSnapshot: Project[] | undefined;
const projectListeners = new Set<() => void>();

function validProject(value: unknown): value is Project {
  if (!value || typeof value !== 'object') return false;
  const p = value as Partial<Project>;
  return typeof p.id === 'string' && typeof p.title === 'string' && typeof p.issueDescription === 'string' &&
    ['brand', 'business', 'communications', 'product', 'visual-identity'].includes(p.strategyPath ?? '') &&
    ['draft', 'in-progress', 'completed'].includes(p.status ?? '') &&
    typeof p.createdAt === 'string' && typeof p.updatedAt === 'string';
}

function readProjects(): Project[] {
  if (typeof window === 'undefined') return EMPTY_PROJECTS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY_PROJECTS;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return EMPTY_PROJECTS;
    return parsed.filter(validProject).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch {
    return EMPTY_PROJECTS;
  }
}

function getProjectsSnapshot(): Project[] {
  if (typeof window === 'undefined') return EMPTY_PROJECTS;
  projectsSnapshot ??= readProjects();
  return projectsSnapshot;
}

function getServerProjectsSnapshot(): Project[] {
  return EMPTY_PROJECTS;
}

function refreshProjects(): void {
  const nextSnapshot = readProjects();
  const currentSnapshot = projectsSnapshot ?? EMPTY_PROJECTS;
  if (JSON.stringify(nextSnapshot) === JSON.stringify(currentSnapshot)) return;
  projectsSnapshot = nextSnapshot;
  projectListeners.forEach(listener => listener());
}

function subscribeToProjects(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  projectListeners.add(listener);
  window.addEventListener('storage', handleStorageChange);
  window.addEventListener(PROJECTS_CHANGED_EVENT, handleProjectsChanged);
  return () => {
    projectListeners.delete(listener);
    if (projectListeners.size === 0) {
      window.removeEventListener('storage', handleStorageChange);
      window.removeEventListener(PROJECTS_CHANGED_EVENT, handleProjectsChanged);
    }
  };
}

function handleStorageChange(event: StorageEvent): void {
  if (event.key === STORAGE_KEY || event.key === null) refreshProjects();
}

function handleProjectsChanged(): void {
  refreshProjects();
}

/** Client-only local persistence with stable snapshots for React subscriptions. */
export const projectRepository = {
  list(): Project[] {
    return getProjectsSnapshot();
  },
  getSnapshot(id: string): Project | null {
    return getProjectsSnapshot().find(project => project.id === id) ?? null;
  },
  getServerSnapshot(): Project[] {
    return getServerProjectsSnapshot();
  },
  getServerProjectSnapshot(): null {
    return null;
  },
  subscribe(listener: () => void): () => void {
    return subscribeToProjects(listener);
  },
  get(id: string): Project | undefined {
    return getProjectsSnapshot().find(project => project.id === id);
  },
  create(issueDescription: string, projectTitle?: string): Project {
    if (typeof window === 'undefined') throw new Error('ذخیره‌سازی فقط در مرورگر در دسترس است.');
    const clean = issueDescription.trim();
    if (!clean) throw new Error('شرح مسئله نمی‌تواند خالی باشد.');
    const now = new Date().toISOString();
    const words = clean.replace(/\s+/g, ' ').split(' ');
    const title = projectTitle?.trim() || words.slice(0, 8).join(' ') + (words.length > 8 ? '…' : '');
    const project: Project = {
      id: typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      title, issueDescription: clean, strategyPath: 'brand', status: 'draft', createdAt: now, updatedAt: now,
    };
    const projects = getProjectsSnapshot();
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify([project, ...projects]));
    } catch {
      throw new Error('ذخیره پروژه انجام نشد. فضای ذخیره‌سازی مرورگر را بررسی کنید.');
    }
    window.dispatchEvent(new Event(PROJECTS_CHANGED_EVENT));
    return project;
  },
  update(id: string, changes: Pick<Partial<Project>, 'title' | 'issueDescription'>): Project {
    if (typeof window === 'undefined') throw new Error('به‌روزرسانی فقط در مرورگر در دسترس است.');
    const projects = getProjectsSnapshot();
    const existing = projects.find(project => project.id === id);
    if (!existing) throw new Error('پروژه در این مرورگر پیدا نشد.');
    const updated = { ...existing, ...changes, updatedAt: new Date().toISOString() };
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(projects.map(project => project.id === id ? updated : project)));
    } catch {
      throw new Error('به‌روزرسانی پروژه ذخیره نشد. فضای ذخیره‌سازی مرورگر را بررسی کنید.');
    }
    window.dispatchEvent(new Event(PROJECTS_CHANGED_EVENT));
    return updated;
  },
};

export const strategyPaths: { id: StrategyPath; name: string; type: 'mvp' | 'demo' }[] = [
  { id: 'business', name: 'استراتژی کسب‌وکار', type: 'demo' },
  { id: 'brand', name: 'استراتژی برند', type: 'mvp' },
  { id: 'communications', name: 'ارتباطات یکپارچه', type: 'demo' },
  { id: 'product', name: 'توسعه محصول', type: 'demo' },
  { id: 'visual-identity', name: 'استراتژی هویت بصری', type: 'demo' },
];
export function strategyName(id: StrategyPath): string { return strategyPaths.find(path => path.id === id)?.name ?? 'نامشخص'; }
export function statusName(status: ProjectStatus): string {
  return ({ draft: 'پیش‌نویس', 'in-progress': 'در حال بررسی', completed: 'تکمیل‌شده' })[status];
}
export function formatDate(value: string): string {
  try { return new Intl.DateTimeFormat('fa-IR', { dateStyle: 'long' }).format(new Date(value)); }
  catch { return 'نامشخص'; }
}
