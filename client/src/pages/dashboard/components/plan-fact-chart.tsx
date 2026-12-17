import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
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
  const comparisonByLabel = new Map((comparisonSeries ?? []).map((point) => [point.label, point]));
  const primaryByLabel = new Map(series.map((point) => [point.label, point]));
  const labels = [...new Set([...series.map((point) => point.label), ...(comparisonSeries ?? []).map((point) => point.label)])];
  const chartData = labels.map((label) => {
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
        : 0,
      expenseCompletionPercent: current?.plannedExpenseTonnes
        ? ((current.actualExpenseTonnes ?? 0) / current.plannedExpenseTonnes) * 100
        : 0,
    };
  });
  const hasAllocatedVolume = series.some((point) => point.allocatedVolumeTonnes != null);
  const hasWarehouseLimit = series.some((point) => point.limitVolumeTonnes != null);
  const primaryMonth = formatMonthLabel(primaryPeriodStart);
  const comparisonMonth = formatMonthLabel(comparisonPeriodStart);
  const formatTooltip = (value: unknown, name: string) => [
    `${formatDashboardNumber(value as number | string)}${name.includes("исполнения") ? "%" : " т"}`,
    name,
  ] as const;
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
            <Tooltip formatter={formatTooltip} />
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
                <Line yAxisId="percent" type="monotone" dataKey="expenseCompletionPercent" name="Исполнение расходов" stroke={colors[3]} strokeWidth={2.5} strokeDasharray="5 3" dot={{ r: 3 }} />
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
                <Line yAxisId="percent" type="monotone" dataKey="incomeCompletionPercent" name="Исполнение поступлений" stroke={colors[0]} strokeWidth={2.5} strokeDasharray="5 3" dot={{ r: 3 }} />
                <Line yAxisId="percent" type="monotone" dataKey="expenseCompletionPercent" name="Исполнение расходов" stroke={colors[3]} strokeWidth={2.5} strokeDasharray="5 3" dot={{ r: 3 }} />
              </>
            )}
            {mode === "warehouse" && hasAllocatedVolume && (
              <Line yAxisId="tonnes" type="monotone" dataKey="allocatedVolumeTonnes" name="Выделенный объём" stroke="#0e7490" strokeWidth={2} strokeDasharray="3 3" dot={{ r: 3 }} />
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
