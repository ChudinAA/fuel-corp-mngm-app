import assert from "node:assert/strict";
import test from "node:test";
import { formatDashboardNumber, formatDashboardRecordValue } from "./dashboard-value-formatting";

test("dashboard numbers use Russian separators and no more than two decimals", () => {
  assert.equal(formatDashboardNumber("1234.5678"), "1 234,57");
  assert.equal(formatDashboardNumber("4.5"), "4,5");
});

test("recent-record values localize known values and format known numeric fields", () => {
  assert.equal(formatDashboardRecordValue("product", "kerosene"), "Керосин");
  assert.equal(formatDashboardRecordValue("type", "receipt"), "Поступление");
  assert.equal(formatDashboardRecordValue("received", false), "Нет");
  assert.equal(formatDashboardRecordValue("volume", "4.567"), "4,57");
  assert.equal(formatDashboardRecordValue("date", "2026-02-03"), "03.02.2026");
});

test("unknown record values remain visible instead of receiving an invented translation", () => {
  assert.equal(formatDashboardRecordValue("status", "new_unmapped_state"), "new_unmapped_state");
  assert.equal(formatDashboardRecordValue("number", "123456.789"), "123456.789");
  assert.equal(formatDashboardRecordValue("buyer", null), "—");
});
