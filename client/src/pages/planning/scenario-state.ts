export function resolvePlanningScenarioSelection(
  savedSelection: string | undefined,
  syncedSelection: string | null,
  availableScenarioIds: ReadonlySet<string>,
): string | null {
  if (savedSelection !== undefined) {
    if (savedSelection === "") return null;
    if (availableScenarioIds.has(savedSelection)) return savedSelection;
  }

  return syncedSelection && availableScenarioIds.has(syncedSelection)
    ? syncedSelection
    : null;
}
