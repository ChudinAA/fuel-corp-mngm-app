import { formatDashboardNumber } from "../dashboard-value-formatting";

export interface PlanFactPoint {
  label: string;
  plannedIncomeTonnes?: number;
  actualIncomeTonnes?: number;
  plannedExpenseTonnes?: number;
  actualExpenseTonnes?: number;
  allocatedVolumeTonnes?: number | null;
  limitVolumeTonnes?: number | null;
}

export function buildPlanFactChartData(
  series: PlanFactPoint[],
  comparisonSeries?: PlanFactPoint[],
) {
  const primaryByLabel = new Map(series.map((point) => [point.label, point]));
  const comparisonByLabel = new Map((comparisonSeries ?? []).map((point) => [point.label, point]));
  const labels = [...new Set([...series.map((point) => point.label), ...(comparisonSeries ?? []).map((point) => point.label)])];
  return labels.map((label) => {
    const current = primaryByLabel.get(label);
    const comparison = comparisonByLabel.get(label);
    return {
      label,
      plannedIncomeTonnes: current?.plannedIncomeTonnes ?? 0,
      actualIncomeTonnes: current?.actualIncomeTonnes ?? 0,
      plannedExpenseTonnes: current?.plannedExpenseTonnes ?? 0,
      actualExpenseTonnes: current?.actualExpenseTonnes ?? 0,
      allocatedVolumeTonnes: current?.allocatedVolumeTonnes ?? null,
      limitVolumeTonnes: current?.limitVolumeTonnes ?? null,
      comparisonPlannedIncomeTonnes: comparison?.plannedIncomeTonnes ?? 0,
      comparisonActualIncomeTonnes: comparison?.actualIncomeTonnes ?? 0,
      comparisonPlannedExpenseTonnes: comparison?.plannedExpenseTonnes ?? 0,
      comparisonActualExpenseTonnes: comparison?.actualExpenseTonnes ?? 0,
      incomeCompletionPercent: current?.plannedIncomeTonnes
        ? ((current.actualIncomeTonnes ?? 0) / current.plannedIncomeTonnes) * 100
        : null,
      expenseCompletionPercent: current?.plannedExpenseTonnes
        ? ((current.actualExpenseTonnes ?? 0) / current.plannedExpenseTonnes) * 100
        : null,
    };
  });
}

export function formatPlanFactTooltipValue(value: unknown, name: string) {
  const unit = name.toLocaleLowerCase("ru-RU").includes("исполнение") ? "%" : " т";
  return [`${formatDashboardNumber(value as number | string)}${unit}`, name] as const;
}
