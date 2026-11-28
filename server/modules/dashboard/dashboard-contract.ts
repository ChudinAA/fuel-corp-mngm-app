import { z } from "zod";

const widgetKeySchema = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,79}$/);
const idSchema = z.string().min(1).max(120);
const layoutItemSchema = z.object({
  i: idSchema,
  x: z.number().int().min(0).max(11),
  y: z.number().int().min(0).max(500),
  w: z.number().int().min(1).max(12),
  h: z.number().int().min(1).max(30),
  minW: z.number().int().min(1).max(12).optional(),
  minH: z.number().int().min(1).max(30).optional(),
}).strict();

const widgetInstanceSchema = z.object({
  id: idSchema,
  widgetKey: widgetKeySchema,
  x: z.number().int().min(0).max(11),
  y: z.number().int().min(0).max(500),
  w: z.number().int().min(1).max(12),
  h: z.number().int().min(1).max(30),
  config: z.record(z.unknown()).optional(),
}).strict();

export const dashboardConfigurationInputSchema = z.object({
  layout: z.array(layoutItemSchema).max(100),
  widgets: z.array(widgetInstanceSchema).max(100),
}).strict().superRefine(({ layout, widgets }, context) => {
  const widgetIds = new Set<string>();
  for (const [index, widget] of widgets.entries()) {
    if (widgetIds.has(widget.id)) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "ID виджетов должны быть уникальными", path: ["widgets", index, "id"] });
    }
    widgetIds.add(widget.id);
  }
  const layoutIds = new Set<string>();
  for (const [index, item] of layout.entries()) {
    if (layoutIds.has(item.i)) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "ID элементов сетки должны быть уникальными", path: ["layout", index, "i"] });
    }
    layoutIds.add(item.i);
  }
  if (widgetIds.size !== layoutIds.size || [...widgetIds].some((id) => !layoutIds.has(id))) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Сетка и список виджетов должны совпадать" });
  }
});

const BUILTIN_WIDGET_PERMISSIONS: Record<string, string[]> = {
  opt_stats: ["opt.view"],
  refueling_stats: ["refueling.view"],
  profit_month: ["opt.view", "refueling.view"],
  warehouse_alerts: ["warehouses.view"],
  recent_operations: ["opt.view", "refueling.view", "movement.view"],
  warehouse_balances: ["warehouses.view"],
  week_stats: ["opt.view", "refueling.view"],
  opt_summary: ["opt.view"],
  refueling_summary: ["refueling.view"],
};

export function widgetRequiredPermissions(widgetKey: string, configured?: string[] | null): string[] {
  return [...new Set([...(BUILTIN_WIDGET_PERMISSIONS[widgetKey] ?? []), ...(configured ?? [])])];
}

export function hasWidgetPermissions(
  requiredPermissions: string[] | null | undefined,
  userPermissions: string[],
  isSuperuser = false,
): boolean {
  if (isSuperuser) return true;
  if (!requiredPermissions?.length) return false;
  return requiredPermissions.every((permission) => userPermissions.includes(permission));
}

export function filterDashboardConfiguration<T extends {
  widgets: Array<{ id: string; widgetKey: string }>;
  layout: Array<{ i: string }>;
}>(configuration: T, allowedWidgetKeys: Set<string>): T {
  const widgets = configuration.widgets.filter((widget) => allowedWidgetKeys.has(widget.widgetKey));
  const visibleIds = new Set(widgets.map((widget) => widget.id));
  return {
    ...configuration,
    widgets,
    layout: configuration.layout.filter((item) => visibleIds.has(item.i)),
  };
}
