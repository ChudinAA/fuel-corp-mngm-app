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

export interface OnboardingEditorDraft {
  roleId: string;
  title: string;
  intro: string;
  steps: OnboardingStepDraft[];
  updatedAt: number;
}

export interface OnboardingDraftStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const ONBOARDING_DRAFT_STORAGE_PREFIX = "admin-onboarding-draft:";

export function createOnboardingEditorDraft(
  roleId: string,
  title: string,
  intro: string,
  steps: OnboardingStepDraft[],
  updatedAt = Date.now(),
): OnboardingEditorDraft {
  return {
    roleId,
    title,
    intro,
    steps: steps.map((step) => ({
      ...step,
      requiredPermissions: step.requiredPermissions
        ? [...step.requiredPermissions]
        : undefined,
    })),
    updatedAt,
  };
}

function isOnboardingStepDraft(value: unknown): value is OnboardingStepDraft {
  if (!value || typeof value !== "object") return false;
  const step = value as Record<string, unknown>;
  return typeof step.id === "string"
    && typeof step.target === "string"
    && typeof step.title === "string"
    && typeof step.description === "string"
    && (step.requiredPermission === undefined || typeof step.requiredPermission === "string")
    && (step.requiredPermissions === undefined
      || (Array.isArray(step.requiredPermissions)
        && step.requiredPermissions.every((permission) => typeof permission === "string")));
}

function isOnboardingEditorDraft(value: unknown): value is OnboardingEditorDraft {
  if (!value || typeof value !== "object") return false;
  const draft = value as Record<string, unknown>;
  return typeof draft.roleId === "string"
    && typeof draft.title === "string"
    && typeof draft.intro === "string"
    && Array.isArray(draft.steps)
    && draft.steps.every(isOnboardingStepDraft)
    && typeof draft.updatedAt === "number"
    && Number.isFinite(draft.updatedAt);
}

function getDraftStorageKey(roleId: string): string {
  return `${ONBOARDING_DRAFT_STORAGE_PREFIX}${encodeURIComponent(roleId)}`;
}

export function readOnboardingEditorDraft(
  storage: OnboardingDraftStorage,
  roleId: string,
): OnboardingEditorDraft | null {
  const key = getDraftStorageKey(roleId);
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isOnboardingEditorDraft(parsed) || parsed.roleId !== roleId) {
      storage.removeItem(key);
      return null;
    }
    return createOnboardingEditorDraft(
      parsed.roleId,
      parsed.title,
      parsed.intro,
      parsed.steps,
      parsed.updatedAt,
    );
  } catch {
    try {
      storage.removeItem(key);
    } catch {
      // Storage may be unavailable or read-only; the editor can still be used.
    }
    return null;
  }
}

export function writeOnboardingEditorDraft(
  storage: OnboardingDraftStorage,
  draft: OnboardingEditorDraft,
): boolean {
  try {
    storage.setItem(getDraftStorageKey(draft.roleId), JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

export function clearOnboardingEditorDraft(
  storage: OnboardingDraftStorage,
  roleId: string,
): boolean {
  try {
    storage.removeItem(getDraftStorageKey(roleId));
    return true;
  } catch {
    return false;
  }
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
