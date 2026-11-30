import type { DashboardConfiguration, DashboardWidget } from "./types";

export type DashboardWidgetSize = "compact" | "standard" | "wide";

export const DASHBOARD_SIZE_OPTIONS: Array<{
  value: DashboardWidgetSize;
  label: string;
  width: number;
  height: number;
}> = [
  { value: "compact", label: "Компактный", width: 4, height: 2 },
  { value: "standard", label: "Стандартный", width: 6, height: 3 },
  { value: "wide", label: "Широкий", width: 12, height: 4 },
];

export function getDashboardWidgetSize(widget: Pick<DashboardWidget, "w">): DashboardWidgetSize {
  if (widget.w >= 10) return "wide";
  if (widget.w >= 6) return "standard";
  return "compact";
}

export function orderDashboardWidgets(
  configuration: Pick<DashboardConfiguration, "layout" | "widgets"> | null | undefined,
): DashboardWidget[] {
  if (!configuration) return [];

  const layoutById = new Map(configuration.layout.map((item) => [item.i, item]));
  return configuration.widgets
    .map((widget, originalIndex) => {
      const layout = layoutById.get(widget.id);
      return {
        widget: layout
          ? {
              ...widget,
              x: layout.x,
              y: layout.y,
              w: layout.w,
              h: layout.h,
            }
          : widget,
        originalIndex,
      };
    })
    .sort((left, right) => {
      const leftLayout = layoutById.get(left.widget.id);
      const rightLayout = layoutById.get(right.widget.id);
      return (leftLayout?.y ?? left.widget.y) - (rightLayout?.y ?? right.widget.y)
        || (leftLayout?.x ?? left.widget.x) - (rightLayout?.x ?? right.widget.x)
        || left.originalIndex - right.originalIndex;
    })
    .map(({ widget }) => widget);
}

export function resizeDashboardWidget(
  widget: DashboardWidget,
  size: DashboardWidgetSize,
): DashboardWidget {
  const dimensions = DASHBOARD_SIZE_OPTIONS.find((option) => option.value === size);
  if (!dimensions) return widget;
  return { ...widget, w: dimensions.width, h: dimensions.height };
}

export function buildDashboardConfiguration(widgets: DashboardWidget[]) {
  let nextY = 0;
  const positionedWidgets = widgets.map((widget) => {
    const positioned = { ...widget, x: 0, y: nextY };
    nextY += Math.max(1, widget.h);
    return positioned;
  });
  return {
    widgets: positionedWidgets,
    layout: positionedWidgets.map((widget) => ({
      i: widget.id,
      x: widget.x,
      y: widget.y,
      w: widget.w,
      h: widget.h,
    })),
  };
}
