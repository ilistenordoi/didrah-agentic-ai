export function toggleFileExpansion(expandedFileIds: string[], fileId: string): string[] {
  return expandedFileIds.includes(fileId)
    ? expandedFileIds.filter(id => id !== fileId)
    : [...expandedFileIds, fileId];
}
