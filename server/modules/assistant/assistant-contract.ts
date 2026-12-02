import { z } from "zod";
import { roleHasPermission } from "@shared/planning-permissions";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_ASSISTANT_PERIOD_DAYS = 92;
const MAX_ASSISTANT_QUESTION_LENGTH = 2_000;

export const assistantModules = {
  opt: {
    title: "Аналитика оптовых продаж", permission: "opt.view", reportUrl: "/reports/analytics",
    metrics: "количество операций, выручка, прибыль, объём в тоннах и средняя маржа",
  },
  refueling: {
    title: "Аналитика заправок", permission: "refueling.view", reportUrl: "/reports/analytics",
    metrics: "количество операций, выручка, прибыль, объём в тоннах и средняя маржа",
  },
  abroad: {
    title: "Зарубежные заправки", permission: "abroad.view", reportUrl: "/abroad",
    metrics: "количество операций, выручка и прибыль в долларах США, объём в тоннах и средняя маржа",
  },
  cashflow: {
    title: "Денежный поток", permission: "finance.view", reportUrl: "/finance/cashflow",
    metrics: "количество операций, поступления, расходы и чистый денежный поток",
  },
  warehouse: {
    title: "Движение запасов", permission: "warehouses.view", reportUrl: "/warehouses",
    metrics: "количество движений, приход, расход и чистое изменение объёма в тоннах",
  },
  planning: {
    title: "Базовый план объёмов", permission: "planning-monthly.view", reportUrl: "/planning",
    metrics: "количество записей базового плана, план поступлений, план расходов и чистый план в тоннах",
  },
  budget: {
    title: "Бюджет доходов и расходов", permission: "budget.view", reportUrl: "/reports/budget",
    metrics: "количество месяцев, объём продаж, выручка, расходы и чистая прибыль",
  },
  exchange: {
    title: "Сделки биржи", permission: "exchange-deals.view", reportUrl: "/exchange-deals",
    metrics: "количество сделок, объём в тоннах, стоимость сделок и средняя цена за тонну",
  },
} as const;

export type AssistantModule = keyof typeof assistantModules;

export function isRealIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export const assistantQuestionSchema = z.object({
  question: z.string().trim().min(3).max(MAX_ASSISTANT_QUESTION_LENGTH),
}).strict();

export const analyticsSummaryToolInputSchema = z.object({
  module: z.enum(["opt", "refueling", "abroad", "cashflow", "warehouse", "planning", "budget", "exchange"]),
  startDate: z.string().refine(isRealIsoDate, "Укажите существующую дату в формате ГГГГ-ММ-ДД"),
  endDate: z.string().refine(isRealIsoDate, "Укажите существующую дату в формате ГГГГ-ММ-ДД"),
}).strict().superRefine((value, context) => {
  if (value.startDate > value.endDate) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Начало периода не может быть позже окончания",
      path: ["startDate"],
    });
    return;
  }

  const start = Date.parse(`${value.startDate}T00:00:00.000Z`);
  const end = Date.parse(`${value.endDate}T00:00:00.000Z`);
  const days = Math.floor((end - start) / 86_400_000) + 1;
  if (days > MAX_ASSISTANT_PERIOD_DAYS) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: `Период не может превышать ${MAX_ASSISTANT_PERIOD_DAYS} дней`,
      path: ["endDate"],
    });
  }
});

export const assistantToolNameSchema = z.literal("get_analytics_summary");

export function getPermittedAssistantModules(
  roleName: string | undefined,
  permissions: string[] | null | undefined,
): AssistantModule[] {
  if (roleName === "Админ" || roleName === "Ген.дир") return Object.keys(assistantModules) as AssistantModule[];
  return (Object.keys(assistantModules) as AssistantModule[]).filter((module) =>
    module === "planning"
      ? roleHasPermission(permissions, assistantModules[module].permission)
      : permissions?.includes(assistantModules[module].permission) ?? false,
  );
}

export const assistantLimits = {
  maxPeriodDays: MAX_ASSISTANT_PERIOD_DAYS,
  maxQuestionLength: MAX_ASSISTANT_QUESTION_LENGTH,
  maxToolCalls: 1,
} as const;
