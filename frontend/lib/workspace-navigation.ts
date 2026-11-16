export const workspaceStages = [
  { id: 'issue', label: 'مسئله راهبردی' },
  { id: 'evidence', label: 'داده و شواهد' },
  { id: 'consultation', label: 'مشاوره و تحلیل' },
  { id: 'decision', label: 'تصمیم مدیر' },
] as const;

export type WorkspaceStageId = (typeof workspaceStages)[number]['id'];

export function initialWorkspaceStage(question: string): WorkspaceStageId {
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
