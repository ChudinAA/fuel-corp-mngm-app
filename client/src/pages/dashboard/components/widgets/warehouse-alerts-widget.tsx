
import { Warehouse } from "lucide-react";
import { BaseWidget } from "../base-widget";
import { WidgetProps } from "../../types";
import { Skeleton } from "@/components/ui/skeleton";
import { useDashboardWidgetQuery } from "../../dashboard-widget-query";

export default function WarehouseAlertsWidget({ isEditMode, onEdit, onRemove }: WidgetProps) {
  const { data, isLoading } = useDashboardWidgetQuery<{ value: number; enabled: boolean }>("warehouse_alerts");

  return (
    <BaseWidget
      title="Оповещения складов"
      description="Проверка вместимости отключена"
      icon={Warehouse}
      isEditMode={isEditMode}
      onEdit={onEdit}
      onRemove={onRemove}
    >
      {isLoading ? (
        <Skeleton className="h-12 w-24" />
      ) : (
        <div className="flex items-center h-full">
          <span className="text-sm text-muted-foreground">
            {data?.enabled
              ? `Требуют внимания: ${data.value}`
              : "Нет достоверных данных о физической вместимости"}
          </span>
        </div>
      )}
    </BaseWidget>
  );
}
