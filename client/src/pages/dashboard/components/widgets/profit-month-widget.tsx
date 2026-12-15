
import { DollarSign } from "lucide-react";
import { BaseWidget } from "../base-widget";
import { WidgetProps } from "../../types";
import { Skeleton } from "@/components/ui/skeleton";
import { dashboardPeriodParams, useDashboardWidgetQuery } from "../../dashboard-widget-query";

export default function ProfitMonthWidget({ dashboardPeriod, isEditMode, onEdit, onRemove }: WidgetProps) {
  const params = dashboardPeriodParams(dashboardPeriod);
  const { data, isLoading } = useDashboardWidgetQuery<{ value: number }>("profit_month", params);
  const description = dashboardPeriod
    ? `Прибыль с ${dashboardPeriod.from} по ${dashboardPeriod.to}`
    : "Общая прибыль за месяц";

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat('ru-RU', {
      style: 'currency',
      currency: 'RUB',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(value);
  };

  return (
    <BaseWidget
      title="Прибыль за период"
      description={description}
      icon={DollarSign}
      isEditMode={isEditMode}
      onEdit={onEdit}
      onRemove={onRemove}
    >
      {isLoading ? (
        <Skeleton className="h-12 w-32" />
      ) : (
        <div className="flex flex-col justify-center h-full">
          <span className="text-3xl font-semibold">{formatCurrency(data?.value ?? 0)}</span>
        </div>
      )}
    </BaseWidget>
  );
}
