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
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BarChart3 } from "lucide-react";
import { BaseWidget } from "../base-widget";
import { Skeleton } from "@/components/ui/skeleton";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { WidgetProps } from "../../types";
import { dashboardCustomWidgetRefreshInterval } from "../../dashboard-realtime";

const EXPENSE_EXECUTION_METRIC = "planning.expense_execution_by_basis";

interface CustomWidgetData {
  title: string;
  description?: string | null;
  visualization: "kpi" | "line" | "bar" | "pie" | "table";
  metricLabel: string;
  metricKey: string;
  unit: string;
  startDate: string;
  endDate: string;
  value: number;
  stockProductTypes?: Array<"kerosene" | "pvkj">;
  planningScope?: "warehouse";
  warehouseProductSeries?: Array<{
    month: string;
    key: string;
    label: string;
    value: number;
  }>;
  series: Array<{
    label: string;
    value: number;
    stockTonnes?: number;
    stockValue?: number;
    averageCostPerTonne?: number;
    allocatedVolumeTonnes?: number;
    plannedIncomeTonnes?: number;
    plannedExpenseTonnes?: number;
    actualIncomeTonnes?: number;
    actualExpenseTonnes?: number;
    completionPercent?: number | null;
  }>;
  columns?: Array<{ key: string; label: string }>;
  records?: Array<Record<string, unknown>>;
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

interface CustomWidgetBasisOption {
  id: string;
  name: string;
}

function currentMonthDates() {
  const now = new Date();
  const dateString = (date: Date) => {
    const local = new Date(date);
    local.setMinutes(local.getMinutes() - local.getTimezoneOffset());
    return local.toISOString().slice(0, 10);
  };
  return {
    from: dateString(new Date(now.getFullYear(), now.getMonth(), 1)),
    to: dateString(now),
  };
}

function monthInputValue(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function monthInputStart(value: string) {
  return `${value}-01`;
}

function monthInputEnd(value: string) {
  const [year, month] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}

function defaultMonthlyHistoryRange() {
  const end = new Date();
  const start = new Date(end.getFullYear(), end.getMonth() - 11, 1);
  return { from: monthInputValue(start), to: monthInputValue(end) };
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

function getProductLabels(productTypes: CustomWidgetData["stockProductTypes"]) {
  const labels: Record<"kerosene" | "pvkj", string> = {
    kerosene: "Керосин",
    pvkj: "ПВКЖ",
  };
  const selectedProductTypes: Array<"kerosene" | "pvkj"> =
    productTypes?.length ? productTypes : ["kerosene", "pvkj"];
  return selectedProductTypes
    .map((productType) => labels[productType])
    .join(" и ");
}

export default function CustomDashboardWidget({ widgetKey, config, dashboardPeriod, isEditMode, onRemove }: WidgetProps) {
  const [isMonthlyEconomics, setIsMonthlyEconomics] = useState(config?.metricKey === "warehouse.monthly_stock_economics");
  const [isExpenseExecution, setIsExpenseExecution] = useState(Array.isArray(config?.basisIds));
  const [executionBasisIds, setExecutionBasisIds] = useState<string[]>(
    Array.isArray(config?.basisIds) ? config.basisIds.filter((id: unknown): id is string => typeof id === "string") : [],
  );
  const [executionDates, setExecutionDates] = useState(() => ({
    from: typeof config?.from === "string" ? config.from : currentMonthDates().from,
    to: typeof config?.to === "string" ? config.to : currentMonthDates().to,
  }));
  const [monthlyDates, setMonthlyDates] = useState(defaultMonthlyHistoryRange);
  const [stockSeriesMode, setStockSeriesMode] = useState<"total" | "warehouse_product">("total");
  const [hiddenWarehouseProductSeries, setHiddenWarehouseProductSeries] = useState<string[]>([]);
  const params = new URLSearchParams();
  for (const key of ["range", "from", "to", "historyFrom", "historyTo", "basisId", "groupBy"] as const) {
    const value = config?.[key];
    if (!isExpenseExecution && !isMonthlyEconomics && typeof value === "string" && value) params.set(key, value);
  }
  if (typeof config?.rowLimit === "number") params.set("rowLimit", String(config.rowLimit));
  if (Array.isArray(config?.visibleFields)) {
    for (const field of config.visibleFields) {
      if (typeof field === "string") params.append("visibleFields", field);
    }
  }
  if (Array.isArray(config?.warehouseIds)) {
    for (const id of config.warehouseIds) {
      if (typeof id === "string") params.append("warehouseIds", id);
    }
  }
  if (Array.isArray(config?.productTypes)) {
    for (const productType of config.productTypes) {
      if (productType === "kerosene" || productType === "pvkj") params.append("productTypes", productType);
    }
  }
  if (isMonthlyEconomics) {
    params.set("historyFrom", monthInputStart(monthlyDates.from));
    params.set("historyTo", monthInputEnd(monthlyDates.to));
    if (stockSeriesMode === "warehouse_product") params.set("stockSeriesMode", stockSeriesMode);
  }
  if (isExpenseExecution) {
    params.set("range", "custom");
    params.set("from", executionDates.from);
    params.set("to", executionDates.to);
    params.set("basisIds", executionBasisIds.join(","));
  } else if (dashboardPeriod && !isMonthlyEconomics) {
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
    // Keep polling as a fallback if a live dashboard event is missed.
    refetchInterval: (currentQuery) => dashboardCustomWidgetRefreshInterval(currentQuery.state.data?.metricKey),
    refetchIntervalInBackground: false,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  });

  useEffect(() => {
    if (query.data?.metricKey === EXPENSE_EXECUTION_METRIC) setIsExpenseExecution(true);
  }, [query.data?.metricKey]);
  useEffect(() => {
    if (query.data?.metricKey === "warehouse.monthly_stock_economics") setIsMonthlyEconomics(true);
  }, [query.data?.metricKey]);

  const basisOptionsQuery = useQuery<CustomWidgetBasisOption[]>({
    queryKey: ["/api/dashboard/widgets/custom/bases"],
    queryFn: async () => {
      const response = await fetch("/api/dashboard/widgets/custom/bases", { credentials: "include" });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.message || "Не удалось загрузить аэропорты.");
      return body as CustomWidgetBasisOption[];
    },
    enabled: isExpenseExecution,
  });
  const basisOptions = basisOptionsQuery.data ?? [];

  const data = query.data;
  const warehouseProductSeries = data?.warehouseProductSeries ?? [];
  const comparisonValuesByMonth = new Map<string, Record<string, number>>();
  for (const item of warehouseProductSeries) {
    const monthValues = comparisonValuesByMonth.get(item.month) ?? {};
    monthValues[item.key] = item.value;
    comparisonValuesByMonth.set(item.month, monthValues);
  }
  const monthlyComparisonChartData = data?.series.map((point) => ({
    label: point.label,
    ...comparisonValuesByMonth.get(point.label),
  })) ?? [];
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
          {data.metricKey.startsWith("records.") ? (
            data.records?.length ? (
              <div className="max-h-64 overflow-auto">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-background text-left text-muted-foreground">
                    <tr>{(data.columns ?? []).map((column) => (
                      <th key={column.key} className="p-2 font-medium">{column.label}</th>
                    ))}</tr>
                  </thead>
                  <tbody>{data.records.map((record, index) => (
                    <tr key={index} className="border-t">
                      {(data.columns ?? []).map((column) => (
                        <td key={column.key} className="p-2 align-top">{String(record[column.key] ?? "—")}</td>
                      ))}
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            ) : (
              <p className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">
                Записей пока нет.
              </p>
            )
          ) : isExpenseExecution ? (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1 text-xs text-muted-foreground">
                  <span>Период с</span>
                  <Input type="date" value={executionDates.from} max={executionDates.to}
                    onChange={(event) => setExecutionDates((current) => ({ ...current, from: event.target.value }))} />
                </label>
                <label className="grid gap-1 text-xs text-muted-foreground">
                  <span>Период по</span>
                  <Input type="date" value={executionDates.to} min={executionDates.from}
                    onChange={(event) => setExecutionDates((current) => ({ ...current, to: event.target.value }))} />
                </label>
              </div>
              <div className="grid gap-2">
                <Label className="text-xs">Аэропорты / базы · до 8</Label>
                <div className="max-h-28 space-y-2 overflow-y-auto rounded-md border p-2">
                  {basisOptionsQuery.isLoading && <p className="text-xs text-muted-foreground">Загрузка аэропортов…</p>}
                  {basisOptionsQuery.isError && <p role="alert" className="text-xs text-destructive">Не удалось загрузить аэропорты.</p>}
                  {basisOptions.map((basis) => (
                    <label key={basis.id} className="flex cursor-pointer items-center gap-2 text-xs">
                      <Checkbox
                        checked={executionBasisIds.includes(basis.id)}
                        disabled={!executionBasisIds.includes(basis.id) && executionBasisIds.length >= 8}
                        onCheckedChange={(checked) => setExecutionBasisIds((current) => checked
                          ? [...current, basis.id]
                          : current.filter((id) => id !== basis.id))}
                      />
                      <span>{basis.name}</span>
                    </label>
                  ))}
                  {!basisOptionsQuery.isLoading && !basisOptionsQuery.isError && !basisOptions.length && (
                    <p className="text-xs text-muted-foreground">Нет доступных аэропортов.</p>
                  )}
                </div>
              </div>
              <div className="text-xs text-muted-foreground">{data.startDate} — {data.endDate}</div>
              {!executionBasisIds.length ? (
                <p className="rounded-md border border-dashed p-3 text-center text-sm text-muted-foreground">
                  Выберите аэропорты, чтобы увидеть исполнение плана.
                </p>
              ) : data.series.length ? (
                <div className="max-h-52 overflow-auto">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-background text-left text-muted-foreground">
                      <tr>
                        <th className="p-2 font-medium">Аэропорт</th>
                        <th className="p-2 text-right font-medium">План, т</th>
                        <th className="p-2 text-right font-medium">Факт, т</th>
                        <th className="p-2 text-right font-medium">Исполнение</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.series.map((point) => (
                        <tr key={point.label} className="border-t">
                          <td className="p-2">{point.label}</td>
                          <td className="p-2 text-right tabular-nums">{formatValue(point.plannedExpenseTonnes ?? 0, "т")}</td>
                          <td className="p-2 text-right tabular-nums">{formatValue(point.actualExpenseTonnes ?? 0, "т")}</td>
                          <td className="p-2 text-right tabular-nums">
                            {point.completionPercent == null ? "—" : `${formatValue(point.completionPercent, "")}%`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <p className="rounded-md border border-dashed p-3 text-center text-sm text-muted-foreground">Нет данных за выбранный период.</p>}
              <p className="text-xs text-muted-foreground">Изменение аэропортов и периода действует только для этого просмотра, настройки виджета не меняются.</p>
            </div>
          ) : isMonthlyEconomics ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-xs text-muted-foreground">
                <span>Первый месяц</span>
                <Input
                  type="month"
                  value={monthlyDates.from}
                  min={monthInputValue(new Date(new Date().getFullYear(), new Date().getMonth() - 59, 1))}
                  max={monthlyDates.to}
                  onChange={(event) => setMonthlyDates((current) => ({ ...current, from: event.target.value }))}
                />
              </label>
              <label className="grid gap-1 text-xs text-muted-foreground">
                <span>Последний месяц</span>
                <Input
                  type="month"
                  value={monthlyDates.to}
                  min={monthlyDates.from}
                  max={monthInputValue(new Date())}
                  onChange={(event) => setMonthlyDates((current) => ({ ...current, to: event.target.value }))}
                />
              </label>
            </div>
          ) : data.visualization === "kpi" ? (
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
            ) : isMonthlyEconomics ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Режим графика остатков">
                  <span className="text-xs text-muted-foreground">График:</span>
                  {([
                    ["total", "Общая сумма"],
                    ["warehouse_product", "По складам и продуктам"],
                  ] as const).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={stockSeriesMode === mode}
                      onClick={() => setStockSeriesMode(mode)}
                      className={`rounded-md border px-2.5 py-1 text-xs transition-colors ${
                        stockSeriesMode === mode
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-input bg-background hover:bg-accent"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div
                  className="h-48 w-full"
                  role="img"
                  aria-label={stockSeriesMode === "total"
                    ? `Общие остатки на конец месяца: ${getProductLabels(data.stockProductTypes)}`
                    : "Остатки на конец месяца по каждому складу и продукту"}
                >
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart
                      data={stockSeriesMode === "total" ? data.series : monthlyComparisonChartData}
                      margin={{ top: 8, right: 10, bottom: 4, left: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="label" tick={{ fontSize: 10 }} minTickGap={16} />
                      <YAxis width={55} tick={{ fontSize: 10 }} />
                      <Tooltip formatter={(value) => formatValue(Number(value), "т")} />
                      {stockSeriesMode === "total" ? (
                        <Line
                          type="monotone"
                          dataKey="stockTonnes"
                          name={`Остаток: ${getProductLabels(data.stockProductTypes)}`}
                          stroke="hsl(var(--primary))"
                          strokeWidth={2}
                          dot
                        />
                      ) : (
                        <>
                          {warehouseProductSeries.map((item, index) => (
                            <Line
                              key={item.key}
                              type="monotone"
                              dataKey={item.key}
                              name={item.label}
                              stroke={`hsl(${(index * 67 + 18) % 360} 65% 48%)`}
                              strokeWidth={2}
                              dot={false}
                              connectNulls
                              hide={hiddenWarehouseProductSeries.includes(item.key)}
                            />
                          ))}
                        </>
                      )}
                    </LineChart>
                  </ResponsiveContainer>
                </div>
                {stockSeriesMode === "warehouse_product" && warehouseProductSeries.length > 0 && (
                  <div
                    className="flex max-h-24 flex-wrap gap-x-3 gap-y-1 overflow-y-auto text-xs"
                    role="group"
                    aria-label="Линии графика по складам и продуктам"
                  >
                    {warehouseProductSeries.map((item, index) => {
                      const hidden = hiddenWarehouseProductSeries.includes(item.key);
                      return (
                        <button
                          key={item.key}
                          type="button"
                          aria-pressed={!hidden}
                          aria-label={`${hidden ? "Показать" : "Скрыть"} линию ${item.label}`}
                          onClick={() => setHiddenWarehouseProductSeries((current) => (
                            current.includes(item.key)
                              ? current.filter((key) => key !== item.key)
                              : [...current, item.key]
                          ))}
                          className={`inline-flex items-center gap-1.5 rounded px-1 py-0.5 text-left hover:bg-accent ${
                            hidden ? "text-muted-foreground line-through" : ""
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className="h-0.5 w-3 shrink-0"
                            style={{ backgroundColor: `hsl(${(index * 67 + 18) % 360} 65% 48%)` }}
                          />
                          {item.label}
                        </button>
                      );
                    })}
                  </div>
                )}
                <div className="max-h-64 overflow-auto">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 bg-background text-left text-muted-foreground">
                      <tr>
                        <th className="p-2 font-medium" rowSpan={2}>Месяц</th>
                        <th className="border-l p-2 text-center font-medium" colSpan={3}>
                          {getProductLabels(data.stockProductTypes)}
                        </th>
                        <th className="border-l p-2 text-center font-medium" colSpan={3}>
                          {data.planningScope === "warehouse" ? "Итоги выбранных складов" : "Общие итоги"}
                        </th>
                      </tr>
                      <tr>
                        <th className="border-l p-2 text-right font-medium">Остаток, т</th>
                        <th className="p-2 text-right font-medium">Себестоимость, ₽/т</th>
                        <th className="p-2 text-right font-medium">Стоимость остатка, ₽</th>
                        <th className="border-l p-2 text-right font-medium">Выделено, т</th>
                        <th className="p-2 text-right font-medium">План приход / расход, т</th>
                        <th className="p-2 text-right font-medium">Факт приход / расход, т</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.series.map((point) => (
                        <tr key={point.label} className="border-t">
                          <td className="p-2">{point.label}</td>
                          <td className="border-l p-2 text-right tabular-nums">{formatValue(point.stockTonnes ?? point.value, "т")}</td>
                          <td className="p-2 text-right tabular-nums">{formatValue(point.averageCostPerTonne ?? 0, "₽/т")}</td>
                          <td className="p-2 text-right tabular-nums">{formatValue(point.stockValue ?? 0, "₽")}</td>
                          <td className="border-l p-2 text-right tabular-nums">{formatValue(point.allocatedVolumeTonnes ?? 0, "т")}</td>
                          <td className="p-2 text-right tabular-nums">
                            {formatValue(point.plannedIncomeTonnes ?? 0, "т")} / {formatValue(point.plannedExpenseTonnes ?? 0, "т")}
                          </td>
                          <td className="p-2 text-right tabular-nums">
                            {formatValue(point.actualIncomeTonnes ?? 0, "т")} / {formatValue(point.actualExpenseTonnes ?? 0, "т")}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="text-xs text-muted-foreground">
                  Остаток, себестоимость и стоимость рассчитаны по продуктам: {getProductLabels(data.stockProductTypes)}.
                  Выделение, план и факт — общие итоги выбранных складов; записи планирования не содержат продукт,
                  поэтому эти показатели не распределяются между продуктами.
                </p>
              </div>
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
