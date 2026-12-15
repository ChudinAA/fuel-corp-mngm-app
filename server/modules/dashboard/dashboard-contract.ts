import { z } from "zod";
import { roleHasPermission } from "@shared/planning-permissions";

const widgetKeySchema = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,79}$/);
const idSchema = z.string().min(1).max(120);
const isoDateSchema = z.string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  });
const summaryRangeSchema = z.enum(["week", "month", "quarter", "custom"]);
const summaryDateFields = {
  range: summaryRangeSchema.optional(),
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
  compareFrom: isoDateSchema.optional(),
  compareTo: isoDateSchema.optional(),
  basisId: z.string().uuid().optional(),
};

function validateSummaryDateFields(
  value: { range?: string; from?: string; to?: string; compareFrom?: string; compareTo?: string },
  context: z.RefinementCtx,
) {
  const hasFrom = Boolean(value.from);
  const hasTo = Boolean(value.to);
  if (hasFrom !== hasTo) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Укажите обе даты периода" });
  }
  if (hasFrom && hasTo) {
    if (value.from! > value.to!) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "Начало периода не может быть позже окончания" });
    }
    const days = (Date.parse(`${value.to}T00:00:00.000Z`) - Date.parse(`${value.from}T00:00:00.000Z`)) / 86_400_000;
    if (days > 365) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "Период не может превышать 366 дней" });
    }
    if (value.range && value.range !== "custom") {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "Для диапазона дат выберите пользовательский период" });
    }
  } else if (value.range === "custom") {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Для пользовательского периода укажите даты начала и окончания" });
  }
  const hasCompareFrom = Boolean(value.compareFrom);
  const hasCompareTo = Boolean(value.compareTo);
  if (hasCompareFrom !== hasCompareTo) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Укажите обе даты периода сравнения" });
  }
  if (hasCompareFrom && hasCompareTo) {
    if (value.compareFrom! > value.compareTo!) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "Начало периода сравнения не может быть позже окончания" });
    }
    const days = (Date.parse(`${value.compareTo}T00:00:00.000Z`) - Date.parse(`${value.compareFrom}T00:00:00.000Z`)) / 86_400_000;
    if (days > 365) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "Период сравнения не может превышать 366 дней" });
    }
  }
}

export const dashboardSummaryFilterSchema = z.object(summaryDateFields).strict()
  .superRefine(validateSummaryDateFields);

export const dashboardSummaryWidgetConfigSchema = dashboardSummaryFilterSchema;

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
  for (const [index, widget] of widgets.entries()) {
    if (widget.widgetKey !== "opt_summary" && widget.widgetKey !== "refueling_summary") continue;
    const parsedConfig = dashboardSummaryWidgetConfigSchema.safeParse(widget.config ?? {});
    if (!parsedConfig.success) {
      for (const issue of parsedConfig.error.issues) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: issue.message,
          path: ["widgets", index, "config", ...issue.path],
        });
      }
    }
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

const DISABLED_BUILTIN_WIDGET_KEYS = new Set(["warehouse_alerts"]);

export function isSupportedBuiltinWidgetKey(widgetKey: string) {
  return Object.hasOwn(BUILTIN_WIDGET_PERMISSIONS, widgetKey)
    && !DISABLED_BUILTIN_WIDGET_KEYS.has(widgetKey);
}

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
  return requiredPermissions.every((permission) => roleHasPermission(userPermissions, permission));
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
