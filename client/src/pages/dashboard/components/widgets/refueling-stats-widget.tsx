
import { Plane } from "lucide-react";
import { BaseWidget } from "../base-widget";
import { WidgetProps } from "../../types";
import { Skeleton } from "@/components/ui/skeleton";
import { dashboardPeriodParams, useDashboardWidgetQuery } from "../../dashboard-widget-query";

export default function RefuelingStatsWidget({ dashboardPeriod, isEditMode, onEdit, onRemove }: WidgetProps) {
  const params = dashboardPeriodParams(dashboardPeriod);
  const { data, isLoading } = useDashboardWidgetQuery<{ value: number }>("refueling_stats", params);
  const description = dashboardPeriod
    ? `Заправки с ${dashboardPeriod.from} по ${dashboardPeriod.to}`
    : "Выполнено заправок";

  return (
    <BaseWidget
      title="Заправки ВС за период"
      description={description}
      icon={Plane}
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
