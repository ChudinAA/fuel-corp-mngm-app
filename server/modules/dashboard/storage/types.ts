
export interface WidgetDefinition {
  id: string;
  widgetKey: string;
  name: string;
  description?: string | null;
  category: string;
  defaultWidth: number;
  defaultHeight: number;
  minWidth: number;
  minHeight: number;
  requiredPermissions: string[] | null;
  configSchema?: any;
  isActive: boolean;
  createdAt: string | null;
  updatedAt?: string | null;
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

export interface DashboardLayout {
  i: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DashboardConfiguration {
  id: string;
  userId: string;
  isDefault: boolean | null;
  configVersion: number;
  layout: DashboardLayout[];
  widgets: DashboardWidget[];
  createdAt: string | null;
  updatedAt?: string | null;
}

export interface IDashboardStorage {
  // Старые методы (для совместимости)
  getDashboardStats(): Promise<{
    optDealsToday: number;
    refuelingToday: number;
    warehouseAlerts: number;
    totalProfitMonth: number;
    pendingDeliveries: number;
  }>;
  getRecentOperations(): Promise<any[]>;
  getWeekStats(): Promise<{
    optDealsWeek: number;
    refuelingsWeek: number;
    volumeSoldWeekTonnes: number;
    profitWeek: number;
  }>;
  
  // Новые методы для виджетов
  getAvailableWidgets(userPermissions: string[]): Promise<WidgetDefinition[]>;
  getWidgetDefinitionByKey(widgetKey: string): Promise<WidgetDefinition | undefined>;
  getUserDashboard(userId: string): Promise<DashboardConfiguration | null>;
  saveDashboardConfiguration(userId: string, layout: DashboardLayout[], widgets: DashboardWidget[]): Promise<DashboardConfiguration>;
  getWidgetData(widgetKey: string, config?: any): Promise<any>;
  getCustomWidgetDefinitions(ownerId: string): Promise<any[]>;
  getCustomWidgetDefinitionsForRole(userId: string, roleId: string): Promise<any[]>;
  getCustomWidgetUsage(ownerId: string, widgetId: string): Promise<Array<{ type: "dashboard" | "template" | "sharing"; name: string }>>;
  getCustomWidgetDefinition(ownerId: string, widgetId: string): Promise<any | undefined>;
  getAccessibleCustomWidgetDefinition(userId: string, roleId: string, widgetId: string): Promise<any | undefined>;
  createCustomWidgetDefinition(ownerId: string, data: any): Promise<any>;
  shareCustomWidgetToRole(ownerId: string, widgetId: string, roleId: string | null): Promise<any | undefined>;
  updateCustomWidgetDefinition(ownerId: string, widgetId: string, data: any): Promise<any | undefined>;
  customWidgetIsInUse(ownerId: string, widgetId: string): Promise<boolean>;
  deleteCustomWidgetDefinition(ownerId: string, widgetId: string): Promise<boolean>;
  getCustomWidgetData(widget: any, config: any): Promise<any>;
}
