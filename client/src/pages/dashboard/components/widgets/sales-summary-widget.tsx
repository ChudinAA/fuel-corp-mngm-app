import { BarChart3, ExternalLink } from "lucide-react";
import { BaseWidget } from "../base-widget";
import type { WidgetProps } from "../../types";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatTonnes } from "@shared/units";
import { Link } from "wouter";
import { useDashboardWidgetFiltersQuery, useDashboardWidgetQuery } from "../../dashboard-widget-query";

type Range = "week" | "month" | "quarter" | "custom";
export interface SummaryData {
  operationCount: number;
  totalRevenue: number;
  totalProfit: number;
  totalVolumeTonnes: number;
  averageMargin: number;
  previousPeriod: {
    startDate: string;
    endDate: string;
    operationCount: number;
    totalRevenue: number;
    totalProfit: number;
    totalVolumeTonnes: number;
  };
  changes: Record<"totalRevenue" | "totalProfit" | "totalVolumeTonnes", {
    absolute: number;
    percentage: number | null;
  }>;
}
interface BasisOption {
  id: string;
  name: string;
}

const rangeLabels: Record<Range, string> = {
  week: "7 дней",
  month: "Месяц",
  quarter: "90 дней",
  custom: "Свой период",
};

function toLocalDateInput(date: Date) {
  const local = new Date(date);
  local.setMinutes(local.getMinutes() - local.getTimezoneOffset());
  return local.toISOString().slice(0, 10);
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "RUB",
    maximumFractionDigits: 0,
  }).format(value);
}

function formatChange(value: number | null) {
  if (value === null) return null;
  const formatted = new Intl.NumberFormat("ru-RU", {
    maximumFractionDigits: 2,
    signDisplay: "always",
  }).format(value);
  return `${formatted}%`;
}

function formatDateRange(from: string, to: string) {
  const format = (value: string) => new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${value}T00:00:00.000Z`));
  return `${format(from)}–${format(to)}`;
}

export function formatComparison(
  data: SummaryData | undefined,
  metric: keyof SummaryData["changes"],
) {
  if (!data) return "";
  const percentage = data.changes[metric].percentage;
  if (percentage === null) {
    return data.previousPeriod.operationCount > 0
      ? "Было 0 — процент не рассчитывается"
      : "Нет операций в прошлом периоде";
  }
  return `${formatChange(percentage)} к ${formatDateRange(
    data.previousPeriod.startDate,
    data.previousPeriod.endDate,
  )}`;
}

export default function SalesSummaryWidget({
  widgetKey,
  config,
  onConfigChange,
  isEditMode,
  onRemove,
}: WidgetProps) {
  const range = (["week", "month", "quarter", "custom"].includes(config?.range) ? config.range : "month") as Range;
  const module = widgetKey === "refueling_summary" ? "refueling" : "opt";
  const title = module === "opt" ? "Сводка по ОПТ" : "Сводка по заправкам";
  const filters = useDashboardWidgetFiltersQuery<BasisOption[]>(widgetKey);
  const params = new URLSearchParams();
  if (range === "custom") {
    if (config?.from) params.set("from", config.from);
    if (config?.to) params.set("to", config.to);
    params.set("range", "custom");
  } else {
    params.set("range", range);
  }
  if (config?.basisId) params.set("basisId", config.basisId);
  const hasCompleteCustomPeriod = range !== "custom" || Boolean(config?.from && config?.to);
  const { data, isLoading, error } = useDashboardWidgetQuery<SummaryData>(
    widgetKey,
    params,
    hasCompleteCustomPeriod,
  );
  const detailPath = module === "opt" ? "/opt" : "/refueling";
  const selectedBasisName = filters.data?.find((basis) => basis.id === config?.basisId)?.name;
  const periodDescription = range === "custom" && config?.from && config?.to
    ? `Агрегаты с ${config.from} по ${config.to}`
    : `Агрегаты за ${rangeLabels[range].toLowerCase()}`;
  const description = selectedBasisName
    ? `${periodDescription} · ${selectedBasisName}`
    : periodDescription;

  const changeRange = (value: Range) => {
    if (value === "custom") {
      const today = new Date();
      const from = new Date(today);
      from.setDate(from.getDate() - 29);
      onConfigChange?.({
        ...config,
        range: value,
        from: config?.from ?? toLocalDateInput(from),
        to: config?.to ?? toLocalDateInput(today),
      });
      return;
    }
    onConfigChange?.({ ...config, range: value, from: undefined, to: undefined });
  };

  return (
    <BaseWidget
      title={title}
      description={description}
      icon={BarChart3}
      isEditMode={isEditMode}
      onRemove={onRemove}
    >
      <div className="space-y-3">
        {isEditMode && (
          <>
            <div className="grid gap-2 sm:grid-cols-2">
              <Select value={range} onValueChange={(value: Range) => changeRange(value)}>
                <SelectTrigger aria-label="Период сводки" className="h-8"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(rangeLabels).map(([value, label]) => (
                    <SelectItem key={value} value={value}>{label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                value={config?.basisId ?? "all"}
                onValueChange={(value) => onConfigChange?.({ ...config, basisId: value === "all" ? undefined : value })}
              >
                <SelectTrigger aria-label="Фильтр по базису" className="h-8"><SelectValue placeholder="Все базисы" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Все базисы</SelectItem>
                  {(filters.data ?? []).map((basis) => (
                    <SelectItem key={basis.id} value={basis.id}>{basis.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {filters.error && (
              <p role="alert" className="text-xs text-destructive">Не удалось загрузить список базисов.</p>
            )}
            {range === "custom" && (
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="space-y-1 text-xs text-muted-foreground">
                  С
                  <input
                    type="date"
                    value={config?.from ?? ""}
                    max={config?.to}
                    onChange={(event) => onConfigChange?.({ ...config, range: "custom", from: event.target.value })}
                    className="h-8 w-full rounded-md border bg-background px-2 text-sm text-foreground"
                    aria-label="Дата начала сводки"
                  />
                </label>
                <label className="space-y-1 text-xs text-muted-foreground">
                  По
                  <input
                    type="date"
                    value={config?.to ?? ""}
                    min={config?.from}
                    onChange={(event) => onConfigChange?.({ ...config, range: "custom", to: event.target.value })}
                    className="h-8 w-full rounded-md border bg-background px-2 text-sm text-foreground"
                    aria-label="Дата окончания сводки"
                  />
                </label>
              </div>
            )}
          </>
        )}
        {range === "custom" && !hasCompleteCustomPeriod ? (
          <p className="text-sm text-muted-foreground">Выберите начало и окончание периода.</p>
        ) : isLoading ? (
          <div className="space-y-2"><Skeleton className="h-5 w-full" /><Skeleton className="h-5 w-3/4" /><Skeleton className="h-5 w-2/3" /></div>
        ) : error ? (
          <p role="alert" className="text-sm text-destructive">Не удалось загрузить сводку.</p>
        ) : (
          <>
            {data?.operationCount === 0 && (
              <p className="rounded-md border border-dashed p-3 text-center text-sm text-muted-foreground">Нет операций за выбранный период и базис.</p>
            )}
            <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
              <div><dt className="text-muted-foreground">Операций</dt><dd className="font-semibold">{data?.operationCount ?? 0}</dd></div>
              <div>
                <dt className="text-muted-foreground">Объём</dt>
                <dd className="font-semibold">{formatTonnes(data?.totalVolumeTonnes ?? 0)} т</dd>
                <dd className="text-xs font-normal text-muted-foreground">{formatComparison(data, "totalVolumeTonnes")}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Выручка</dt>
                <dd className="font-semibold">{formatCurrency(data?.totalRevenue ?? 0)}</dd>
                <dd className="text-xs font-normal text-muted-foreground">{formatComparison(data, "totalRevenue")}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Прибыль</dt>
                <dd className="font-semibold">{formatCurrency(data?.totalProfit ?? 0)}</dd>
                <dd className="text-xs font-normal text-muted-foreground">{formatComparison(data, "totalProfit")}</dd>
              </div>
              <div className="col-span-2 border-t pt-2"><dt className="inline text-muted-foreground">Средняя маржа: </dt><dd className="inline font-semibold">{new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(data?.averageMargin ?? 0)}%</dd></div>
            </dl>
            <Link href={detailPath} className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
              Открыть детали <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          </>
        )}
      </div>
    </BaseWidget>
  );
}
