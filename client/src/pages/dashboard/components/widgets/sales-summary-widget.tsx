import { useQuery } from "@tanstack/react-query";
import { BarChart3 } from "lucide-react";
import { BaseWidget } from "../base-widget";
import type { WidgetProps } from "../../types";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatTonnes } from "@shared/units";

type Range = "week" | "month" | "quarter";
interface SummaryData {
  operationCount: number;
  totalRevenue: number;
  totalProfit: number;
  totalVolumeTonnes: number;
  averageMargin: number;
}

const rangeLabels: Record<Range, string> = {
  week: "7 дней",
  month: "Месяц",
  quarter: "90 дней",
};

function formatCurrency(value: number) {
  return new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "RUB",
    maximumFractionDigits: 0,
  }).format(value);
}

export default function SalesSummaryWidget({
  widgetKey,
  config,
  onConfigChange,
  isEditMode,
  onRemove,
}: WidgetProps) {
  const range = (["week", "month", "quarter"].includes(config?.range) ? config.range : "month") as Range;
  const module = widgetKey === "refueling_summary" ? "refueling" : "opt";
  const title = module === "opt" ? "Сводка по ОПТ" : "Сводка по заправкам";
  const { data, isLoading, error } = useQuery<SummaryData>({
    queryKey: [`/api/dashboard/widget/${widgetKey}?range=${range}`],
  });

  return (
    <BaseWidget
      title={title}
      description={`Агрегаты за ${rangeLabels[range].toLowerCase()}`}
      icon={BarChart3}
      isEditMode={isEditMode}
      onRemove={onRemove}
    >
      <div className="space-y-3">
        <Select
          value={range}
          onValueChange={(value: Range) => onConfigChange?.({ ...config, range: value })}
        >
          <SelectTrigger aria-label="Период сводки" className="h-8"><SelectValue /></SelectTrigger>
          <SelectContent>
            {Object.entries(rangeLabels).map(([value, label]) => (
              <SelectItem key={value} value={value}>{label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        {isLoading ? (
          <div className="space-y-2"><Skeleton className="h-5 w-full" /><Skeleton className="h-5 w-3/4" /><Skeleton className="h-5 w-2/3" /></div>
        ) : error ? (
          <p role="alert" className="text-sm text-destructive">Не удалось загрузить сводку.</p>
        ) : (
          <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
            <div><dt className="text-muted-foreground">Операций</dt><dd className="font-semibold">{data?.operationCount ?? 0}</dd></div>
            <div><dt className="text-muted-foreground">Объём</dt><dd className="font-semibold">{formatTonnes(data?.totalVolumeTonnes ?? 0)} т</dd></div>
            <div><dt className="text-muted-foreground">Выручка</dt><dd className="font-semibold">{formatCurrency(data?.totalRevenue ?? 0)}</dd></div>
            <div><dt className="text-muted-foreground">Прибыль</dt><dd className="font-semibold">{formatCurrency(data?.totalProfit ?? 0)}</dd></div>
            <div className="col-span-2 border-t pt-2"><dt className="inline text-muted-foreground">Средняя маржа: </dt><dd className="inline font-semibold">{new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(data?.averageMargin ?? 0)}%</dd></div>
          </dl>
        )}
      </div>
    </BaseWidget>
  );
}
