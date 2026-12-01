import { z } from "zod";
const customWidgetRangeSchema = z.enum(["week", "month", "quarter", "custom"]);

export const CUSTOM_WIDGET_VISUALIZATIONS = ["kpi", "line", "bar", "table"] as const;
export type CustomWidgetVisualization = typeof CUSTOM_WIDGET_VISUALIZATIONS[number];

export const CUSTOM_WIDGET_METRICS = [
  {
    key: "opt.operation_count",
    label: "ОПТ: количество сделок",
    module: "opt",
    unit: "шт.",
    periodType: "period",
    requiredPermissions: ["opt.view"],
  },
  {
    key: "opt.revenue",
    label: "ОПТ: выручка",
    module: "opt",
    unit: "₽",
    periodType: "period",
    requiredPermissions: ["opt.view"],
  },
  {
    key: "opt.profit",
    label: "ОПТ: прибыль",
    module: "opt",
    unit: "₽",
    periodType: "period",
    requiredPermissions: ["opt.view"],
  },
  {
    key: "opt.volume_tonnes",
    label: "ОПТ: объём",
    module: "opt",
    unit: "т",
    periodType: "period",
    requiredPermissions: ["opt.view"],
  },
  {
    key: "refueling.operation_count",
    label: "Заправки: количество операций",
    module: "refueling",
    unit: "шт.",
    periodType: "period",
    requiredPermissions: ["refueling.view"],
  },
  {
    key: "refueling.revenue",
    label: "Заправки: выручка",
    module: "refueling",
    unit: "₽",
    periodType: "period",
    requiredPermissions: ["refueling.view"],
  },
  {
    key: "refueling.profit",
    label: "Заправки: прибыль",
    module: "refueling",
    unit: "₽",
    periodType: "period",
    requiredPermissions: ["refueling.view"],
  },
  {
    key: "refueling.volume_tonnes",
    label: "Заправки: объём",
    module: "refueling",
    unit: "т",
    periodType: "period",
    requiredPermissions: ["refueling.view"],
  },
  {
    key: "warehouse.stock_tonnes",
    label: "Склады: текущий остаток",
    module: "warehouse",
    unit: "т",
    periodType: "snapshot",
    requiredPermissions: ["warehouses.view"],
  },
  {
    key: "warehouse.stock_kerosene_tonnes",
    label: "Склады: остаток керосина",
    module: "warehouse",
    unit: "т",
    periodType: "snapshot",
    requiredPermissions: ["warehouses.view"],
  },
  {
    key: "warehouse.stock_pvkj_tonnes",
    label: "Склады: остаток ПВКЖ",
    module: "warehouse",
    unit: "т",
    periodType: "snapshot",
    requiredPermissions: ["warehouses.view"],
  },
  {
    key: "logistics.delivery_count",
    label: "Перевозка: количество операций",
    module: "logistics",
    unit: "шт.",
    periodType: "period",
    requiredPermissions: ["transportation.view"],
  },
  {
    key: "logistics.delivery_volume_tonnes",
    label: "Перевозка: объём",
    module: "logistics",
    unit: "т",
    periodType: "period",
    requiredPermissions: ["transportation.view"],
  },
] as const;

export type CustomWidgetMetric = typeof CUSTOM_WIDGET_METRICS[number];

export const customWidgetConfigSchema = z.object({
  range: customWidgetRangeSchema.optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  basisId: z.string().uuid().optional(),
  groupBy: z.enum(["day", "week", "month"]).optional(),
  warehouseIds: z.array(z.string().uuid()).max(500).refine(
    (ids) => new Set(ids).size === ids.length,
    "Склады не должны повторяться",
  ).optional(),
}).strict().superRefine((value, context) => {
  if (Boolean(value.from) !== Boolean(value.to)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Укажите обе даты периода" });
  }
  if (value.from && value.to) {
    if (value.from > value.to) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "Начало периода не может быть позже окончания" });
    }
    const start = Date.parse(`${value.from}T00:00:00.000Z`);
    const end = Date.parse(`${value.to}T00:00:00.000Z`);
    if (!Number.isFinite(start) || new Date(start).toISOString().slice(0, 10) !== value.from
      || !Number.isFinite(end) || new Date(end).toISOString().slice(0, 10) !== value.to) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "Укажите корректные даты" });
    } else if ((end - start) / 86_400_000 > 365) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "Период не может превышать 366 дней" });
    }
    if (value.range && value.range !== "custom") {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "Для диапазона дат выберите пользовательский период" });
    }
  } else if (value.range === "custom") {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Для пользовательского периода укажите даты" });
  }
});

export const customWidgetDefinitionInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).optional().nullable(),
  metricKey: z.string().min(1).max(80),
  visualization: z.enum(CUSTOM_WIDGET_VISUALIZATIONS),
  defaultConfig: customWidgetConfigSchema.default({ range: "month", groupBy: "day" }),
}).strict();

export const customWidgetPreviewInputSchema = z.object({
  metricKey: z.string().min(1).max(80),
  visualization: z.enum(CUSTOM_WIDGET_VISUALIZATIONS),
  config: customWidgetConfigSchema.default({ range: "month", groupBy: "day" }),
}).strict();

export function getCustomWidgetMetric(metricKey: string): CustomWidgetMetric | undefined {
  return CUSTOM_WIDGET_METRICS.find((metric) => metric.key === metricKey);
}

export function getCustomWidgetKey(id: string, module: "opt" | "refueling" | "warehouse" | "logistics") {
  return `custom-${module}-${id}`;
}

export function getCustomWidgetId(widgetKey: string) {
  const match = /^custom-(?:opt|refueling|warehouse|logistics)-([0-9a-f-]{36})$/i.exec(widgetKey);
  return match?.[1];
}
