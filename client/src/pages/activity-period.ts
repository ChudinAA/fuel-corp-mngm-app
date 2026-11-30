import {
  differenceInCalendarDays,
  endOfMonth,
  endOfWeek,
  format,
  isValid,
  parseISO,
  startOfMonth,
  startOfWeek,
  subDays,
  subMonths,
  subWeeks,
} from "date-fns";

export type ActivityPeriodPreset =
  | "last7Days"
  | "thisWeek"
  | "lastWeek"
  | "thisMonth"
  | "lastMonth";

export interface ActivityDateRange {
  from: string;
  to: string;
}

const asDateInput = (date: Date) => format(date, "yyyy-MM-dd");

export function getActivityPeriod(
  preset: ActivityPeriodPreset,
  now = new Date(),
): ActivityDateRange {
  const today = parseISO(asDateInput(now));

  switch (preset) {
    case "last7Days":
      return { from: asDateInput(subDays(today, 6)), to: asDateInput(today) };
    case "thisWeek":
      return {
        from: asDateInput(startOfWeek(today, { weekStartsOn: 1 })),
        to: asDateInput(today),
      };
    case "lastWeek": {
      const previousWeek = subWeeks(today, 1);
      return {
        from: asDateInput(startOfWeek(previousWeek, { weekStartsOn: 1 })),
        to: asDateInput(endOfWeek(previousWeek, { weekStartsOn: 1 })),
      };
    }
    case "thisMonth":
      return { from: asDateInput(startOfMonth(today)), to: asDateInput(today) };
    case "lastMonth": {
      const previousMonth = subMonths(today, 1);
      return {
        from: asDateInput(startOfMonth(previousMonth)),
        to: asDateInput(endOfMonth(previousMonth)),
      };
    }
  }
}

export function getActivityPeriodError({ from, to }: ActivityDateRange): string | null {
  if (!from || !to) return "Укажите обе даты периода.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return "Укажите даты в формате ГГГГ-ММ-ДД.";
  }

  const fromDate = parseISO(from);
  const toDate = parseISO(to);
  if (!isValid(fromDate) || !isValid(toDate) || asDateInput(fromDate) !== from || asDateInput(toDate) !== to) {
    return "Проверьте выбранные даты.";
  }
  if (from > to) return "Начало периода не может быть позже его окончания.";
  if (differenceInCalendarDays(toDate, fromDate) + 1 > 31) {
    return "Период не может быть длиннее 31 дня.";
  }
  return null;
}
