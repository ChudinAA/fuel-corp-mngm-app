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
export type { PlanFactPoint } from "./plan-fact-chart-data";

interface PlanFactChartProps {
  series: PlanFactPoint[];
  mode: "expense" | "warehouse";
  height?: number;
  primaryPeriodStart?: string;
  comparisonSeries?: PlanFactPoint[];
  comparisonPeriodStart?: string;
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
  const colors = [
    "hsl(var(--chart-1, 220 70% 50%))",
    "hsl(var(--chart-2, 160 60% 45%))",
    "hsl(var(--chart-3, 35 80% 55%))",
    "hsl(var(--chart-4, 0 70% 55%))",
  ];
  const legendItems = mode === "expense"
    ? [
      { label: periodName("План расходов", primaryMonth), color: colors[0], opacity: 1 },
      { label: periodName("Факт расходов", primaryMonth), color: colors[1], opacity: 1 },
      ...(hasComparison ? [
        { label: periodName("План расходов", comparisonMonth), color: colors[0], opacity: 0.48 },
        { label: periodName("Факт расходов", comparisonMonth), color: colors[1], opacity: 0.48 },
      ] : []),
    ]
    : [
      { label: periodName("План поступлений", primaryMonth), color: colors[0], opacity: 1 },
      { label: periodName("Факт поступлений", primaryMonth), color: colors[1], opacity: 1 },
      { label: periodName("План расходов", primaryMonth), color: colors[2], opacity: 1 },
      { label: periodName("Факт расходов", primaryMonth), color: colors[3], opacity: 1 },
      ...(hasComparison ? [
        { label: periodName("План поступлений", comparisonMonth), color: colors[0], opacity: 0.48 },
        { label: periodName("Факт поступлений", comparisonMonth), color: colors[1], opacity: 0.48 },
        { label: periodName("План расходов", comparisonMonth), color: colors[2], opacity: 0.48 },
        { label: periodName("Факт расходов", comparisonMonth), color: colors[3], opacity: 0.48 },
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
                <Bar yAxisId="tonnes" dataKey="plannedExpenseTonnes" name={periodName("План расходов", primaryMonth)} fill={colors[0]} radius={[3, 3, 0, 0]} />
                <Bar yAxisId="tonnes" dataKey="actualExpenseTonnes" name={periodName("Факт расходов", primaryMonth)} fill={colors[1]} radius={[3, 3, 0, 0]} />
                {hasComparison && (
                  <>
                    <Bar yAxisId="tonnes" dataKey="comparisonPlannedExpenseTonnes" name={periodName("План расходов", comparisonMonth)} fill={colors[0]} fillOpacity={0.48} radius={[3, 3, 0, 0]} />
                    <Bar yAxisId="tonnes" dataKey="comparisonActualExpenseTonnes" name={periodName("Факт расходов", comparisonMonth)} fill={colors[1]} fillOpacity={0.48} radius={[3, 3, 0, 0]} />
                  </>
                )}
                <Line yAxisId="percent" type="monotone" dataKey="expenseCompletionPercent" name="Исполнение расходов" stroke={colors[3]} strokeWidth={2.5} strokeDasharray="5 3" dot={{ r: 4 }}>
                  <LabelList dataKey="expenseCompletionPercent" position="top" formatter={formatPercentLabel} fill={colors[3]} fontSize={10} fontWeight={700} />
                </Line>
              </>
            ) : (
              <>
                <Bar yAxisId="tonnes" dataKey="plannedIncomeTonnes" name={periodName("План поступлений", primaryMonth)} fill={colors[0]} radius={[3, 3, 0, 0]} />
                <Bar yAxisId="tonnes" dataKey="actualIncomeTonnes" name={periodName("Факт поступлений", primaryMonth)} fill={colors[1]} radius={[3, 3, 0, 0]} />
                <Bar yAxisId="tonnes" dataKey="plannedExpenseTonnes" name={periodName("План расходов", primaryMonth)} fill={colors[2]} radius={[3, 3, 0, 0]} />
                <Bar yAxisId="tonnes" dataKey="actualExpenseTonnes" name={periodName("Факт расходов", primaryMonth)} fill={colors[3]} radius={[3, 3, 0, 0]} />
                {hasComparison && (
                  <>
                    <Bar yAxisId="tonnes" dataKey="comparisonPlannedIncomeTonnes" name={periodName("План поступлений", comparisonMonth)} fill={colors[0]} fillOpacity={0.48} radius={[3, 3, 0, 0]} />
                    <Bar yAxisId="tonnes" dataKey="comparisonActualIncomeTonnes" name={periodName("Факт поступлений", comparisonMonth)} fill={colors[1]} fillOpacity={0.48} radius={[3, 3, 0, 0]} />
                    <Bar yAxisId="tonnes" dataKey="comparisonPlannedExpenseTonnes" name={periodName("План расходов", comparisonMonth)} fill={colors[2]} fillOpacity={0.48} radius={[3, 3, 0, 0]} />
                    <Bar yAxisId="tonnes" dataKey="comparisonActualExpenseTonnes" name={periodName("Факт расходов", comparisonMonth)} fill={colors[3]} fillOpacity={0.48} radius={[3, 3, 0, 0]} />
                  </>
                )}
                <Line yAxisId="percent" type="monotone" dataKey="incomeCompletionPercent" name="Исполнение поступлений" stroke={colors[0]} strokeWidth={2.5} strokeDasharray="5 3" dot={{ r: 4 }}>
                  <LabelList dataKey="incomeCompletionPercent" position="top" formatter={formatPercentLabel} fill={colors[0]} fontSize={10} fontWeight={700} />
                </Line>
                <Line yAxisId="percent" type="monotone" dataKey="expenseCompletionPercent" name="Исполнение расходов" stroke={colors[3]} strokeWidth={2.5} strokeDasharray="5 3" dot={{ r: 4 }}>
                  <LabelList dataKey="expenseCompletionPercent" position="top" formatter={formatPercentLabel} fill={colors[3]} fontSize={10} fontWeight={700} />
                </Line>
              </>
            )}
            {mode === "warehouse" && hasAllocatedVolume && (
              <Line yAxisId="tonnes" type="monotone" dataKey="allocatedVolumeTonnes" name="Выделенный объём" stroke="#0e7490" strokeWidth={2} strokeDasharray="3 3" dot={{ r: 4 }}>
                <LabelList dataKey="allocatedVolumeTonnes" position="top" formatter={formatTonnesLabel} fill="#0e7490" fontSize={10} fontWeight={700} />
              </Line>
            )}
            {mode === "warehouse" && hasWarehouseLimit && (
              <Line yAxisId="tonnes" type="monotone" dataKey="limitVolumeTonnes" name="Лимит склада" stroke="#a16207" strokeWidth={2} strokeDasharray="2 4" dot={{ r: 3 }} />
            )}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs" aria-label="Условные обозначения плана и факта">
        {legendItems.map((item) => (
          <span key={item.label} className="inline-flex items-center gap-1">
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 shrink-0 rounded-sm"
              style={{ backgroundColor: item.color, opacity: item.opacity }}
            />
            <span>{item.label}</span>
          </span>
        ))}
        {mode === "warehouse" && hasAllocatedVolume && (
          <span className="inline-flex items-center gap-1">
            <span aria-hidden="true" className="h-0.5 w-3 shrink-0 border-t-2 border-dashed" style={{ borderColor: "#0e7490" }} />
            <span>Выделенный объём</span>
          </span>
        )}
        {mode === "warehouse" && hasWarehouseLimit && (
          <span className="inline-flex items-center gap-1">
            <span aria-hidden="true" className="h-0.5 w-3 shrink-0 border-t-2 border-dashed" style={{ borderColor: "#a16207" }} />
            <span>Лимит склада</span>
          </span>
        )}
        <span className="inline-flex items-center gap-1">
          <span aria-hidden="true" className="h-0.5 w-3 shrink-0 border-t-2 border-dashed" style={{ borderColor: colors[3] }} />
          <span>Исполнение, %</span>
        </span>
      </div>
    </div>
  );
}
