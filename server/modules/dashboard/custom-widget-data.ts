import { and, eq, gte, inArray, isNull, lt, or, sql, type SQLWrapper } from "drizzle-orm";
import { db } from "server/db";
import { aircraftRefueling, opt, transportation, userWarehouseAccess, warehouses } from "@shared/schema";
import { optMassTonnesSql } from "../opt/opt-mass-sql";
import { getCustomWidgetMetric } from "./custom-widget-contract";

type CustomWidgetConfig = {
  range?: "week" | "month" | "quarter" | "custom";
  from?: string;
  to?: string;
  basisId?: string;
  groupBy?: "day" | "week" | "month";
  warehouseIds?: string[];
};

function resolvePeriod(config: CustomWidgetConfig) {
  if (config.from && config.to) return { startDate: config.from, endDate: config.to };
  const end = new Date();
  const endDate = end.toISOString().slice(0, 10);
  const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()));
  if (config.range === "week") start.setUTCDate(start.getUTCDate() - 6);
  else if (config.range === "quarter") start.setUTCDate(start.getUTCDate() - 89);
  else start.setUTCDate(1);
  return { startDate: start.toISOString().slice(0, 10), endDate };
}

function getBucketExpression(column: SQLWrapper, groupBy: "day" | "week" | "month") {
  if (groupBy === "week") return sql`date_trunc('week', ${column}::timestamp)`;
  if (groupBy === "month") return sql`date_trunc('month', ${column}::timestamp)`;
  return sql`date_trunc('day', ${column}::timestamp)`;
}

function getPreviousPeriod(startDate: string, endDate: string) {
  const dayMs = 86_400_000;
  const start = Date.parse(`${startDate}T00:00:00.000Z`);
  const end = Date.parse(`${endDate}T00:00:00.000Z`);
  const durationDays = Math.round((end - start) / dayMs) + 1;
  return {
    startDate: new Date(start - durationDays * dayMs).toISOString().slice(0, 10),
    endDate: new Date(start - dayMs).toISOString().slice(0, 10),
  };
}

export async function queryCustomWidgetMetric(metricKey: string, config: CustomWidgetConfig, userId?: string) {
  const metric = getCustomWidgetMetric(metricKey);
  if (!metric) throw new Error("Unsupported custom dashboard metric");

  const snapshotDate = new Date().toISOString().slice(0, 10);
  const { startDate, endDate } = metric.periodType === "snapshot"
    ? { startDate: snapshotDate, endDate: snapshotDate }
    : resolvePeriod(config);
  const endExclusive = new Date(Date.parse(`${endDate}T00:00:00.000Z`) + 86_400_000)
    .toISOString()
    .slice(0, 10);
  const groupBy = config.groupBy ?? (config.range === "quarter" ? "week" : "day");

  if (metric.module === "opt") {
    const bucket = getBucketExpression(opt.dealDate, groupBy);
    const valueExpression = metric.key === "opt.operation_count"
      ? sql`COUNT(*)`
      : metric.key === "opt.revenue"
        ? sql`COALESCE(SUM(CAST(${opt.saleAmount} AS NUMERIC)), 0)`
        : metric.key === "opt.profit"
          ? sql`COALESCE(SUM(CAST(${opt.profit} AS NUMERIC)), 0)`
          : sql`COALESCE(SUM(${optMassTonnesSql()}), 0)`;
    const rows = await db.select({
      label: sql<string>`to_char(${bucket}, 'YYYY-MM-DD')`,
      value: sql<string>`${valueExpression}::text`,
    })
      .from(opt)
      .where(and(
        gte(opt.dealDate, startDate),
        lt(opt.dealDate, endExclusive),
        isNull(opt.deletedAt),
        ...(config.basisId ? [eq(opt.basisId, config.basisId)] : []),
      ))
      .groupBy(bucket)
      .orderBy(bucket);
    return { metric, startDate, endDate, series: rows.map((row) => ({ label: row.label, value: Number(row.value ?? 0) })) };
  }

  if (metric.module === "refueling") {
    const bucket = getBucketExpression(aircraftRefueling.refuelingDate, groupBy);
    const valueExpression = metric.key === "refueling.operation_count"
      ? sql`COUNT(*)`
      : metric.key === "refueling.revenue"
        ? sql`COALESCE(SUM(CAST(${aircraftRefueling.saleAmount} AS NUMERIC)), 0)`
        : metric.key === "refueling.profit"
          ? sql`COALESCE(SUM(CAST(${aircraftRefueling.profit} AS NUMERIC)), 0)`
          : sql`COALESCE(SUM(CAST(${aircraftRefueling.quantityTonnes} AS NUMERIC)), 0)`;
    const rows = await db.select({
      label: sql<string>`to_char(${bucket}, 'YYYY-MM-DD')`,
      value: sql<string>`${valueExpression}::text`,
    })
      .from(aircraftRefueling)
      .where(and(
        gte(aircraftRefueling.refuelingDate, startDate),
        lt(aircraftRefueling.refuelingDate, endExclusive),
        isNull(aircraftRefueling.deletedAt),
        ...(config.basisId ? [eq(aircraftRefueling.basisId, config.basisId)] : []),
      ))
      .groupBy(bucket)
      .orderBy(bucket);
    return { metric, startDate, endDate, series: rows.map((row) => ({ label: row.label, value: Number(row.value ?? 0) })) };
  }

  if (metric.module === "warehouse") {
    const accessRows = userId
      ? await db.select({ warehouseId: userWarehouseAccess.warehouseId })
        .from(userWarehouseAccess)
        .where(eq(userWarehouseAccess.userId, userId))
      : [];
    const allowedLikIds = accessRows.map((row) => row.warehouseId);
    const warehouseScope = !userId
      ? sql`${warehouses.equipmentType} <> 'lik'`
      : accessRows.length
        ? or(
          sql`${warehouses.equipmentType} <> 'lik'`,
          inArray(warehouses.id, allowedLikIds),
        )
        : undefined;
    const balanceExpression = metric.key === "warehouse.stock_kerosene_tonnes"
      ? sql`SUM(CAST(${warehouses.currentBalanceTonnes} AS NUMERIC))`
      : metric.key === "warehouse.stock_pvkj_tonnes"
        ? sql`SUM(CAST(${warehouses.pvkjBalanceTonnes} AS NUMERIC))`
        : sql`SUM(CAST(${warehouses.currentBalanceTonnes} AS NUMERIC) + CAST(${warehouses.pvkjBalanceTonnes} AS NUMERIC))`;
    const [row] = await db.select({
      value: sql<string>`COALESCE(${balanceExpression}, 0)::text`,
    })
      .from(warehouses)
      .where(and(
        eq(warehouses.isActive, true),
        isNull(warehouses.deletedAt),
        ...(config.warehouseIds?.length ? [inArray(warehouses.id, config.warehouseIds)] : []),
        ...(warehouseScope ? [warehouseScope] : []),
      ));
    const value = Number(row?.value ?? 0);
    return {
      metric,
      startDate,
      endDate,
      series: [{ label: snapshotDate, value }],
    };
  }

  if (metric.module === "logistics") {
    const bucket = getBucketExpression(transportation.dealDate, groupBy);
    const valueExpression = metric.key === "logistics.delivery_count"
      ? sql`COUNT(*)`
      : sql`COALESCE(SUM(CAST(${transportation.quantityTonnes} AS NUMERIC)), 0)`;
    const previousPeriod = getPreviousPeriod(startDate, endDate);
    const [rows, [previousTotals]] = await Promise.all([
      db.select({
        label: sql<string>`to_char(${bucket}, 'YYYY-MM-DD')`,
        value: sql<string>`${valueExpression}::text`,
      })
        .from(transportation)
        .where(and(
          gte(transportation.dealDate, startDate),
          lt(transportation.dealDate, endExclusive),
          eq(transportation.isDraft, false),
          isNull(transportation.deletedAt),
        ))
        .groupBy(bucket)
        .orderBy(bucket),
      db.select({
        value: sql<string>`COALESCE(${valueExpression}, 0)::text`,
        operationCount: sql<string>`COUNT(*)::text`,
      })
        .from(transportation)
        .where(and(
          gte(transportation.dealDate, previousPeriod.startDate),
          lt(transportation.dealDate, startDate),
          eq(transportation.isDraft, false),
          isNull(transportation.deletedAt),
        )),
    ]);
    return {
      metric,
      startDate,
      endDate,
      series: rows.map((row) => ({ label: row.label, value: Number(row.value ?? 0) })),
      previousPeriod: {
        ...previousPeriod,
        value: Number(previousTotals?.value ?? 0),
        operationCount: Number(previousTotals?.operationCount ?? 0),
      },
    };
  }

  throw new Error("Unsupported custom dashboard metric module");
}
