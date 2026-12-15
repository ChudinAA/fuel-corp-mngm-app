import { useQuery } from "@tanstack/react-query";
import { DASHBOARD_LIVE_EVENT_WIDGETS } from "./dashboard-realtime";
import type { DashboardPeriod } from "./types";

export function dashboardWidgetQueryPrefix(widgetKey: string): string {
  return `/api/dashboard/widget/${widgetKey}`;
}

export function dashboardWidgetRefreshInterval(widgetKey: string): number | false {
  return DASHBOARD_LIVE_EVENT_WIDGETS.has(widgetKey) ? false : 30_000;
}

export function dashboardPeriodParams(period?: DashboardPeriod): URLSearchParams {
  const params = new URLSearchParams();
  if (period) {
    params.set("range", "custom");
    params.set("from", period.from);
    params.set("to", period.to);
  }
  return params;
}

async function fetchDashboardWidget<T>(url: string): Promise<T> {
  const response = await fetch(url, { credentials: "include" });
  if (!response.ok) throw new Error("Не удалось загрузить данные блока дашборда.");
  return response.json() as Promise<T>;
}

export function useDashboardWidgetQuery<T>(
  widgetKey: string,
  params?: URLSearchParams,
  enabled = true,
) {
  const path = dashboardWidgetQueryPrefix(widgetKey);
  const queryString = params?.toString() ?? "";
  const url = queryString ? `${path}?${queryString}` : path;

  return useQuery<T>({
    queryKey: [path, queryString],
    queryFn: () => fetchDashboardWidget<T>(url),
    enabled,
    refetchInterval: dashboardWidgetRefreshInterval(widgetKey),
    refetchIntervalInBackground: false,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  });
}

export function useDashboardWidgetFiltersQuery<T>(widgetKey: string) {
  const path = `${dashboardWidgetQueryPrefix(widgetKey)}/filters`;
  return useQuery<T>({
    queryKey: [path],
    queryFn: () => fetchDashboardWidget<T>(path),
    refetchIntervalInBackground: false,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  });
}
