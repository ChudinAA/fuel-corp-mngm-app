
export interface WidgetDefinition {
  id: string;
  widgetKey: string;
  name: string;
  description?: string;
  category: string;
  defaultWidth: number;
  defaultHeight: number;
  minWidth: number;
  minHeight: number;
  requiredPermissions: string[];
  configSchema?: any;
  isActive: boolean;
  createdAt: string;
  isCustom?: boolean;
  customWidgetId?: string;
  metricKey?: string;
  visualization?: "kpi" | "line" | "bar" | "pie" | "table";
  defaultConfig?: Record<string, unknown>;
}

export interface DashboardWidget {
  id: string;
  widgetKey: string;
  x: number;
  y: number;
  w: number;
  h: number;
  config?: any;
}

export interface DashboardChartSeriesAppearance {
  color?: string;
  label?: string;
}

export type DashboardChartAppearance = Record<string, DashboardChartSeriesAppearance>;

export interface DashboardLayout {
  i: string;
  x: number;
  y: number;
  w: number;
  h: number;
  minW?: number;
  minH?: number;
}

export interface DashboardConfiguration {
  id: string;
  userId: string;
  isDefault: boolean;
  configVersion: number;
  layout: DashboardLayout[];
  widgets: DashboardWidget[];
  createdAt: string;
  updatedAt?: string;
}

export interface DashboardPeriod {
  from: string;
  to: string;
  compareFrom?: string;
  compareTo?: string;
}

export type StockSeriesMode = "total" | "warehouse_product";

export interface WidgetProps {
  widgetKey: string;
  config?: any;
  dashboardPeriod?: DashboardPeriod;
  onConfigChange?: (config: Record<string, unknown>) => void;
  onEdit?: () => void;
  onRemove?: () => void;
  isEditMode?: boolean;
}
