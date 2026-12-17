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
import {
  Activity,
  BarChart3,
  ChevronDown,
  ChevronRight,
  LineChart as LineChartIcon,
  PieChart as PieChartIcon,
  Truck,
  Wrench,
} from "lucide-react";
import { BaseWidget } from "../base-widget";
import { PLAN_FACT_SERIES_APPEARANCE, PlanFactChart, type PlanFactPoint } from "../plan-fact-chart";
import { WAREHOUSE_ECONOMY_METRICS, WarehouseEconomyView } from "./warehouse-economy-view";
import { CustomWidgetComparisonLegend } from "../custom-widget-comparison-legend";
import { getNextChartControlState, type DashboardChartType } from "../chart-control-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import type { DashboardChartAppearance, StockSeriesMode, WidgetProps } from "../../types";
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
  weeklyPlanSummary?: {
    loadedVehicleCount: number;
    plannedRouteCount: number;
    plannedVolumeTonnes: number;
    unplannedRoutes: Array<{
      label: string;
      periodStart: string | null;
      periodEnd: string | null;
      isLate: boolean;
    }>;
  };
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
    limitVolumeTonnes?: number | null;
    limitProductType?: "kerosene" | "pvkj" | null;
    limitExpiresAt?: string | null;
    limitActive?: boolean;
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

interface CustomWidgetFleetOptions {
  carriers: Array<{ id: string; name: string }>;
  vehicles: Array<{ id: string; regNumber: string; carrierId: string | null; carrierName: string | null }>;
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

function toColorInputValue(color: string) {
  if (/^#[\da-f]{6}$/i.test(color)) return color;
  if (typeof document !== "undefined") {
    const probe = document.createElement("span");
    probe.style.color = color;
    document.body.appendChild(probe);
    const resolved = window.getComputedStyle(probe).color;
    probe.remove();
    const channels = resolved.match(/[\d.]+/g)?.slice(0, 3).map(Number);
    if (channels?.length === 3 && channels.every(Number.isFinite)) {
      return `#${channels.map((value) => Math.round(value).toString(16).padStart(2, "0")).join("")}`;
    }
  }
  return "#2563eb";
}

function ChartAppearanceEditor({
  items,
  appearance,
  onChange,
}: {
  items: Array<{ key: string; label: string; color: string }>;
  appearance: DashboardChartAppearance;
  onChange: (next: DashboardChartAppearance) => void;
}) {
  const [draft, setDraft] = useState<DashboardChartAppearance>(appearance);
  useEffect(() => setDraft(appearance), [appearance]);

  const update = (key: string, field: "label" | "color", value: string) => {
    const next = { ...draft };
    const current = { ...next[key] };
    if (field === "label" && !value.trim()) delete current.label;
    else current[field] = value;
    if (!current.label && !current.color) delete next[key];
    else next[key] = current;
    setDraft(next);
  };
  const hasChanges = JSON.stringify(draft) !== JSON.stringify(appearance);

  return (
    <details className="rounded-md border bg-muted/10">
      <summary className="cursor-pointer px-3 py-2 text-sm font-medium">
        Оформление графика
      </summary>
      <div className="space-y-3 border-t p-3">
        <p className="text-xs text-muted-foreground">
          Подписи и цвета сохраняются только в этом блоке и не меняют расчёты.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          {items.map((item) => (
            <div key={item.key} className="flex min-w-0 items-end gap-2">
              <Label className="min-w-0 flex-1 text-xs">
                <span className="mb-1 block truncate" title={item.label}>{item.label}</span>
                <Input
                  value={draft[item.key]?.label ?? ""}
                  maxLength={40}
                  placeholder={item.label}
                  aria-label={`Подпись серии ${item.label}`}
                  onChange={(event) => update(item.key, "label", event.target.value)}
                  className="h-8 text-xs"
                />
              </Label>
              <Label className="shrink-0 text-xs">
                <span className="sr-only">Цвет серии {item.label}</span>
                <input
                  type="color"
                  value={/^#[\da-f]{6}$/i.test(draft[item.key]?.color ?? "")
                    ? draft[item.key].color!
                    : toColorInputValue(item.color)}
                  aria-label={`Цвет серии ${item.label}`}
                  onChange={(event) => update(item.key, "color", event.target.value)}
                  className="h-8 w-10 cursor-pointer rounded border bg-background p-1"
                />
              </Label>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={!hasChanges}
            className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"
            onClick={() => onChange(draft)}
          >
            Сохранить оформление
          </button>
        {Object.keys(draft).length > 0 && (
          <button
            type="button"
            className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
            onClick={() => {
              setDraft({});
              onChange({});
            }}
          >
            Сбросить оформление
          </button>
        )}
        </div>
      </div>
    </details>
  );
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
  const [selectedCarrierIds, setSelectedCarrierIds] = useState<string[]>(
    Array.isArray(config?.carrierIds) ? config.carrierIds.filter((id: unknown): id is string => typeof id === "string") : [],
  );
  const [selectedVehicleIds, setSelectedVehicleIds] = useState<string[]>(
    Array.isArray(config?.vehicleIds) ? config.vehicleIds.filter((id: unknown): id is string => typeof id === "string") : [],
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
  const [fleetFiltersOpen, setFleetFiltersOpen] = useState(false);
  const selectedProductTypes: Array<"kerosene" | "pvkj"> = Array.isArray(config?.productTypes)
    ? config.productTypes.filter((productType: unknown): productType is "kerosene" | "pvkj" =>
      productType === "kerosene" || productType === "pvkj")
    : ["kerosene", "pvkj"];
  const selectedEconomyMetrics = Array.isArray(config?.visibleEconomyMetrics)
    ? config.visibleEconomyMetrics.filter((key: unknown): key is string => typeof key === "string")
    : undefined;
  const selectedProfitDirections: Array<"opt" | "refueling" | "abroad" | "transportation"> =
    Array.isArray(config?.visibleProfitDirections)
      ? config.visibleProfitDirections.filter((key: unknown): key is "opt" | "refueling" | "abroad" | "transportation" =>
        key === "opt" || key === "refueling" || key === "abroad" || key === "transportation")
      : ["opt", "refueling", "abroad", "transportation"];
  const selectedFleetMetrics: Array<"timeUtilizationPercent" | "capacityUtilizationPercent"> =
    Array.isArray(config?.visibleFleetMetrics)
      ? config.visibleFleetMetrics.filter((key: unknown): key is "timeUtilizationPercent" | "capacityUtilizationPercent" =>
        key === "timeUtilizationPercent" || key === "capacityUtilizationPercent")
      : ["timeUtilizationPercent", "capacityUtilizationPercent"];
  const params = new URLSearchParams();
  for (const key of ["range", "from", "to", "historyFrom", "historyTo", "basisId", "groupBy", "recordMetricKey"] as const) {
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
  if (Array.isArray(config?.carrierIds)) {
    for (const id of config.carrierIds) {
      if (typeof id === "string") params.append("carrierIds", id);
    }
  }
  if (Array.isArray(config?.vehicleIds)) {
    for (const id of config.vehicleIds) {
      if (typeof id === "string") params.append("vehicleIds", id);
    }
  }
  if (Array.isArray(config?.visibleProfitDirections)) {
    for (const direction of config.visibleProfitDirections) {
      if (["opt", "refueling", "abroad", "transportation"].includes(direction)) {
        params.append("visibleProfitDirections", direction);
      }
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
  }
  // Older dashboard instances may not have metricKey in their local config.
  // Always request the selected mode so stock-economy detail rows are returned
  // even when the metric is only known from the widget definition.
  params.set("stockSeriesMode", stockSeriesMode);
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
    setSelectedCarrierIds(Array.isArray(config?.carrierIds)
      ? config.carrierIds.filter((id: unknown): id is string => typeof id === "string")
      : []);
    setSelectedVehicleIds(Array.isArray(config?.vehicleIds)
      ? config.vehicleIds.filter((id: unknown): id is string => typeof id === "string")
      : []);
  }, [config?.carrierIds, config?.vehicleIds]);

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
  const fleetOptionsQuery = useQuery<CustomWidgetFleetOptions>({
    queryKey: ["/api/dashboard/widgets/custom/fleet-options"],
    queryFn: async () => {
      const response = await fetch("/api/dashboard/widgets/custom/fleet-options", { credentials: "include" });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.message || "Не удалось загрузить перевозчиков и машины.");
      return body as CustomWidgetFleetOptions;
    },
    enabled: query.data?.metricKey === FLEET_LOAD_METRIC,
  });
  const data = query.data;
  const chartVisible = typeof config?.chartVisible === "boolean"
    ? config.chartVisible
    : Boolean(data && ["line", "bar", "pie"].includes(data.visualization));
  const supportsOnlyBars = Boolean(data && [
    "planning.plan_fact_by_basis",
    "planning.plan_fact_by_warehouse",
    "planning.expense_execution_by_basis",
    "warehouse.monthly_stock_economics",
    "logistics.fleet_load_by_carrier",
    "dashboard.directional_profitability",
    UNPLANNED_ROUTES_METRIC,
  ].includes(data.metricKey));
  const chartType: "line" | "bar" | "pie" = supportsOnlyBars
    ? "bar"
    : config?.chartType === "line"
    || config?.chartType === "pie"
    || config?.chartType === "bar"
    ? config.chartType
    : data && ["line", "bar", "pie"].includes(data.visualization)
      ? data.visualization as "line" | "bar" | "pie"
      : "bar";
  const chartAppearance: DashboardChartAppearance = config?.chartSeriesAppearance
    && typeof config.chartSeriesAppearance === "object"
    && !Array.isArray(config.chartSeriesAppearance)
    ? config.chartSeriesAppearance
    : {};
  const chartSeriesLabel = (key: string, fallback: string) => {
    const label = chartAppearance[key]?.label;
    return typeof label === "string" && label.trim() ? label.trim() : fallback;
  };
  const chartSeriesColor = (key: string, fallback: string) => {
    const color = chartAppearance[key]?.color;
    return typeof color === "string" && /^#[\da-f]{6}$/i.test(color) ? color : fallback;
  };
  const updateChartAppearance = (next: DashboardChartAppearance) => {
    const nextConfig = { ...config };
    if (Object.keys(next).length) nextConfig.chartSeriesAppearance = next;
    else delete nextConfig.chartSeriesAppearance;
    onConfigChange?.(nextConfig);
  };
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
    label: chartSeriesLabel(`comparison:${label}`, label),
    color: chartSeriesColor(`comparison:${label}`, `hsl(${(index * 67 + 18) % 360} 65% 48%)`),
  }));
  const pieLegendItems = (data?.series ?? []).map((point, index) => ({
    key: point.label,
    label: chartSeriesLabel(`series:${point.label}`, point.label),
    color: chartSeriesColor(`series:${point.label}`, `hsl(${(index * 67) % 360} 65% 52%)`),
  }));
  const visiblePieSeries = (data?.series ?? [])
    .filter((point) => !hiddenPieSeries.includes(point.label))
    .map((point) => ({
      ...point,
      appearanceKey: point.label,
      label: chartSeriesLabel(`series:${point.label}`, point.label),
    }));
  const supportsChartAppearance = Boolean(data
    && !data.metricKey.startsWith("records.")
    && data.metricKey !== "logistics.weekly_plan_summary"
    && (data.metricKey === "warehouse.monthly_stock_economics"
      || data.metricKey === BASIS_PLAN_FACT_METRIC
      || data.metricKey === WAREHOUSE_PLAN_FACT_METRIC
      || data.metricKey === EXPENSE_EXECUTION_METRIC
      || data.metricKey === FLEET_LOAD_METRIC
      || data.metricKey === "dashboard.directional_profitability"
      || data.metricKey === UNPLANNED_ROUTES_METRIC
      || data.visualization !== "table"));
  const chartAppearanceItems = !supportsChartAppearance
    ? []
    : data?.metricKey === "warehouse.monthly_stock_economics"
      ? WAREHOUSE_ECONOMY_METRICS.map((metric) => ({
      key: metric.key,
      label: metric.label,
      color: metric.tone,
    }))
      : data?.metricKey === FLEET_LOAD_METRIC
        ? [
          { key: "timeUtilizationPercent", label: "Занятое время", color: "#2563eb" },
          { key: "capacityUtilizationPercent", label: "Использование вместимости", color: "#0f766e" },
        ]
        : data?.metricKey === "dashboard.directional_profitability"
          ? [{ key: "profitability", label: "Доходность", color: "#2563eb" }]
          : data?.metricKey === UNPLANNED_ROUTES_METRIC
            ? [{ key: "unplannedRoutes", label: "Маршруты без расписания", color: "#d97706" }]
      : data?.metricKey === BASIS_PLAN_FACT_METRIC
        || data?.metricKey === WAREHOUSE_PLAN_FACT_METRIC
        || data?.metricKey === EXPENSE_EXECUTION_METRIC
        ? PLAN_FACT_SERIES_APPEARANCE
          .filter((item) => data.metricKey !== EXPENSE_EXECUTION_METRIC
            || ["plannedExpenseTonnes", "actualExpenseTonnes", "expenseCompletionPercent"].includes(item.key))
          .map((item) => ({
            key: item.key,
            label: item.label,
            color: data.metricKey === EXPENSE_EXECUTION_METRIC && item.key === "plannedExpenseTonnes"
              ? PLAN_FACT_SERIES_APPEARANCE[0].color
              : data.metricKey === EXPENSE_EXECUTION_METRIC && item.key === "actualExpenseTonnes"
                ? PLAN_FACT_SERIES_APPEARANCE[1].color
                : item.color,
          }))
        : data
          ? chartType === "pie"
            ? data.series.map((point, index) => ({
              key: `series:${point.label}`,
              label: point.label,
              color: `hsl(${(index * 67) % 360} 65% 52%)`,
            }))
            : comparisonSeriesLabels.length
              ? comparisonSeriesLabels.map((label, index) => ({
                key: `comparison:${label}`,
                label,
                color: `hsl(${(index * 67 + 18) % 360} 65% 48%)`,
              }))
              : [{ key: "metric", label: data.metricLabel, color: "#3b82f6" }]
          : [];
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
  const toggleProfitDirection = (direction: "opt" | "refueling" | "abroad" | "transportation", checked: boolean) => {
    const next = checked
      ? [...new Set([...selectedProfitDirections, direction])]
      : selectedProfitDirections.filter((item) => item !== direction);
    if (next.length) onConfigChange?.({ ...config, visibleProfitDirections: next });
  };
  const toggleFleetMetric = (metric: "timeUtilizationPercent" | "capacityUtilizationPercent", checked: boolean) => {
    const next = checked
      ? [...new Set([...selectedFleetMetrics, metric])]
      : selectedFleetMetrics.filter((item) => item !== metric);
    onConfigChange?.({ ...config, visibleFleetMetrics: next });
  };
  const togglePlanFactEntity = (id: string, selectedIds: string[], kind: "warehouseIds" | "basisIds") => {
    const next = selectedIds.includes(id)
      ? selectedIds.filter((selectedId) => selectedId !== id)
      : [...selectedIds, id];
    if (kind === "warehouseIds") setSelectedWarehouseIds(next);
    else setExecutionBasisIds(next);
    onConfigChange?.({ ...config, [kind]: next });
  };
  const toggleFleetFilter = (id: string, selectedIds: string[], kind: "carrierIds" | "vehicleIds") => {
    const next = selectedIds.includes(id)
      ? selectedIds.filter((selectedId) => selectedId !== id)
      : [...selectedIds, id];
    if (kind === "carrierIds") {
      setSelectedCarrierIds(next);
      setSelectedVehicleIds([]);
      onConfigChange?.({ ...config, carrierIds: next, vehicleIds: [] });
    } else {
      setSelectedVehicleIds(next);
      onConfigChange?.({ ...config, vehicleIds: next });
    }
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
          {!data.metricKey.startsWith("records.")
            && data.metricKey !== "logistics.weekly_plan_summary" && (
            <div className="flex items-center justify-end gap-1" role="group" aria-label="Вид графика">
              <span className="sr-only">График: выберите вид или отключите его</span>
              {([
                { type: "bar", label: "Столбчатая диаграмма", Icon: BarChart3 },
                { type: "line", label: "Линейный график", Icon: LineChartIcon },
                { type: "pie", label: "Круговая диаграмма", Icon: PieChartIcon },
              ] as const).map(({ type, label, Icon }) => {
                const disabled = type !== "bar" && supportsOnlyBars;
                const selected = chartVisible && chartType === type;
                const selectedTone = type === "bar"
                  ? "border-sky-600 bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300"
                  : type === "line"
                    ? "border-emerald-600 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
                    : "border-violet-600 bg-violet-50 text-violet-700 dark:bg-violet-950/40 dark:text-violet-300";
                return (
                  <button
                    key={type}
                    type="button"
                    title={disabled ? `${label} недоступен для этого виджета` : label}
                    aria-label={disabled ? `${label}, недоступен` : `${selected ? "Выключить" : "Включить"}: ${label}`}
                    aria-pressed={selected}
                    disabled={disabled}
                    onClick={() => onConfigChange?.({
                      ...config,
                      ...getNextChartControlState(chartVisible, chartType, type as DashboardChartType),
                    })}
                    className={`inline-flex h-8 w-8 items-center justify-center rounded-md border transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${
                      selected
                        ? selectedTone
                        : "border-transparent text-muted-foreground hover:border-border hover:bg-accent hover:text-foreground"
                    }`}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          )}
          {chartAppearanceItems.length > 0 && (
            <ChartAppearanceEditor
              items={chartAppearanceItems}
              appearance={chartAppearance}
              onChange={updateChartAppearance}
            />
          )}
          {data.metricKey.startsWith("records.") ? (
            <>
            {data.records?.length ? (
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
                Сделок за выбранный период нет.
              </p>
            )}
            </>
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
              {(isWarehousePlanFact || isBasisPlanFact) && (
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
              ) : chartVisible && chartType === "bar" && data.series.length ? (
                <PlanFactChart
                  series={data.series as PlanFactPoint[]}
                  mode="warehouse"
                  height={240}
                  primaryPeriodStart={data.startDate}
                  comparisonSeries={data.comparisonSeries}
                  comparisonPeriodStart={data.previousPeriod?.startDate}
                  appearance={chartAppearance}
                />
              ) : data.series.length ? (
                <div className="overflow-auto">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 bg-background text-left text-muted-foreground">
                      <tr>
                        <th className="p-2 font-medium">{isBasisPlanFact ? "Аэропорт · продукт" : "Склад · продукт"}</th>
                        {isWarehousePlanFact && <th className="p-2 text-right font-medium">Выделено, т</th>}
                        {isWarehousePlanFact && <th className="p-2 text-right font-medium">Лимит, т</th>}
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
                          {isWarehousePlanFact && (
                            <td className="p-2 text-right tabular-nums">{formatValue(point.allocatedVolumeTonnes ?? 0, "т")}</td>
                          )}
                          {isWarehousePlanFact && (
                            <td className="p-2 text-right tabular-nums">
                              {point.limitVolumeTonnes == null ? "—" : (
                                <span title={point.limitExpiresAt ? `Срок действия до ${point.limitExpiresAt}` : undefined}>
                                  {formatValue(point.limitVolumeTonnes, "т")}{point.limitActive ? "" : " · истёк"}
                                </span>
                              )}
                            </td>
                          )}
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
              ) : chartVisible && chartType === "bar" && data.series.length ? (
                <PlanFactChart
                  series={data.series as PlanFactPoint[]}
                  mode="expense"
                  height={240}
                  appearance={chartAppearance}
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
          ) : data.visualization === "kpi" && !chartVisible ? (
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
                <div className="rounded-md border bg-muted/10">
                  <button
                    type="button"
                    aria-expanded={fleetFiltersOpen}
                    onClick={() => setFleetFiltersOpen((open) => !open)}
                    className="flex min-h-10 w-full items-center justify-between px-3 text-left text-sm font-medium hover:bg-accent"
                  >
                    <span>Фильтры автопарка · перевозчики: {selectedCarrierIds.length || "все"} · машины: {selectedVehicleIds.length || "все"}</span>
                    {fleetFiltersOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                  </button>
                  {fleetFiltersOpen && (
                    <div className="grid gap-4 border-t p-3 sm:grid-cols-2">
                      <div className="space-y-2">
                        <p className="text-xs font-semibold">Перевозчики</p>
                        <button type="button" className="text-xs text-primary hover:underline" onClick={() => {
                          setSelectedCarrierIds([]);
                          setSelectedVehicleIds([]);
                          onConfigChange?.({ ...config, carrierIds: [], vehicleIds: [] });
                        }}>Все перевозчики</button>
                        <div className="max-h-40 space-y-2 overflow-y-auto">
                          {(fleetOptionsQuery.data?.carriers ?? []).map((carrier) => (
                            <label key={carrier.id} className="flex cursor-pointer items-center gap-2 text-xs">
                              <Checkbox
                                checked={selectedCarrierIds.includes(carrier.id)}
                                onCheckedChange={() => toggleFleetFilter(carrier.id, selectedCarrierIds, "carrierIds")}
                              />
                              <span>{carrier.name}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                      <div className="space-y-2">
                        <p className="text-xs font-semibold">Машины</p>
                        <button type="button" className="text-xs text-primary hover:underline" onClick={() => {
                          setSelectedVehicleIds([]);
                          onConfigChange?.({ ...config, vehicleIds: [] });
                        }}>Все машины выбранных перевозчиков</button>
                        <div className="max-h-40 space-y-2 overflow-y-auto">
                          {(fleetOptionsQuery.data?.vehicles ?? [])
                            .filter((vehicle) => !selectedCarrierIds.length || (vehicle.carrierId && selectedCarrierIds.includes(vehicle.carrierId)))
                            .map((vehicle) => (
                              <label key={vehicle.id} className="flex cursor-pointer items-center gap-2 text-xs">
                                <Checkbox
                                  checked={selectedVehicleIds.includes(vehicle.id)}
                                  onCheckedChange={() => toggleFleetFilter(vehicle.id, selectedVehicleIds, "vehicleIds")}
                                />
                                <span>{vehicle.regNumber}{vehicle.carrierName ? ` · ${vehicle.carrierName}` : ""}</span>
                              </label>
                            ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
                <div className="space-y-1 text-xs text-muted-foreground">
                  <p>Загрузка за период дашборда: {data.startDate} — {data.endDate}</p>
                  <p>Пересекающиеся маршруты учитываются один раз. Ремонт, ТО и другие ограничения вычитаются из доступного времени и вместимости.</p>
                </div>
                <div className="grid gap-2 sm:grid-cols-3">
                  {[
                    { label: "Машины на маршрутах", value: data.series.reduce((sum, item) => sum + (item.loadedVehicleCount ?? 0), 0), icon: Truck, tone: "text-blue-700" },
                    { label: "Свободные машины", value: data.series.reduce((sum, item) => sum + (item.idleVehicleCount ?? 0), 0), icon: Activity, tone: "text-emerald-700" },
                    { label: "Машины на ремонте или ТО", value: data.series.reduce((sum, item) => sum + (item.repairVehicleCount ?? 0) + (item.maintenanceVehicleCount ?? 0), 0), icon: Wrench, tone: "text-amber-700" },
                  ].map((item) => {
                    const Icon = item.icon;
                    return (
                      <div key={item.label} className="flex items-center gap-3 rounded-md border bg-muted/20 p-3">
                        <Icon className={`h-5 w-5 shrink-0 ${item.tone}`} aria-hidden="true" />
                        <div>
                          <p className="text-[11px] leading-tight text-muted-foreground">{item.label}</p>
                          <p className="text-lg font-semibold tabular-nums">{item.value}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
                {chartVisible && chartType === "bar" && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap gap-3 text-xs" role="group" aria-label="Показатели графика автопарка">
                      {([
                        ["timeUtilizationPercent", "Занятое время"],
                        ["capacityUtilizationPercent", "Использование вместимости"],
                      ] as const).map(([metric, label]) => (
                        <label key={metric} className="flex items-center gap-2">
                          <Checkbox
                            checked={selectedFleetMetrics.includes(metric)}
                            disabled={selectedFleetMetrics.includes(metric) && selectedFleetMetrics.length <= 1}
                            onCheckedChange={(checked) => toggleFleetMetric(metric, checked === true)}
                          />
                          <span>{label}</span>
                        </label>
                      ))}
                    </div>
                    <div className="h-48 w-full" role="img" aria-label="Загрузка времени и вместимости по перевозчикам">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={data.series} margin={{ top: 8, right: 10, bottom: 8, left: 4 }}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} />
                          <XAxis dataKey="label" tick={{ fontSize: 11, fontWeight: 700 }} />
                          <YAxis width={52} tick={{ fontSize: 10 }} tickFormatter={(value) => `${formatDashboardNumber(value)}%`} />
                          <Tooltip formatter={(value, name) => [`${formatDashboardNumber(Number(value))}%`, name]} />
                          {selectedFleetMetrics.includes("timeUtilizationPercent") && (
                            <Bar
                              dataKey="timeUtilizationPercent"
                              name={chartSeriesLabel("timeUtilizationPercent", "Занятое время")}
                              fill={chartSeriesColor("timeUtilizationPercent", "#2563eb")}
                              radius={[4, 4, 0, 0]}
                            />
                          )}
                          {selectedFleetMetrics.includes("capacityUtilizationPercent") && (
                            <Bar
                              dataKey="capacityUtilizationPercent"
                              name={chartSeriesLabel("capacityUtilizationPercent", "Использование вместимости")}
                              fill={chartSeriesColor("capacityUtilizationPercent", "#0f766e")}
                              radius={[4, 4, 0, 0]}
                            />
                          )}
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}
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
          ) : data.metricKey === "logistics.weekly_plan_summary" && data.weeklyPlanSummary ? (
            <div className="space-y-3">
              <div className="text-xs text-muted-foreground">План логистики · {data.startDate} — {data.endDate}</div>
              <div className="grid gap-2 sm:grid-cols-3">
                {[
                  { label: "Машины с назначенными маршрутами", value: data.weeklyPlanSummary.loadedVehicleCount, unit: "шт." },
                  { label: "Маршруты по плану", value: data.weeklyPlanSummary.plannedRouteCount, unit: "шт." },
                  { label: "Объём по плану", value: data.weeklyPlanSummary.plannedVolumeTonnes, unit: "т" },
                ].map((item) => (
                  <div key={item.label} className="rounded-md border bg-muted/20 p-3">
                    <p className="text-[11px] leading-tight text-muted-foreground">{item.label}</p>
                    <p className="mt-1 text-xl font-semibold tabular-nums">{formatValue(item.value, item.unit)}</p>
                  </div>
                ))}
              </div>
              <section className="rounded-md border">
                <header className="flex items-center justify-between gap-2 border-b px-3 py-2">
                  <h4 className="text-sm font-semibold">Нерасписанные маршруты</h4>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                    data.weeklyPlanSummary.unplannedRoutes.length
                      ? "bg-amber-100 text-amber-900 dark:bg-amber-900/30 dark:text-amber-200"
                      : "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/30 dark:text-emerald-200"
                  }`}>
                    {data.weeklyPlanSummary.unplannedRoutes.length
                      ? `${data.weeklyPlanSummary.unplannedRoutes.length} требуют назначения`
                      : "Нет"}
                  </span>
                </header>
                {data.weeklyPlanSummary.unplannedRoutes.length ? (
                  <ul className="max-h-48 divide-y overflow-auto">
                    {data.weeklyPlanSummary.unplannedRoutes.map((route, index) => (
                      <li key={`${route.label}-${index}`} className="flex items-start justify-between gap-3 px-3 py-2 text-xs">
                        <span className="min-w-0 font-medium">{route.label}</span>
                        <span className="shrink-0 text-right text-muted-foreground">
                          {route.periodStart ?? "Без даты"} — {route.periodEnd ?? "Без срока"}
                          {route.isLate && <span className="ml-1 font-semibold text-destructive">Просрочен</span>}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : <p className="p-3 text-xs text-muted-foreground">Все маршруты периода назначены.</p>}
              </section>
            </div>
          ) : data.metricKey === "dashboard.directional_profitability" ? (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">Прибыль ÷ сумма продажи · {data.startDate} — {data.endDate}</p>
              <div className="flex flex-wrap gap-x-4 gap-y-2 rounded-md bg-muted/20 px-3 py-2" role="group" aria-label="Направления доходности">
                {([
                  ["opt", "ОПТ"],
                  ["refueling", "Заправка ВС"],
                  ["abroad", "Зарубеж"],
                  ["transportation", "Перевозка"],
                ] as const).map(([direction, label]) => (
                  <label key={direction} className="flex cursor-pointer items-center gap-2 text-xs">
                    <Checkbox
                      checked={selectedProfitDirections.includes(direction)}
                      disabled={selectedProfitDirections.includes(direction) && selectedProfitDirections.length <= 1}
                      onCheckedChange={(checked) => toggleProfitDirection(direction, checked === true)}
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
              {chartVisible && chartType === "bar" && data.series.length ? (
                <div className="h-48 w-full" role="img" aria-label="Доходность по направлениям, в процентах">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.series} margin={{ top: 8, right: 12, bottom: 8, left: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fontWeight: 700 }} />
                      <YAxis width={52} tick={{ fontSize: 10 }} tickFormatter={(value) => `${formatDashboardNumber(value)}%`} />
                      <Tooltip formatter={(value) => [
                        `${formatDashboardNumber(Number(value))}%`,
                        chartSeriesLabel("profitability", "Доходность"),
                      ]} />
                      <Bar
                        dataKey="value"
                        name={chartSeriesLabel("profitability", "Доходность")}
                        fill={chartSeriesColor("profitability", "hsl(var(--primary))")}
                        radius={[5, 5, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : data.series.length ? (
                <div className="overflow-x-auto rounded-md border">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/40 text-left">
                      <tr><th className="p-2">Направление</th><th className="p-2 text-right">Доходность</th></tr>
                    </thead>
                    <tbody>{data.series.map((point) => (
                      <tr key={point.label} className="border-t">
                        <td className="p-2 font-medium">{point.label}</td>
                        <td className="p-2 text-right font-semibold tabular-nums">{formatValue(point.value, "%")}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              ) : <p className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">Нет продаж за выбранный период.</p>}
            </div>
          ) : data.metricKey === UNPLANNED_ROUTES_METRIC ? (
            data.series.length ? (
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground">Маршруты без расписания · {data.startDate} — {data.endDate}</p>
                {chartVisible && chartType === "bar" && (
                  <div className="h-56 w-full" role="img" aria-label="Нерасписанные маршруты по направлениям">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data.series} layout="vertical" margin={{ top: 4, right: 16, bottom: 4, left: 12 }}>
                        <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                        <XAxis type="number" allowDecimals={false} tick={{ fontSize: 10 }} />
                        <YAxis type="category" dataKey="label" width={170} tick={{ fontSize: 10 }} />
                        <Tooltip formatter={(value) => [formatDashboardNumber(Number(value)), "Маршрутов"]} />
                        <Bar
                          dataKey="value"
                          name={chartSeriesLabel("unplannedRoutes", "Маршруты без расписания")}
                          fill={chartSeriesColor("unplannedRoutes", "#d97706")}
                          radius={[0, 4, 4, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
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
          ) : (chartVisible || data.visualization !== "kpi")
            && !data.metricKey.startsWith("records.")
            && !isExpenseExecution
            && !isBasisPlanFact
            && !isWarehousePlanFact
            && data.metricKey !== "logistics.weekly_plan_summary"
            && data.metricKey !== "dashboard.directional_profitability"
            && (
            data.series.length === 0 && !isMonthlyEconomics ? (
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
                  appearance={chartAppearance}
                  showCharts={chartVisible && chartType === "bar"}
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
                          name={chartSeriesLabel("stockTonnes", `Остаток: ${getProductLabels(data.stockProductTypes)}`)}
                          stroke={chartSeriesColor("stockTonnes", "#3b82f6")}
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
                              name={chartSeriesLabel(`warehouse:${item.key}`, item.label)}
                              stroke={chartSeriesColor(`warehouse:${item.key}`, `hsl(${(index * 67 + 18) % 360} 65% 48%)`)}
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
                            style={{ backgroundColor: chartSeriesColor(`warehouse:${item.key}`, `hsl(${(index * 67 + 18) % 360} 65% 48%)`) }}
                          />
                          {chartSeriesLabel(`warehouse:${item.key}`, item.label)}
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
            ) : !chartVisible && comparisonSeriesLabels.length ? (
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
            ) : !chartVisible ? (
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
                    {chartType === "bar" && comparisonSeriesLabels.length ? (
                      <BarChart data={comparisonChartData} margin={{ top: 8, right: 10, bottom: 4, left: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="label" tick={{ fontSize: 10 }} minTickGap={16} />
                        <YAxis
                          width={55}
                          tick={{ fontSize: 10 }}
                          tickFormatter={(value) => formatValue(Number(value), data.unit)}
                        />
                        <Tooltip formatter={(value, name) => [formatValue(Number(value), data.unit), !name || name === "value" ? data.metricLabel : name]} />
                        {comparisonSeriesLabels.map((label, index) => (
                          <Bar
                            key={label}
                            dataKey={comparisonSeriesKeys.get(label)!}
                            name={comparisonLegendItems[index].label}
                            fill={comparisonLegendItems[index].color}
                            radius={[3, 3, 0, 0]}
                            hide={hiddenComparisonSeries.includes(label)}
                          />
                        ))}
                      </BarChart>
                    ) : chartType === "pie" ? (
                      <PieChart>
                        <Tooltip formatter={(value, name) => [formatValue(Number(value), data.unit), !name || name === "value" ? data.metricLabel : name]} />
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
                              fill={pieLegendItems.find((item) => item.key === point.appearanceKey)!.color}
                            />
                          ))}
                        </Pie>
                      </PieChart>
                    ) : chartType === "line" ? (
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
                              name={comparisonLegendItems[index].label}
                              stroke={comparisonLegendItems[index].color}
                              strokeWidth={2}
                              dot={false}
                              hide={hiddenComparisonSeries.includes(label)}
                            />
                          ))
                        ) : (
                          <Line
                            type="monotone"
                            dataKey="value"
                            name={chartSeriesLabel("metric", data.metricLabel)}
                            stroke={chartSeriesColor("metric", "hsl(var(--primary))")}
                            strokeWidth={2}
                            dot={false}
                          />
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
                        <Tooltip formatter={(value, name) => [formatValue(Number(value), data.unit), !name || name === "value" ? data.metricLabel : name]} />
                        <Bar
                          dataKey="value"
                          name={chartSeriesLabel("metric", data.metricLabel)}
                          fill={chartSeriesColor("metric", "hsl(var(--primary))")}
                          radius={[3, 3, 0, 0]}
                        />
                      </BarChart>
                    )}
                  </ResponsiveContainer>
                </div>
                {chartVisible && chartType === "pie" ? (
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
