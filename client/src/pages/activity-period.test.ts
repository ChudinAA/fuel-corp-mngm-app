import assert from "node:assert/strict";
import test from "node:test";
import { getActivityPeriod, getActivityPeriodError } from "./activity-period";
import { ensureActivityResponseOk } from "./activity-api";

test("activity quick periods use Monday-based weeks and local calendar dates", () => {
  const now = new Date(2026, 10, 30, 12);

  assert.deepEqual(getActivityPeriod("last7Days", now), {
    from: "2026-11-24",
    to: "2026-11-30",
  });
  assert.deepEqual(getActivityPeriod("thisWeek", now), {
    from: "2026-11-30",
    to: "2026-11-30",
  });
  assert.deepEqual(getActivityPeriod("lastWeek", now), {
    from: "2026-11-23",
    to: "2026-11-29",
  });
  assert.deepEqual(getActivityPeriod("thisMonth", now), {
    from: "2026-11-01",
    to: "2026-11-30",
  });
  assert.deepEqual(getActivityPeriod("lastMonth", now), {
    from: "2026-10-01",
    to: "2026-10-31",
  });
});

test("activity period validation blocks malformed, reversed, and overlong ranges", () => {
  assert.equal(getActivityPeriodError({ from: "", to: "2026-11-30" }), "Укажите обе даты периода.");
  assert.equal(
    getActivityPeriodError({ from: "2026-02-30", to: "2026-03-01" }),
    "Проверьте выбранные даты.",
  );
  assert.equal(
    getActivityPeriodError({ from: "2026-11-02", to: "2026-11-01" }),
    "Начало периода не может быть позже его окончания.",
  );
  assert.equal(
    getActivityPeriodError({ from: "2026-10-01", to: "2026-11-01" }),
    "Период не может быть длиннее 31 дня.",
  );
  assert.equal(getActivityPeriodError({ from: "2026-11-01", to: "2026-11-30" }), null);
});

test("activity API errors explain invalid periods, denied access, and trace server failures", async () => {
  await assert.rejects(
    ensureActivityResponseOk(new Response(JSON.stringify({ message: "Некорректный период" }), {
      status: 400,
      headers: { "content-type": "application/json" },
    }), "Не удалось загрузить отчёт"),
    /Некорректный период/,
  );
  await assert.rejects(
    ensureActivityResponseOk(new Response(null, { status: 403 }), "Не удалось загрузить сводку"),
    /Недостаточно прав/,
  );
  await assert.rejects(
    ensureActivityResponseOk(new Response(JSON.stringify({ requestId: "trace-123" }), {
      status: 500,
      headers: { "content-type": "application/json" },
    }), "Не удалось загрузить сводку"),
    /Код обращения: trace-123/,
  );
});
