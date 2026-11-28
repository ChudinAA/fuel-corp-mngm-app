import { z } from "zod";
import { isValidActivityTimeZone } from "./services/activity-time-zone";

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, "Укажите дату в формате ГГГГ-ММ-ДД");

export const activityHeartbeatSchema = z.object({
  clientId: z.string().uuid(),
}).strict();

export const activityRangeSchema = z.object({
  from: dateSchema,
  to: dateSchema,
  timeZone: z.string().min(1).max(100).default("Europe/Moscow")
    .refine(isValidActivityTimeZone, "Укажите существующий часовой пояс"),
}).strict().superRefine(({ from, to }, context) => {
  if (from > to) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Начало периода позже окончания", path: ["from"] });
    return;
  }
  const days = (Date.parse(`${to}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`)) / 86_400_000 + 1;
  if (days > 31) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Период отчёта не может превышать 31 день", path: ["to"] });
  }
});

export const activityLimits = {
  heartbeatSeconds: 60,
  idleTimeoutSeconds: 300,
  maxReportDays: 31,
} as const;
