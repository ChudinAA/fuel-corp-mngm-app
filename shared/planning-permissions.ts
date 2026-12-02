export const LEGACY_PLANNING_VIEW_PERMISSION = "planning.view";

export const PLANNING_PAGE_PERMISSION_MODULES = {
  monthly: "planning-monthly",
  budget: "budget",
  logistics: "planning-logistics",
} as const;

export const PLANNING_PAGE_VIEW_PERMISSIONS = [
  `${PLANNING_PAGE_PERMISSION_MODULES.monthly}.view`,
  `${PLANNING_PAGE_PERMISSION_MODULES.budget}.view`,
  `${PLANNING_PAGE_PERMISSION_MODULES.logistics}.view`,
] as const;

export const PLANNING_PAGE_VIEW_ONLY_MODULES = [
  PLANNING_PAGE_PERMISSION_MODULES.monthly,
  PLANNING_PAGE_PERMISSION_MODULES.logistics,
] as const;

const planningPageViewPermissionSet = new Set<string>(PLANNING_PAGE_VIEW_PERMISSIONS);

/**
 * Old planning.view grants all three planning pages during the compatibility period.
 */
export function roleHasPermission(
  permissions: readonly string[] | null | undefined,
  permission: string,
): boolean {
  if (!permissions) return false;
  if (permissions.includes(permission)) return true;
  return planningPageViewPermissionSet.has(permission)
    && permissions.includes(LEGACY_PLANNING_VIEW_PERMISSION);
}

/**
 * When a legacy role is saved, replace its broad view grant with explicit page grants.
 */
export function expandLegacyPlanningViewPermission(
  permissions: readonly string[] | null | undefined,
): string[] | null | undefined {
  if (!permissions?.includes(LEGACY_PLANNING_VIEW_PERMISSION)) return permissions as string[] | null | undefined;
  const expanded = new Set(permissions);
  expanded.delete(LEGACY_PLANNING_VIEW_PERMISSION);
  for (const permission of PLANNING_PAGE_VIEW_PERMISSIONS) expanded.add(permission);
  return [...expanded];
}
