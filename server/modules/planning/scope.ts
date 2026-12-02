import { and, eq, isNull } from "drizzle-orm";
import { db } from "../../db";
import { planningScenarios } from "@shared/schema";

export class PlanningScopeError extends Error {}

export function planningMonth(date: string) {
  const value = date.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString().slice(0, 10) !== value) {
    throw new PlanningScopeError("Некорректная дата планирования");
  }
  const [year, month] = value.split("-").map(Number);
  return {
    periodFrom: `${value.slice(0, 7)}-01`,
    periodTo: new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10),
  };
}

/** Legacy unbound scenarios remain usable, but never infer ownership of old rows. */
export async function validatePlanningScope(data: {
  scenarioId?: string | null; date?: string; periodFrom?: string | null; periodTo?: string | null;
}) {
  if (data.date) planningMonth(data.date);
  if (data.periodFrom && data.periodTo) {
    const month = planningMonth(data.periodFrom);
    if (data.periodFrom.slice(0, 10) !== month.periodFrom ||
        data.periodTo.slice(0, 10) !== month.periodTo) {
      throw new PlanningScopeError("Период должен охватывать один календарный месяц");
    }
  }
  if (!data.scenarioId) return;
  const [scenario] = await db.select().from(planningScenarios).where(and(
    eq(planningScenarios.id, data.scenarioId), isNull(planningScenarios.deletedAt),
  ));
  if (!scenario) throw new PlanningScopeError("Сценарий не найден");
  const from = (data.date || data.periodFrom)?.slice(0, 10);
  const to = (data.date || data.periodTo)?.slice(0, 10);
  if (scenario.periodFrom && from && to &&
      (from < scenario.periodFrom.slice(0, 10) || to > scenario.periodTo!.slice(0, 10))) {
    throw new PlanningScopeError("Дата или период не принадлежит выбранному сценарию");
  }
}

export function preservePlanningScope(existing: any, patch: any) {
  if ("scenarioId" in patch && (patch.scenarioId || null) !== (existing.scenarioId || null)) {
    throw new PlanningScopeError("Нельзя переносить запись в другой сценарий");
  }
  for (const field of ["date", "periodFrom", "periodTo"]) {
    if (patch[field] && existing[field] &&
        patch[field].slice(0, 7) !== existing[field].slice(0, 7)) {
      throw new PlanningScopeError("Нельзя переносить запись в другой месяц");
    }
  }
}
