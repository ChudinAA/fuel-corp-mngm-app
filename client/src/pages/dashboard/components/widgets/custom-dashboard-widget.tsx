import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useQuery } from "@tanstack/react-query";
import { BarChart3 } from "lucide-react";
import { BaseWidget } from "../base-widget";
import { Skeleton } from "@/components/ui/skeleton";
import type { WidgetProps } from "../../types";

interface CustomWidgetData {
  title: string;
  description?: string | null;
  visualization: "kpi" | "line" | "bar" | "pie" | "table";
  metricLabel: string;
  unit: string;
  startDate: string;
  endDate: string;
  value: number;
  series: Array<{ label: string; value: number }>;
  previousPeriod?: {
    startDate: string;
    endDate: string;
    value: number;
    operationCount: number;
  };
  changes?: {
    value: {
      absolute: number;
      percentage: number | null;
    };
  };
}

function formatValue(value: number, unit: string) {
  const formatted = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(value);
  return unit ? `${formatted} ${unit}` : formatted;
}

function formatChangeValue(value: number, unit: string) {
  const formatted = new Intl.NumberFormat("ru-RU", {
    maximumFractionDigits: 2,
    signDisplay: "always",
  }).format(value);
  return unit ? `${formatted} ${unit}` : formatted;
}

function formatChangePercentage(value: number) {
  return `${new Intl.NumberFormat("ru-RU", {
    maximumFractionDigits: 2,
    signDisplay: "always",
  }).format(value)}%`;
}

export default function CustomDashboardWidget({ widgetKey, config, dashboardPeriod, isEditMode, onRemove }: WidgetProps) {
  const params = new URLSearchParams();
  for (const key of ["range", "from", "to", "basisId", "groupBy"] as const) {
    const value = config?.[key];
    if (typeof value === "string" && value) params.set(key, value);
  }
  if (dashboardPeriod) {
    params.set("range", "custom");
    params.set("from", dashboardPeriod.from);
    params.set("to", dashboardPeriod.to);
    if (dashboardPeriod.compareFrom && dashboardPeriod.compareTo) {
      params.set("compareFrom", dashboardPeriod.compareFrom);
      params.set("compareTo", dashboardPeriod.compareTo);
    }
  }
  const queryString = params.toString();
  const module = /^custom-([a-z]+)-/i.exec(widgetKey)?.[1] ?? "unknown";
  const path = `/api/dashboard/widget/${widgetKey}`;
  const query = useQuery<CustomWidgetData>({
    queryKey: ["/api/dashboard/custom-widget-data", module, widgetKey, queryString],
    queryFn: async () => {
      const response = await fetch(queryString ? `${path}?${queryString}` : path, { credentials: "include" });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.message || "Не удалось загрузить данные виджета.");
      return body as CustomWidgetData;
    },
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  });

  const data = query.data;
  return (
    <BaseWidget
      title={data?.title ?? "Пользовательский виджет"}
      description={data?.description ?? data?.metricLabel}
      icon={BarChart3}
      isEditMode={isEditMode}
      onRemove={onRemove}
    >
      {query.isLoading ? (
        <div className="space-y-2"><Skeleton className="h-8 w-1/2" /><Skeleton className="h-24 w-full" /></div>
      ) : query.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {query.error instanceof Error ? query.error.message : "Не удалось загрузить данные виджета."}
        </p>
      ) : !data ? (
        <p className="text-sm text-muted-foreground">Нет данных для выбранной настройки.</p>
      ) : (
        <div className="space-y-3">
          {data.visualization === "kpi" ? (
            <div>
              <div className="text-3xl font-semibold">{formatValue(data.value, data.unit)}</div>
              <div className="mt-1 text-xs text-muted-foreground">{data.metricLabel} · {data.startDate} — {data.endDate}</div>
            </div>
          ) : data.previousPeriod ? (
            <div>
              <div className="text-2xl font-semibold">{formatValue(data.value, data.unit)}</div>
              <div className="mt-1 text-xs text-muted-foreground">{data.metricLabel} · {data.startDate} — {data.endDate}</div>
            </div>
          ) : null}
          {data.previousPeriod && data.changes && (
            <div className="rounded-md bg-muted/50 px-3 py-2 text-xs">
              <div className="text-muted-foreground">
                Предыдущий период ({data.previousPeriod.startDate} — {data.previousPeriod.endDate}):{" "}
                {formatValue(data.previousPeriod.value, data.unit)}
              </div>
              <div className="mt-1 font-medium">
                Изменение: {formatChangeValue(data.changes.value.absolute, data.unit)}
                {data.changes.value.percentage === null
                  ? " · процент не рассчитывается при нулевом значении"
                  : ` (${formatChangePercentage(data.changes.value.percentage)})`}
              </div>
            </div>
          )}
          {data.visualization !== "kpi" && (
            data.series.length === 0 ? (
              <p className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">За выбранный период данных нет.</p>
            ) : data.visualization === "table" ? (
              <div className="max-h-52 overflow-auto">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-background text-left text-muted-foreground">
                    <tr><th className="p-2 font-medium">Период</th><th className="p-2 text-right font-medium">{data.metricLabel}</th></tr>
                  </thead>
                  <tbody>
                    {data.series.map((point) => (
                      <tr key={point.label} className="border-t">
                        <td className="p-2">{point.label}</td>
                        <td className="p-2 text-right tabular-nums">{formatValue(point.value, data.unit)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="h-48 w-full" role="img" aria-label={`${data.metricLabel} по периодам`}>
                <ResponsiveContainer width="100%" height="100%">
                  {data.visualization === "pie" ? (
                    <PieChart>
                      <Tooltip formatter={(value) => formatValue(Number(value), data.unit)} />
                      <Legend wrapperStyle={{ fontSize: 10 }} />
                      <Pie data={data.series} dataKey="value" nameKey="label" cx="50%" cy="50%" outerRadius={70}>
                        {data.series.map((point, index) => (
                          <Cell key={point.label} fill={`hsl(${(index * 67) % 360} 65% 52%)`} />
                        ))}
                      </Pie>
                    </PieChart>
                  ) : data.visualization === "line" ? (
                    <LineChart data={data.series} margin={{ top: 8, right: 10, bottom: 4, left: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="label" tick={{ fontSize: 10 }} minTickGap={16} />
                      <YAxis width={55} tick={{ fontSize: 10 }} />
                      <Tooltip formatter={(value) => formatValue(Number(value), data.unit)} />
                      <Line type="monotone" dataKey="value" stroke="hsl(var(--primary))" strokeWidth={2} dot={false} />
                    </LineChart>
                  ) : (
                    <BarChart data={data.series} margin={{ top: 8, right: 10, bottom: 4, left: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="label" tick={{ fontSize: 10 }} minTickGap={16} />
                      <YAxis width={55} tick={{ fontSize: 10 }} />
                      <Tooltip formatter={(value) => formatValue(Number(value), data.unit)} />
                      <Bar dataKey="value" fill="hsl(var(--primary))" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  )}
                </ResponsiveContainer>
              </div>
            )
          )}
        </div>
      )}
    </BaseWidget>
  );
}
