import { BarChart3, ExternalLink } from "lucide-react";
import { BaseWidget } from "../base-widget";
import type { WidgetProps } from "../../types";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatTonnes } from "@shared/units";
import { Link } from "wouter";
import { useDashboardWidgetFiltersQuery, useDashboardWidgetQuery } from "../../dashboard-widget-query";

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
  dashboardPeriod,
  onEdit,
  onConfigChange,
  isEditMode,
  onRemove,
}: WidgetProps) {
  const module = widgetKey === "refueling_summary" ? "refueling" : "opt";
  const title = module === "opt" ? "Сводка по ОПТ" : "Сводка по заправкам";
  const filters = useDashboardWidgetFiltersQuery<BasisOption[]>(widgetKey);
  const params = new URLSearchParams();
  params.set("range", "custom");
  if (dashboardPeriod?.from) params.set("from", dashboardPeriod.from);
  if (dashboardPeriod?.to) params.set("to", dashboardPeriod.to);
  if (dashboardPeriod?.compareFrom && dashboardPeriod?.compareTo) {
    params.set("compareFrom", dashboardPeriod.compareFrom);
    params.set("compareTo", dashboardPeriod.compareTo);
  }
  if (config?.basisId) params.set("basisId", config.basisId);
  const hasCompleteCustomPeriod = Boolean(dashboardPeriod?.from && dashboardPeriod?.to);
  const { data, isLoading, error } = useDashboardWidgetQuery<SummaryData>(
    widgetKey,
    params,
    hasCompleteCustomPeriod,
  );
  const detailPath = module === "opt" ? "/opt" : "/refueling";
  const selectedBasisName = filters.data?.find((basis) => basis.id === config?.basisId)?.name;
  const hasComparison = Boolean(dashboardPeriod?.compareFrom && dashboardPeriod?.compareTo);
  const periodDescription = hasCompleteCustomPeriod
    ? `Агрегаты с ${dashboardPeriod?.from} по ${dashboardPeriod?.to}`
    : "Агрегаты за текущий месяц";
  const description = selectedBasisName
    ? `${periodDescription} · ${selectedBasisName}`
    : periodDescription;

  return (
    <BaseWidget
      title={title}
      description={description}
      icon={BarChart3}
      isEditMode={isEditMode}
      onEdit={onEdit}
      onRemove={onRemove}
    >
      <div className="space-y-3">
        {isEditMode && (
          <div className="grid gap-2 sm:grid-cols-2">
            <p className="self-center text-xs text-muted-foreground">Период задаётся вверху дашборда.</p>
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
            {filters.error && (
              <p role="alert" className="text-xs text-destructive">Не удалось загрузить список базисов.</p>
            )}
          </div>
        )}
        {!hasCompleteCustomPeriod ? (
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
                {hasComparison && <dd className="text-xs font-normal text-muted-foreground">{formatComparison(data, "totalVolumeTonnes")}</dd>}
              </div>
              <div>
                <dt className="text-muted-foreground">Выручка</dt>
                <dd className="font-semibold">{formatCurrency(data?.totalRevenue ?? 0)}</dd>
                {hasComparison && <dd className="text-xs font-normal text-muted-foreground">{formatComparison(data, "totalRevenue")}</dd>}
              </div>
              <div>
                <dt className="text-muted-foreground">Прибыль</dt>
                <dd className="font-semibold">{formatCurrency(data?.totalProfit ?? 0)}</dd>
                {hasComparison && <dd className="text-xs font-normal text-muted-foreground">{formatComparison(data, "totalProfit")}</dd>}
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
