import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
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
}

interface PlanFactChartProps {
  series: PlanFactPoint[];
  mode: "expense" | "warehouse";
  height?: number;
}

export function PlanFactChart({ series, mode, height = 220 }: PlanFactChartProps) {
  const chartData = series.map((point) => ({
    label: point.label,
    plannedIncomeTonnes: point.plannedIncomeTonnes ?? 0,
    actualIncomeTonnes: point.actualIncomeTonnes ?? 0,
    plannedExpenseTonnes: point.plannedExpenseTonnes ?? 0,
    actualExpenseTonnes: point.actualExpenseTonnes ?? 0,
  }));
  const formatTooltip = (value: unknown) => `${formatDashboardNumber(value as number | string)} т`;

  return (
    <div className="w-full" style={{ height }} role="img" aria-label={mode === "expense"
      ? "Сравнение плана и факта расходов"
      : "Сравнение плана и факта поступлений и расходов"}
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={chartData} margin={{ top: 8, right: 12, bottom: 8, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis dataKey="label" tick={{ fontSize: 10 }} interval={0} angle={-12} textAnchor="end" height={52} />
          <YAxis width={58} tick={{ fontSize: 10 }} tickFormatter={formatDashboardNumber} />
          <Tooltip formatter={formatTooltip} />
          <Legend wrapperStyle={{ fontSize: 11 }} />
          {mode === "expense" ? (
            <>
              <Bar dataKey="plannedExpenseTonnes" name="План расходов" fill="hsl(var(--chart-1, 220 70% 50%))" radius={[3, 3, 0, 0]} />
              <Bar dataKey="actualExpenseTonnes" name="Факт расходов" fill="hsl(var(--chart-2, 160 60% 45%))" radius={[3, 3, 0, 0]} />
            </>
          ) : (
            <>
              <Bar dataKey="plannedIncomeTonnes" name="План поступлений" fill="hsl(var(--chart-1, 220 70% 50%))" radius={[3, 3, 0, 0]} />
              <Bar dataKey="actualIncomeTonnes" name="Факт поступлений" fill="hsl(var(--chart-2, 160 60% 45%))" radius={[3, 3, 0, 0]} />
              <Bar dataKey="plannedExpenseTonnes" name="План расходов" fill="hsl(var(--chart-3, 35 80% 55%))" radius={[3, 3, 0, 0]} />
              <Bar dataKey="actualExpenseTonnes" name="Факт расходов" fill="hsl(var(--chart-4, 0 70% 55%))" radius={[3, 3, 0, 0]} />
            </>
          )}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
