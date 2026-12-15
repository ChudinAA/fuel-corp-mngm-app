
import { ShoppingCart } from "lucide-react";
import { BaseWidget } from "../base-widget";
import { WidgetProps } from "../../types";
import { Skeleton } from "@/components/ui/skeleton";
import { dashboardPeriodParams, useDashboardWidgetQuery } from "../../dashboard-widget-query";

export default function OptStatsWidget({ dashboardPeriod, isEditMode, onEdit, onRemove }: WidgetProps) {
  const params = dashboardPeriodParams(dashboardPeriod);
  const { data, isLoading } = useDashboardWidgetQuery<{ value: number }>("opt_stats", params);
  const description = dashboardPeriod
    ? `Сделки с ${dashboardPeriod.from} по ${dashboardPeriod.to}`
    : "Всего сделок за день";

  return (
    <BaseWidget
      title="Сделки ОПТ за период"
      description={description}
      icon={ShoppingCart}
      isEditMode={isEditMode}
      onEdit={onEdit}
      onRemove={onRemove}
    >
      {isLoading ? (
        <Skeleton className="h-12 w-24" />
      ) : (
        <div className="flex flex-col justify-center h-full">
          <span className="text-3xl font-semibold">{data?.value ?? 0}</span>
        </div>
      )}
    </BaseWidget>
  );
}
