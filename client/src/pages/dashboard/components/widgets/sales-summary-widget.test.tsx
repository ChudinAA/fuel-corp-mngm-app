import assert from "node:assert/strict";
import test from "node:test";
import { formatComparison, type SummaryData } from "./sales-summary-widget";

const comparison = (operationCount: number, percentage: number | null): SummaryData => ({
  operationCount: 1,
  totalRevenue: 400,
  totalProfit: 100,
  totalVolumeTonnes: 4,
  averageMargin: 25,
  previousPeriod: {
    startDate: "2025-12-01",
    endDate: "2025-12-31",
    operationCount,
    totalRevenue: 0,
    totalProfit: 0,
    totalVolumeTonnes: 0,
  },
  changes: {
    totalRevenue: { absolute: 400, percentage },
    totalProfit: { absolute: 100, percentage },
    totalVolumeTonnes: { absolute: 4, percentage },
  },
});

test("sales summary formats changes for all three displayed metrics", () => {
  const data = comparison(1, 700);
  data.changes.totalProfit.percentage = 1900;

  assert.equal(formatComparison(data, "totalVolumeTonnes"), "+700% к 1 дек.–31 дек.");
  assert.equal(formatComparison(data, "totalRevenue"), "+700% к 1 дек.–31 дек.");
  assert.equal(formatComparison(data, "totalProfit"), "+1 900% к 1 дек.–31 дек.");
});

test("sales summary distinguishes an empty previous period from a zero metric", () => {
  assert.equal(
    formatComparison(comparison(0, null), "totalRevenue"),
    "Нет операций в прошлом периоде",
  );
  assert.equal(
    formatComparison(comparison(1, null), "totalRevenue"),
    "Было 0 — процент не рассчитывается",
  );
});
