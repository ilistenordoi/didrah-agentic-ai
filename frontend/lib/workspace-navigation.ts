export const workspaceStages = [
  { id: 'issue', label: 'تعریف مسئله' },
  { id: 'evidence', label: 'منابع داده' },
  { id: 'consultation', label: 'یافته‌ها' },
  { id: 'alternatives', label: 'گزینه‌ها' },
  { id: 'decision', label: 'ثبت تصمیم' },
  { id: 'history', label: 'خروجی‌ها و تاریخچه' },
] as const;

export type WorkspaceStageId = (typeof workspaceStages)[number]['id'];

export function initialWorkspaceStage(question: string, urlStage?: string | null): WorkspaceStageId {
  const stage = workspaceStages.find(item => item.id === urlStage);
  if (stage) return stage.id;
  return question.trim() ? 'consultation' : 'issue';
}

/** The tab row is RTL: Left advances visually to the next tab; Right goes back. */
export function keyboardWorkspaceStage(current: WorkspaceStageId, key: string): WorkspaceStageId | null {
  const index = workspaceStages.findIndex(stage => stage.id === current);
  if (key === 'Home') return workspaceStages[0].id;
  if (key === 'End') return workspaceStages[workspaceStages.length - 1].id;
  if (key === 'ArrowLeft') return workspaceStages[(index + 1) % workspaceStages.length].id;
  if (key === 'ArrowRight') return workspaceStages[(index - 1 + workspaceStages.length) % workspaceStages.length].id;
  return null;
}

export function analysisStatusLabel(status: string) {
  const labels: Record<string, string> = {
    continued: 'ادامه یافت', pending: 'در انتظار اجرا', running: 'در حال اجرا', awaiting_clarification: 'نیازمند اطلاعات تکمیلی',
    awaiting_decision: 'آماده بررسی مدیر', partial: 'تحلیل ناقص', blocked: 'تحلیل متوقف شده',
    completed: 'تصمیم ثبت شده', failed: 'خطا در اجرای تحلیل', cancelled: 'تحلیل لغو شده',
  };
  return labels[status] ?? 'وضعیت تحلیل نامشخص';
}
