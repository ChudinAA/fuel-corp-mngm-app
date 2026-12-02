export interface ComparableDashboardTemplate {
  id: string;
  category: string;
  roleId?: string | null;
  configVersion?: number;
  layout: unknown[];
  widgets: unknown[];
}

function normalizeValue(value: any): any {
  if (Array.isArray(value)) return value.map(normalizeValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value).sort().map((key) => [key, normalizeValue(value[key])]),
    );
  }
  return value;
}

export function getTemplateConfigurationSignature(template: ComparableDashboardTemplate) {
  return JSON.stringify(normalizeValue({
    configVersion: template.configVersion,
    layout: template.layout,
    widgets: template.widgets,
  }));
}

export function getMatchingRoleTemplateNames(
  template: ComparableDashboardTemplate,
  roleTemplates: ComparableDashboardTemplate[],
  roleNames: ReadonlyMap<string, string>,
): string[] {
  const signature = getTemplateConfigurationSignature(template);
  return roleTemplates
    .filter((other) => other.id !== template.id
      && other.category === "role"
      && other.roleId
      && getTemplateConfigurationSignature(other) === signature)
    .map((other) => roleNames.get(other.roleId!) ?? "Роль удалена")
    .sort((a, b) => a.localeCompare(b, "ru"));
}
