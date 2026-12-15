export const DASHBOARD_LIVE_EVENT_WIDGETS = new Set([
  "opt_stats",
  "refueling_stats",
  "profit_month",
  "recent_operations",
  "warehouse_balances",
  "week_stats",
  "opt_summary",
  "refueling_summary",
]);

const DASHBOARD_WIDGETS_BY_ENTITY: Record<string, string[]> = {
  opt: ["opt_stats", "profit_month", "recent_operations", "week_stats", "opt_summary"],
  refueling: ["refueling_stats", "profit_month", "recent_operations", "week_stats", "refueling_summary"],
  movement: ["recent_operations"],
  "exchange-deals": ["recent_operations"],
  "equipment-movement": ["warehouse_balances"],
  "warehouses-crud": ["warehouse_balances", "warehouse_alerts"],
  "warehouses-equipment-crud": ["warehouse_balances"],
  customers: ["recent_operations"],
  suppliers: ["recent_operations"],
  bases: ["opt_summary", "refueling_summary"],
};

const CUSTOM_WIDGET_MODULE_BY_ENTITY: Record<string, string> = {
  opt: "opt",
  refueling: "refueling",
  "warehouses-crud": "warehouse",
  "warehouses-equipment-crud": "warehouse",
  "equipment-movement": "warehouse",
  transportation: "logistics",
  "logistics-directories": "logistics",
  "logistics-plan": "logistics",
  "plan-entries": "planning",
  planning: "planning",
  "exchange-advances": "exchange",
  "exchange-deals": "exchange",
  "refueling-abroad": "abroad",
};

export function dashboardWidgetQueryKeysForEntity(entity: string): string[][] {
  const keys = (DASHBOARD_WIDGETS_BY_ENTITY[entity] ?? [])
    .map((widgetKey) => [`/api/dashboard/widget/${widgetKey}`]);
  const customModule = CUSTOM_WIDGET_MODULE_BY_ENTITY[entity];
  if (customModule) keys.push(["/api/dashboard/custom-widget-data", customModule]);
  return keys;
}

export function dashboardWidgetFilterQueryKeysForEntity(entity: string): string[][] {
  if (entity !== "bases") return [];
  return [
    ["/api/dashboard/widget/opt_summary/filters"],
    ["/api/dashboard/widget/refueling_summary/filters"],
  ];
}
