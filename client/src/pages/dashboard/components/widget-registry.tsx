
import { lazy } from "react";
import { WidgetProps } from "../types";

// Lazy load widget components
const OptStatsWidget = lazy(() => import("./widgets/opt-stats-widget"));
const RefuelingStatsWidget = lazy(() => import("./widgets/refueling-stats-widget"));
const ProfitMonthWidget = lazy(() => import("./widgets/profit-month-widget"));
const WarehouseAlertsWidget = lazy(() => import("./widgets/warehouse-alerts-widget"));
const RecentOperationsWidget = lazy(() => import("./widgets/recent-operations-widget"));
const WarehouseBalancesWidget = lazy(() => import("./widgets/warehouse-balances-widget"));
const WeekStatsWidget = lazy(() => import("./widgets/week-stats-widget"));
const SalesSummaryWidget = lazy(() => import("./widgets/sales-summary-widget"));
const CustomDashboardWidget = lazy(() => import("./widgets/custom-dashboard-widget"));

// Widget registry mapping widget keys to components
export const WIDGET_REGISTRY: Record<string, React.ComponentType<WidgetProps>> = {
  opt_stats: OptStatsWidget,
  refueling_stats: RefuelingStatsWidget,
  profit_month: ProfitMonthWidget,
  warehouse_alerts: WarehouseAlertsWidget,
  recent_operations: RecentOperationsWidget,
  warehouse_balances: WarehouseBalancesWidget,
  week_stats: WeekStatsWidget,
  opt_summary: SalesSummaryWidget,
  refueling_summary: SalesSummaryWidget,
};

// Get widget component by key
export function getWidgetComponent(widgetKey: string): React.ComponentType<WidgetProps> | null {
  if (/^custom-(?:opt|refueling|warehouse|logistics|planning|exchange|abroad|movement|exchange-deals|abroad-advances|budget|prices|delivery|lik-refueling|lik-movement|equipment|counterparties)-[0-9a-f-]{36}$/i.test(widgetKey)
    || /^custom-[0-9a-f-]{36}$/i.test(widgetKey)) {
    return CustomDashboardWidget;
  }
  return WIDGET_REGISTRY[widgetKey] || null;
}
