export type ProjectIssueState = 'missing' | 'same_as_name' | 'described';

function normalizeForComparison(value: string): string {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

export function projectIssueState(projectName: string, issueDescription: string | null | undefined): ProjectIssueState {
  const issue = issueDescription?.trim() ?? '';
  if (!issue) return 'missing';
  if (normalizeForComparison(issue) === normalizeForComparison(projectName)) return 'same_as_name';
  return 'described';
}
