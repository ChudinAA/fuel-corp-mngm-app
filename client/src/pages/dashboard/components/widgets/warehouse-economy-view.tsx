import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Checkbox } from "@/components/ui/checkbox";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { DashboardChartAppearance } from "../../types";

type EconomyMetricKey =
  | "stockTonnes"
  | "averageCostPerTonne"
  | "stockValue"
  | "allocatedVolumeTonnes"
  | "plannedIncomeTonnes"
  | "plannedExpenseTonnes"
  | "actualIncomeTonnes"
  | "actualExpenseTonnes"
  | "limitVolumeTonnes"
  | "incomeCompletionPercent"
  | "expenseCompletionPercent";

type EconomyProduct = {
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
};

type EconomyWarehouse = {
  month: string;
  warehouseId: string;
  warehouseName: string;
  allocatedVolumeTonnes: number;
  limitVolumeTonnes: number | null;
  limitProductType: "kerosene" | "pvkj" | null;
  limitExpiresAt: string | null;
  limitActive: boolean;
  products: EconomyProduct[];
};

type WarehouseOption = { id: string; name: string };

export const WAREHOUSE_ECONOMY_METRICS: Array<{ key: EconomyMetricKey; label: string; unit: string; tone: string }> = [
  { key: "stockTonnes", label: "Остаток", unit: "т", tone: "#0f766e" },
  { key: "averageCostPerTonne", label: "Себестоимость", unit: "₽/т", tone: "#2563eb" },
  { key: "stockValue", label: "Стоимость остатка", unit: "₽", tone: "#7c3aed" },
  { key: "allocatedVolumeTonnes", label: "Выделенный объём", unit: "т", tone: "#0891b2" },
  { key: "plannedIncomeTonnes", label: "План поступлений", unit: "т", tone: "#16a34a" },
  { key: "actualIncomeTonnes", label: "Факт поступлений", unit: "т", tone: "#15803d" },
  { key: "plannedExpenseTonnes", label: "План расходов", unit: "т", tone: "#ea580c" },
  { key: "actualExpenseTonnes", label: "Факт расходов", unit: "т", tone: "#c2410c" },
  { key: "incomeCompletionPercent", label: "Исполнение поступлений", unit: "%", tone: "#65a30d" },
  { key: "expenseCompletionPercent", label: "Исполнение расходов", unit: "%", tone: "#dc2626" },
  { key: "limitVolumeTonnes", label: "Лимит склада", unit: "т", tone: "#a16207" },
];

const DEFAULT_VISIBLE_METRICS: EconomyMetricKey[] = [
  "stockTonnes",
  "plannedIncomeTonnes",
  "actualIncomeTonnes",
  "allocatedVolumeTonnes",
  "limitVolumeTonnes",
];

function emptyMetricMessage(metric: EconomyMetricKey) {
  if (metric === "allocatedVolumeTonnes") return "Для выбранных складов не задан выделенный объём.";
  if (metric === "limitVolumeTonnes") return "Для выбранного продукта лимит не задан.";
  if (metric === "averageCostPerTonne" || metric === "stockValue") {
    return "Нет сохранённых данных о себестоимости для выбранного периода.";
  }
  return "Нет значений по выбранным складам и продуктам за этот период.";
}

function formatValue(value: number | null | undefined, unit: string) {
  if (value == null || !Number.isFinite(value)) return "—";
  const digits = unit === "₽" ? 0 : 2;
  return `${new Intl.NumberFormat("ru-RU", { maximumFractionDigits: digits }).format(value)} ${unit}`;
}

function productLabel(productType: string) {
  return productType === "kerosene" ? "Керосин" : "ПВКЖ";
}

export function WarehouseEconomyView({
  rows,
  warehouseOptions,
  selectedWarehouseIds,
  selectedProductTypes,
  visibleMetrics,
  appearance,
  showCharts,
  periodFrom,
  periodTo,
  onWarehouseIdsChange,
  onProductTypesChange,
  onVisibleMetricsChange,
}: {
  rows: EconomyWarehouse[];
  warehouseOptions: WarehouseOption[];
  selectedWarehouseIds: string[];
  selectedProductTypes: Array<"kerosene" | "pvkj">;
  visibleMetrics?: string[];
  appearance?: DashboardChartAppearance;
  showCharts: boolean;
  periodFrom: string;
  periodTo: string;
  onWarehouseIdsChange: (ids: string[]) => void;
  onProductTypesChange: (types: Array<"kerosene" | "pvkj">) => void;
  onVisibleMetricsChange: (metrics: EconomyMetricKey[]) => void;
}) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [metricsOpen, setMetricsOpen] = useState(false);
  const selected: EconomyMetricKey[] = visibleMetrics
    ? visibleMetrics.filter((key): key is EconomyMetricKey => WAREHOUSE_ECONOMY_METRICS.some((metric) => metric.key === key))
    : DEFAULT_VISIBLE_METRICS;
  const metricData = useMemo(() => WAREHOUSE_ECONOMY_METRICS
    .filter((metric) => selected.includes(metric.key))
    .map((metric) => {
      const override = appearance?.[metric.key];
      const chartLabel = typeof override?.label === "string" && override.label.trim()
        ? override.label.trim()
        : metric.label;
      const chartColor = typeof override?.color === "string" && /^#[\da-f]{6}$/i.test(override.color)
        ? override.color
        : metric.tone;
      const data = rows.flatMap((warehouse) => {
        const products = warehouse.products.filter((product) => selectedProductTypes.includes(product.productType));
        if (metric.key === "allocatedVolumeTonnes") {
          return [{
            label: warehouse.warehouseName,
            value: warehouse.allocatedVolumeTonnes,
          }];
        }
        if (metric.key === "limitVolumeTonnes") {
          return products
            .filter((product) => product.productType === warehouse.limitProductType && warehouse.limitVolumeTonnes != null)
            .map((product) => ({
              label: `${warehouse.warehouseName} · ${productLabel(product.productType)}`,
              value: warehouse.limitVolumeTonnes!,
            }));
        }
        return products.map((product) => ({
          label: `${warehouse.warehouseName} · ${productLabel(product.productType)}`,
          value: product[metric.key as keyof EconomyProduct] as number | null,
        })).filter((item): item is { label: string; value: number } => item.value != null);
      });
      return { ...metric, chartLabel, chartColor, data };
    }), [rows, selected, selectedProductTypes, appearance]);

  const toggleMetric = (metric: EconomyMetricKey, checked: boolean) => {
    const next = checked
      ? [...new Set([...selected, metric])]
      : selected.filter((item) => item !== metric);
    onVisibleMetricsChange(next);
  };

  const allWarehouses = selectedWarehouseIds.length === 0;
  const selectedWarehouseLabel = allWarehouses
    ? "Все доступные"
    : `${selectedWarehouseIds.length} выбрано`;
  const periodLabel = periodFrom === periodTo
    ? periodFrom
    : `${periodFrom} — ${periodTo}`;

  return (
    <div className="space-y-3">
      <div className="rounded-md border bg-muted/10">
        <button
          type="button"
          aria-expanded={filtersOpen}
          onClick={() => setFiltersOpen((open) => !open)}
          className="flex min-h-10 w-full items-center justify-between px-3 text-left text-sm font-medium hover:bg-accent"
        >
          <span>Фильтры · склады: {selectedWarehouseLabel} · продукты: {selectedProductTypes.map(productLabel).join(", ") || "нет"}</span>
          {filtersOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        </button>
        {filtersOpen && (
          <div className="grid gap-4 border-t p-3 sm:grid-cols-2">
            <div className="space-y-2">
              <p className="text-xs font-semibold">Склады</p>
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <Checkbox checked={allWarehouses} onCheckedChange={() => onWarehouseIdsChange([])} />
                <span>Все доступные склады</span>
              </label>
              <div className="max-h-40 space-y-2 overflow-y-auto border-l pl-3">
                {warehouseOptions.map((warehouse) => (
                  <label key={warehouse.id} className="flex cursor-pointer items-center gap-2 text-sm">
                    <Checkbox
                      checked={selectedWarehouseIds.includes(warehouse.id)}
                      onCheckedChange={(checked) => {
                        const next = checked
                          ? [...selectedWarehouseIds, warehouse.id]
                          : selectedWarehouseIds.filter((id) => id !== warehouse.id);
                        onWarehouseIdsChange(next);
                      }}
                    />
                    <span>{warehouse.name}</span>
                  </label>
                ))}
                {!warehouseOptions.length && <p className="text-xs text-muted-foreground">Нет доступных складов.</p>}
              </div>
            </div>
            <div className="space-y-2">
              <p className="text-xs font-semibold">Продукты</p>
              {([
                ["kerosene", "Керосин"],
                ["pvkj", "ПВКЖ"],
              ] as const).map(([type, label]) => (
                <label key={type} className="flex cursor-pointer items-center gap-2 text-sm">
                  <Checkbox
                    checked={selectedProductTypes.includes(type)}
                    onCheckedChange={(checked) => {
                      const next = checked
                        ? [...new Set([...selectedProductTypes, type])]
                        : selectedProductTypes.filter((item) => item !== type);
                      if (next.length) onProductTypesChange(next);
                    }}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="rounded-md border bg-muted/10">
        <button
          type="button"
          aria-expanded={metricsOpen}
          onClick={() => setMetricsOpen((open) => !open)}
          className="flex min-h-10 w-full items-center justify-between px-3 text-left text-sm font-medium hover:bg-accent"
        >
          <span>Показатели · {selected.length} выбрано</span>
          {metricsOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        </button>
        {metricsOpen && (
          <div className="flex flex-wrap gap-x-4 gap-y-2 border-t p-3">
            {WAREHOUSE_ECONOMY_METRICS.map((metric) => (
              <label key={metric.key} className="flex cursor-pointer items-center gap-2 text-xs">
                <Checkbox
                  checked={selected.includes(metric.key)}
                  onCheckedChange={(checked) => toggleMetric(metric.key, checked === true)}
                />
                <span>{metric.label}</span>
              </label>
            ))}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>Экономика за выбранный период</span>
        <span className="font-medium tabular-nums">{periodLabel}</span>
      </div>

      {showCharts && metricData.length > 0 ? (
        <div className="grid gap-3 md:grid-cols-2">
          {metricData.map((metric) => (
            <section key={metric.key} className="min-w-0 rounded-md border p-2">
              <h4 className="mb-1 text-sm font-semibold">{metric.chartLabel}</h4>
              {metric.data.length ? (
                <div className="h-44 w-full" role="img" aria-label={`${metric.chartLabel} по выбранным складам`}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={metric.data} margin={{ top: 4, right: 8, bottom: 42, left: 8 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis
                        dataKey="label"
                        interval={0}
                        angle={-30}
                        textAnchor="end"
                        height={48}
                        tick={{ fontSize: 9, fontWeight: 600 }}
                      />
                      <YAxis width={58} tick={{ fontSize: 9 }} tickFormatter={(value) => new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 }).format(value)} />
                      <Tooltip
                        formatter={(value) => [formatValue(Number(value), metric.unit), metric.chartLabel]}
                        labelStyle={{ fontWeight: 700 }}
                      />
                      <Bar dataKey="value" name={metric.chartLabel} fill={metric.chartColor} radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <p className="py-8 text-center text-xs text-muted-foreground">{emptyMetricMessage(metric.key)}</p>
              )}
            </section>
          ))}
        </div>
      ) : showCharts ? (
        <p className="rounded-md border py-8 text-center text-sm text-muted-foreground">Включите показатели для графиков.</p>
      ) : null}

      <div className="overflow-x-auto rounded-md border">
        <table className="w-full min-w-max text-xs">
          <thead className="bg-muted/40 text-left">
            <tr>
              <th className="sticky left-0 bg-muted/90 p-2 font-semibold">Склад · продукт</th>
              {selected.map((key) => {
                const metric = WAREHOUSE_ECONOMY_METRICS.find((item) => item.key === key)!;
                return <th key={key} className="p-2 text-right font-semibold">{metric.label}, {metric.unit}</th>;
              })}
              {!selected.includes("limitVolumeTonnes") && <th className="p-2 font-semibold">Лимит</th>}
            </tr>
          </thead>
          <tbody>
            {rows.flatMap((warehouse) => warehouse.products
              .filter((product) => selectedProductTypes.includes(product.productType))
               .map((product) => {
                 const firstVisibleProduct = warehouse.products.find((item) => selectedProductTypes.includes(item.productType));
                 return (
                 <tr key={`${warehouse.warehouseId}:${product.productType}`} className="border-t">
                  <td className="sticky left-0 bg-background p-2 font-medium">
                    {warehouse.warehouseName}
                    <span className="block text-[10px] font-normal text-muted-foreground">{productLabel(product.productType)}</span>
                  </td>
                  {selected.map((key) => {
                    const metric = WAREHOUSE_ECONOMY_METRICS.find((item) => item.key === key)!;
                    const value = key === "allocatedVolumeTonnes"
                      ? product.productType === firstVisibleProduct?.productType ? warehouse.allocatedVolumeTonnes : null
                      : key === "limitVolumeTonnes"
                        ? warehouse.limitProductType === product.productType ? warehouse.limitVolumeTonnes : null
                        : product[key as keyof EconomyProduct] as number | null;
                    return (
                      <td key={key} className="whitespace-nowrap p-2 text-right tabular-nums">
                        {formatValue(value, metric.unit)}
                      </td>
                    );
                  })}
                  {!selected.includes("limitVolumeTonnes") && (
                    <td className="whitespace-nowrap p-2 text-right tabular-nums">
                      {warehouse.limitProductType === product.productType && warehouse.limitVolumeTonnes != null
                        ? `${formatValue(warehouse.limitVolumeTonnes, "т")}${warehouse.limitActive ? "" : " · истёк"}`
                        : "—"}
                    </td>
                  )}
                </tr>
                 );
               }))}
            {!rows.length && (
              <tr>
                <td colSpan={selected.length + 2} className="p-4 text-center text-muted-foreground">
                  {!warehouseOptions.length
                    ? "Нет доступных активных складов для вашей роли."
                    : selectedWarehouseIds.length && !selectedWarehouseIds.some((id) => warehouseOptions.some((item) => item.id === id))
                      ? "Выбранные склады недоступны или отключены."
                      : "Сервер не вернул детализацию остатков для выбранных складов и периода."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-muted-foreground">
        Остаток показан на конец периода, план и факт — за весь выбранный период. Лимит — текущее состояние; срок его действия отмечен отдельно.
      </p>
    </div>
  );
}
