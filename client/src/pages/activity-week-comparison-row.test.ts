import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ActivityWeekComparisonRow } from "./activity-week-comparison-row";

test("weekly comparison row renders previous value, change, and partial-week notice", () => {
  const markup = renderToStaticMarkup(createElement(ActivityWeekComparisonRow, {
    currentDuration: "0 ч 05 мин",
    week: {
      weekStart: "2026-11-23",
      seconds: 300,
      previousWeekStart: "2026-11-16",
      previousSeconds: 0,
      changeSeconds: 300,
      comparisonFrom: "2026-11-16",
      comparisonTo: "2026-11-16",
      comparisonPeriod: "current_week_partial",
      isPartial: true,
      isCurrentWeek: true,
    },
  }));

  assert.match(markup, /Неделя с 23 нояб\. 2026/);
  assert.match(markup, /0 ч 05 мин/);
  assert.match(markup, /Прошлая неделя с 16 нояб\. 2026 г\.: 0 ч 00 мин — активность не зафиксирована/);
  assert.match(markup, /Изменение: \+0 ч 05 мин/);
  assert.match(markup, /Текущая неделя неполная/);
});
