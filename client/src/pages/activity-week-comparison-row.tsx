import React from "react";
import type { ActivityWeekComparison } from "./activity-week-comparison";
import { formatActivityWeekComparison } from "./activity-week-comparison";

function dayLabel(date: string) {
  return new Date(`${date}T00:00:00.000Z`).toLocaleDateString("ru-RU", {
    dateStyle: "medium",
    timeZone: "UTC",
  });
}

export function ActivityWeekComparisonRow({
  week,
  currentDuration,
}: {
  week: ActivityWeekComparison;
  currentDuration: string;
}) {
  const comparison = formatActivityWeekComparison(week);
  return (
    <div className="py-2 text-sm">
      <div className="flex justify-between gap-3">
        <span>Неделя с {dayLabel(week.weekStart)}</span>
        <span className="font-medium">{currentDuration}</span>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        Прошлая неделя с {dayLabel(week.previousWeekStart)}: {comparison.previous}
        {" · "}Изменение: {comparison.change}
      </p>
      <p className="text-xs text-muted-foreground">{comparison.note}</p>
    </div>
  );
}
