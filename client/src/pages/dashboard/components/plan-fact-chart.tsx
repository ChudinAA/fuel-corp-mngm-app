import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatDashboardNumber } from "../dashboard-value-formatting";
import { buildPlanFactChartData, formatPlanFactTooltipValue } from "./plan-fact-chart-data";
import type { PlanFactPoint } from "./plan-fact-chart-data";
import type { DashboardChartAppearance } from "../types";
export type { PlanFactPoint } from "./plan-fact-chart-data";

export const PLAN_FACT_SERIES_APPEARANCE = [
  { key: "plannedIncomeTonnes", label: "План поступлений", color: "hsl(var(--chart-1, 220 70% 50%))" },
  { key: "actualIncomeTonnes", label: "Факт поступлений", color: "hsl(var(--chart-2, 160 60% 45%))" },
  { key: "plannedExpenseTonnes", label: "План расходов", color: "hsl(var(--chart-3, 35 80% 55%))" },
  { key: "actualExpenseTonnes", label: "Факт расходов", color: "hsl(var(--chart-4, 0 70% 55%))" },
  { key: "incomeCompletionPercent", label: "Исполнение поступлений", color: "hsl(var(--chart-1, 220 70% 50%))" },
  { key: "expenseCompletionPercent", label: "Исполнение расходов", color: "hsl(var(--chart-4, 0 70% 55%))" },
  { key: "allocatedVolumeTonnes", label: "Выделенный объём", color: "#0e7490" },
  { key: "limitVolumeTonnes", label: "Лимит склада", color: "#a16207" },
] as const;

interface PlanFactChartProps {
  series: PlanFactPoint[];
  mode: "expense" | "warehouse";
  height?: number;
  primaryPeriodStart?: string;
  comparisonSeries?: PlanFactPoint[];
  comparisonPeriodStart?: string;
  appearance?: DashboardChartAppearance;
}

function formatMonthLabel(periodStart?: string) {
  if (!periodStart) return "";
  const month = new Intl.DateTimeFormat("ru-RU", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${periodStart}T00:00:00.000Z`));
  return `${month[0]?.toLocaleUpperCase("ru-RU") ?? ""}${month.slice(1)}`;
}

export function PlanFactChart({
  series,
  mode,
  height = 220,
  primaryPeriodStart,
  comparisonSeries,
  comparisonPeriodStart,
  appearance,
}: PlanFactChartProps) {
  const hasComparison = comparisonSeries !== undefined;
  const chartData = buildPlanFactChartData(series, comparisonSeries);
  const hasAllocatedVolume = series.some((point) => (point.allocatedVolumeTonnes ?? 0) > 0);
  const hasWarehouseLimit = series.some((point) => point.limitVolumeTonnes != null);
  const primaryMonth = formatMonthLabel(primaryPeriodStart);
  const comparisonMonth = formatMonthLabel(comparisonPeriodStart);
  const formatTooltip = formatPlanFactTooltipValue;
  const formatPercentLabel = (value: unknown) => value == null
    ? ""
    : `${formatDashboardNumber(value as number | string)}%`;
  const formatTonnesLabel = (value: unknown) => value == null || Number(value) <= 0
    ? ""
    : `${formatDashboardNumber(value as number | string)} т`;
  const periodName = (measure: string, month: string) => `${measure}${month ? ` · ${month}` : ""}`;
  const chartLabel = mode === "expense"
    ? "Сравнение плана и факта расходов"
    : "Сравнение плана и факта поступлений и расходов";
  const getSeriesAppearance = (key: string) => {
    const definition = PLAN_FACT_SERIES_APPEARANCE.find((item) => item.key === key);
    const override = appearance?.[key];
    return {
      label: typeof override?.label === "string" && override.label.trim()
        ? override.label.trim()
        : definition?.label ?? key,
      color: typeof override?.color === "string" && /^#[\da-f]{6}$/i.test(override.color)
        ? override.color
        : definition?.color ?? "#2563eb",
    };
  };
  const plannedIncome = getSeriesAppearance("plannedIncomeTonnes");
  const actualIncome = getSeriesAppearance("actualIncomeTonnes");
  const plannedExpense = getSeriesAppearance("plannedExpenseTonnes");
  const actualExpense = getSeriesAppearance("actualExpenseTonnes");
  const incomeCompletion = getSeriesAppearance("incomeCompletionPercent");
  const expenseCompletion = getSeriesAppearance("expenseCompletionPercent");
  const allocatedVolume = getSeriesAppearance("allocatedVolumeTonnes");
  const warehouseLimit = getSeriesAppearance("limitVolumeTonnes");
  const expensePlan = {
    ...plannedExpense,
    color: /^#[\da-f]{6}$/i.test(appearance?.plannedExpenseTonnes?.color ?? "")
      ? appearance!.plannedExpenseTonnes!.color!
      : "hsl(var(--chart-1, 220 70% 50%))",
  };
  const expenseFact = {
    ...actualExpense,
    color: /^#[\da-f]{6}$/i.test(appearance?.actualExpenseTonnes?.color ?? "")
      ? appearance!.actualExpenseTonnes!.color!
      : "hsl(var(--chart-2, 160 60% 45%))",
  };
  const incomeCompletionCustomized = Boolean(appearance?.incomeCompletionPercent?.label?.trim());
  const expenseCompletionCustomized = Boolean(appearance?.expenseCompletionPercent?.label?.trim());
  const completionLegendItems: Array<{ label: string; color: string; opacity: number; dashed: boolean }> = [
    ...(incomeCompletionCustomized
      ? [{ label: incomeCompletion.label, color: incomeCompletion.color, opacity: 1, dashed: true }]
      : []),
    ...(expenseCompletionCustomized
      ? [{ label: expenseCompletion.label, color: expenseCompletion.color, opacity: 1, dashed: true }]
      : []),
    ...(!incomeCompletionCustomized || !expenseCompletionCustomized
      ? [{
        label: "Исполнение, %",
        color: expenseCompletion.color,
        opacity: 1,
        dashed: true,
      }]
      : []),
  ];
  const legendItems: Array<{ label: string; color: string; opacity: number; dashed?: boolean }> = mode === "expense"
    ? [
      { label: periodName(expensePlan.label, primaryMonth), color: expensePlan.color, opacity: 1 },
      { label: periodName(expenseFact.label, primaryMonth), color: expenseFact.color, opacity: 1 },
      ...(hasComparison ? [
        { label: periodName(expensePlan.label, comparisonMonth), color: expensePlan.color, opacity: 0.48 },
        { label: periodName(expenseFact.label, comparisonMonth), color: expenseFact.color, opacity: 0.48 },
      ] : []),
      ...completionLegendItems,
    ]
    : [
      { label: periodName(plannedIncome.label, primaryMonth), color: plannedIncome.color, opacity: 1 },
      { label: periodName(actualIncome.label, primaryMonth), color: actualIncome.color, opacity: 1 },
      { label: periodName(plannedExpense.label, primaryMonth), color: plannedExpense.color, opacity: 1 },
      { label: periodName(actualExpense.label, primaryMonth), color: actualExpense.color, opacity: 1 },
      ...(hasComparison ? [
        { label: periodName(plannedIncome.label, comparisonMonth), color: plannedIncome.color, opacity: 0.48 },
        { label: periodName(actualIncome.label, comparisonMonth), color: actualIncome.color, opacity: 0.48 },
        { label: periodName(plannedExpense.label, comparisonMonth), color: plannedExpense.color, opacity: 0.48 },
        { label: periodName(actualExpense.label, comparisonMonth), color: actualExpense.color, opacity: 0.48 },
      ] : []),
      ...(mode === "warehouse" ? [
        ...completionLegendItems,
        ...(hasAllocatedVolume ? [{ label: allocatedVolume.label, color: allocatedVolume.color, opacity: 1, dashed: true }] : []),
        ...(hasWarehouseLimit ? [{ label: warehouseLimit.label, color: warehouseLimit.color, opacity: 1, dashed: true }] : []),
      ] : []),
    ];

  return (
    <div className="w-full space-y-2">
      <div
        className="w-full"
        style={{ height }}
        role="img"
        aria-label={`${chartLabel}${primaryMonth ? ` за ${primaryMonth}` : ""}${hasComparison && comparisonMonth ? ` и ${comparisonMonth}` : ""}`}
      >
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={chartData} margin={{ top: 8, right: 12, bottom: 8, left: 0 }}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="label" tick={{ fontSize: 12, fontWeight: 700 }} interval={0} angle={-12} textAnchor="end" height={56} />
            <YAxis yAxisId="tonnes" width={58} tick={{ fontSize: 10 }} tickFormatter={formatDashboardNumber} />
            <YAxis
              yAxisId="percent"
              orientation="right"
              width={48}
              tick={{ fontSize: 10 }}
              tickFormatter={(value) => `${formatDashboardNumber(value)}%`}
              domain={[0, "auto"]}
            />
            <Tooltip
              formatter={formatTooltip}
              labelFormatter={(label) => `${mode === "expense" ? "Аэропорт" : "Склад"}: ${label}`}
            />
            {mode === "expense" ? (
              <>
                <Bar yAxisId="tonnes" dataKey="plannedExpenseTonnes" name={periodName(expensePlan.label, primaryMonth)} fill={expensePlan.color} radius={[3, 3, 0, 0]} />
                <Bar yAxisId="tonnes" dataKey="actualExpenseTonnes" name={periodName(expenseFact.label, primaryMonth)} fill={expenseFact.color} radius={[3, 3, 0, 0]} />
                {hasComparison && (
                  <>
                    <Bar yAxisId="tonnes" dataKey="comparisonPlannedExpenseTonnes" name={periodName(expensePlan.label, comparisonMonth)} fill={expensePlan.color} fillOpacity={0.48} radius={[3, 3, 0, 0]} />
                    <Bar yAxisId="tonnes" dataKey="comparisonActualExpenseTonnes" name={periodName(expenseFact.label, comparisonMonth)} fill={expenseFact.color} fillOpacity={0.48} radius={[3, 3, 0, 0]} />
                  </>
                )}
                <Line yAxisId="percent" type="monotone" dataKey="expenseCompletionPercent" name={expenseCompletion.label} stroke={expenseCompletion.color} strokeWidth={2.5} strokeDasharray="5 3" dot={{ r: 4 }}>
                  <LabelList dataKey="expenseCompletionPercent" position="top" formatter={formatPercentLabel} fill={expenseCompletion.color} fontSize={10} fontWeight={700} />
                </Line>
              </>
            ) : (
              <>
                <Bar yAxisId="tonnes" dataKey="plannedIncomeTonnes" name={periodName(plannedIncome.label, primaryMonth)} fill={plannedIncome.color} radius={[3, 3, 0, 0]} />
                <Bar yAxisId="tonnes" dataKey="actualIncomeTonnes" name={periodName(actualIncome.label, primaryMonth)} fill={actualIncome.color} radius={[3, 3, 0, 0]} />
                <Bar yAxisId="tonnes" dataKey="plannedExpenseTonnes" name={periodName(plannedExpense.label, primaryMonth)} fill={plannedExpense.color} radius={[3, 3, 0, 0]} />
                <Bar yAxisId="tonnes" dataKey="actualExpenseTonnes" name={periodName(actualExpense.label, primaryMonth)} fill={actualExpense.color} radius={[3, 3, 0, 0]} />
                {hasComparison && (
                  <>
                    <Bar yAxisId="tonnes" dataKey="comparisonPlannedIncomeTonnes" name={periodName(plannedIncome.label, comparisonMonth)} fill={plannedIncome.color} fillOpacity={0.48} radius={[3, 3, 0, 0]} />
                    <Bar yAxisId="tonnes" dataKey="comparisonActualIncomeTonnes" name={periodName(actualIncome.label, comparisonMonth)} fill={actualIncome.color} fillOpacity={0.48} radius={[3, 3, 0, 0]} />
                    <Bar yAxisId="tonnes" dataKey="comparisonPlannedExpenseTonnes" name={periodName(plannedExpense.label, comparisonMonth)} fill={plannedExpense.color} fillOpacity={0.48} radius={[3, 3, 0, 0]} />
                    <Bar yAxisId="tonnes" dataKey="comparisonActualExpenseTonnes" name={periodName(actualExpense.label, comparisonMonth)} fill={actualExpense.color} fillOpacity={0.48} radius={[3, 3, 0, 0]} />
                  </>
                )}
                <Line yAxisId="percent" type="monotone" dataKey="incomeCompletionPercent" name={incomeCompletion.label} stroke={incomeCompletion.color} strokeWidth={2.5} strokeDasharray="5 3" dot={{ r: 4 }}>
                  <LabelList dataKey="incomeCompletionPercent" position="top" formatter={formatPercentLabel} fill={incomeCompletion.color} fontSize={10} fontWeight={700} />
                </Line>
                <Line yAxisId="percent" type="monotone" dataKey="expenseCompletionPercent" name={expenseCompletion.label} stroke={expenseCompletion.color} strokeWidth={2.5} strokeDasharray="5 3" dot={{ r: 4 }}>
                  <LabelList dataKey="expenseCompletionPercent" position="top" formatter={formatPercentLabel} fill={expenseCompletion.color} fontSize={10} fontWeight={700} />
                </Line>
              </>
            )}
            {mode === "warehouse" && hasAllocatedVolume && (
              <Line yAxisId="tonnes" type="monotone" dataKey="allocatedVolumeTonnes" name={allocatedVolume.label} stroke={allocatedVolume.color} strokeWidth={2} strokeDasharray="3 3" dot={{ r: 4 }}>
                <LabelList dataKey="allocatedVolumeTonnes" position="top" formatter={formatTonnesLabel} fill={allocatedVolume.color} fontSize={10} fontWeight={700} />
              </Line>
            )}
            {mode === "warehouse" && hasWarehouseLimit && (
              <Line yAxisId="tonnes" type="monotone" dataKey="limitVolumeTonnes" name={warehouseLimit.label} stroke={warehouseLimit.color} strokeWidth={2} strokeDasharray="2 4" dot={{ r: 3 }} />
            )}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs" aria-label="Условные обозначения плана и факта">
        {legendItems.map((item, index) => (
          <span key={`${item.label}-${index}`} className="inline-flex items-center gap-1">
            {item.dashed ? (
              <span aria-hidden="true" className="h-0.5 w-3 shrink-0 border-t-2 border-dashed" style={{ borderColor: item.color, opacity: item.opacity }} />
            ) : (
              <span
                aria-hidden="true"
                className="h-2.5 w-2.5 shrink-0 rounded-sm"
                style={{ backgroundColor: item.color, opacity: item.opacity }}
              />
            )}
            <span>{item.label}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
