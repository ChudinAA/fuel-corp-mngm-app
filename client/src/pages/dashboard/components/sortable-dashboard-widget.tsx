import { Suspense } from "react";
import type { ComponentType } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDown, ArrowUp, GripVertical } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { DASHBOARD_SIZE_OPTIONS, getDashboardWidgetSize, type DashboardWidgetSize } from "../dashboard-layout";
import { getWidgetComponent } from "./widget-registry";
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
  } = useSortable({ id: widget.id, disabled: !isEditing });
  const size = getDashboardWidgetSize(widget);
  const WidgetComponent = getWidgetComponent(widget.widgetKey) as ComponentType<WidgetProps> | null;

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
      {isEditing && (
        <div className="mb-2 flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 p-2">
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="touch-none cursor-grab active:cursor-grabbing"
            aria-label={`Переместить блок ${index + 1}: ${widget.widgetKey}`}
            title="Перетащите или используйте клавиши со стрелками"
            {...attributes}
            {...listeners}
          >
            <GripVertical className="h-4 w-4" />
          </Button>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Размер блока">
            {DASHBOARD_SIZE_OPTIONS.map((option) => (
              <Button
                key={option.value}
                type="button"
                size="sm"
                variant={size === option.value ? "default" : "outline"}
                aria-pressed={size === option.value}
                onClick={() => onResize(widget.id, option.value)}
              >
                {option.label}
              </Button>
            ))}
          </div>
          <div className="ml-auto flex gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Переместить блок выше"
              title="Переместить выше"
              disabled={index === 0}
              onClick={() => onMove(widget.id, -1)}
            >
              <ArrowUp className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Переместить блок ниже"
              title="Переместить ниже"
              disabled={index === total - 1}
              onClick={() => onMove(widget.id, 1)}
            >
              <ArrowDown className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}
      <div className="h-full">
        {WidgetComponent ? (
          <Suspense fallback={<Skeleton className="h-48 w-full" />}>
            <WidgetComponent
              widgetKey={widget.widgetKey}
              config={widget.config}
              dashboardPeriod={dashboardPeriod}
              isEditMode={isEditing}
              onEdit={() => onEdit(widget)}
              onRemove={() => onRemove(widget.id)}
              onConfigChange={(config) => onConfigChange(widget.id, config)}
            />
          </Suspense>
        ) : (
          <div className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
            Этот блок больше не зарегистрирован. Удалите его из личного дашборда.
          </div>
        )}
      </div>
    </div>
  );
}
