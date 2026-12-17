import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Fragment, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, ChevronDown, ChevronRight } from "lucide-react";
import { BaseWidget } from "../base-widget";
import { PlanFactChart, type PlanFactPoint } from "../plan-fact-chart";
import { WarehouseEconomyView } from "./warehouse-economy-view";
import { CustomWidgetComparisonLegend } from "../custom-widget-comparison-legend";
import { Skeleton } from "@/components/ui/skeleton";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import type { StockSeriesMode, WidgetProps } from "../../types";
import { dashboardCustomWidgetRefreshInterval } from "../../dashboard-realtime";
import { formatDashboardNumber, formatDashboardRecordValue } from "../../dashboard-value-formatting";

const EXPENSE_EXECUTION_METRIC = "planning.expense_execution_by_basis";
const BASIS_PLAN_FACT_METRIC = "planning.plan_fact_by_basis";
const WAREHOUSE_PLAN_FACT_METRIC = "planning.plan_fact_by_warehouse";
const FLEET_LOAD_METRIC = "logistics.fleet_load_by_carrier";
const UNPLANNED_ROUTES_METRIC = "logistics.unplanned_route_count";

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
  comparisonSeries?: PlanFactPoint[];
  stockProductTypes?: Array<"kerosene" | "pvkj">;
  planningScope?: "warehouse";
  warehouseProductSeries?: Array<{
    month: string;
    key: string;
    label: string;
    value: number;
  }>;
  warehouseEconomySeries?: Array<{
    month: string;
    warehouseId: string;
    warehouseName: string;
    allocatedVolumeTonnes: number;
    limitVolumeTonnes: number | null;
    limitProductType: "kerosene" | "pvkj" | null;
    limitExpiresAt: string | null;
    limitActive: boolean;
    products: Array<{
      productType: "kerosene" | "pvkj";
      stockTonnes: number;
      averageCostPerTonne: number | null;
      stockValue: number | null;
      plannedIncomeTonnes: number;
      plannedExpenseTonnes: number;
      actualIncomeTonnes: number;
      actualExpenseTonnes: number;
      incomeCompletionPercent: number | null;
      expenseCompletionPercent: number | null;
    }>;
  }>;
  series: Array<{
    label: string;
    value: number;
    comparisonLabel?: string;
    isPrimary?: boolean;
    productTotals?: Array<{
      productType: string | null;
      plannedIncomeTonnes: number;
      plannedExpenseTonnes: number;
      actualIncomeTonnes: number;
      actualExpenseTonnes: number;
    }>;
    stockTonnes?: number;
    stockValue?: number;
    averageCostPerTonne?: number;
    allocatedVolumeTonnes?: number;
    plannedIncomeTonnes?: number;
    plannedExpenseTonnes?: number;
    actualIncomeTonnes?: number;
    actualExpenseTonnes?: number;
    incomeCompletionPercent?: number | null;
    expenseCompletionPercent?: number | null;
    completionPercent?: number | null;
    vehicleCount?: number;
    loadedVehicleCount?: number;
    idleVehicleCount?: number;
    repairVehicleCount?: number;
    maintenanceVehicleCount?: number;
    routeCount?: number;
    timeUtilizationPercent?: number;
    capacityUtilizationPercent?: number | null;
    occupiedHours?: number;
    availableHours?: number;
    repairUnavailableHours?: number;
    maintenanceUnavailableHours?: number;
    otherUnavailableHours?: number;
    vehiclesWithoutCapacityCount?: number;
    vehicles?: Array<{
      id: string;
      regNumber: string;
      occupiedHours: number;
      availableHours: number;
      timeUtilizationPercent: number;
      capacityUtilizationPercent: number | null;
      capacityIssue?: "capacity" | "density" | null;
      repairPeriods: Array<{ start: string; end: string }>;
      maintenancePeriods: Array<{ start: string; end: string }>;
    }>;
    periodStart?: string | null;
    periodEnd?: string | null;
    isLate?: boolean;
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

function formatValue(value: number, unit: string) {
  const formatted = formatDashboardNumber(value);
  return unit ? `${formatted} ${unit}` : formatted;
}

function formatMonthAxisLabel(value: string) {
  if (!/^\d{4}-\d{2}$/.test(value)) return value;
  const date = new Date(`${value}-01T00:00:00.000Z`);
  return new Intl.DateTimeFormat("ru-RU", {
    month: "short",
    year: "2-digit",
    timeZone: "UTC",
  }).format(date);
}

function formatVehicleDays(hours: number | undefined) {
  return new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 }).format((hours ?? 0) / 24);
}

function formatHours(hours: number | undefined) {
  return `${new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 }).format(hours ?? 0)} ч`;
}

function formatPeriods(periods: Array<{ start: string; end: string }> | undefined) {
  if (!periods?.length) return "Нет";
  return periods.map(({ start, end }) => start === end ? start : `${start} — ${end}`).join(", ");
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

function getProductTypeLabel(productType: string | null) {
  if (productType === "kerosene") return "Керосин";
  if (productType === "pvkj") return "ПВКЖ";
  return "Без продукта";
}

function getHiddenSeries(configValue: unknown) {
  return Array.isArray(configValue)
    ? configValue.filter((value): value is string => typeof value === "string")
    : [];
}

function getStockSeriesMode(configValue: unknown): StockSeriesMode {
  return configValue === "total" || configValue === "warehouse_product"
    ? configValue
    : "warehouse_product";
}

export default function CustomDashboardWidget({
  widgetKey,
  config,
  dashboardPeriod,
  isEditMode,
  onEdit,
  onRemove,
  onConfigChange,
}: WidgetProps) {
  const monthlyEconomicsConfig = config?.metricKey === "warehouse.monthly_stock_economics";
  const expenseExecutionConfig = Array.isArray(config?.basisIds);
  const basisPlanFactConfig = config?.metricKey === BASIS_PLAN_FACT_METRIC;
  const warehousePlanFactConfig = config?.metricKey === WAREHOUSE_PLAN_FACT_METRIC;
  const [selectedWarehouseIds, setSelectedWarehouseIds] = useState<string[]>(
    Array.isArray(config?.warehouseIds) ? config.warehouseIds.filter((id: unknown): id is string => typeof id === "string") : [],
  );
  const [executionBasisIds, setExecutionBasisIds] = useState<string[]>(
    Array.isArray(config?.basisIds) ? config.basisIds.filter((id: unknown): id is string => typeof id === "string") : [],
  );
  const [stockSeriesMode, setStockSeriesMode] = useState<StockSeriesMode>(
    () => getStockSeriesMode(config?.stockSeriesMode),
  );
  const [hiddenWarehouseProductSeries, setHiddenWarehouseProductSeries] = useState<string[]>(
    () => getHiddenSeries(config?.hiddenWarehouseProductSeries),
  );
  const [hiddenComparisonSeries, setHiddenComparisonSeries] = useState<string[]>(
    () => getHiddenSeries(config?.hiddenComparisonSeries),
  );
  const [hiddenPieSeries, setHiddenPieSeries] = useState<string[]>(
    () => getHiddenSeries(config?.hiddenPieSeries),
  );
  const [expandedFleetCarriers, setExpandedFleetCarriers] = useState<Set<string>>(() => new Set());
  const [planFactFiltersOpen, setPlanFactFiltersOpen] = useState(false);
  const selectedProductTypes: Array<"kerosene" | "pvkj"> = Array.isArray(config?.productTypes)
    ? config.productTypes.filter((productType: unknown): productType is "kerosene" | "pvkj" =>
      productType === "kerosene" || productType === "pvkj")
    : ["kerosene", "pvkj"];
  const selectedEconomyMetrics = Array.isArray(config?.visibleEconomyMetrics)
    ? config.visibleEconomyMetrics.filter((key: unknown): key is string => typeof key === "string")
    : undefined;
  const params = new URLSearchParams();
  for (const key of ["range", "from", "to", "historyFrom", "historyTo", "basisId", "groupBy"] as const) {
    const value = config?.[key];
    if (!expenseExecutionConfig && typeof value === "string" && value) params.set(key, value);
  }
  if (typeof config?.rowLimit === "number") params.set("rowLimit", String(config.rowLimit));
  if (Array.isArray(config?.visibleFields)) {
    for (const field of config.visibleFields) {
      if (typeof field === "string") params.append("visibleFields", field);
    }
  }
  if (Array.isArray(config?.warehouseIds) || warehousePlanFactConfig) {
    for (const id of selectedWarehouseIds) {
      if (typeof id === "string") params.append("warehouseIds", id);
    }
  }
  if (basisPlanFactConfig) {
    params.set("basisIds", executionBasisIds.join(","));
  }
  if (Array.isArray(config?.productTypes)) {
    for (const productType of config.productTypes) {
      if (productType === "kerosene" || productType === "pvkj") params.append("productTypes", productType);
    }
  }
  if (monthlyEconomicsConfig) {
    const periodFrom = dashboardPeriod?.from ?? new Date().toISOString().slice(0, 7) + "-01";
    const periodTo = dashboardPeriod?.to ?? new Date().toISOString().slice(0, 10);
    params.set("range", "custom");
    params.set("from", periodFrom);
    params.set("to", periodTo);
    if (dashboardPeriod?.compareFrom && dashboardPeriod?.compareTo) {
      params.set("compareFrom", dashboardPeriod.compareFrom);
      params.set("compareTo", dashboardPeriod.compareTo);
    }
    params.set("stockSeriesMode", stockSeriesMode);
  }
  if (expenseExecutionConfig) {
    params.set("range", "custom");
    if (dashboardPeriod?.from) params.set("from", dashboardPeriod.from);
    if (dashboardPeriod?.to) params.set("to", dashboardPeriod.to);
    params.set("basisIds", executionBasisIds.join(","));
    if (dashboardPeriod?.compareFrom && dashboardPeriod?.compareTo) {
      params.set("compareFrom", dashboardPeriod.compareFrom);
      params.set("compareTo", dashboardPeriod.compareTo);
    }
  } else if (dashboardPeriod) {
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
    setSelectedWarehouseIds(Array.isArray(config?.warehouseIds)
      ? config.warehouseIds.filter((id: unknown): id is string => typeof id === "string")
      : []);
  }, [config?.warehouseIds]);

  useEffect(() => {
    setStockSeriesMode(getStockSeriesMode(config?.stockSeriesMode));
    setHiddenWarehouseProductSeries(getHiddenSeries(config?.hiddenWarehouseProductSeries));
    setHiddenComparisonSeries(getHiddenSeries(config?.hiddenComparisonSeries));
    setHiddenPieSeries(getHiddenSeries(config?.hiddenPieSeries));
  }, [config?.stockSeriesMode, config?.hiddenWarehouseProductSeries, config?.hiddenComparisonSeries, config?.hiddenPieSeries]);

  const basisOptionsQuery = useQuery<CustomWidgetBasisOption[]>({
    queryKey: ["/api/dashboard/widgets/custom/bases"],
    queryFn: async () => {
      const response = await fetch("/api/dashboard/widgets/custom/bases", { credentials: "include" });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.message || "Не удалось загрузить аэропорты.");
      return body as CustomWidgetBasisOption[];
    },
    enabled: expenseExecutionConfig
      || basisPlanFactConfig
      || query.data?.metricKey === EXPENSE_EXECUTION_METRIC
      || query.data?.metricKey === BASIS_PLAN_FACT_METRIC,
  });
  const basisOptions = basisOptionsQuery.data ?? [];
  const warehouseOptionsQuery = useQuery<CustomWidgetBasisOption[]>({
    queryKey: ["/api/dashboard/widgets/custom/warehouses"],
    queryFn: async () => {
      const response = await fetch("/api/dashboard/widgets/custom/warehouses", { credentials: "include" });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.message || "Не удалось загрузить склады.");
      return body as CustomWidgetBasisOption[];
    },
    enabled: warehousePlanFactConfig
      || query.data?.metricKey === WAREHOUSE_PLAN_FACT_METRIC
      || query.data?.metricKey === "warehouse.monthly_stock_economics",
  });
  const warehouseOptions = warehouseOptionsQuery.data ?? [];

  const data = query.data;
  const isMonthlyEconomics = monthlyEconomicsConfig || data?.metricKey === "warehouse.monthly_stock_economics";
  const isExpenseExecution = expenseExecutionConfig || data?.metricKey === EXPENSE_EXECUTION_METRIC;
  const isBasisPlanFact = basisPlanFactConfig || data?.metricKey === BASIS_PLAN_FACT_METRIC;
  const isWarehousePlanFact = warehousePlanFactConfig || data?.metricKey === WAREHOUSE_PLAN_FACT_METRIC;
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
  const comparisonSeriesLabels = [...new Set(data?.series.flatMap((point) => (
    point.comparisonLabel ? [point.comparisonLabel] : []
  )) ?? [])];
  const comparisonSeriesKeys = new Map(comparisonSeriesLabels.map((label, index) => [label, `comparison_${index}`]));
  const comparisonChartData = comparisonSeriesLabels.length
    ? [...(data?.series ?? []).reduce((rows, point) => {
      const row = rows.get(point.label) ?? { label: point.label };
      if (point.comparisonLabel) row[comparisonSeriesKeys.get(point.comparisonLabel)!] = point.value;
      rows.set(point.label, row);
      return rows;
    }, new Map<string, Record<string, string | number>>()).values()]
    : [];
  const comparisonLegendItems = comparisonSeriesLabels.map((label, index) => ({
    key: label,
    label,
    color: `hsl(${(index * 67 + 18) % 360} 65% 48%)`,
  }));
  const pieLegendItems = (data?.series ?? []).map((point, index) => ({
    key: point.label,
    label: point.label,
    color: `hsl(${(index * 67) % 360} 65% 52%)`,
  }));
  const visiblePieSeries = (data?.series ?? []).filter((point) => !hiddenPieSeries.includes(point.label));
  const toggleComparisonSeries = (label: string) => {
    const nextHiddenSeries = hiddenComparisonSeries.includes(label)
      ? hiddenComparisonSeries.filter((item) => item !== label)
      : [...hiddenComparisonSeries, label];
    setHiddenComparisonSeries(nextHiddenSeries);
    onConfigChange?.({ ...config, hiddenComparisonSeries: nextHiddenSeries });
  };
  const togglePieSeries = (label: string) => {
    const nextHiddenSeries = hiddenPieSeries.includes(label)
      ? hiddenPieSeries.filter((item) => item !== label)
      : [...hiddenPieSeries, label];
    setHiddenPieSeries(nextHiddenSeries);
    onConfigChange?.({ ...config, hiddenPieSeries: nextHiddenSeries });
  };
  const toggleWarehouseProductSeries = (key: string) => {
    const nextHiddenSeries = hiddenWarehouseProductSeries.includes(key)
      ? hiddenWarehouseProductSeries.filter((item) => item !== key)
      : [...hiddenWarehouseProductSeries, key];
    setHiddenWarehouseProductSeries(nextHiddenSeries);
    onConfigChange?.({ ...config, hiddenWarehouseProductSeries: nextHiddenSeries });
  };
  const changeStockSeriesMode = (mode: StockSeriesMode) => {
    setStockSeriesMode(mode);
    onConfigChange?.({ ...config, stockSeriesMode: mode });
  };
  const toggleProductType = (productType: "kerosene" | "pvkj", checked: boolean) => {
    const next = checked
      ? [...new Set([...selectedProductTypes, productType])]
      : selectedProductTypes.filter((item) => item !== productType);
    if (next.length === 0) return;
    onConfigChange?.({ ...config, productTypes: next });
  };
  const togglePlanFactEntity = (id: string, selectedIds: string[], kind: "warehouseIds" | "basisIds") => {
    const next = selectedIds.includes(id)
      ? selectedIds.filter((selectedId) => selectedId !== id)
      : [...selectedIds, id];
    if (kind === "warehouseIds") setSelectedWarehouseIds(next);
    else setExecutionBasisIds(next);
    onConfigChange?.({ ...config, [kind]: next });
  };
  return (
    <BaseWidget
      title={data?.title ?? "Пользовательский виджет"}
      description={data?.description ?? data?.metricLabel}
      icon={BarChart3}
      isEditMode={isEditMode}
      onEdit={onEdit}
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
                        <td key={column.key} className="p-2 align-top">
                          {formatDashboardRecordValue(column.key, record[column.key])}
                        </td>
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
          ) : isBasisPlanFact || isWarehousePlanFact ? (
            <div className="space-y-3">
              <div className="grid gap-2">
                <button
                  type="button"
                  aria-expanded={planFactFiltersOpen}
                  onClick={() => setPlanFactFiltersOpen((open) => !open)}
                  className="flex min-h-10 w-full items-center justify-between rounded-md border bg-muted/20 px-3 text-left text-sm font-medium hover:bg-accent"
                >
                  <span>
                    {isBasisPlanFact ? "Выбрать аэропорты" : "Выбрать склады"}
                    <span className="ml-2 text-xs font-normal text-muted-foreground">
                      · {isBasisPlanFact ? executionBasisIds.length : selectedWarehouseIds.length} выбрано · максимум 10
                    </span>
                  </span>
                  {planFactFiltersOpen
                    ? <ChevronDown className="h-4 w-4 shrink-0" />
                    : <ChevronRight className="h-4 w-4 shrink-0" />}
                </button>
                {planFactFiltersOpen && <div className="max-h-48 space-y-2 overflow-y-auto rounded-md border p-2">
                  {isBasisPlanFact && basisOptionsQuery.isLoading && <p className="text-xs text-muted-foreground">Загрузка аэропортов…</p>}
                  {isBasisPlanFact && basisOptionsQuery.isError && <p role="alert" className="text-xs text-destructive">Не удалось загрузить аэропорты.</p>}
                  {isWarehousePlanFact && warehouseOptionsQuery.isLoading && <p className="text-xs text-muted-foreground">Загрузка складов…</p>}
                  {isWarehousePlanFact && warehouseOptionsQuery.isError && <p role="alert" className="text-xs text-destructive">Не удалось загрузить склады.</p>}
                  {(isBasisPlanFact ? basisOptions : warehouseOptions).map((option) => {
                    const selectedIds = isBasisPlanFact ? executionBasisIds : selectedWarehouseIds;
                    return (
                      <label key={option.id} className="flex cursor-pointer items-center gap-2 text-xs">
                        <Checkbox
                          checked={selectedIds.includes(option.id)}
                          disabled={!selectedIds.includes(option.id) && selectedIds.length >= 10}
                          onCheckedChange={(checked) => {
                            togglePlanFactEntity(
                              option.id,
                              selectedIds,
                              isBasisPlanFact ? "basisIds" : "warehouseIds",
                            );
                          }}
                        />
                        <span>{option.name}</span>
                      </label>
                    );
                  })}
                  {isBasisPlanFact && !basisOptionsQuery.isLoading && !basisOptionsQuery.isError && !basisOptions.length && (
                    <p className="text-xs text-muted-foreground">Нет доступных аэропортов.</p>
                  )}
                  {isWarehousePlanFact && !warehouseOptionsQuery.isLoading && !warehouseOptionsQuery.isError && !warehouseOptions.length && (
                    <p className="text-xs text-muted-foreground">Нет доступных складов.</p>
                  )}
                </div>}
              </div>
              {isWarehousePlanFact && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md bg-muted/20 px-3 py-2" role="group" aria-label="Фильтр по продукту">
                  <span className="text-xs font-medium">Продукт:</span>
                  {([
                    ["kerosene", "Керосин"],
                    ["pvkj", "ПВКЖ"],
                  ] as const).map(([productType, label]) => (
                    <label key={productType} className="flex cursor-pointer items-center gap-2 text-xs">
                      <Checkbox
                        checked={selectedProductTypes.includes(productType)}
                        onCheckedChange={(checked) => toggleProductType(productType, checked === true)}
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              )}
              <div className="text-xs text-muted-foreground">Период дашборда: {data.startDate} — {data.endDate}</div>
              {!(isBasisPlanFact ? executionBasisIds.length : selectedWarehouseIds.length) ? (
                <p className="rounded-md border border-dashed p-3 text-center text-sm text-muted-foreground">
                  Выберите объекты, чтобы увидеть план и факт.
                </p>
              ) : data.visualization === "bar" && data.series.length ? (
                <PlanFactChart
                  series={data.series as PlanFactPoint[]}
                  mode="warehouse"
                  height={240}
                  primaryPeriodStart={data.startDate}
                  comparisonSeries={data.comparisonSeries}
                  comparisonPeriodStart={data.previousPeriod?.startDate}
                />
              ) : data.series.length ? (
                <div className="overflow-auto">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 bg-background text-left text-muted-foreground">
                      <tr>
                        <th className="p-2 font-medium">{isBasisPlanFact ? "Аэропорт · продукт" : "Склад · продукт"}</th>
                        <th className="p-2 text-right font-medium">Поступление, план / факт</th>
                        <th className="p-2 text-right font-medium">Исполнение</th>
                        <th className="p-2 text-right font-medium">Расход, план / факт</th>
                        <th className="p-2 text-right font-medium">Исполнение</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.series.map((point) => (
                        <tr key={point.label} className="border-t">
                          <td className="p-2">{point.label}</td>
                          <td className="p-2 text-right tabular-nums">
                            {formatValue(point.plannedIncomeTonnes ?? 0, "т")} / {formatValue(point.actualIncomeTonnes ?? 0, "т")}
                          </td>
                          <td className="p-2 text-right tabular-nums">
                            {point.incomeCompletionPercent == null ? "—" : `${formatValue(point.incomeCompletionPercent, "")}%`}
                          </td>
                          <td className="p-2 text-right tabular-nums">
                            {formatValue(point.plannedExpenseTonnes ?? 0, "т")} / {formatValue(point.actualExpenseTonnes ?? 0, "т")}
                          </td>
                          <td className="p-2 text-right tabular-nums">
                            {point.expenseCompletionPercent == null ? "—" : `${formatValue(point.expenseCompletionPercent, "")}%`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <p className="rounded-md border border-dashed p-3 text-center text-sm text-muted-foreground">Нет данных за выбранный период и объекты.</p>}
              {isBasisPlanFact && (
                <p className="text-xs text-muted-foreground">
                  Факт общего склада может отражаться в нескольких связанных аэропортах; не суммируйте строки аэропортов как общий итог.
                </p>
              )}
            </div>
          ) : isExpenseExecution ? (
            <div className="space-y-3">
              <div className="grid gap-2">
                <button
                  type="button"
                  aria-expanded={planFactFiltersOpen}
                  onClick={() => setPlanFactFiltersOpen((open) => !open)}
                  className="flex min-h-10 w-full items-center justify-between rounded-md border bg-muted/20 px-3 text-left text-sm font-medium hover:bg-accent"
                >
                  <span>
                    Выбрать аэропорты
                    <span className="ml-2 text-xs font-normal text-muted-foreground">
                      · {executionBasisIds.length} выбрано · максимум 10
                    </span>
                  </span>
                  {planFactFiltersOpen
                    ? <ChevronDown className="h-4 w-4 shrink-0" />
                    : <ChevronRight className="h-4 w-4 shrink-0" />}
                </button>
                {planFactFiltersOpen && <div className="max-h-48 space-y-2 overflow-y-auto rounded-md border p-2">
                  {basisOptionsQuery.isLoading && <p className="text-xs text-muted-foreground">Загрузка аэропортов…</p>}
                  {basisOptionsQuery.isError && <p role="alert" className="text-xs text-destructive">Не удалось загрузить аэропорты.</p>}
                  {basisOptions.map((basis) => (
                    <label key={basis.id} className="flex cursor-pointer items-center gap-2 text-xs">
                      <Checkbox
                        checked={executionBasisIds.includes(basis.id)}
                        disabled={!executionBasisIds.includes(basis.id) && executionBasisIds.length >= 10}
                        onCheckedChange={() => togglePlanFactEntity(basis.id, executionBasisIds, "basisIds")}
                      />
                      <span>{basis.name}</span>
                    </label>
                  ))}
                  {!basisOptionsQuery.isLoading && !basisOptionsQuery.isError && !basisOptions.length && (
                    <p className="text-xs text-muted-foreground">Нет доступных аэропортов.</p>
                  )}
                </div>}
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md bg-muted/20 px-3 py-2" role="group" aria-label="Фильтр по продукту">
                <span className="text-xs font-medium">Продукт:</span>
                {([
                  ["kerosene", "Керосин"],
                  ["pvkj", "ПВКЖ"],
                ] as const).map(([productType, label]) => (
                  <label key={productType} className="flex cursor-pointer items-center gap-2 text-xs">
                    <Checkbox
                      checked={selectedProductTypes.includes(productType)}
                      onCheckedChange={(checked) => toggleProductType(productType, checked === true)}
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
              <div className="text-xs text-muted-foreground">Период дашборда: {data.startDate} — {data.endDate}</div>
              {!executionBasisIds.length ? (
                <p className="rounded-md border border-dashed p-3 text-center text-sm text-muted-foreground">
                  Выберите аэропорты, чтобы увидеть исполнение плана.
                </p>
              ) : data.visualization === "bar" && data.series.length ? (
                <PlanFactChart
                  series={data.series as PlanFactPoint[]}
                  mode="expense"
                  height={240}
                />
              ) : data.series.length ? (
                <div className="overflow-auto">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-background text-left text-muted-foreground">
                      <tr>
                        <th className="p-2 font-medium">Аэропорт · продукт</th>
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
              <p className="text-xs text-muted-foreground">Период задаётся вверху дашборда; выбор аэропортов действует только для этого блока.</p>
            </div>
          ) : isMonthlyEconomics ? (
            <p className="text-xs text-muted-foreground">История остатков следует периоду дашборда: {data.startDate} — {data.endDate}</p>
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
          {data.previousPeriod && data.changes && !isBasisPlanFact && !isWarehousePlanFact && (
            <div className="rounded-md border bg-muted/30 px-3 py-2 text-xs" aria-label="Сравнение периодов">
              <div className="grid gap-2 sm:grid-cols-2">
                <div>
                  <div className="text-muted-foreground">Выбранный период · {data.startDate} — {data.endDate}</div>
                  <div className="mt-0.5 font-semibold tabular-nums">{formatValue(data.value, data.unit)}</div>
                </div>
                <div>
                  <div className="text-muted-foreground">
                    Период для сравнения · {data.previousPeriod.startDate} — {data.previousPeriod.endDate}
                  </div>
                  <div className="mt-0.5 font-semibold tabular-nums">
                    {formatValue(data.previousPeriod.value, data.unit)}
                  </div>
                </div>
              </div>
              <div className="mt-1.5 border-t pt-1.5 font-medium">
                Разница: {formatChangeValue(data.changes.value.absolute, data.unit)}
                {data.changes.value.percentage === null
                  ? " · процент не рассчитывается при нулевом значении"
                  : ` (${formatChangePercentage(data.changes.value.percentage)})`}
              </div>
            </div>
          )}
          {data.metricKey === FLEET_LOAD_METRIC ? (
            data.series.length ? (
              <div className="space-y-2">
                <div className="space-y-1 text-xs text-muted-foreground">
                  <p>Загрузка за период дашборда: {data.startDate} — {data.endDate}</p>
                  <p>Пересекающиеся маршруты учитываются один раз. Ремонт, ТО и другие ограничения вычитаются из доступного времени и вместимости.</p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[720px] text-xs">
                    <thead className="sticky top-0 bg-background text-left text-muted-foreground">
                      <tr>
                        <th className="p-2 font-medium">Перевозчик</th>
                        <th className="p-2 text-right font-medium">Занятое время</th>
                        <th className="p-2 text-right font-medium">Использование вместимости</th>
                        <th className="p-2 text-right font-medium">Машины</th>
                        <th className="p-2 text-right font-medium">На линии</th>
                        <th className="p-2 text-right font-medium">Простой</th>
                        <th className="p-2 text-right font-medium">Ремонт</th>
                        <th className="p-2 text-right font-medium">ТО</th>
                      </tr>
                    </thead>
                    <tbody>{data.series.map((point) => (
                      <Fragment key={point.label}>
                      <tr className="border-t">
                        <td className="p-2">
                          <button
                            type="button"
                            className="inline-flex items-center gap-1 text-left hover:underline"
                            aria-expanded={expandedFleetCarriers.has(point.label)}
                            onClick={() => setExpandedFleetCarriers((current) => {
                              const next = new Set(current);
                              if (next.has(point.label)) next.delete(point.label);
                              else next.add(point.label);
                              return next;
                            })}
                          >
                            {expandedFleetCarriers.has(point.label)
                              ? <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                              : <ChevronRight className="h-3.5 w-3.5 shrink-0" />}
                            {point.label}
                          </button>
                        </td>
                        <td className="p-2 text-right tabular-nums">{formatValue(point.timeUtilizationPercent ?? point.value, "%")}</td>
                        <td className="p-2 text-right tabular-nums">
                          {point.capacityUtilizationPercent == null
                            ? "Нет данных"
                            : formatValue(point.capacityUtilizationPercent, "%")}
                        </td>
                        <td className="p-2 text-right tabular-nums">{point.vehicleCount ?? 0}</td>
                        <td className="p-2 text-right tabular-nums">{point.loadedVehicleCount ?? 0}</td>
                        <td className="p-2 text-right tabular-nums">{point.idleVehicleCount ?? 0}</td>
                        <td className="p-2 text-right tabular-nums">
                          {point.repairVehicleCount ?? 0}
                          <span className="block text-muted-foreground">{formatVehicleDays(point.repairUnavailableHours)} маш.-дн.</span>
                        </td>
                        <td className="p-2 text-right tabular-nums">
                          {point.maintenanceVehicleCount ?? 0}
                          <span className="block text-muted-foreground">{formatVehicleDays(point.maintenanceUnavailableHours)} маш.-дн.</span>
                        </td>
                      </tr>
                      {expandedFleetCarriers.has(point.label) && (
                        <tr className="border-t bg-muted/20">
                          <td colSpan={8} className="p-2">
                            {point.vehicles?.length ? (
                              <div className="overflow-x-auto">
                                <table className="w-full min-w-[640px] text-xs">
                                  <thead className="text-left text-muted-foreground">
                                    <tr>
                                      <th className="p-2 font-medium">Машина</th>
                                      <th className="p-2 text-right font-medium">Занятое время</th>
                                      <th className="p-2 text-right font-medium">Использование вместимости</th>
                                      <th className="p-2 font-medium">Ремонт</th>
                                      <th className="p-2 font-medium">ТО</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {point.vehicles.map((vehicle) => (
                                      <tr key={vehicle.id} className="border-t">
                                        <td className="p-2">{vehicle.regNumber}</td>
                                        <td className="p-2 text-right tabular-nums">
                                          {formatHours(vehicle.occupiedHours)} из {formatHours(vehicle.availableHours)}
                                          <span className="block text-muted-foreground">
                                            {formatValue(vehicle.timeUtilizationPercent, "%")}
                                          </span>
                                        </td>
                                        <td className="p-2 text-right tabular-nums">
                                          {vehicle.capacityUtilizationPercent == null
                                            ? "Нет данных"
                                            : formatValue(vehicle.capacityUtilizationPercent, "%")}
                                        </td>
                                        <td className="p-2">{formatPeriods(vehicle.repairPeriods)}</td>
                                        <td className="p-2">{formatPeriods(vehicle.maintenancePeriods)}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            ) : <p className="p-2 text-muted-foreground">Нет данных по машинам.</p>}
                          </td>
                        </tr>
                      )}
                      </Fragment>
                    ))}</tbody>
                  </table>
                  {data.series.some((point) => (point.vehiclesWithoutCapacityCount ?? 0) > 0) && (
                    <div className="mt-2 rounded-md bg-muted/40 p-2 text-xs">
                      <p className="font-medium">Эти машины не включены в расчёт вместимости:</p>
                      <ul className="mt-1 space-y-1 text-muted-foreground">
                        {data.series.flatMap((point) => (point.vehicles ?? [])
                          .filter((vehicle) => vehicle.capacityIssue)
                          .map((vehicle) => (
                            <li key={vehicle.id}>
                              {vehicle.regNumber} ({point.label}) — {vehicle.capacityIssue === "density"
                                ? "не задана плотность для вместимости в м³"
                                : "не задана вместимость"}
                            </li>
                          )))}
                      </ul>
                    </div>
                  )}
                </div>
              </div>
            ) : <p className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">Нет активных машин за выбранный период.</p>
          ) : data.metricKey === UNPLANNED_ROUTES_METRIC ? (
            data.series.length ? (
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground">Маршруты без расписания · {data.startDate} — {data.endDate}</p>
                <div className="max-h-56 overflow-auto">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 bg-background text-left text-muted-foreground">
                      <tr>
                        <th className="p-2 font-medium">Маршрут</th>
                        <th className="p-2 font-medium">Период</th>
                        <th className="p-2 font-medium">Состояние</th>
                      </tr>
                    </thead>
                    <tbody>{data.series.map((point, index) => (
                      <tr key={`${point.label}-${index}`} className="border-t">
                        <td className="p-2">{point.label}</td>
                        <td className="p-2">{point.periodStart ?? "Без даты"} — {point.periodEnd ?? "Без срока"}</td>
                        <td className={`p-2 ${point.isLate ? "font-medium text-destructive" : "text-muted-foreground"}`}>
                          {point.isLate ? "Просрочен" : "Не расписан"}
                        </td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              </div>
            ) : <p className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">Нерасписанных маршрутов за выбранный период нет.</p>
          ) : data.visualization !== "kpi"
            && !data.metricKey.startsWith("records.")
            && !isExpenseExecution
            && !isBasisPlanFact
            && !isWarehousePlanFact
            && (
            data.series.length === 0 ? (
              <p className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">
                {data.metricKey.startsWith("logistics.plan_")
                  ? "Запланированных маршрутов за выбранный период нет."
                  : "За выбранный период данных нет."}
              </p>
            ) : isMonthlyEconomics ? (
              <div className="space-y-3">
                <WarehouseEconomyView
                  rows={data.warehouseEconomySeries ?? []}
                  warehouseOptions={warehouseOptions}
                  selectedWarehouseIds={selectedWarehouseIds}
                  selectedProductTypes={selectedProductTypes}
                  visibleMetrics={selectedEconomyMetrics}
                  periodFrom={data.startDate}
                  periodTo={data.endDate}
                  onWarehouseIdsChange={(ids) => {
                    setSelectedWarehouseIds(ids);
                    onConfigChange?.({ ...config, warehouseIds: ids });
                  }}
                  onProductTypesChange={(types) => onConfigChange?.({ ...config, productTypes: types })}
                  onVisibleMetricsChange={(metrics) => onConfigChange?.({ ...config, visibleEconomyMetrics: metrics })}
                />
                <div hidden>
                <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Режим графика остатков">
                  <span className="text-xs text-muted-foreground">График:</span>
                  {([
                    ["warehouse_product", "По складам и продуктам"],
                    ["total", "Общая сумма"],
                  ] as const).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={stockSeriesMode === mode}
                      onClick={() => changeStockSeriesMode(mode)}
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
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 10 }}
                        minTickGap={16}
                        tickFormatter={formatMonthAxisLabel}
                      />
                      <YAxis
                        width={55}
                        tick={{ fontSize: 10 }}
                        tickFormatter={(value) => formatValue(Number(value), "т")}
                      />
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
                          onClick={() => toggleWarehouseProductSeries(item.key)}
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
                        <th className="p-2 text-right font-medium">План по продукту, т</th>
                        <th className="p-2 text-right font-medium">Факт по продукту, т</th>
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
                            <div className="space-y-1">
                              {(point.productTotals ?? []).map((product) => (
                                <div key={product.productType ?? "unclassified"}>
                                  <span className="text-muted-foreground">{getProductTypeLabel(product.productType)}:</span>{" "}
                                  {formatValue(product.plannedIncomeTonnes, "т")} / {formatValue(product.plannedExpenseTonnes, "т")}
                                </div>
                              ))}
                            </div>
                          </td>
                          <td className="p-2 text-right tabular-nums">
                            <div className="space-y-1">
                              {(point.productTotals ?? []).map((product) => (
                                <div key={product.productType ?? "unclassified"}>
                                  <span className="text-muted-foreground">{getProductTypeLabel(product.productType)}:</span>{" "}
                                  {formatValue(product.actualIncomeTonnes, "т")} / {formatValue(product.actualExpenseTonnes, "т")}
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {data.warehouseEconomySeries?.length ? (
                  <div className="space-y-2">
                    <h4 className="text-sm font-medium">Остаток и условия по каждому складу</h4>
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[850px] text-xs">
                        <thead className="bg-background text-left text-muted-foreground">
                          <tr>
                            <th className="p-2 font-medium">Склад</th>
                            <th className="p-2 font-medium">Месяц</th>
                            <th className="p-2 font-medium">Продукт</th>
                            <th className="p-2 text-right font-medium">Остаток, т</th>
                            <th className="p-2 text-right font-medium">Себестоимость, ₽/т</th>
                            <th className="p-2 text-right font-medium">Стоимость, ₽</th>
                            <th className="p-2 text-right font-medium">Выделено, т</th>
                            <th className="p-2 text-right font-medium">Лимит, т</th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.warehouseEconomySeries.map((warehouse) => (
                            warehouse.products.map((product, index) => {
                              const hasLimit = warehouse.limitProductType === product.productType
                                && warehouse.limitVolumeTonnes != null;
                              return (
                                <tr key={`${warehouse.month}:${warehouse.warehouseId}:${product.productType}`} className="border-t">
                                  <td className="p-2">{warehouse.warehouseName}</td>
                                  <td className="p-2">{warehouse.month}</td>
                                  <td className="p-2">{getProductTypeLabel(product.productType)}</td>
                                  <td className="p-2 text-right tabular-nums">{formatValue(product.stockTonnes, "т")}</td>
                                  <td className="p-2 text-right tabular-nums">
                                    {product.averageCostPerTonne == null ? "—" : formatValue(product.averageCostPerTonne, "₽/т")}
                                  </td>
                                  <td className="p-2 text-right tabular-nums">
                                    {product.stockValue == null ? "—" : formatValue(product.stockValue, "₽")}
                                  </td>
                                  <td className="p-2 text-right tabular-nums">
                                    {index === 0 ? formatValue(warehouse.allocatedVolumeTonnes, "т") : "—"}
                                  </td>
                                  <td className="p-2 text-right tabular-nums">
                                    {!hasLimit ? "—" : (
                                      <span title={warehouse.limitExpiresAt ? `Срок действия до ${warehouse.limitExpiresAt}` : undefined}>
                                        {formatValue(warehouse.limitVolumeTonnes!, "т")}
                                        {warehouse.limitActive ? "" : " · истёк"}
                                      </span>
                                    )}
                                  </td>
                                </tr>
                              );
                            })
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Выделенный объём показан один раз на склад. Лимит относится к указанному продукту и отражает текущее состояние, а не историю за выбранный месяц; просроченный лимит отмечен отдельно.
                    </p>
                  </div>
                ) : null}
                <p className="text-xs text-muted-foreground">
                  Остаток, себестоимость и стоимость рассчитаны по продуктам: {getProductLabels(data.stockProductTypes)}.
                  План и факт показаны отдельно по каждому продукту; незаклассифицированный факт вынесен в строку «Без продукта».
                  Плановые записи относятся к керосину.
                </p>
                </div>
              </div>
            ) : data.visualization === "table" && comparisonSeriesLabels.length ? (
              <div className="max-h-52 overflow-auto">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-background text-left text-muted-foreground">
                    <tr>
                      <th className="p-2 font-medium">Группа</th>
                      <th className="p-2 font-medium">Серия</th>
                      <th className="p-2 text-right font-medium">{data.metricLabel}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.series.map((point) => (
                      <tr key={`${point.label}-${point.comparisonLabel ?? ""}`} className="border-t">
                        <td className="p-2">{point.label}</td>
                        <td className="p-2">{point.comparisonLabel ?? "Не указан"}</td>
                        <td className="p-2 text-right tabular-nums">{formatValue(point.value, data.unit)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : data.visualization === "table" ? (
              <div className="max-h-52 overflow-auto">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-background text-left text-muted-foreground">
                    <tr>
                      <th className="p-2 font-medium">Период</th>
                      {comparisonSeriesLabels.length > 0 && <th className="p-2 font-medium">Показатель</th>}
                      <th className="p-2 text-right font-medium">{data.metricLabel}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.series.map((point) => (
                      <tr key={point.label} className="border-t">
                        <td className="p-2">{point.label}</td>
                        {comparisonSeriesLabels.length > 0 && <td className="p-2">{point.comparisonLabel}</td>}
                        <td className="p-2 text-right tabular-nums">{formatValue(point.value, data.unit)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="h-52 w-full" role="group" aria-label={`${data.metricLabel} по периодам`}>
                  <ResponsiveContainer width="100%" height="100%">
                    {data.visualization === "bar" && comparisonSeriesLabels.length ? (
                      <BarChart data={comparisonChartData} margin={{ top: 8, right: 10, bottom: 4, left: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="label" tick={{ fontSize: 10 }} minTickGap={16} />
                        <YAxis
                          width={55}
                          tick={{ fontSize: 10 }}
                          tickFormatter={(value) => formatValue(Number(value), data.unit)}
                        />
                        <Tooltip formatter={(value, name) => [formatValue(Number(value), data.unit), name || data.metricLabel]} />
                        {comparisonSeriesLabels.map((label, index) => (
                          <Bar
                            key={label}
                            dataKey={comparisonSeriesKeys.get(label)!}
                            name={label}
                            fill={comparisonLegendItems[index].color}
                            radius={[3, 3, 0, 0]}
                            hide={hiddenComparisonSeries.includes(label)}
                          />
                        ))}
                      </BarChart>
                    ) : data.visualization === "pie" ? (
                      <PieChart>
                        <Tooltip formatter={(value, name) => [formatValue(Number(value), data.unit), name || data.metricLabel]} />
                        <Pie
                          data={visiblePieSeries}
                          dataKey="value"
                          nameKey="label"
                          cx="50%"
                          cy="50%"
                          outerRadius={70}
                        >
                          {visiblePieSeries.map((point) => (
                            <Cell
                              key={point.label}
                              fill={pieLegendItems.find((item) => item.key === point.label)!.color}
                            />
                          ))}
                        </Pie>
                      </PieChart>
                    ) : data.visualization === "line" ? (
                      <LineChart data={comparisonSeriesLabels.length ? comparisonChartData : data.series} margin={{ top: 8, right: 10, bottom: 4, left: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="label" tick={{ fontSize: 10 }} minTickGap={16} />
                        <YAxis
                          width={55}
                          tick={{ fontSize: 10 }}
                          tickFormatter={(value) => formatValue(Number(value), data.unit)}
                        />
                        <Tooltip formatter={(value) => formatValue(Number(value), data.unit)} />
                        {comparisonSeriesLabels.length > 0 ? (
                          comparisonSeriesLabels.map((label, index) => (
                            <Line
                              key={label}
                              type="monotone"
                              dataKey={comparisonSeriesKeys.get(label)!}
                              name={label}
                              stroke={comparisonLegendItems[index].color}
                              strokeWidth={2}
                              dot={false}
                              hide={hiddenComparisonSeries.includes(label)}
                            />
                          ))
                        ) : (
                          <Line type="monotone" dataKey="value" name={data.metricLabel} stroke="hsl(var(--primary))" strokeWidth={2} dot={false} />
                        )}
                      </LineChart>
                    ) : (
                      <BarChart data={data.series} margin={{ top: 8, right: 10, bottom: 4, left: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="label" tick={{ fontSize: 10 }} minTickGap={16} />
                        <YAxis
                          width={55}
                          tick={{ fontSize: 10 }}
                          tickFormatter={(value) => formatValue(Number(value), data.unit)}
                        />
                        <Tooltip formatter={(value, name) => [formatValue(Number(value), data.unit), name || data.metricLabel]} />
                        <Bar dataKey="value" name={data.metricLabel} fill="hsl(var(--primary))" radius={[3, 3, 0, 0]} />
                      </BarChart>
                    )}
                  </ResponsiveContainer>
                </div>
                {data.visualization === "pie" ? (
                  <CustomWidgetComparisonLegend
                    items={pieLegendItems}
                    hiddenKeys={hiddenPieSeries}
                    onToggle={togglePieSeries}
                  />
                ) : comparisonSeriesLabels.length > 0 ? (
                  <CustomWidgetComparisonLegend
                    items={comparisonLegendItems}
                    hiddenKeys={hiddenComparisonSeries}
                    onToggle={toggleComparisonSeries}
                  />
                ) : null}
              </div>
            )
          )}
        </div>
      )}
    </BaseWidget>
  );
}
