import { roleHasPermission } from "@shared/planning-permissions";

export const ONBOARDING_TOUR_KEY = "role-platform-basics";

// Increment this when scenario wording, targets, or order changes. Progress
// rows for earlier versions are kept so users can replay the current version.
export const ONBOARDING_TOUR_VERSION = 3;

export interface OnboardingStep {
  id: string;
  target: string;
  title: string;
  description: string;
  requiredPermission?: string;
  requiredPermissions?: string[];
}

export interface OnboardingScenario {
  tourKey: string;
  version: number;
  title: string;
  intro: string;
  roleName: string | null;
  steps: OnboardingStep[];
}

interface MenuItemGuide {
  label: string;
  permission: string;
  permissionLabel?: string;
  actionPermission?: string;
}

interface MenuGroupGuide {
  id: string;
  title: string;
  target: string;
  summary: string;
  items: MenuItemGuide[];
}

const MENU_GROUPS: MenuGroupGuide[] = [
  {
    id: "operations",
    title: "Операции",
    target: "group-operations",
    summary: "Рабочие страницы для ведения основных операций.",
    items: [
      { label: "ОПТ", permission: "opt" },
      { label: "Заправка ВС", permission: "refueling" },
      { label: "Перемещение", permission: "movement" },
      { label: "Аренда СЗ", permission: "rent" },
      { label: "Перевозка", permission: "transportation" },
    ],
  },
  {
    id: "lik",
    title: "Обособленное подразделение",
    target: "group-lik",
    summary: "Операции и оборудование подразделения.",
    items: [
      { label: "Заправка ВС ОП", permission: "lik-refueling" },
      { label: "Перемещение ОП", permission: "lik-movement" },
      { label: "Средства заправки", permission: "equipment" },
    ],
  },
  {
    id: "abroad",
    title: "Зарубеж",
    target: "group-abroad",
    summary: "Разделы для зарубежных операций и авансов.",
    items: [
      { label: "Заправка ВС Зарубеж", permission: "abroad" },
      { label: "Авансы", permission: "storage-cards" },
    ],
  },
  {
    id: "exchange",
    title: "Биржа",
    target: "group-exchange",
    summary: "Сделки, авансы и справочники биржи.",
    items: [
      { label: "Сделки Биржи", permission: "exchange-deals" },
      { label: "Авансы Биржи", permission: "exchange-advances" },
      { label: "Справочники Биржи", permission: "exchange" },
    ],
  },
  {
    id: "data",
    title: "Данные",
    target: "group-data",
    summary: "Справочники и исходные данные для работы.",
    items: [
      { label: "Склады", permission: "warehouses" },
      { label: "Цены", permission: "prices" },
      { label: "Контрагенты", permission: "counterparties" },
      { label: "Доставка", permission: "delivery" },
      { label: "Справочники", permission: "directories" },
    ],
  },
  {
    id: "finance",
    title: "Финансы",
    target: "group-finance",
    summary: "Финансовые данные и платежные инструменты.",
    items: [
      { label: "Кешфлоу", permission: "finance", permissionLabel: "Финансы" },
      { label: "Платежный календарь", permission: "finance" },
      { label: "Расчет цены", permission: "finance" },
    ],
  },
  {
    id: "reports",
    title: "Отчёты",
    target: "group-reports",
    summary: "Сводная информация о работе и результатах.",
    items: [
      { label: "Текущие отчёты", permission: "reports", permissionLabel: "Отчёты" },
      { label: "Аналитические отчёты", permission: "reports" },
      { label: "Реестры", permission: "reports" },
      { label: "Госконтракты", permission: "reports" },
      { label: "Управленческий отчёт", permission: "reports" },
    ],
  },
  {
    id: "planning",
    title: "Планирование",
    target: "group-planning",
    summary: "Планы и плановые показатели.",
    items: [
      { label: "Планирование ежем.", permission: "planning-monthly", permissionLabel: "Планирование ежемесячное", actionPermission: "planning" },
      { label: "БДР", permission: "budget" },
      { label: "План Логистики", permission: "planning-logistics", actionPermission: "planning" },
    ],
  },
  {
    id: "admin",
    title: "Администрирование",
    target: "group-admin",
    summary: "Пользователи, настройки и управление доступом.",
    items: [
      { label: "Пользователи", permission: "users" },
      { label: "Роли", permission: "roles" },
      { label: "Обучение", permission: "admin", permissionLabel: "Администрирование" },
      { label: "Настройки", permission: "settings" },
      { label: "Интеграция 1С", permission: "admin" },
    ],
  },
];

export interface OnboardingEditorPermissionOption {
  value: string;
  label: string;
  section: string;
  deprecated?: boolean;
}

export interface OnboardingEditorTargetOption {
  target: string;
  label: string;
  section: string;
  description: string;
  permissions: OnboardingEditorPermissionOption[];
}

const LEGACY_PERMISSION_OPTIONS: OnboardingEditorPermissionOption[] = [
  {
    value: "widgets.view",
    label: "Виджеты",
    section: "Администрирование",
    deprecated: true,
  },
  {
    value: "planning.view",
    label: "Все страницы планирования (старое право)",
    section: "Планирование",
    deprecated: true,
  },
];

const uniquePermissions = (
  items: MenuItemGuide[],
  section: string,
): OnboardingEditorPermissionOption[] => {
  const permissions = new Map<string, OnboardingEditorPermissionOption>();
  for (const item of items) {
    const value = `${item.permission}.view`;
    if (permissions.has(value)) continue;
    permissions.set(value, {
      value,
      label: item.permissionLabel ?? item.label,
      section,
    });
  }
  return [...permissions.values()];
};

export const ONBOARDING_EDITOR_TARGETS: OnboardingEditorTargetOption[] = [
  {
    target: '[data-tour="dashboard-link"]',
    label: "Дашборд",
    section: "Навигация",
    description: "Ссылка на главную страницу приложения.",
    permissions: [],
  },
  {
    target: '[data-tour="activity-link"]',
    label: "Моё время",
    section: "Навигация",
    description: "Личный раздел с активностью на платформе.",
    permissions: [],
  },
  {
    target: '[data-tour="sidebar-toggle"]',
    label: "Кнопка бокового меню",
    section: "Навигация",
    description: "Открывает или сворачивает боковое меню, особенно полезно на узком экране.",
    permissions: [],
  },
  ...MENU_GROUPS.map((group) => ({
    target: `[data-tour="${group.target}"]`,
    label: group.title,
    section: "Разделы меню",
    description: group.summary,
    permissions: [
      ...uniquePermissions(group.items, group.title),
      ...(group.id === "planning" ? LEGACY_PERMISSION_OPTIONS.filter((permission) => permission.value === "planning.view") : []),
    ],
  })),
  {
    target: '[data-tour="training-help"]',
    label: "Кнопка «Обучение»",
    section: "Обучение",
    description: "Открывает повторное прохождение обучения.",
    permissions: [],
  },
];

export const ONBOARDING_EDITOR_PERMISSIONS: OnboardingEditorPermissionOption[] = [
  ...new Map([
    ...MENU_GROUPS.flatMap((group) => uniquePermissions(group.items, group.title)),
    ...LEGACY_PERMISSION_OPTIONS,
  ].map((permission) => [permission.value, permission])).values(),
];

export function getOnboardingStepCatalogError(step: OnboardingStep): string | null {
  const target = ONBOARDING_EDITOR_TARGETS.find((item) => item.target === step.target);
  if (!target) return "Выберите цель из каталога: сохранённая цель больше недоступна.";

  const requiredPermissions = [
    ...(step.requiredPermissions ?? []),
    ...(step.requiredPermission ? [step.requiredPermission] : []),
  ];
  const allowedPermissions = new Set(target.permissions.map((permission) => permission.value));
  if (requiredPermissions.some((permission) => !allowedPermissions.has(permission))) {
    return "Условия доступа не подходят выбранному разделу. Удалите устаревшее условие или выберите другую цель.";
  }
  if (target.permissions.length > 0 && requiredPermissions.length === 0) {
    return "Выберите хотя бы одно право, при котором шаг будет доступен.";
  }
  return null;
}

const ROLE_INTROS: Record<string, string> = {
  "Ген.дир": "Начните с общей картины и переходите к нужным рабочим разделам.",
  "Админ": "Здесь собраны основные точки входа и доступные вам настройки системы.",
  "Глав.бух": "Сценарий поможет найти финансовые данные и отчётность.",
  "Коммерческий директор": "Сценарий поможет ориентироваться в коммерческих разделах и отчётах.",
  "Руководитель проекта": "Сценарий поможет найти планирование и рабочие разделы проекта.",
  "Ведущий менеджер": "Сценарий поможет ориентироваться в разделах команды и отчётности.",
  "Руководитель подразделения": "Сценарий поможет найти доступные инструменты подразделения.",
  "Менеджер": "Сценарий поможет найти основные разделы для повседневной работы.",
  "Операционист": "Сценарий поможет найти доступные операционные разделы.",
  "Оператор подразделения": "Сценарий поможет найти операции и инструменты подразделения.",
};

const ROLE_GROUP_ORDER: Record<string, string[]> = {
  "Ген.дир": ["reports", "finance", "planning", "operations", "data"],
  "Админ": ["admin", "data", "reports", "planning", "operations"],
  "Глав.бух": ["finance", "reports", "data", "operations"],
  "Коммерческий директор": ["operations", "data", "reports", "planning", "finance"],
  "Руководитель проекта": ["planning", "operations", "data", "reports"],
  "Ведущий менеджер": ["operations", "data", "reports", "planning"],
  "Руководитель подразделения": ["planning", "operations", "lik", "data"],
  "Менеджер": ["operations", "data", "reports"],
  "Операционист": ["operations", "data", "planning"],
  "Оператор подразделения": ["lik", "operations", "data"],
};

function canAccessPermission(
  permission: string,
  roleName: string | null,
  permissions: string[],
): boolean {
  return roleName === "Админ"
    || roleName === "Ген.дир"
    || roleHasPermission(permissions, `${permission}.view`);
}

function getAvailableActions(permission: string, roleName: string | null, permissions: string[]) {
  if (roleName === "Админ" || roleName === "Ген.дир") {
    return ["создание", "изменение", "удаление", "восстановление"];
  }

  return [
    ["create", "создание"],
    ["edit", "изменение"],
    ["delete", "удаление"],
    ["restore", "восстановление"],
    ["export", "выгрузка"],
  ]
    .filter(([action]) => roleHasPermission(permissions, `${permission}.${action}`))
    .map(([, label]) => label);
}

function getOrderedGroups(roleName: string | null): MenuGroupGuide[] {
  const preferred = ROLE_GROUP_ORDER[roleName ?? ""] ?? [];
  const byId = new Map(MENU_GROUPS.map((group) => [group.id, group]));
  const orderedIds = [...preferred, ...MENU_GROUPS.map((group) => group.id)];
  return [...new Set(orderedIds)]
    .map((id) => byId.get(id))
    .filter((group): group is MenuGroupGuide => Boolean(group));
}

export function buildOnboardingScenario(
  roleName: string | null,
  rolePermissions: string[] | null | undefined,
): OnboardingScenario {
  const permissions = rolePermissions ?? [];
  const steps: OnboardingStep[] = [
    {
      id: "home",
      target: '[data-tour="dashboard-link"]',
      title: "Главная страница",
      description: "Эта ссылка возвращает на главную страницу приложения из любого раздела.",
    },
    {
      id: "activity",
      target: '[data-tour="activity-link"]',
      title: "Моё время",
      description: "В этом разделе можно посмотреть свою активность на платформе.",
    },
  ];

  for (const group of getOrderedGroups(roleName)) {
    const visibleItems = group.items
      .filter((item) => canAccessPermission(item.permission, roleName, permissions))
      .map((item) => {
        const actions = getAvailableActions(item.actionPermission ?? item.permission, roleName, permissions);
        return actions.length
          ? `${item.label} (${actions.join(", ")})`
          : `${item.label} (просмотр)`;
      });

    if (!visibleItems.length) continue;
    steps.push({
      id: `section-${group.id}`,
      target: `[data-tour="${group.target}"]`,
      title: group.title,
      description: `${group.summary} Доступные вам пункты: ${visibleItems.join("; ")}. Выберите нужную ссылку в этом разделе.`,
      requiredPermissions: group.items.map((item) => `${item.permission}.view`),
    });
  }

  steps.push({
    id: "reopen-training",
    target: '[data-tour="training-help"]',
    title: "Повторить обучение",
    description: "Откройте это меню, чтобы продолжить незавершённое обучение или пройти сценарий заново.",
  });

  const intro = ROLE_INTROS[roleName ?? ""]
    ?? "Сценарий показывает только разделы и действия, доступные вашей роли.";

  return {
    tourKey: ONBOARDING_TOUR_KEY,
    version: ONBOARDING_TOUR_VERSION,
    title: roleName ? `Обучение: ${roleName}` : "Обучение работе с приложением",
    intro,
    roleName,
    steps,
  };
}
