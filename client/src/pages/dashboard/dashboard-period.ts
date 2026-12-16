export interface DashboardMonthPeriod {
  from: string;
  to: string;
  compareFrom?: string;
  compareTo?: string;
}

export interface PersistedDashboardMonthState {
  dashboardMonth: string;
  compareMonth?: string;
  compareWithMonth?: boolean;
  // Kept for migration of states saved before the month-only selector.
  useCustomPeriod?: boolean;
  dashboardFrom?: string;
  dashboardTo?: string;
  comparePreviousMonth?: boolean;
}

export function isMonthKey(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}$/.test(value)) return false;
  const month = Number(value.slice(5));
  return month >= 1 && month <= 12;
}

export function getCurrentMonthKey(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

export function addMonths(monthKey: string, amount: number) {
  const [year, month] = monthKey.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1 + amount, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function getMonthBounds(monthKey: string) {
  const [year, month] = monthKey.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    from: `${monthKey}-01`,
    to: `${monthKey}-${String(lastDay).padStart(2, "0")}`,
  };
}

export function getDashboardMonthPeriod(
  dashboardMonth: string,
  compareWithMonth: boolean,
  compareMonth: string,
): DashboardMonthPeriod {
  const current = getMonthBounds(dashboardMonth);
  if (!compareWithMonth || compareMonth === dashboardMonth) return current;
  const comparison = getMonthBounds(compareMonth);
  return {
    ...current,
    compareFrom: comparison.from,
    compareTo: comparison.to,
  };
}

export function getRecentMonthKeys(currentMonth: string, count = 6) {
  return Array.from({ length: count }, (_, index) => addMonths(currentMonth, -index));
}

export function formatMonthLabel(monthKey: string, options: { year?: boolean } = {}) {
  const [year, month] = monthKey.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, 1));
  return new Intl.DateTimeFormat("ru-RU", {
    month: "long",
    ...(options.year ? { year: "numeric" } : {}),
    timeZone: "UTC",
  }).format(date);
}

export function normalizeDashboardMonthState(
  value: PersistedDashboardMonthState,
  now = new Date(),
) {
  const currentMonth = getCurrentMonthKey(now);
  const legacyStartMonth = value.useCustomPeriod && value.dashboardFrom
    ? value.dashboardFrom.slice(0, 7)
    : undefined;
  const requestedMonth = isMonthKey(legacyStartMonth)
    ? legacyStartMonth
    : isMonthKey(value.dashboardMonth) ? value.dashboardMonth : currentMonth;
  const dashboardMonth = requestedMonth > currentMonth ? currentMonth : requestedMonth;
  const compareWithMonth = value.compareWithMonth ?? value.comparePreviousMonth ?? false;
  const requestedCompareMonth = isMonthKey(value.compareMonth)
    ? value.compareMonth
    : addMonths(dashboardMonth, -1);
  const safeCompareMonth = requestedCompareMonth > currentMonth ? currentMonth : requestedCompareMonth;
  const compareMonth = safeCompareMonth === dashboardMonth
    ? addMonths(dashboardMonth, -1)
    : safeCompareMonth;

  return { dashboardMonth, compareWithMonth, compareMonth };
}
