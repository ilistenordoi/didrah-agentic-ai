type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
type Listener = () => void;

const PREFIX = 'didrah.pending-consultation.v1';
const listeners = new Map<string, Set<Listener>>();

function browserStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try { return window.sessionStorage; } catch { return null; }
}

function storageKey(projectId: string): string {
  return `${PREFIX}.${projectId}`;
}

function notify(projectId: string): void {
  listeners.get(projectId)?.forEach(listener => listener());
}

export function createQuestionHandoff(storage: StorageLike, changed: (id: string) => void = () => {}) {
  return {
    get(projectId: string): string {
      try { return storage.getItem(storageKey(projectId)) ?? ''; } catch { return ''; }
    },
    take(projectId: string): string {
      const question = this.get(projectId);
      if (question) this.clear(projectId);
      return question;
    },
    set(projectId: string, question: string): boolean {
      const clean = question.trim();
      if (!projectId || !clean) return false;
      try {
        storage.setItem(storageKey(projectId), clean);
        changed(projectId);
        return true;
      } catch { return false; }
    },
    clear(projectId: string): void {
      try { storage.removeItem(storageKey(projectId)); } catch { /* storage can be disabled */ }
      changed(projectId);
    },
  };
}

export function getPendingQuestion(projectId: string): string {
  const storage = browserStorage();
  return storage ? createQuestionHandoff(storage).get(projectId) : '';
}

export function takePendingQuestion(projectId: string): string {
  const storage = browserStorage();
  return storage ? createQuestionHandoff(storage, notify).take(projectId) : '';
}

export function setPendingQuestion(projectId: string, question: string): boolean {
  const storage = browserStorage();
  return storage ? createQuestionHandoff(storage, notify).set(projectId, question) : false;
}

export function clearPendingQuestion(projectId: string): void {
  const storage = browserStorage();
  if (storage) createQuestionHandoff(storage, notify).clear(projectId);
}

export function subscribePendingQuestion(projectId: string, listener: Listener): () => void {
  const group = listeners.get(projectId) ?? new Set<Listener>();
  group.add(listener);
  listeners.set(projectId, group);
  return () => {
    group.delete(listener);
    if (!group.size) listeners.delete(projectId);
  };
}
