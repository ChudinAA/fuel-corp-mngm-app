import { Suspense } from "react";
import type { ComponentType } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDown, ArrowUp, GripVertical, Pencil, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { DASHBOARD_SIZE_OPTIONS, getDashboardWidgetSize, type DashboardWidgetSize } from "../dashboard-layout";
import { getWidgetComponent } from "./widget-registry";
import { DashboardWidgetToolbarContext } from "./base-widget";
import type { DashboardPeriod, DashboardWidget, WidgetProps } from "../types";

interface SortableDashboardWidgetProps {
  widget: DashboardWidget;
  index: number;
  total: number;
  isEditing: boolean;
  onRemove: (widgetId: string) => void;
  onMove: (widgetId: string, direction: -1 | 1) => void;
  onResize: (widgetId: string, size: DashboardWidgetSize) => void;
  onConfigChange: (widgetId: string, config: Record<string, unknown>) => void;
  onEdit: (widget: DashboardWidget) => void;
  dashboardPeriod?: DashboardPeriod;
}

const sizeClasses: Record<DashboardWidgetSize, string> = {
  compact: "md:col-span-4 min-h-[190px]",
  standard: "md:col-span-6 min-h-[240px]",
  wide: "md:col-span-12 min-h-[280px]",
};

export function SortableDashboardWidget({
  widget,
  index,
  total,
  isEditing,
  onRemove,
  onMove,
  onResize,
  onConfigChange,
  onEdit,
  dashboardPeriod,
}: SortableDashboardWidgetProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: widget.id });
  const size = getDashboardWidgetSize(widget);
  const canEditWidget = widget.widgetKey.startsWith("custom-");
  const WidgetComponent = getWidgetComponent(widget.widgetKey) as ComponentType<WidgetProps> | null;
  const toolbar = (
    <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-0.5" data-dashboard-widget-controls>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-6 w-6 touch-none cursor-grab active:cursor-grabbing"
        aria-label={`Переместить блок ${index + 1}: ${widget.widgetKey}`}
        title="Перетащите блок; клавиатурой используйте стрелки"
        {...attributes}
        {...listeners}
      >
        <GripVertical className="h-3.5 w-3.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-6 w-6"
        aria-label="Переместить блок выше"
        title="Переместить выше"
        disabled={index === 0}
        onClick={() => onMove(widget.id, -1)}
      >
        <ArrowUp className="h-3 w-3" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-6 w-6"
        aria-label="Переместить блок ниже"
        title="Переместить ниже"
        disabled={index === total - 1}
        onClick={() => onMove(widget.id, 1)}
      >
        <ArrowDown className="h-3 w-3" />
      </Button>
      <Select value={size} onValueChange={(value: DashboardWidgetSize) => onResize(widget.id, value)}>
        <SelectTrigger className="h-6 w-[104px] px-1.5 text-[11px]" aria-label="Размер блока">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {DASHBOARD_SIZE_OPTIONS.map((option) => (
            <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
          ))}
        </SelectContent>
      </Select>
      {canEditWidget && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-6 w-6"
          aria-label={`Изменить блок: ${widget.widgetKey}`}
          title="Изменить блок"
          onClick={() => onEdit(widget)}
        >
          <Pencil className="h-3 w-3" />
        </Button>
      )}
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-6 w-6 hover:bg-destructive hover:text-destructive-foreground"
        aria-label={`Удалить блок ${index + 1}`}
        title="Удалить блок"
        onClick={() => onRemove(widget.id)}
      >
        <X className="h-3 w-3" />
      </Button>
    </div>
  );

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
      }}
      className={cn(
        "dashboard-sortable-widget col-span-1",
        sizeClasses[size],
        isDragging && "dashboard-sortable-widget-dragging",
      )}
      data-widget-id={widget.id}
      data-widget-size={size}
    >
      <div className="h-full">
        {WidgetComponent ? (
          <Suspense fallback={<Skeleton className="h-48 w-full" />}>
            <DashboardWidgetToolbarContext.Provider value={toolbar}>
              <WidgetComponent
                widgetKey={widget.widgetKey}
                config={widget.config}
                dashboardPeriod={dashboardPeriod}
                isEditMode={isEditing}
                onEdit={() => onEdit(widget)}
                onRemove={() => onRemove(widget.id)}
                onConfigChange={(config) => onConfigChange(widget.id, config)}
              />
            </DashboardWidgetToolbarContext.Provider>
          </Suspense>
        ) : (
          <Card className="h-full">
            <div className="flex min-h-12 items-center justify-end border-b px-2">{toolbar}</div>
            <div className="p-4 text-sm text-muted-foreground">
              Этот блок больше не зарегистрирован. Удалите его из личного дашборда.
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
