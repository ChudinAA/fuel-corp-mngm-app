import { z } from "zod";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_ASSISTANT_PERIOD_DAYS = 92;
const MAX_ASSISTANT_QUESTION_LENGTH = 2_000;

export function isRealIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export const assistantQuestionSchema = z.object({
  question: z.string().trim().min(3).max(MAX_ASSISTANT_QUESTION_LENGTH),
}).strict();

export const analyticsSummaryToolInputSchema = z.object({
  module: z.enum(["opt", "refueling"]),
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
): Array<"opt" | "refueling"> {
  if (roleName === "Админ" || roleName === "Ген.дир") return ["opt", "refueling"];
  const available = new Set(permissions ?? []);
  return (["opt", "refueling"] as const).filter((module) =>
    available.has(`${module}.view`),
  );
}

export const assistantLimits = {
  maxPeriodDays: MAX_ASSISTANT_PERIOD_DAYS,
  maxQuestionLength: MAX_ASSISTANT_QUESTION_LENGTH,
  maxToolCalls: 1,
} as const;
