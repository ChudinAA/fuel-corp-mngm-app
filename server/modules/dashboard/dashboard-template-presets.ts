import {
  getCustomWidgetMetric,
  type CustomWidgetMetric,
} from "./custom-widget-contract";
import { hasWidgetPermissions } from "./dashboard-contract";

export interface DashboardTemplateRecipe {
  key: string;
  name: string;
  description: string;
  metricKey: string;
  visualization: "kpi" | "line" | "bar" | "pie" | "table";
  defaultConfig: Record<string, unknown>;
}

export interface VirtualDashboardTemplate {
  id: string;
  name: string;
  description: string;
  category: "system" | "role";
  roleId: string | null;
  configVersion: number;
  layout: Array<{ i: string; x: number; y: number; w: number; h: number }>;
  widgets: Array<{
    id: string;
    metricKey: string;
    name: string;
    visualization: DashboardTemplateRecipe["visualization"];
    x: number;
    y: number;
    w: number;
    h: number;
    config: Record<string, unknown>;
  }>;
  recipes: DashboardTemplateRecipe[];
  isSystem: true;
  isActive: true;
  isVirtual: true;
  canDelete: false;
}

const PROFIT_DIRECTIONS = ["opt", "refueling", "abroad", "transportation"];

const RECIPE_DEFINITIONS: Array<Omit<DashboardTemplateRecipe, "defaultConfig"> & {
  defaultConfig?: Record<string, unknown>;
}> = [
  {
    key: "wholesale-performance",
    name: "Выручка ОПТ",
    description: "Динамика выручки по оптовым сделкам.",
    metricKey: "opt.revenue",
    visualization: "line",
  },
  {
    key: "refueling-performance",
    name: "Выручка заправок",
    description: "Динамика выручки по заправкам воздушных судов.",
    metricKey: "refueling.revenue",
    visualization: "line",
  },
  {
    key: "directional-profitability",
    name: "Доходность по направлениям",
    description: "Сравнение прибыли и продаж по доступным направлениям.",
    metricKey: "dashboard.directional_profitability",
    visualization: "bar",
    defaultConfig: { visibleProfitDirections: PROFIT_DIRECTIONS },
  },
  {
    key: "recent-deals",
    name: "Последние сделки",
    description: "Таблица последних операций выбранного раздела.",
    metricKey: "records.opt",
    visualization: "table",
  },
  {
    key: "recent-refuelings",
    name: "Последние заправки",
    description: "Таблица последних операций по заправкам воздушных судов.",
    metricKey: "records.refueling",
    visualization: "table",
  },
  {
    key: "warehouse-economics",
    name: "Экономика остатков",
    description: "Остатки, себестоимость, план, факт и лимиты по складам.",
    metricKey: "warehouse.monthly_stock_economics",
    visualization: "bar",
    defaultConfig: {
      productTypes: ["kerosene"],
      stockSeriesMode: "warehouse_product",
      visibleEconomyMetrics: [
        "stockTonnes",
        "averageCostPerTonne",
        "stockValue",
        "allocatedVolumeTonnes",
        "plannedIncomeTonnes",
        "plannedExpenseTonnes",
        "actualIncomeTonnes",
        "actualExpenseTonnes",
        "limitVolumeTonnes",
      ],
    },
  },
  {
    key: "warehouse-plan-fact",
    name: "План/факт складов",
    description: "Поступления и расходы по выбранным складам.",
    metricKey: "planning.plan_fact_by_warehouse",
    visualization: "bar",
    defaultConfig: { productTypes: ["kerosene"] },
  },
  {
    key: "airport-plan-fact",
    name: "План/факт аэропортов",
    description: "План и факт поступлений и расходов по аэропортам.",
    metricKey: "planning.plan_fact_by_basis",
    visualization: "bar",
    defaultConfig: { productTypes: ["kerosene"] },
  },
  {
    key: "weekly-logistics-plan",
    name: "План логистики на неделю",
    description: "Загрузка машин, объём плана и нерасписанные маршруты.",
    metricKey: "logistics.weekly_plan_summary",
    visualization: "table",
    defaultConfig: { groupBy: "week" },
  },
  {
    key: "fleet-load",
    name: "Загрузка автопарка",
    description: "Загрузка, простой, ремонт и обслуживание машин.",
    metricKey: "logistics.fleet_load_by_carrier",
    visualization: "bar",
    defaultConfig: { breakdownBy: "carrier", groupBy: "week" },
  },
  {
    key: "counterparty-margin",
    name: "Маржа по контрагентам",
    description: "Взвешенная прибыль к выручке по контрагентам.",
    metricKey: "counterparties.margin_percent",
    visualization: "bar",
    defaultConfig: { breakdownBy: "counterparty" },
  },
  {
    key: "exchange-advances",
    name: "Авансы Биржи",
    description: "Остатки авансов по карточкам.",
    metricKey: "exchange.advance_balance",
    visualization: "table",
    defaultConfig: { breakdownBy: "seller" },
  },
  {
    key: "abroad-advances",
    name: "Авансы зарубежа",
    description: "Остатки по карточкам и валютам без сложения валют.",
    metricKey: "abroad.advance_balance_by_card_currency",
    visualization: "table",
  },
];

function defaultConfigForMetric(
  metric: CustomWidgetMetric,
  config: Record<string, unknown>,
): Record<string, unknown> {
  return {
    ...(metric.periodType === "period" || metric.periodType === "records"
      ? { range: "month" }
      : {}),
    ...(metric.periodType === "period"
      ? { groupBy: metric.key.startsWith("logistics.") ? "week" : "day" }
      : {}),
    ...(metric.breakdowns.length ? { breakdownBy: metric.breakdowns[0] } : {}),
    ...(metric.periodType === "records"
      ? {
        rowLimit: 10,
        visibleFields: metric.fields?.map((field) => field.key) ?? [],
      }
      : {}),
    ...config,
  };
}

export const DASHBOARD_TEMPLATE_RECIPES: DashboardTemplateRecipe[] = RECIPE_DEFINITIONS.flatMap((definition) => {
  const metric = getCustomWidgetMetric(definition.metricKey);
  return metric
    ? [{
      ...definition,
      defaultConfig: defaultConfigForMetric(metric, definition.defaultConfig ?? {}),
    }]
    : [];
});

const SYSTEM_TEMPLATE_GROUPS = [
  {
    id: "system:operations",
    name: "Операции и доходность",
    description: "Новые настраиваемые виджеты для контроля сделок и доходности.",
    recipeKeys: [
      "wholesale-performance",
      "refueling-performance",
      "directional-profitability",
      "recent-deals",
      "recent-refuelings",
    ],
  },
  {
    id: "system:warehouse",
    name: "Складская аналитика",
    description: "Современные виджеты остатков и план/факта складов.",
    recipeKeys: ["warehouse-economics", "warehouse-plan-fact"],
  },
  {
    id: "system:planning",
    name: "Планирование и логистика",
    description: "Новые виджеты планирования, маршрутов и загрузки автопарка.",
    recipeKeys: ["airport-plan-fact", "weekly-logistics-plan", "fleet-load"],
  },
] as const;

const ROLE_DEFAULT_RECIPE_KEYS = [
  "wholesale-performance",
  "refueling-performance",
  "directional-profitability",
  "recent-deals",
  "recent-refuelings",
  "warehouse-economics",
  "warehouse-plan-fact",
  "airport-plan-fact",
  "weekly-logistics-plan",
  "fleet-load",
  "counterparty-margin",
  "exchange-advances",
  "abroad-advances",
];

function recipesForAccess(
  recipeKeys: string[],
  permissions: string[],
  isSuperuser: boolean,
): DashboardTemplateRecipe[] {
  const byKey = new Map(DASHBOARD_TEMPLATE_RECIPES.map((recipe) => [recipe.key, recipe]));
  return recipeKeys.flatMap((key) => {
    const recipe = byKey.get(key);
    const metric = recipe && getCustomWidgetMetric(recipe.metricKey);
    if (!recipe || !metric || !hasWidgetPermissions([...metric.requiredPermissions], permissions, isSuperuser)) {
      return [];
    }
    return [recipe];
  });
}

function createTemplate(
  template: {
    id: string;
    name: string;
    description: string;
    category: "system" | "role";
    roleId: string | null;
  },
  recipes: DashboardTemplateRecipe[],
): VirtualDashboardTemplate {
  const widgets = recipes.map((recipe, index) => ({
    id: `${template.id}:${recipe.key}`,
    metricKey: recipe.metricKey,
    name: recipe.name,
    visualization: recipe.visualization,
    x: 0,
    y: index * 3,
    w: 6,
    h: 3,
    config: recipe.defaultConfig,
  }));
  return {
    ...template,
    configVersion: 2,
    layout: widgets.map(({ id, x, y, w, h }) => ({ i: id, x, y, w, h })),
    widgets,
    recipes,
    isSystem: true,
    isActive: true,
    isVirtual: true,
    canDelete: false,
  };
}

export function getVirtualDashboardTemplates(
  access: { roleId: string; roleName: string; permissions: string[]; isSuperuser: boolean },
): VirtualDashboardTemplate[] {
  const systemTemplates = SYSTEM_TEMPLATE_GROUPS.flatMap((group) => {
    const recipes = recipesForAccess([...group.recipeKeys], access.permissions, access.isSuperuser);
    return recipes.length
      ? [createTemplate({ ...group, category: "system", roleId: null }, recipes)]
      : [];
  });
  const roleRecipes = recipesForAccess(
    ROLE_DEFAULT_RECIPE_KEYS,
    access.permissions,
    access.isSuperuser,
  ).slice(0, 6);
  const roleTemplate = roleRecipes.length
    ? [createTemplate({
      id: `role-default:${access.roleId}`,
      name: `Дашборд для роли «${access.roleName}»`,
      description: "Современный набор быстрых стартов, доступных по правам вашей роли.",
      category: "role",
      roleId: access.roleId,
    }, roleRecipes)]
    : [];
  return [...systemTemplates, ...roleTemplate];
}

export function getRoleDefaultRecipes(access: {
  permissions: string[];
  isSuperuser: boolean;
}): DashboardTemplateRecipe[] {
  return recipesForAccess(ROLE_DEFAULT_RECIPE_KEYS, access.permissions, access.isSuperuser).slice(0, 6);
}

export function getVirtualDashboardTemplate(
  templateId: string,
  access: { roleId: string; roleName: string; permissions: string[]; isSuperuser: boolean },
) {
  return getVirtualDashboardTemplates(access).find((template) => template.id === templateId);
}

