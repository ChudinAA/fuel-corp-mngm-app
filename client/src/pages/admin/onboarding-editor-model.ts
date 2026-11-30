export interface OnboardingStepDraft {
  id: string;
  target: string;
  title: string;
  description: string;
  requiredPermission?: string;
  requiredPermissions?: string[];
}

export interface OnboardingPermissionChoice {
  value: string;
  label: string;
  section: string;
  deprecated?: boolean;
}

export interface OnboardingTargetChoice {
  target: string;
  label: string;
  section: string;
  description: string;
  permissions: OnboardingPermissionChoice[];
}

export interface OnboardingEditorCatalog {
  targets: OnboardingTargetChoice[];
  permissions: OnboardingPermissionChoice[];
}

export interface OnboardingRoleAccess {
  roleName: string;
  rolePermissions: string[];
}

export function getStepPermissions(step: OnboardingStepDraft): string[] {
  return [...new Set([
    ...(step.requiredPermissions ?? []),
    ...(step.requiredPermission ? [step.requiredPermission] : []),
  ])];
}

export function getStepCatalogError(
  step: OnboardingStepDraft,
  catalog: OnboardingEditorCatalog | undefined,
): string | null {
  if (!catalog) return null;
  const target = catalog.targets.find((candidate) => candidate.target === step.target);
  if (!target) return "Эта цель больше недоступна. Выберите раздел из каталога.";

  const selected = getStepPermissions(step);
  const allowed = new Set(target.permissions.map((permission) => permission.value));
  if (selected.some((permission) => !allowed.has(permission))) {
    return "Условия доступа не подходят выбранному разделу. Удалите старое условие или выберите другую цель.";
  }
  if (target.permissions.length > 0 && selected.length === 0) {
    return "Выберите хотя бы одно право, при котором шаг будет доступен.";
  }
  return null;
}

export function getStepsForRole(
  steps: OnboardingStepDraft[],
  role: OnboardingRoleAccess,
): OnboardingStepDraft[] {
  const isSuperuser = role.roleName === "Админ" || role.roleName === "Ген.дир";
  return steps.filter((step) => {
    const required = getStepPermissions(step);
    return !required.length
      || isSuperuser
      || required.some((permission) => role.rolePermissions.includes(permission));
  });
}

export function getPermissionLabel(
  permission: string,
  catalog: OnboardingEditorCatalog | undefined,
): string {
  return catalog?.permissions.find((item) => item.value === permission)?.label
    ?? "Устаревшее условие доступа";
}
