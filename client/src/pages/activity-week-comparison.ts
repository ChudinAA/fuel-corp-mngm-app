export interface ActivityWeekComparison {
  weekStart: string;
  seconds: number;
  previousWeekStart: string;
  previousSeconds: number;
  changeSeconds: number;
  comparisonFrom: string;
  comparisonTo: string;
  comparisonPeriod: "full_week" | "selected_days" | "current_week_partial";
  isPartial: boolean;
  isCurrentWeek: boolean;
}

function durationLabel(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${hours} ч ${rest.toString().padStart(2, "0")} мин`;
}

export function formatActivityWeekComparison(week: ActivityWeekComparison) {
  const changeSign = week.changeSeconds > 0 ? "+" : week.changeSeconds < 0 ? "−" : "";
  const note = week.comparisonPeriod === "current_week_partial"
    ? "Текущая неделя неполная — сравнение за те же дни прошлой недели."
    : week.comparisonPeriod === "selected_days"
      ? "Сравнение за те же выбранные дни прошлой недели."
      : "Сравнение с полной предыдущей неделей.";

  return {
    previous: week.previousSeconds === 0
      ? "0 ч 00 мин — активность не зафиксирована"
      : durationLabel(week.previousSeconds),
    change: `${changeSign}${durationLabel(Math.abs(week.changeSeconds))}`,
    note,
  };
}
