
import { Activity } from "lucide-react";
import { BaseWidget } from "../base-widget";
import { WidgetProps } from "../../types";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { dashboardPeriodParams, useDashboardWidgetQuery } from "../../dashboard-widget-query";

interface Operation {
  type: string;
  description: string;
  time: string;
  status: string;
}

export default function RecentOperationsWidget({ dashboardPeriod, isEditMode, onEdit, onRemove }: WidgetProps) {
  const params = dashboardPeriodParams(dashboardPeriod);
  const { data, isLoading } = useDashboardWidgetQuery<Operation[]>("recent_operations", params);
  const description = dashboardPeriod
    ? `Записи с ${dashboardPeriod.from} по ${dashboardPeriod.to}`
    : "Недавние сделки и перемещения";

  return (
    <BaseWidget
      title="Последние операции"
      description={description}
      icon={Activity}
      isEditMode={isEditMode}
      onEdit={onEdit}
      onRemove={onRemove}
    >
      {isLoading ? (
        <div className="space-y-2">
          {[1, 2, 3].map(i => <Skeleton key={i} className="h-12 w-full" />)}
        </div>
      ) : (
        <div className="space-y-2">
          {data && data.length > 0 ? (
            data.map((op, idx) => (
              <div key={idx} className="flex items-center justify-between p-2 border rounded-lg">
                <div className="flex-1 min-w-0">
                  <p className="text-sm truncate">{op.description}</p>
                  <p className="text-xs text-muted-foreground">
                    {new Date(op.time).toLocaleString('ru-RU')}
                  </p>
                </div>
                <Badge variant={op.status === 'success' ? 'default' : 'secondary'}>
                  {op.type}
                </Badge>
              </div>
            ))
          ) : (
            <p className="text-sm text-muted-foreground text-center py-4">
              Нет операций
            </p>
          )}
        </div>
      )}
    </BaseWidget>
  );
}
