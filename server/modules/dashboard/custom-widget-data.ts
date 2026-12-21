import { and, desc, eq, gte, inArray, isNull, lt, lte, or, sql, type SQLWrapper } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "server/db";
import {
  aircraftRefueling,
  bases,
  customers,
  exchangeAdvanceCards,
  opt,
  suppliers,
  transportation,
  userWarehouseAccess,
  warehouseTransactions,
  warehouses,
  warehouseBases,
  refuelingAbroad,
} from "@shared/schema";
import { optMassTonnesSql } from "../opt/opt-mass-sql";
import {
  CUSTOM_WIDGET_BUILDER_SOURCES,
  getCustomWidgetMetric,
  getCustomWidgetRecordSource,
} from "./custom-widget-contract";
import { freeVolumeAllocations, planEntries } from "../planning/entities/planning";
import { PlanningStorage } from "../planning/storage/planning-storage";
import {
  logisticsMonthlySyncs,
  logisticsPlanRoutes,
  logisticsTransportUnits,
  logisticsVehicleAvailability,
} from "../logistics-plan/entities/logistics-plan";
import { logisticsCarriers, logisticsTrailers, logisticsVehicles } from "../logistics/entities/logistics";
import { calculateFleetVehicleLoad, inclusiveDateRange } from "./fleet-load-calculations";
import { railwayStations, railwayTariffs } from "../railway/entities/railway";
import { exchangeAdvanceTransactions } from "../exchange-advances/entities/exchange-advances";
import { movement } from "../movement/entities/movement";
import { exchangeDeals } from "../exchange-deals/entities/exchange-deals";
import { storageCards, storageCardTransactions } from "../storage-cards/entities/storage-cards";
import { budgetIncomeExpense } from "../budget/entities/budget";
import { prices } from "../prices/entities/prices";
import { deliveryCost } from "../delivery/entities/delivery";
import { equipmentTransactions, equipments, warehousesEquipment } from "../warehouses-equipment/entities/equipment";

const planningStorage = new PlanningStorage();

export async function getPriceBuilderCounterpartyOptions() {
  const [supplierRows, buyerRows] = await Promise.all([
    db.selectDistinct({ id: prices.counterpartyId, name: suppliers.name })
      .from(prices)
      .innerJoin(suppliers, and(
        eq(prices.counterpartyRole, "supplier"),
        eq(prices.counterpartyId, suppliers.id),
      ))
      .where(and(isNull(prices.deletedAt), eq(prices.isActive, true), isNull(suppliers.deletedAt), eq(suppliers.isActive, true)))
      .orderBy(suppliers.name),
    db.selectDistinct({ id: prices.counterpartyId, name: customers.name })
      .from(prices)
      .innerJoin(customers, and(
        eq(prices.counterpartyRole, "buyer"),
        eq(prices.counterpartyId, customers.id),
      ))
      .where(and(isNull(prices.deletedAt), eq(prices.isActive, true), isNull(customers.deletedAt), eq(customers.isActive, true)))
      .orderBy(customers.name),
  ]);
  return { suppliers: supplierRows, buyers: buyerRows };
}

type CustomWidgetConfig = {
  rowLimit?: number;
  recordMetricKey?: string;
  visibleFields?: string[];
  range?: "week" | "month" | "quarter" | "custom";
  from?: string;
  to?: string;
  historyFrom?: string;
  historyTo?: string;
  compareFrom?: string;
  compareTo?: string;
  basisId?: string;
  groupBy?: "day" | "week" | "month";
  breakdownBy?: "time" | "basis" | "warehouse" | "seller" | "status" | "carrier" | "counterparty";
  carrierIds?: string[];
  vehicleIds?: string[];
  counterpartyKeys?: string[];
  warehouseIds?: string[];
  productTypes?: Array<"kerosene" | "pvkj">;
  visibleProfitDirections?: Array<"opt" | "refueling" | "abroad" | "transportation">;
  basisIds?: string[];
  stockSeriesMode?: "total" | "warehouse_product";
  builder?: {
    dimension: string;
    compareBy?: "carrier";
    measure?: string;
    compareMeasures?: string[];
    aggregation: "sum" | "average" | "count";
    filters: Array<{
      field: string;
      operator: "eq" | "neq" | "contains" | "gt" | "gte" | "lt" | "lte";
      value?: string;
      values?: string[];
    }>;
  };
};

export async function getFleetFilterOptions() {
  const [carriers, vehicles] = await Promise.all([
    db.select({ id: logisticsCarriers.id, name: logisticsCarriers.name })
      .from(logisticsCarriers)
      .where(and(eq(logisticsCarriers.isActive, true), isNull(logisticsCarriers.deletedAt)))
      .orderBy(logisticsCarriers.name),
    db.select({
      id: logisticsVehicles.id,
      regNumber: logisticsVehicles.regNumber,
      carrierId: logisticsVehicles.carrierId,
      carrierName: logisticsCarriers.name,
    })
      .from(logisticsVehicles)
      .leftJoin(logisticsCarriers, eq(logisticsVehicles.carrierId, logisticsCarriers.id))
      .where(and(eq(logisticsVehicles.isActive, true), isNull(logisticsVehicles.deletedAt)))
      .orderBy(logisticsVehicles.regNumber),
  ]);
  return { carriers, vehicles };
}

export async function getCounterpartyMarginOptions() {
  const [optBuyers, optSuppliers, refuelingBuyers, refuelingSuppliers] = await Promise.all([
    db.selectDistinct({ id: customers.id, name: customers.name })
      .from(opt)
      .innerJoin(customers, eq(opt.buyerId, customers.id))
      .where(and(isNull(opt.deletedAt), eq(opt.isDraft, false), isNull(customers.deletedAt))),
    db.selectDistinct({ id: suppliers.id, name: suppliers.name })
      .from(opt)
      .innerJoin(suppliers, eq(opt.supplierId, suppliers.id))
      .where(and(isNull(opt.deletedAt), eq(opt.isDraft, false), isNull(suppliers.deletedAt))),
    db.selectDistinct({ id: customers.id, name: customers.name })
      .from(aircraftRefueling)
      .innerJoin(customers, eq(aircraftRefueling.buyerId, customers.id))
      .where(and(isNull(aircraftRefueling.deletedAt), eq(aircraftRefueling.isDraft, false), isNull(customers.deletedAt))),
    db.selectDistinct({ id: suppliers.id, name: suppliers.name })
      .from(aircraftRefueling)
      .innerJoin(suppliers, eq(aircraftRefueling.supplierId, suppliers.id))
      .where(and(isNull(aircraftRefueling.deletedAt), eq(aircraftRefueling.isDraft, false), isNull(suppliers.deletedAt))),
  ]);
  const byKey = new Map<string, { key: string; name: string; role: "Покупатель" | "Поставщик" }>();
  for (const item of optBuyers.concat(refuelingBuyers)) {
    byKey.set(`customer:${item.id}`, { key: `customer:${item.id}`, name: item.name, role: "Покупатель" });
  }
  for (const item of optSuppliers.concat(refuelingSuppliers)) {
    byKey.set(`supplier:${item.id}`, { key: `supplier:${item.id}`, name: item.name, role: "Поставщик" });
  }
  return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name, "ru"));
}

async function queryBuilderSource(metricKey: string, config: CustomWidgetConfig, userId?: string) {
  const source = CUSTOM_WIDGET_BUILDER_SOURCES.find((item) => item.key === metricKey);
  if (!source || !config.builder) return null;
  const builder = config.builder;
  const { startDate, endDate } = resolvePeriod(config);
  const endExclusive = new Date(Date.parse(`${endDate}T00:00:00.000Z`) + 86_400_000)
    .toISOString().slice(0, 10);
  const groupBy = config.groupBy ?? "day";
  let expressions: Record<string, SQLWrapper>;
  let sourceKind: "opt" | "refueling" | "warehouse" | "exchange_deals" | "abroad" | "movement" | "logistics" | "exchange_advances" | "prices" | "delivery";
  let conditions: Array<SQLWrapper | undefined>;
  const movementFromWarehouse = alias(warehouses, "dashboard_builder_movement_from");
  const movementToWarehouse = alias(warehouses, "dashboard_builder_movement_to");

  if (metricKey === "builder.opt") {
    expressions = {
      date: opt.dealDate,
      supplier: suppliers.name,
      buyer: customers.name,
      basis: bases.name,
      product: opt.productType,
      volume: opt.quantityTonnes,
      amount: opt.saleAmount,
      profit: opt.profit,
    };
    sourceKind = "opt";
    conditions = [
      gte(opt.dealDate, startDate),
      lt(opt.dealDate, endExclusive),
      isNull(opt.deletedAt),
      eq(opt.isDraft, false),
    ];
  } else if (metricKey === "builder.refueling") {
    expressions = {
      date: aircraftRefueling.refuelingDate,
      aircraft: aircraftRefueling.aircraftNumber,
      flight: aircraftRefueling.flightNumber,
      buyer: customers.name,
      basis: bases.name,
      product: aircraftRefueling.productType,
      volume: aircraftRefueling.quantityTonnes,
      amount: aircraftRefueling.saleAmount,
      profit: aircraftRefueling.profit,
    };
    sourceKind = "refueling";
    conditions = [
      gte(aircraftRefueling.refuelingDate, startDate),
      lt(aircraftRefueling.refuelingDate, endExclusive),
      isNull(aircraftRefueling.deletedAt),
      eq(aircraftRefueling.isDraft, false),
      or(isNull(aircraftRefueling.warehouseId), sql`${warehouses.equipmentType} <> 'lik'`),
    ];
  } else if (metricKey === "builder.warehouse") {
    expressions = {
      date: sql`COALESCE(${warehouseTransactions.transactionDate}, ${warehouseTransactions.createdAt})`,
      warehouse: sql<string>`COALESCE(${warehouses.webName}, ${warehouses.name})`,
      type: warehouseTransactions.transactionType,
      product: warehouseTransactions.productType,
      quantity: warehouseTransactions.quantityTonnes,
      amount: warehouseTransactions.sum,
    };
    sourceKind = "warehouse";
    const accessRows = userId
      ? await db.select({ warehouseId: userWarehouseAccess.warehouseId })
        .from(userWarehouseAccess)
        .where(eq(userWarehouseAccess.userId, userId))
      : [];
    const allowedLikIds = accessRows.map((row) => row.warehouseId);
    const warehouseScope = allowedLikIds.length
      ? or(sql`${warehouses.equipmentType} <> 'lik'`, inArray(warehouses.id, allowedLikIds))
      : sql`${warehouses.equipmentType} <> 'lik'`;
    const transactionDate = sql`COALESCE(${warehouseTransactions.transactionDate}, ${warehouseTransactions.createdAt})`;
    conditions = [
      sql`${transactionDate} >= ${startDate}::date`,
      sql`${transactionDate} < ${endExclusive}::date`,
      isNull(warehouseTransactions.deletedAt),
      isNull(warehouses.deletedAt),
      eq(warehouses.isActive, true),
      warehouseScope,
    ];
  } else if (metricKey === "builder.exchange_deals") {
    expressions = {
      date: exchangeDeals.dealDate,
      number: exchangeDeals.dealNumber,
      seller: suppliers.name,
      buyer: customers.name,
      received: sql<string>`CASE WHEN ${exchangeDeals.isReceivedAtWarehouse} THEN 'Да' ELSE 'Нет' END`,
      volume: sql`COALESCE(NULLIF(${exchangeDeals.actualWeightTon}, 0), ${exchangeDeals.weightTon}, 0)`,
      price: exchangeDeals.pricePerTon,
    };
    sourceKind = "exchange_deals";
    conditions = [
      gte(exchangeDeals.dealDate, startDate),
      lt(exchangeDeals.dealDate, endExclusive),
      isNull(exchangeDeals.deletedAt),
      eq(exchangeDeals.isDraft, false),
    ];
  } else if (metricKey === "builder.abroad") {
    expressions = {
      date: refuelingAbroad.refuelingDate,
      airport: refuelingAbroad.airport,
      country: refuelingAbroad.country,
      aircraft: refuelingAbroad.aircraftNumber,
      flight: refuelingAbroad.flightNumber,
      product: refuelingAbroad.productType,
      volume: refuelingAbroad.quantityTonnes,
      amount: refuelingAbroad.saleAmountRub,
    };
    sourceKind = "abroad";
    conditions = [
      gte(refuelingAbroad.refuelingDate, startDate),
      lt(refuelingAbroad.refuelingDate, endExclusive),
      isNull(refuelingAbroad.deletedAt),
      eq(refuelingAbroad.isDraft, false),
    ];
  } else if (metricKey === "builder.movement") {
    expressions = {
      date: movement.movementDate,
      type: movement.movementType,
      product: movement.productType,
      from: movementFromWarehouse.name,
      to: movementToWarehouse.name,
      supplier: suppliers.name,
      basis: movement.basis,
      volume: movement.quantityTonnes,
    };
    sourceKind = "movement";
    conditions = [
      gte(movement.movementDate, startDate),
      lt(movement.movementDate, endExclusive),
      isNull(movement.deletedAt),
      eq(movement.isDraft, false),
      eq(movement.fromExchange, false),
      sql`${movement.exchangeId} IS NULL`,
      sql`COALESCE(${movementFromWarehouse.equipmentType}, '') <> 'lik'`,
      sql`COALESCE(${movementToWarehouse.equipmentType}, '') <> 'lik'`,
    ];
  } else if (metricKey === "builder.logistics") {
    expressions = {
      date: logisticsPlanRoutes.dateStart,
      from: logisticsPlanRoutes.fromEntityName,
      to: logisticsPlanRoutes.toEntityName,
      status: sql<string>`CASE WHEN ${logisticsPlanRoutes.status} = 'auto' THEN 'Автоматический' ELSE 'Ручной' END`,
      volume: logisticsPlanRoutes.cargoVolumeTonnes,
    };
    sourceKind = "logistics";
    conditions = [
      gte(logisticsPlanRoutes.dateStart, startDate),
      lt(logisticsPlanRoutes.dateStart, endExclusive),
      eq(logisticsPlanRoutes.type, "route"),
      isNull(logisticsPlanRoutes.deletedAt),
    ];
  } else if (metricKey === "builder.exchange_advances") {
    expressions = {
      date: sql`COALESCE(${exchangeAdvanceTransactions.transactionDate}, ${exchangeAdvanceTransactions.createdAt})`,
      seller: suppliers.name,
      type: exchangeAdvanceTransactions.transactionType,
      description: exchangeAdvanceTransactions.description,
      amount: exchangeAdvanceTransactions.amount,
      balance: exchangeAdvanceTransactions.balanceAfter,
    };
    sourceKind = "exchange_advances";
    const transactionDate = sql`COALESCE(${exchangeAdvanceTransactions.transactionDate}, ${exchangeAdvanceTransactions.createdAt})`;
    conditions = [
      sql`${transactionDate} >= ${startDate}::date`,
      sql`${transactionDate} < ${endExclusive}::date`,
      isNull(exchangeAdvanceTransactions.deletedAt),
      isNull(exchangeAdvanceCards.deletedAt),
      eq(exchangeAdvanceCards.isActive, true),
      isNull(suppliers.deletedAt),
    ];
  } else if (metricKey === "builder.prices") {
    expressions = {
      product: prices.productType,
      supplier: suppliers.name,
      buyer: customers.name,
      basis: prices.basis,
      currency: prices.currency,
      priceUnit: prices.priceUnit,
      validFrom: prices.dateFrom,
      validTo: prices.dateTo,
      price: sql`CASE WHEN (${prices.priceValues})[1] ~ '^-?\\d+(\\.\\d+)?$' THEN CAST((${prices.priceValues})[1] AS NUMERIC) END`,
    };
    sourceKind = "prices";
    conditions = [
      lte(prices.dateFrom, endDate),
      gte(prices.dateTo, startDate),
      isNull(prices.deletedAt),
      eq(prices.isActive, true),
    ];
  } else if (metricKey === "builder.delivery") {
    expressions = {
      carrier: logisticsCarriers.name,
      from: deliveryCost.fromLocation,
      to: deliveryCost.toLocation,
      route: sql<string>`concat(
        COALESCE(NULLIF(BTRIM(${deliveryCost.fromLocation}), ''), 'Не указано'),
        ' → ',
        COALESCE(NULLIF(BTRIM(${deliveryCost.toLocation}), ''), 'Не указано')
      )`,
      costPerTonne: deliveryCost.costPerTonne,
      distance: deliveryCost.distance,
      transitDays: deliveryCost.transitDays,
    };
    sourceKind = "delivery";
    conditions = [
      isNull(deliveryCost.deletedAt),
      eq(deliveryCost.isActive, true),
      isNull(logisticsCarriers.deletedAt),
      eq(logisticsCarriers.isActive, true),
    ];
  } else {
    return null;
  }

  const dimensionField = source.fields.find((field) => field.key === builder.dimension);
  if (!dimensionField || dimensionField.kind === "measure") return null;
  const dimensionExpression = expressions[builder.dimension];
  if (!dimensionExpression) return null;
  const comparisonExpression = builder.compareBy === "carrier" && metricKey === "builder.delivery"
    && builder.dimension === "route"
    && builder.aggregation !== "sum"
    && (builder.aggregation === "count" || builder.measure === "costPerTonne")
    ? logisticsCarriers.name
    : undefined;
  if (builder.compareBy && !comparisonExpression) return null;
  const groupedDate = dimensionField.kind === "date"
    ? groupBy === "week"
      ? sql`date_trunc('week', ${dimensionExpression}::timestamp)`
      : groupBy === "month"
        ? sql`date_trunc('month', ${dimensionExpression}::timestamp)`
        : sql`date_trunc('day', ${dimensionExpression}::timestamp)`
    : sql`${dimensionExpression}`;
  const labelExpression = dimensionField.kind === "date"
    ? sql<string>`to_char(${groupedDate}, 'YYYY-MM-DD')`
    : sql<string>`COALESCE(${dimensionExpression}::text, 'Не указано')`;
  const comparisonLabelExpression = comparisonExpression
    ? sql<string>`COALESCE(${comparisonExpression}::text, 'Не указан')`
    : undefined;
  const measureField = builder.measure ? source.fields.find((field) => field.key === builder.measure) : undefined;
  if (builder.aggregation !== "count" && (!measureField || measureField.kind !== "measure")) return null;
  const comparisonMeasureFields = (builder.compareMeasures ?? [])
    .map((key) => source.fields.find((field) => field.key === key));
  if (comparisonMeasureFields.some((field) => field?.kind !== "measure")
    || (comparisonMeasureFields.length && (
      builder.aggregation === "count"
      || builder.compareBy
      || comparisonMeasureFields.some((field) =>
        field?.kind !== "measure"
        || field.key === builder.measure
        || (("unit" in field ? field.unit : undefined) ?? source.unit)
          !== (measureField && "unit" in measureField ? measureField.unit ?? source.unit : source.unit))
    ))) return null;
  if ("allowedAggregations" in source
    && !source.allowedAggregations.includes(builder.aggregation as never)) return null;
  if (metricKey === "builder.prices" && builder.aggregation === "average") {
    const hasExactFilter = (field: string) => builder.filters.some((filter) =>
      filter.field === field && filter.operator === "eq" && filter.value?.trim());
    if ((builder.dimension !== "currency" && !hasExactFilter("currency"))
      || (builder.dimension !== "priceUnit" && !hasExactFilter("priceUnit"))) return null;
  }
  if (metricKey === "builder.prices" && builder.aggregation === "average") {
    conditions.push(sql`${prices.currency} IS NOT NULL AND ${prices.currency} <> ''`);
  }
  const measureExpression = builder.measure ? expressions[builder.measure] : undefined;
  if (builder.measure && !measureExpression) return null;
  if (comparisonMeasureFields.some((field) => !field || !expressions[field.key])) return null;
  if (builder.filters.some(({ field }) => !source.fields.some((definition) => definition.key === field)
    || !expressions[field])) return null;
  if (builder.filters.some(({ field, operator, values }) => values
    && (metricKey !== "builder.prices" || !["supplier", "buyer"].includes(field) || operator !== "eq"))) return null;
  const makeAggregateExpression = (expression: SQLWrapper | undefined) => builder.aggregation === "count"
    ? sql`COUNT(*)`
    : builder.aggregation === "average"
      ? sql`COALESCE(AVG(CAST(${expression ?? sql`0`} AS NUMERIC)), 0)`
      : sql`COALESCE(SUM(CAST(${expression ?? sql`0`} AS NUMERIC)), 0)`;
  const aggregateExpression = makeAggregateExpression(measureExpression);
  const comparisonAggregates = comparisonMeasureFields.map((field) =>
    makeAggregateExpression(field ? expressions[field.key] : undefined));
  const filterConditions = builder.filters.map(({ field, operator, value, values }) => {
    const expression = expressions[field];
    if (values && sourceKind === "prices") {
      return and(
        eq(prices.counterpartyRole, field === "supplier" ? "supplier" : "buyer"),
        inArray(prices.counterpartyId, values),
      );
    }
    if (value === undefined) return undefined;
    switch (operator) {
      case "contains": return sql`${expression} ILIKE ${`%${value}%`}`;
      case "neq": return sql`${expression} <> ${value}`;
      case "gt": return sql`${expression} > ${value}`;
      case "gte": return sql`${expression} >= ${value}`;
      case "lt": return sql`${expression} < ${value}`;
      case "lte": return sql`${expression} <= ${value}`;
      default: return sql`${expression} = ${value}`;
    }
  });
  const selection = {
    label: labelExpression,
    value: sql<string>`${aggregateExpression}::text`,
    ...(comparisonLabelExpression ? { comparisonLabel: comparisonLabelExpression } : {}),
    ...Object.fromEntries(comparisonAggregates.map((expression, index) => [
      `compareMeasure${index}`,
      sql<string>`${expression}::text`,
    ])),
  };
  let rows: Array<
    { label: string | null; value: string | null; comparisonLabel?: string | null }
    & Record<string, string | null | undefined>
  >;
  if (sourceKind === "opt") {
    rows = await db.select(selection).from(opt)
      .leftJoin(suppliers, eq(opt.supplierId, suppliers.id))
      .leftJoin(customers, eq(opt.buyerId, customers.id))
      .leftJoin(bases, eq(opt.basisId, bases.id))
      .where(and(...conditions, ...filterConditions))
      .groupBy(groupedDate)
      .orderBy(groupedDate)
      .limit(100);
  } else if (sourceKind === "refueling") {
    rows = await db.select(selection).from(aircraftRefueling)
      .leftJoin(warehouses, eq(aircraftRefueling.warehouseId, warehouses.id))
      .leftJoin(customers, eq(aircraftRefueling.buyerId, customers.id))
      .leftJoin(bases, eq(aircraftRefueling.basisId, bases.id))
      .where(and(...conditions, ...filterConditions))
      .groupBy(groupedDate)
      .orderBy(groupedDate)
      .limit(100);
  } else if (sourceKind === "warehouse") {
    rows = await db.select(selection).from(warehouseTransactions)
      .innerJoin(warehouses, eq(warehouseTransactions.warehouseId, warehouses.id))
      .where(and(...conditions, ...filterConditions))
      .groupBy(groupedDate)
      .orderBy(groupedDate)
      .limit(100);
  } else if (sourceKind === "exchange_deals") {
    rows = await db.select(selection).from(exchangeDeals)
      .leftJoin(suppliers, eq(exchangeDeals.sellerId, suppliers.id))
      .leftJoin(customers, eq(exchangeDeals.buyerId, customers.id))
      .where(and(...conditions, ...filterConditions))
      .groupBy(groupedDate)
      .orderBy(groupedDate)
      .limit(100);
  } else if (sourceKind === "abroad") {
    rows = await db.select(selection).from(refuelingAbroad)
      .where(and(...conditions, ...filterConditions))
      .groupBy(groupedDate)
      .orderBy(groupedDate)
      .limit(100);
  } else if (sourceKind === "movement") {
    rows = await db.select(selection).from(movement)
      .leftJoin(movementFromWarehouse, eq(movement.fromWarehouseId, movementFromWarehouse.id))
      .innerJoin(movementToWarehouse, eq(movement.toWarehouseId, movementToWarehouse.id))
      .leftJoin(suppliers, eq(movement.supplierId, suppliers.id))
      .where(and(...conditions, ...filterConditions))
      .groupBy(groupedDate)
      .orderBy(groupedDate)
      .limit(100);
  } else if (sourceKind === "logistics") {
    rows = await db.select(selection).from(logisticsPlanRoutes)
      .where(and(...conditions, ...filterConditions))
      .groupBy(groupedDate)
      .orderBy(groupedDate)
      .limit(100);
  } else if (sourceKind === "exchange_advances") {
    rows = await db.select(selection).from(exchangeAdvanceTransactions)
      .innerJoin(exchangeAdvanceCards, eq(exchangeAdvanceTransactions.cardId, exchangeAdvanceCards.id))
      .innerJoin(suppliers, eq(exchangeAdvanceCards.sellerId, suppliers.id))
      .where(and(...conditions, ...filterConditions))
      .groupBy(groupedDate)
      .orderBy(groupedDate)
      .limit(100);
  } else if (sourceKind === "prices") {
    rows = await db.select(selection).from(prices)
      .leftJoin(suppliers, and(
        eq(prices.counterpartyRole, "supplier"),
        eq(prices.counterpartyId, suppliers.id),
      ))
      .leftJoin(customers, and(
        eq(prices.counterpartyRole, "buyer"),
        eq(prices.counterpartyId, customers.id),
      ))
      .where(and(...conditions, ...filterConditions))
      .groupBy(groupedDate)
      .orderBy(groupedDate)
      .limit(100);
  } else {
    rows = await db.select(selection).from(deliveryCost)
      .innerJoin(logisticsCarriers, eq(deliveryCost.carrierId, logisticsCarriers.id))
      .where(and(...conditions, ...filterConditions))
      .groupBy(groupedDate, ...(comparisonExpression ? [comparisonExpression] : []))
      .orderBy(groupedDate, ...(comparisonExpression ? [comparisonExpression] : []))
      .limit(100);
  }
  const measure = source.fields.find((field) => field.key === builder.measure) as { unit?: string } | undefined;
  const unit = builder.aggregation === "count" ? "шт." : measure?.unit ?? source.unit;
  const series = rows.flatMap((row) => {
    const primaryPoint = {
      label: row.label,
      value: Number(row.value ?? 0),
      ...(comparisonLabelExpression ? { comparisonLabel: row.comparisonLabel } : {}),
    };
    if (!comparisonMeasureFields.length) return [primaryPoint];
    return [
      { ...primaryPoint, comparisonLabel: measureField?.label ?? source.label, isPrimary: true },
      ...comparisonMeasureFields.map((field, index) => ({
        label: row.label,
        value: Number(row[`compareMeasure${index}`] ?? 0),
        comparisonLabel: field?.label ?? "Показатель",
        isPrimary: false,
      })),
    ];
  });
  return {
    metric: {
      ...source,
      label: `${source.label}: ${dimensionField.label}${comparisonLabelExpression ? " · сравнение по перевозчикам" : ""}${comparisonMeasureFields.length ? " · сравнение показателей" : ""}`,
      unit,
    },
    startDate,
    endDate,
    series,
  };
}

function recordPeriodConditions(column: SQLWrapper, config: CustomWidgetConfig) {
  return [
    config.from ? sql`${column} >= ${config.from}::date` : undefined,
    config.to ? sql`${column} < (${config.to}::date + interval '1 day')` : undefined,
  ];
}

async function queryRecentRecords(
  metricKey: string,
  config: CustomWidgetConfig,
  userId?: string,
) {
  const source = getCustomWidgetRecordSource(metricKey);
  if (!source) return null;
  const rowLimit = config.rowLimit ?? 10;
  const visibleFields = (config.visibleFields?.length
    ? config.visibleFields
    : source.fields.map((field) => field.key))
    .filter((field) => source.fields.some((definition) => definition.key === field));
  const columns = source.fields.filter((field) => visibleFields.includes(field.key));
  const date = new Date().toISOString().slice(0, 10);
  const pick = (values: Record<string, unknown>) => Object.fromEntries(
    visibleFields.map((field) => [field, values[field] ?? "—"]),
  );
  let records: Array<Record<string, unknown>> = [];

  if (metricKey === "records.opt") {
    const rows = await db.select({
      date: opt.dealDate,
      supplier: suppliers.name,
      buyer: customers.name,
      basis: bases.name,
      product: opt.productType,
      volume: opt.quantityTonnes,
      amount: opt.saleAmount,
    })
      .from(opt)
      .leftJoin(suppliers, eq(opt.supplierId, suppliers.id))
      .leftJoin(customers, eq(opt.buyerId, customers.id))
      .leftJoin(bases, eq(opt.basisId, bases.id))
      .where(and(
        isNull(opt.deletedAt),
        eq(opt.isDraft, false),
        ...recordPeriodConditions(opt.dealDate, config),
      ))
      .orderBy(desc(opt.dealDate), desc(opt.createdAt))
      .limit(rowLimit);
    records = rows.map((row) => pick(row));
  } else if (metricKey === "records.refueling") {
    const rows = await db.select({
      date: aircraftRefueling.refuelingDate,
      aircraft: aircraftRefueling.aircraftNumber,
      flight: aircraftRefueling.flightNumber,
      buyer: customers.name,
      basis: bases.name,
      product: aircraftRefueling.productType,
      volume: aircraftRefueling.quantityTonnes,
      amount: aircraftRefueling.saleAmount,
    })
      .from(aircraftRefueling)
      .leftJoin(warehouses, eq(aircraftRefueling.warehouseId, warehouses.id))
      .leftJoin(customers, eq(aircraftRefueling.buyerId, customers.id))
      .leftJoin(bases, eq(aircraftRefueling.basisId, bases.id))
      .where(and(
        isNull(aircraftRefueling.deletedAt),
        eq(aircraftRefueling.isDraft, false),
        or(isNull(aircraftRefueling.warehouseId), sql`${warehouses.equipmentType} <> 'lik'`),
        ...recordPeriodConditions(aircraftRefueling.refuelingDate, config),
      ))
      .orderBy(desc(aircraftRefueling.refuelingDate), desc(aircraftRefueling.createdAt))
      .limit(rowLimit);
    records = rows.map((row) => pick(row));
  } else if (metricKey === "records.warehouse" || metricKey === "records.planning") {
    const accessRows = userId
      ? await db.select({ warehouseId: userWarehouseAccess.warehouseId })
        .from(userWarehouseAccess)
        .where(eq(userWarehouseAccess.userId, userId))
      : [];
    const allowedLikIds = accessRows.map((row) => row.warehouseId);
    const warehouseScope = !userId
      ? sql`${warehouses.equipmentType} <> 'lik'`
      : allowedLikIds.length
        ? or(sql`${warehouses.equipmentType} <> 'lik'`, inArray(warehouses.id, allowedLikIds))
        : sql`${warehouses.equipmentType} <> 'lik'`;
    if (metricKey === "records.warehouse") {
      const rows = await db.select({
        date: sql<string>`COALESCE(${warehouseTransactions.transactionDate}, ${warehouseTransactions.createdAt})`,
        warehouse: sql<string>`COALESCE(${warehouses.webName}, ${warehouses.name})`,
        type: warehouseTransactions.transactionType,
        product: warehouseTransactions.productType,
        quantity: warehouseTransactions.quantityTonnes,
        amount: warehouseTransactions.sum,
        balance: warehouseTransactions.balanceAfterTonnes,
      })
        .from(warehouseTransactions)
        .innerJoin(warehouses, eq(warehouseTransactions.warehouseId, warehouses.id))
        .where(and(
          isNull(warehouseTransactions.deletedAt),
          isNull(warehouses.deletedAt),
          eq(warehouses.isActive, true),
          warehouseScope,
          ...recordPeriodConditions(
            sql`COALESCE(${warehouseTransactions.transactionDate}, ${warehouseTransactions.createdAt})`,
            config,
          ),
        ))
        .orderBy(desc(sql`COALESCE(${warehouseTransactions.transactionDate}, ${warehouseTransactions.createdAt})`))
        .limit(rowLimit);
      records = rows.map((row) => pick(row));
    } else {
      const rows = await db.select({
        date: planEntries.date,
        warehouse: sql<string>`COALESCE(${warehouses.webName}, ${warehouses.name})`,
        type: planEntries.type,
        volume: planEntries.volumeTonnes,
        basis: bases.name,
        notes: planEntries.notes,
      })
        .from(planEntries)
        .innerJoin(warehouses, eq(planEntries.warehouseId, warehouses.id))
        .leftJoin(bases, eq(planEntries.basisId, bases.id))
        .where(and(
          isNull(planEntries.deletedAt),
          isNull(warehouses.deletedAt),
          eq(warehouses.isActive, true),
          warehouseScope,
          ...recordPeriodConditions(planEntries.date, config),
        ))
        .orderBy(desc(planEntries.date), desc(planEntries.createdAt))
        .limit(rowLimit);
      records = rows.map((row) => pick(row));
    }
  } else if (metricKey === "records.exchange") {
    const rows = await db.select({
      date: sql<string>`COALESCE(${exchangeAdvanceTransactions.transactionDate}, ${exchangeAdvanceTransactions.createdAt})`,
      seller: suppliers.name,
      type: exchangeAdvanceTransactions.transactionType,
      amount: exchangeAdvanceTransactions.amount,
      balance: exchangeAdvanceTransactions.balanceAfter,
      description: exchangeAdvanceTransactions.description,
    })
      .from(exchangeAdvanceTransactions)
      .innerJoin(exchangeAdvanceCards, eq(exchangeAdvanceTransactions.cardId, exchangeAdvanceCards.id))
      .innerJoin(suppliers, eq(exchangeAdvanceCards.sellerId, suppliers.id))
      .where(and(
        isNull(exchangeAdvanceTransactions.deletedAt),
        isNull(exchangeAdvanceCards.deletedAt),
        eq(exchangeAdvanceCards.isActive, true),
        isNull(suppliers.deletedAt),
        ...recordPeriodConditions(
          sql`COALESCE(${exchangeAdvanceTransactions.transactionDate}, ${exchangeAdvanceTransactions.createdAt})`,
          config,
        ),
      ))
      .orderBy(desc(sql`COALESCE(${exchangeAdvanceTransactions.transactionDate}, ${exchangeAdvanceTransactions.createdAt})`))
      .limit(rowLimit);
    records = rows.map((row) => pick(row));
  } else if (metricKey === "records.abroad") {
    const rows = await db.select({
      date: refuelingAbroad.refuelingDate,
      airport: refuelingAbroad.airport,
      country: refuelingAbroad.country,
      aircraft: refuelingAbroad.aircraftNumber,
      flight: refuelingAbroad.flightNumber,
      product: refuelingAbroad.productType,
      volume: refuelingAbroad.quantityTonnes,
      amount: refuelingAbroad.saleAmountRub,
    })
      .from(refuelingAbroad)
      .where(and(
        isNull(refuelingAbroad.deletedAt),
        eq(refuelingAbroad.isDraft, false),
        ...recordPeriodConditions(refuelingAbroad.refuelingDate, config),
      ))
      .orderBy(desc(refuelingAbroad.refuelingDate), desc(refuelingAbroad.createdAt))
      .limit(rowLimit);
    records = rows.map((row) => pick(row));
  } else if (metricKey === "records.logistics") {
    const rows = await db.select({
      date: logisticsPlanRoutes.dateStart,
      from: logisticsPlanRoutes.fromEntityName,
      to: logisticsPlanRoutes.toEntityName,
      volume: logisticsPlanRoutes.cargoVolumeTonnes,
      status: logisticsPlanRoutes.status,
      notes: logisticsPlanRoutes.notes,
    })
      .from(logisticsPlanRoutes)
      .where(and(
        eq(logisticsPlanRoutes.type, "route"),
        isNull(logisticsPlanRoutes.deletedAt),
        ...recordPeriodConditions(logisticsPlanRoutes.dateStart, config),
      ))
      .orderBy(desc(logisticsPlanRoutes.dateStart), desc(logisticsPlanRoutes.createdAt))
      .limit(rowLimit);
    records = rows.map((row) => pick(row));
  } else if (metricKey === "records.movement" || metricKey === "records.lik_movement") {
    const fromWarehouse = alias(warehouses, "dashboard_movement_from");
    const toWarehouse = alias(warehouses, "dashboard_movement_to");
    const accessRows = userId
      ? await db.select({ warehouseId: userWarehouseAccess.warehouseId })
        .from(userWarehouseAccess)
        .where(eq(userWarehouseAccess.userId, userId))
      : [];
    const allowedLikIds = accessRows.map((row) => row.warehouseId);
    const isLikMovement = metricKey === "records.lik_movement";
    if (isLikMovement && !allowedLikIds.length) {
      return { metric: source, startDate: config.from ?? date, endDate: config.to ?? date, series: [], columns, records: [] };
    }
    const rows = await db.select({
      date: movement.movementDate,
      type: movement.movementType,
      product: movement.productType,
      from: fromWarehouse.name,
      to: toWarehouse.name,
      supplier: suppliers.name,
      volume: movement.quantityTonnes,
      basis: movement.basis,
    })
      .from(movement)
      .leftJoin(fromWarehouse, eq(movement.fromWarehouseId, fromWarehouse.id))
      .innerJoin(toWarehouse, eq(movement.toWarehouseId, toWarehouse.id))
      .leftJoin(suppliers, eq(movement.supplierId, suppliers.id))
      .where(and(
        isNull(movement.deletedAt),
        eq(movement.isDraft, false),
        ...(isLikMovement
          ? [or(
            and(eq(fromWarehouse.equipmentType, "lik"), inArray(movement.fromWarehouseId, allowedLikIds)),
            and(eq(toWarehouse.equipmentType, "lik"), inArray(movement.toWarehouseId, allowedLikIds)),
          )]
          : [
            eq(movement.fromExchange, false),
            sql`${movement.exchangeId} IS NULL`,
            sql`COALESCE(${fromWarehouse.equipmentType}, '') <> 'lik'`,
            sql`COALESCE(${toWarehouse.equipmentType}, '') <> 'lik'`,
          ]),
        ...recordPeriodConditions(movement.movementDate, config),
      ))
      .orderBy(desc(movement.movementDate), desc(movement.createdAt))
      .limit(rowLimit);
    records = rows.map((row) => pick(row));
  } else if (metricKey === "records.exchange_deals") {
    const rows = await db.select({
      date: exchangeDeals.dealDate,
      number: exchangeDeals.dealNumber,
      seller: suppliers.name,
      buyer: customers.name,
      volume: sql<string>`COALESCE(NULLIF(${exchangeDeals.actualWeightTon}, 0), ${exchangeDeals.weightTon}, 0)`,
      price: exchangeDeals.pricePerTon,
      received: exchangeDeals.isReceivedAtWarehouse,
      status: sql<string>`CASE WHEN ${exchangeDeals.isReceivedAtWarehouse} THEN 'Получено' ELSE 'Ожидает получения' END`,
    })
      .from(exchangeDeals)
      .leftJoin(suppliers, eq(exchangeDeals.sellerId, suppliers.id))
      .leftJoin(customers, eq(exchangeDeals.buyerId, customers.id))
      .where(and(
        isNull(exchangeDeals.deletedAt),
        eq(exchangeDeals.isDraft, false),
        ...recordPeriodConditions(exchangeDeals.dealDate, config),
      ))
      .orderBy(desc(exchangeDeals.dealDate), desc(exchangeDeals.createdAt))
      .limit(rowLimit);
    records = rows.map((row) => pick(row));
  } else if (metricKey === "records.exchange_railway") {
    const fromStation = alias(railwayStations, "dashboard_exchange_from_station");
    const toStation = alias(railwayStations, "dashboard_exchange_to_station");
    const rows = await db.select({
      from: fromStation.name,
      to: toStation.name,
      zone: railwayTariffs.zoneName,
      price: railwayTariffs.pricePerTon,
    })
      .from(railwayTariffs)
      .leftJoin(fromStation, eq(railwayTariffs.fromStationId, fromStation.id))
      .leftJoin(toStation, eq(railwayTariffs.toStationId, toStation.id))
      .where(and(
        eq(railwayTariffs.isActive, true),
        isNull(railwayTariffs.deletedAt),
      ))
      .orderBy(railwayTariffs.zoneName, fromStation.name, toStation.name)
      .limit(rowLimit);
    records = rows.map((row) => pick(row));
  } else if (metricKey === "records.abroad_advances") {
    const rows = await db.select({
      date: storageCardTransactions.transactionDate,
      card: storageCards.name,
      currency: sql<string>`COALESCE(NULLIF(${storageCardTransactions.currency}, ''), ${storageCards.currency}, 'Не указана')`,
      type: storageCardTransactions.transactionType,
      amount: storageCardTransactions.quantity,
      balance: storageCardTransactions.balanceAfter,
    })
      .from(storageCardTransactions)
      .innerJoin(storageCards, eq(storageCardTransactions.storageCardId, storageCards.id))
      .where(and(
        isNull(storageCardTransactions.deletedAt),
        isNull(storageCards.deletedAt),
        eq(storageCards.isActive, true),
        ...recordPeriodConditions(storageCardTransactions.transactionDate, config),
      ))
      .orderBy(desc(storageCardTransactions.transactionDate), desc(storageCardTransactions.createdAt))
      .limit(rowLimit);
    records = rows.map((row) => pick(row));
  } else if (metricKey === "records.budget") {
    const rows = await db.select({
      month: budgetIncomeExpense.budgetMonth,
      salesVolume: budgetIncomeExpense.salesVolumeTonnes,
      salesRevenue: budgetIncomeExpense.salesRevenue,
      totalExpenses: budgetIncomeExpense.totalExpenses,
      netProfit: budgetIncomeExpense.netProfit,
    })
      .from(budgetIncomeExpense)
      .where(and(isNull(budgetIncomeExpense.deletedAt), ...recordPeriodConditions(budgetIncomeExpense.budgetMonth, config)))
      .orderBy(desc(budgetIncomeExpense.budgetMonth))
      .limit(rowLimit);
    records = rows.map((row) => pick(row));
  } else if (metricKey === "records.prices") {
    const rows = await db.select({
      product: prices.productType,
      basis: prices.basis,
      currency: prices.currency,
      price: sql<string>`(${prices.priceValues})[1]`,
      validFrom: prices.dateFrom,
      validTo: prices.dateTo,
    })
      .from(prices)
      .where(and(
        isNull(prices.deletedAt),
        eq(prices.isActive, true),
        config.from ? lte(prices.dateFrom, config.to ?? config.from) : undefined,
        config.to ? gte(prices.dateTo, config.from ?? config.to) : undefined,
      ))
      .orderBy(desc(prices.dateFrom), desc(prices.createdAt))
      .limit(rowLimit);
    records = rows.map((row) => pick(row));
  } else if (metricKey === "records.delivery") {
    const rows = await db.select({
      carrier: logisticsCarriers.name,
      from: deliveryCost.fromLocation,
      to: deliveryCost.toLocation,
      costPerTonne: deliveryCost.costPerTonne,
      distance: deliveryCost.distance,
      transitDays: deliveryCost.transitDays,
    })
      .from(deliveryCost)
      .innerJoin(logisticsCarriers, eq(deliveryCost.carrierId, logisticsCarriers.id))
      .where(and(isNull(deliveryCost.deletedAt), eq(deliveryCost.isActive, true), isNull(logisticsCarriers.deletedAt)))
      .orderBy(logisticsCarriers.name, deliveryCost.fromLocation, deliveryCost.toLocation)
      .limit(rowLimit);
    records = rows.map((row) => pick(row));
  } else if (metricKey === "records.lik_refueling") {
    const accessRows = userId
      ? await db.select({ warehouseId: userWarehouseAccess.warehouseId })
        .from(userWarehouseAccess)
        .where(eq(userWarehouseAccess.userId, userId))
      : [];
    const allowedLikIds = accessRows.map((row) => row.warehouseId);
    if (!allowedLikIds.length) {
      return { metric: source, startDate: config.from ?? date, endDate: config.to ?? date, series: [], columns, records: [] };
    }
    const rows = await db.select({
      date: aircraftRefueling.refuelingDate,
      aircraft: aircraftRefueling.aircraftNumber,
      flight: aircraftRefueling.flightNumber,
      warehouse: sql<string>`COALESCE(${warehouses.webName}, ${warehouses.name})`,
      product: aircraftRefueling.productType,
      volume: aircraftRefueling.quantityTonnes,
    })
      .from(aircraftRefueling)
      .innerJoin(warehouses, eq(aircraftRefueling.warehouseId, warehouses.id))
      .where(and(
        isNull(aircraftRefueling.deletedAt),
        eq(aircraftRefueling.isDraft, false),
        eq(warehouses.equipmentType, "lik"),
        isNull(warehouses.deletedAt),
        inArray(warehouses.id, allowedLikIds),
        ...recordPeriodConditions(aircraftRefueling.refuelingDate, config),
      ))
      .orderBy(desc(aircraftRefueling.refuelingDate), desc(aircraftRefueling.createdAt))
      .limit(rowLimit);
    records = rows.map((row) => pick(row));
  } else if (metricKey === "records.equipment") {
    const accessRows = userId
      ? await db.select({ warehouseId: userWarehouseAccess.warehouseId })
        .from(userWarehouseAccess)
        .where(eq(userWarehouseAccess.userId, userId))
      : [];
    const allowedLikIds = accessRows.map((row) => row.warehouseId);
    const warehouseRows = await db.select({ equipmentId: warehousesEquipment.equipmentId })
      .from(warehousesEquipment)
      .innerJoin(warehouses, eq(warehousesEquipment.warehouseId, warehouses.id))
      .where(and(
        isNull(warehousesEquipment.deletedAt),
        isNull(warehouses.deletedAt),
        eq(warehouses.isActive, true),
        or(sql`${warehouses.equipmentType} <> 'lik'`, ...(allowedLikIds.length ? [inArray(warehouses.id, allowedLikIds)] : [])),
      ));
    const accessibleEquipmentIds = [...new Set(warehouseRows.map((row) => row.equipmentId))];
    if (!accessibleEquipmentIds.length) {
      return { metric: source, startDate: config.from ?? date, endDate: config.to ?? date, series: [], columns, records: [] };
    }
    const rows = await db.select({
      date: equipmentTransactions.transactionDate,
      equipment: equipments.name,
      type: equipmentTransactions.transactionType,
      product: equipmentTransactions.productType,
      volume: equipmentTransactions.quantityTonnes,
      amount: equipmentTransactions.sum,
    })
      .from(equipmentTransactions)
      .innerJoin(equipments, eq(equipmentTransactions.equipmentId, equipments.id))
      .where(and(
        isNull(equipmentTransactions.deletedAt),
        isNull(equipments.deletedAt),
        eq(equipments.isActive, "true"),
        inArray(equipments.id, accessibleEquipmentIds),
        ...recordPeriodConditions(equipmentTransactions.transactionDate, config),
      ))
      .orderBy(desc(equipmentTransactions.transactionDate), desc(equipmentTransactions.createdAt))
      .limit(rowLimit);
    records = rows.map((row) => pick(row));
  } else if (metricKey === "records.counterparties") {
    const [customerRows, supplierRows] = await Promise.all([
      db.select({ name: customers.name, active: customers.isActive })
        .from(customers)
        .where(and(isNull(customers.deletedAt), eq(customers.isActive, true)))
        .orderBy(customers.name)
        .limit(rowLimit),
      db.select({ name: suppliers.name, active: suppliers.isActive })
        .from(suppliers)
        .where(and(isNull(suppliers.deletedAt), eq(suppliers.isActive, true)))
        .orderBy(suppliers.name)
        .limit(rowLimit),
    ]);
    records = [
      ...customerRows.map((row) => pick({ ...row, type: "Покупатель" })),
      ...supplierRows.map((row) => pick({ ...row, type: "Поставщик" })),
    ].slice(0, rowLimit);
  }
  return {
    metric: source,
    startDate: config.from ?? date,
    endDate: config.to ?? date,
    series: [],
    columns,
    records,
  };
}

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
  const builderResult = await queryBuilderSource(metricKey, config, userId);
  if (builderResult) return builderResult;
  const recentRecords = await queryRecentRecords(metricKey, config, userId);
  if (recentRecords) return recentRecords;

  const snapshotDate = new Date().toISOString().slice(0, 10);
  const { startDate, endDate } = metric.periodType === "snapshot"
    ? { startDate: snapshotDate, endDate: snapshotDate }
    : resolvePeriod(config);
  const endExclusive = new Date(Date.parse(`${endDate}T00:00:00.000Z`) + 86_400_000)
    .toISOString()
    .slice(0, 10);
  const groupBy = config.groupBy ?? (config.range === "quarter" ? "week" : "day");

  if (metric.key === "dashboard.directional_profitability") {
    const directions = config.visibleProfitDirections?.length
      ? config.visibleProfitDirections
      : ["opt", "refueling", "abroad", "transportation"] as const;
    const rows = await Promise.all(directions.map(async (direction) => {
      if (direction === "opt") {
        const [totals] = await db.select({
          profit: sql<string>`COALESCE(SUM(CAST(${opt.profit} AS NUMERIC)), 0)::text`,
          sales: sql<string>`COALESCE(SUM(CAST(${opt.saleAmount} AS NUMERIC)), 0)::text`,
        }).from(opt).where(and(
          gte(opt.dealDate, startDate),
          lt(opt.dealDate, endExclusive),
          isNull(opt.deletedAt),
        ));
        return { direction, label: "ОПТ", profit: Number(totals?.profit ?? 0), sales: Number(totals?.sales ?? 0) };
      }
      if (direction === "refueling") {
        const [totals] = await db.select({
          profit: sql<string>`COALESCE(SUM(CAST(${aircraftRefueling.profit} AS NUMERIC)), 0)::text`,
          sales: sql<string>`COALESCE(SUM(CAST(${aircraftRefueling.saleAmount} AS NUMERIC)), 0)::text`,
        }).from(aircraftRefueling)
          .leftJoin(warehouses, eq(aircraftRefueling.warehouseId, warehouses.id))
          .where(and(
            gte(aircraftRefueling.refuelingDate, startDate),
            lt(aircraftRefueling.refuelingDate, endExclusive),
            isNull(aircraftRefueling.deletedAt),
            or(isNull(aircraftRefueling.warehouseId), sql`${warehouses.equipmentType} <> 'lik'`),
          ));
        return { direction, label: "Заправка ВС", profit: Number(totals?.profit ?? 0), sales: Number(totals?.sales ?? 0) };
      }
      if (direction === "abroad") {
        const [totals] = await db.select({
          profit: sql<string>`COALESCE(SUM(CAST(${refuelingAbroad.profitRub} AS NUMERIC)), 0)::text`,
          sales: sql<string>`COALESCE(SUM(CAST(${refuelingAbroad.saleAmountRub} AS NUMERIC)), 0)::text`,
        }).from(refuelingAbroad).where(and(
          gte(refuelingAbroad.refuelingDate, startDate),
          lt(refuelingAbroad.refuelingDate, endExclusive),
          isNull(refuelingAbroad.deletedAt),
          eq(refuelingAbroad.isDraft, false),
        ));
        return { direction, label: "Зарубеж", profit: Number(totals?.profit ?? 0), sales: Number(totals?.sales ?? 0) };
      }
      const [totals] = await db.select({
        profit: sql<string>`COALESCE(SUM(CAST(${transportation.profit} AS NUMERIC)), 0)::text`,
        sales: sql<string>`COALESCE(SUM(CAST(${transportation.saleAmount} AS NUMERIC)), 0)::text`,
      }).from(transportation).where(and(
        gte(transportation.dealDate, startDate),
        lt(transportation.dealDate, endExclusive),
        eq(transportation.isDraft, false),
        isNull(transportation.deletedAt),
      ));
      return { direction, label: "Перевозка", profit: Number(totals?.profit ?? 0), sales: Number(totals?.sales ?? 0) };
    }));
    return {
      metric,
      startDate,
      endDate,
      series: rows.map((row) => ({
        label: row.label,
        value: row.sales ? row.profit / row.sales * 100 : 0,
        numerator: row.profit,
        denominator: row.sales,
      })),
    };
  }

  if (metric.module === "opt") {
    const bucket = getBucketExpression(opt.dealDate, groupBy);
    const label = config.breakdownBy === "basis"
      ? sql<string>`COALESCE(${bases.name}, 'Без базы')`
      : config.breakdownBy === "counterparty"
        ? sql<string>`COALESCE(${customers.name}, ${suppliers.name}, 'Не указан')`
        : sql<string>`to_char(${bucket}, 'YYYY-MM-DD')`;
    const group = config.breakdownBy === "basis"
      ? bases.name
      : config.breakdownBy === "counterparty"
        ? sql`COALESCE(${customers.name}, ${suppliers.name}, 'Не указан')`
        : bucket;
    const valueExpression = metric.key === "opt.operation_count"
      ? sql`COUNT(*)`
      : metric.key === "opt.revenue"
        ? sql`COALESCE(SUM(CAST(${opt.saleAmount} AS NUMERIC)), 0)`
        : metric.key === "opt.profit"
          ? sql`COALESCE(SUM(CAST(${opt.profit} AS NUMERIC)), 0)`
          : metric.key === "opt.margin_percent"
            ? sql`COALESCE(SUM(CAST(${opt.profit} AS NUMERIC)) / NULLIF(SUM(CAST(${opt.saleAmount} AS NUMERIC)), 0) * 100, 0)`
            : sql`COALESCE(SUM(${optMassTonnesSql()}), 0)`;
    const rows = await db.select({
      label,
      value: sql<string>`${valueExpression}::text`,
      numerator: sql<string>`COALESCE(SUM(CAST(${opt.profit} AS NUMERIC)), 0)::text`,
      denominator: sql<string>`COALESCE(SUM(CAST(${opt.saleAmount} AS NUMERIC)), 0)::text`,
    })
      .from(opt)
      .leftJoin(bases, eq(opt.basisId, bases.id))
      .leftJoin(customers, eq(opt.buyerId, customers.id))
      .leftJoin(suppliers, eq(opt.supplierId, suppliers.id))
      .where(and(
        gte(opt.dealDate, startDate),
        lt(opt.dealDate, endExclusive),
        isNull(opt.deletedAt),
        ...(config.basisId ? [eq(opt.basisId, config.basisId)] : []),
      ))
      .groupBy(group)
      .orderBy(group);
    return {
      metric,
      startDate,
      endDate,
      series: rows.map((row) => ({
        label: row.label,
        value: Number(row.value ?? 0),
        ...(metric.key === "opt.margin_percent"
          ? { numerator: Number(row.numerator ?? 0), denominator: Number(row.denominator ?? 0) }
          : {}),
      })),
    };
  }

  if (metric.module === "refueling") {
    const bucket = getBucketExpression(aircraftRefueling.refuelingDate, groupBy);
    const label = config.breakdownBy === "basis"
      ? sql<string>`COALESCE(${bases.name}, 'Без базы')`
      : config.breakdownBy === "counterparty"
        ? sql<string>`COALESCE(${customers.name}, ${suppliers.name}, 'Не указан')`
        : sql<string>`to_char(${bucket}, 'YYYY-MM-DD')`;
    const group = config.breakdownBy === "basis"
      ? bases.name
      : config.breakdownBy === "counterparty"
        ? sql`COALESCE(${customers.name}, ${suppliers.name}, 'Не указан')`
        : bucket;
    const valueExpression = metric.key === "refueling.operation_count"
      ? sql`COUNT(*)`
      : metric.key === "refueling.revenue"
        ? sql`COALESCE(SUM(CAST(${aircraftRefueling.saleAmount} AS NUMERIC)), 0)`
        : metric.key === "refueling.profit"
          ? sql`COALESCE(SUM(CAST(${aircraftRefueling.profit} AS NUMERIC)), 0)`
          : metric.key === "refueling.margin_percent"
            ? sql`COALESCE(SUM(CAST(${aircraftRefueling.profit} AS NUMERIC)) / NULLIF(SUM(CAST(${aircraftRefueling.saleAmount} AS NUMERIC)), 0) * 100, 0)`
            : sql`COALESCE(SUM(CAST(${aircraftRefueling.quantityTonnes} AS NUMERIC)), 0)`;
    const rows = await db.select({
      label,
      value: sql<string>`${valueExpression}::text`,
      numerator: sql<string>`COALESCE(SUM(CAST(${aircraftRefueling.profit} AS NUMERIC)), 0)::text`,
      denominator: sql<string>`COALESCE(SUM(CAST(${aircraftRefueling.saleAmount} AS NUMERIC)), 0)::text`,
    })
      .from(aircraftRefueling)
      .leftJoin(warehouses, eq(aircraftRefueling.warehouseId, warehouses.id))
      .leftJoin(bases, eq(aircraftRefueling.basisId, bases.id))
      .leftJoin(customers, eq(aircraftRefueling.buyerId, customers.id))
      .leftJoin(suppliers, eq(aircraftRefueling.supplierId, suppliers.id))
      .where(and(
        gte(aircraftRefueling.refuelingDate, startDate),
        lt(aircraftRefueling.refuelingDate, endExclusive),
        isNull(aircraftRefueling.deletedAt),
        or(isNull(aircraftRefueling.warehouseId), sql`${warehouses.equipmentType} <> 'lik'`),
        ...(config.basisId ? [eq(aircraftRefueling.basisId, config.basisId)] : []),
      ))
      .groupBy(group)
      .orderBy(group);
    return {
      metric,
      startDate,
      endDate,
      series: rows.map((row) => ({
        label: row.label,
        value: Number(row.value ?? 0),
        ...(metric.key === "refueling.margin_percent"
          ? { numerator: Number(row.numerator ?? 0), denominator: Number(row.denominator ?? 0) }
          : {}),
      })),
    };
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
    if (metric.key === "warehouse.monthly_stock_economics") {
      const authorizedWarehouses = await db.select({
        id: warehouses.id,
        name: sql<string>`COALESCE(${warehouses.webName}, ${warehouses.name})`,
        limitVolumeTonnes: warehouses.limitVolumeTonnes,
        limitProductType: warehouses.limitProductType,
        limitExpiresAt: warehouses.limitExpiresAt,
      })
        .from(warehouses)
        .where(and(
          eq(warehouses.isActive, true),
          isNull(warehouses.deletedAt),
          ...(config.warehouseIds?.length ? [inArray(warehouses.id, config.warehouseIds)] : []),
          ...(warehouseScope ? [warehouseScope] : []),
        ));
      if (!authorizedWarehouses.length) {
        return { metric, startDate, endDate, series: [] };
      }
      const warehouseIds = authorizedWarehouses.map(({ id }) => id);
      const productTypes = config.productTypes?.length
        ? config.productTypes
        : ["kerosene", "pvkj"] as const;
      const warehouseValues = sql.join(warehouseIds.map((id) => sql`${id}::uuid`), sql`, `);
      const productValues = sql.join(productTypes.map((productType) => sql`(${productType}::text)`), sql`, `);
      const snapshotRows = await db.execute(sql`
        WITH period_snapshot AS (
          SELECT ${endDate}::date AS period_end
        ),
        product_series(product_type) AS (VALUES ${productValues})
        SELECT
          to_char(period_snapshot.period_end, 'YYYY-MM') AS month,
          COALESCE(SUM(COALESCE(latest.balance_after_tonnes::numeric, 0)), 0)::text AS balance_tonnes,
          COALESCE(SUM(
            COALESCE(latest.balance_after_tonnes::numeric, 0)
            * COALESCE(latest.average_cost_after_per_tonne::numeric, 0)
          ), 0)::text AS stock_value,
          COALESCE(
            SUM(COALESCE(latest.balance_after_tonnes::numeric, 0)
              * COALESCE(latest.average_cost_after_per_tonne::numeric, 0))
            / NULLIF(SUM(COALESCE(latest.balance_after_tonnes::numeric, 0)), 0),
            0
          )::text AS average_cost_per_tonne,
          COUNT(*) FILTER (
            WHERE latest.id IS NOT NULL
              AND (latest.balance_after_tonnes IS NULL OR latest.average_cost_after_per_tonne IS NULL)
          )::int AS missing_authoritative_values
        FROM period_snapshot
        CROSS JOIN (SELECT id FROM warehouses WHERE id IN (${warehouseValues})) selected_warehouses
        CROSS JOIN product_series
        LEFT JOIN LATERAL (
          SELECT
            wt.id,
            wt.balance_after_tonnes,
            wt.average_cost_after_per_tonne
          FROM warehouse_transactions wt
          WHERE wt.warehouse_id = selected_warehouses.id
            AND wt.product_type = product_series.product_type
            AND wt.deleted_at IS NULL
            AND COALESCE(wt.transaction_date, wt.created_at)
              < LEAST(
              period_snapshot.period_end + interval '1 day',
                CURRENT_DATE + interval '1 day'
              )
          ORDER BY
            COALESCE(wt.transaction_date, wt.created_at) DESC,
            wt.created_at DESC,
            wt.id DESC
          LIMIT 1
        ) latest ON TRUE
        GROUP BY period_snapshot.period_end
      `);
      const snapshots = (snapshotRows.rows ?? []) as Array<{
        month: string;
        balance_tonnes: string;
        stock_value: string;
        average_cost_per_tonne: string;
        missing_authoritative_values: number;
      }>;
      if (snapshots.some((row) => Number(row.missing_authoritative_values) > 0)) {
        throw new Error("Для исторического остатка отсутствует сохранённая тоннажная себестоимость.");
      }
      const warehouseProductSeries = config.stockSeriesMode === "warehouse_product"
        ? await db.execute(sql`
          WITH period_snapshot AS (
            SELECT ${endDate}::date AS period_end
          ),
          product_series(product_type) AS (VALUES ${productValues})
          SELECT
            to_char(period_snapshot.period_end, 'YYYY-MM') AS month,
            selected_warehouses.id::text AS warehouse_id,
            selected_warehouses.name AS warehouse_name,
            product_series.product_type,
            COALESCE(latest.balance_after_tonnes::numeric, 0)::text AS balance_tonnes,
            latest.average_cost_after_per_tonne::text AS average_cost_per_tonne,
            CASE
              WHEN latest.balance_after_tonnes IS NULL OR latest.average_cost_after_per_tonne IS NULL THEN NULL
              ELSE (latest.balance_after_tonnes::numeric * latest.average_cost_after_per_tonne::numeric)::text
            END AS stock_value
          FROM period_snapshot
          CROSS JOIN (
             SELECT id, COALESCE(web_name, name) AS name
            FROM warehouses
            WHERE id IN (${warehouseValues})
          ) selected_warehouses
          CROSS JOIN product_series
          LEFT JOIN LATERAL (
            SELECT wt.balance_after_tonnes, wt.average_cost_after_per_tonne
            FROM warehouse_transactions wt
            WHERE wt.warehouse_id = selected_warehouses.id
              AND wt.product_type = product_series.product_type
              AND wt.deleted_at IS NULL
              AND COALESCE(wt.transaction_date, wt.created_at)
                < LEAST(
                period_snapshot.period_end + interval '1 day',
                  CURRENT_DATE + interval '1 day'
                )
            ORDER BY
              COALESCE(wt.transaction_date, wt.created_at) DESC,
              wt.created_at DESC,
              wt.id DESC
            LIMIT 1
          ) latest ON TRUE
          ORDER BY selected_warehouses.name, product_series.product_type
        `)
        : undefined;
      const warehouseProductRows = (warehouseProductSeries?.rows ?? []) as Array<{
        month: string;
        warehouse_id: string;
        warehouse_name: string;
        product_type: "kerosene" | "pvkj";
        balance_tonnes: string;
        average_cost_per_tonne: string | null;
        stock_value: string | null;
      }>;
      const allocationRows = await db.select({
        month: sql<string>`to_char(${endDate}::date, 'YYYY-MM')`,
        warehouseId: freeVolumeAllocations.warehouseId,
        tonnes: sql<string>`COALESCE(SUM(ABS(CAST(${freeVolumeAllocations.volumeTonnes} AS NUMERIC))), 0)::text`,
      })
        .from(freeVolumeAllocations)
        .where(and(
          isNull(freeVolumeAllocations.deletedAt),
          isNull(freeVolumeAllocations.scenarioId),
          inArray(freeVolumeAllocations.warehouseId, warehouseIds),
          gte(freeVolumeAllocations.date, startDate),
          lt(freeVolumeAllocations.date, new Date(Date.parse(`${endDate}T00:00:00.000Z`) + 86_400_000).toISOString().slice(0, 10)),
        ))
        .groupBy(freeVolumeAllocations.warehouseId);
      const monthlyPlanning = await planningStorage.getMonthlyWarehouseEconomics(
        startDate,
        endDate,
        warehouseIds,
        productTypes,
      );
      const periodEndExclusive = new Date(Date.parse(`${endDate}T00:00:00.000Z`) + 86_400_000)
        .toISOString()
        .slice(0, 10);
      const [warehousePlanRows, warehouseActualRows] = await Promise.all([
        db.select({
          warehouseId: planEntries.warehouseId,
          productType: planEntries.productType,
          type: planEntries.type,
          tonnes: sql<string>`COALESCE(SUM(ABS(CAST(${planEntries.volumeTonnes} AS NUMERIC))), 0)::text`,
        })
          .from(planEntries)
          .where(and(
            isNull(planEntries.deletedAt),
            isNull(planEntries.scenarioId),
            inArray(planEntries.warehouseId, warehouseIds),
            gte(planEntries.date, startDate),
            lt(planEntries.date, periodEndExclusive),
          ))
          .groupBy(planEntries.warehouseId, planEntries.productType, planEntries.type),
        db.select({
          warehouseId: warehouseTransactions.warehouseId,
          productType: warehouseTransactions.productType,
          incomeTonnes: sql<string>`COALESCE(SUM(CASE
            WHEN ${warehouseTransactions.transactionType} IN ('receipt', 'transfer_in') THEN ABS(CAST(${warehouseTransactions.quantityTonnes} AS NUMERIC))
            WHEN ${warehouseTransactions.transactionType} = 'inventory' AND CAST(${warehouseTransactions.quantityTonnes} AS NUMERIC) >= 0 THEN CAST(${warehouseTransactions.quantityTonnes} AS NUMERIC)
            ELSE 0
          END), 0)::text`,
          expenseTonnes: sql<string>`COALESCE(SUM(CASE
            WHEN ${warehouseTransactions.transactionType} = 'inventory' AND CAST(${warehouseTransactions.quantityTonnes} AS NUMERIC) < 0 THEN ABS(CAST(${warehouseTransactions.quantityTonnes} AS NUMERIC))
            WHEN ${warehouseTransactions.transactionType} IN ('inventory', 'receipt', 'transfer_in') THEN 0
            ELSE ABS(CAST(${warehouseTransactions.quantityTonnes} AS NUMERIC))
          END), 0)::text`,
        })
          .from(warehouseTransactions)
          .where(and(
            isNull(warehouseTransactions.deletedAt),
            inArray(warehouseTransactions.warehouseId, warehouseIds),
            sql`DATE(COALESCE(${warehouseTransactions.transactionDate}, ${warehouseTransactions.createdAt})) >= ${startDate}::date`,
            sql`DATE(COALESCE(${warehouseTransactions.transactionDate}, ${warehouseTransactions.createdAt})) <= ${endDate}::date`,
            or(
              inArray(warehouseTransactions.productType, ["kerosene", "pvkj"]),
              isNull(warehouseTransactions.productType),
            ),
          ))
          .groupBy(warehouseTransactions.warehouseId, warehouseTransactions.productType),
      ]);
      const periodPlanFactByKey = new Map<string, {
        plannedIncomeTonnes: number;
        plannedExpenseTonnes: number;
        actualIncomeTonnes: number;
        actualExpenseTonnes: number;
      }>();
      for (const row of warehousePlanRows) {
        const key = `${row.warehouseId}:${row.productType ?? "__unclassified"}`;
        const totals = periodPlanFactByKey.get(key) ?? {
          plannedIncomeTonnes: 0,
          plannedExpenseTonnes: 0,
          actualIncomeTonnes: 0,
          actualExpenseTonnes: 0,
        };
        if (row.type === "income") totals.plannedIncomeTonnes += Number(row.tonnes ?? 0);
        if (row.type === "expense") totals.plannedExpenseTonnes += Number(row.tonnes ?? 0);
        periodPlanFactByKey.set(key, totals);
      }
      for (const row of warehouseActualRows) {
        const key = `${row.warehouseId}:${row.productType ?? "__unclassified"}`;
        const totals = periodPlanFactByKey.get(key) ?? {
          plannedIncomeTonnes: 0,
          plannedExpenseTonnes: 0,
          actualIncomeTonnes: 0,
          actualExpenseTonnes: 0,
        };
        totals.actualIncomeTonnes = Number(row.incomeTonnes ?? 0);
        totals.actualExpenseTonnes = Number(row.expenseTonnes ?? 0);
        periodPlanFactByKey.set(key, totals);
      }
      const planningByMonth = new Map(monthlyPlanning.map((row) => [row.month, row]));
      const allocationsByWarehouseMonth = new Map(
        allocationRows.map((row) => [`${row.month}:${row.warehouseId}`, Number(row.tonnes ?? 0)]),
      );
      const warehouseById = new Map(authorizedWarehouses.map((warehouse) => [warehouse.id, warehouse]));
      const warehouseEconomicsByKey = new Map<string, {
        month: string;
        warehouseId: string;
        warehouseName: string;
        allocatedVolumeTonnes: number;
        limitVolumeTonnes: number | null;
        limitProductType: "kerosene" | "pvkj" | null;
        limitExpiresAt: string | null;
        limitActive: boolean;
        products: Array<{
          productType: "kerosene" | "pvkj";
          stockTonnes: number;
          averageCostPerTonne: number | null;
          stockValue: number | null;
          plannedIncomeTonnes: number;
          plannedExpenseTonnes: number;
          actualIncomeTonnes: number;
          actualExpenseTonnes: number;
          incomeCompletionPercent: number | null;
          expenseCompletionPercent: number | null;
        }>;
      }>();
      const today = new Date().toISOString().slice(0, 10);
      for (const row of warehouseProductRows) {
        const key = `${row.month}:${row.warehouse_id}`;
        const warehouse = warehouseById.get(row.warehouse_id);
        if (!warehouse) continue;
        const limitProductType = warehouse.limitProductType === "kerosene" || warehouse.limitProductType === "pvkj"
          ? warehouse.limitProductType
          : null;
        const limitExpiresAt = warehouse.limitExpiresAt ?? null;
        const limitActive = Boolean(
          warehouse.limitVolumeTonnes != null
          && limitProductType
          && limitExpiresAt
          && limitExpiresAt >= today,
        );
        const current = warehouseEconomicsByKey.get(key) ?? {
          month: row.month,
          warehouseId: row.warehouse_id,
          warehouseName: row.warehouse_name,
          allocatedVolumeTonnes: allocationsByWarehouseMonth.get(key) ?? 0,
          limitVolumeTonnes: warehouse.limitVolumeTonnes == null ? null : Number(warehouse.limitVolumeTonnes),
          limitProductType,
          limitExpiresAt,
          limitActive,
          products: [],
        };
        current.products.push({
          productType: row.product_type,
          stockTonnes: Number(row.balance_tonnes ?? 0),
          averageCostPerTonne: row.average_cost_per_tonne == null ? null : Number(row.average_cost_per_tonne),
          stockValue: row.stock_value == null ? null : Number(row.stock_value),
          ...(periodPlanFactByKey.get(`${row.warehouse_id}:${row.product_type}`) ?? {
            plannedIncomeTonnes: 0,
            plannedExpenseTonnes: 0,
            actualIncomeTonnes: 0,
            actualExpenseTonnes: 0,
          }),
          incomeCompletionPercent: (() => {
            const totals = periodPlanFactByKey.get(`${row.warehouse_id}:${row.product_type}`);
            return totals?.plannedIncomeTonnes ? totals.actualIncomeTonnes / totals.plannedIncomeTonnes * 100 : null;
          })(),
          expenseCompletionPercent: (() => {
            const totals = periodPlanFactByKey.get(`${row.warehouse_id}:${row.product_type}`);
            return totals?.plannedExpenseTonnes ? totals.actualExpenseTonnes / totals.plannedExpenseTonnes * 100 : null;
          })(),
        });
        warehouseEconomicsByKey.set(key, current);
      }
      return {
        metric,
        startDate,
        endDate,
        stockProductTypes: productTypes,
        ...(config.stockSeriesMode === "warehouse_product" ? {
          warehouseProductSeries: warehouseProductRows.map((row) => ({
            month: row.month,
            key: `warehouse_${row.warehouse_id}_${row.product_type}`,
            label: `${row.warehouse_name} · ${row.product_type === "kerosene" ? "Керосин" : "ПВКЖ"}`,
            value: Number(row.balance_tonnes ?? 0),
          })),
          warehouseEconomySeries: [...warehouseEconomicsByKey.values()],
        } : {}),
        planningScope: "warehouse" as const,
        series: snapshots.map((row) => {
          const planning = planningByMonth.get(row.month);
          return {
            label: row.month,
            value: Number(row.balance_tonnes ?? 0),
            stockTonnes: Number(row.balance_tonnes ?? 0),
            stockValue: Number(row.stock_value ?? 0),
            averageCostPerTonne: Number(row.average_cost_per_tonne ?? 0),
            allocatedVolumeTonnes: Number(planning?.allocatedVolumeTonnes ?? 0),
            productTotals: planning?.productTotals ?? [],
          };
        }),
      };
    }
    const balanceExpression = metric.key === "warehouse.stock_kerosene_tonnes"
      ? sql`SUM(CAST(${warehouses.currentBalanceTonnes} AS NUMERIC))`
      : metric.key === "warehouse.stock_pvkj_tonnes"
        ? sql`SUM(CAST(${warehouses.pvkjBalanceTonnes} AS NUMERIC))`
        : sql`SUM(CAST(${warehouses.currentBalanceTonnes} AS NUMERIC) + CAST(${warehouses.pvkjBalanceTonnes} AS NUMERIC))`;
    if (config.breakdownBy === "warehouse") {
      const warehouseExpression = metric.key === "warehouse.stock_kerosene_tonnes"
        ? sql`CAST(${warehouses.currentBalanceTonnes} AS NUMERIC)`
        : metric.key === "warehouse.stock_pvkj_tonnes"
          ? sql`CAST(${warehouses.pvkjBalanceTonnes} AS NUMERIC)`
          : sql`CAST(${warehouses.currentBalanceTonnes} AS NUMERIC) + CAST(${warehouses.pvkjBalanceTonnes} AS NUMERIC)`;
      const rows = await db.select({
        label: sql<string>`COALESCE(${warehouses.webName}, ${warehouses.name})`,
        value: sql<string>`COALESCE(${warehouseExpression}, 0)::text`,
      })
        .from(warehouses)
        .where(and(
          eq(warehouses.isActive, true),
          isNull(warehouses.deletedAt),
          ...(config.warehouseIds?.length ? [inArray(warehouses.id, config.warehouseIds)] : []),
          ...(warehouseScope ? [warehouseScope] : []),
        ))
        .orderBy(sql`COALESCE(${warehouses.webName}, ${warehouses.name})`);
      return {
        metric,
        startDate,
        endDate,
        series: rows.map((row) => ({ label: row.label, value: Number(row.value ?? 0) })),
      };
    }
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

  if (metric.module === "planning") {
    const accessRows = userId
      ? await db.select({ warehouseId: userWarehouseAccess.warehouseId })
        .from(userWarehouseAccess)
        .where(eq(userWarehouseAccess.userId, userId))
      : [];
    const allowedLikIds = accessRows.map((row) => row.warehouseId);
    const warehouseScope = !userId
      ? sql`${warehouses.equipmentType} <> 'lik'`
      : accessRows.length
        ? or(sql`${warehouses.equipmentType} <> 'lik'`, inArray(warehouses.id, allowedLikIds))
        : undefined;
    if (metric.key === "planning.expense_execution_by_basis") {
      if (!config.basisIds?.length) {
        return { metric, startDate, endDate, series: [] };
      }
      const accessibleWarehouses = await db.select({ id: warehouses.id })
        .from(warehouses)
        .where(and(
          eq(warehouses.isActive, true),
          isNull(warehouses.deletedAt),
          ...(warehouseScope ? [warehouseScope] : []),
        ));
      const rows = await planningStorage.getExpenseExecutionByBases(
        config.basisIds,
        startDate,
        endDate,
        accessibleWarehouses.map((warehouse) => warehouse.id),
      );
      const selectedProductTypes = config.productTypes?.length
        ? new Set(config.productTypes)
        : null;
      return {
        metric,
        startDate,
        endDate,
        series: rows.filter((row) => !selectedProductTypes || !row.productType
          || selectedProductTypes.has(row.productType as "kerosene" | "pvkj"))
          .map((row) => {
          const planned = Number(row.plannedExpenseTonnes);
          const actual = Number(row.actualExpenseTonnes);
          return {
            label: `${row.basisName} · ${row.productType === "kerosene" ? "Керосин" : row.productType === "pvkj" ? "ПВКЖ" : "Без продукта"}`,
            value: planned,
            plannedExpenseTonnes: planned,
            actualExpenseTonnes: actual,
            completionPercent: planned === 0 ? null : actual / planned * 100,
          };
        }),
      };
    }
    if (metric.key === "planning.plan_fact_by_basis") {
      if (!config.basisIds?.length) return { metric, startDate, endDate, series: [] };
      const accessibleWarehouses = await db.select({ id: warehouses.id })
        .from(warehouses)
        .where(and(
          eq(warehouses.isActive, true),
          isNull(warehouses.deletedAt),
          ...(warehouseScope ? [warehouseScope] : []),
        ));
      const accessibleWarehouseIds = accessibleWarehouses.map(({ id }) => id);
      if (!accessibleWarehouseIds.length) return { metric, startDate, endDate, series: [] };
      const endExclusiveForPlan = new Date(Date.parse(`${endDate}T00:00:00.000Z`) + 86_400_000)
        .toISOString().slice(0, 10);
      const [basisRows, plannedRows, actualRows] = await Promise.all([
        db.select({ id: bases.id, name: bases.name })
          .from(bases)
          .innerJoin(warehouseBases, eq(warehouseBases.baseId, bases.id))
          .where(and(
            inArray(bases.id, config.basisIds),
            eq(bases.isActive, true),
            isNull(bases.deletedAt),
            inArray(warehouseBases.warehouseId, accessibleWarehouseIds),
          ))
          .groupBy(bases.id, bases.name)
          .orderBy(bases.name),
        db.select({
          basisId: planEntries.basisId,
          type: planEntries.type,
          productType: planEntries.productType,
          tonnes: sql<string>`COALESCE(SUM(ABS(CAST(${planEntries.volumeTonnes} AS NUMERIC))), 0)::text`,
        })
          .from(planEntries)
          .innerJoin(warehouses, eq(planEntries.warehouseId, warehouses.id))
          .where(and(
            isNull(planEntries.deletedAt),
            isNull(planEntries.scenarioId),
            inArray(planEntries.basisId, config.basisIds),
            gte(planEntries.date, startDate),
            lt(planEntries.date, endExclusiveForPlan),
            eq(warehouses.isActive, true),
            isNull(warehouses.deletedAt),
            inArray(warehouses.id, accessibleWarehouseIds),
          ))
          .groupBy(planEntries.basisId, planEntries.type, planEntries.productType),
        db.select({
          basisId: warehouseBases.baseId,
          productType: warehouseTransactions.productType,
          incomeTonnes: sql<string>`COALESCE(SUM(CASE
            WHEN ${warehouseTransactions.transactionType} IN ('receipt', 'transfer_in') THEN ABS(CAST(${warehouseTransactions.quantityTonnes} AS NUMERIC))
            WHEN ${warehouseTransactions.transactionType} = 'inventory' AND CAST(${warehouseTransactions.quantityTonnes} AS NUMERIC) >= 0 THEN CAST(${warehouseTransactions.quantityTonnes} AS NUMERIC)
            ELSE 0
          END), 0)::text`,
          expenseTonnes: sql<string>`COALESCE(SUM(CASE
            WHEN ${warehouseTransactions.transactionType} = 'inventory' AND CAST(${warehouseTransactions.quantityTonnes} AS NUMERIC) < 0 THEN ABS(CAST(${warehouseTransactions.quantityTonnes} AS NUMERIC))
            WHEN ${warehouseTransactions.transactionType} IN ('inventory', 'receipt', 'transfer_in') THEN 0
            ELSE ABS(CAST(${warehouseTransactions.quantityTonnes} AS NUMERIC))
          END), 0)::text`,
        })
          .from(warehouseTransactions)
          .innerJoin(warehouses, eq(warehouseTransactions.warehouseId, warehouses.id))
          .innerJoin(warehouseBases, eq(warehouseBases.warehouseId, warehouses.id))
          .where(and(
            isNull(warehouseTransactions.deletedAt),
            inArray(warehouseBases.baseId, config.basisIds),
            inArray(warehouses.id, accessibleWarehouseIds),
            eq(warehouses.isActive, true),
            isNull(warehouses.deletedAt),
            sql`DATE(COALESCE(${warehouseTransactions.transactionDate}, ${warehouseTransactions.createdAt})) >= ${startDate}::date`,
            sql`DATE(COALESCE(${warehouseTransactions.transactionDate}, ${warehouseTransactions.createdAt})) <= ${endDate}::date`,
            or(
              inArray(warehouseTransactions.productType, ["kerosene", "pvkj"]),
              isNull(warehouseTransactions.productType),
            ),
          ))
          .groupBy(warehouseBases.baseId, warehouseTransactions.productType),
      ]);
      const planned = new Map<string, number>();
      for (const row of plannedRows) {
        const key = `${row.basisId}:${row.productType ?? "__unclassified"}:${row.type}`;
        planned.set(key, Number(row.tonnes ?? 0));
      }
      const actual = new Map(actualRows.map((row) => [
        `${row.basisId}:${row.productType ?? "__unclassified"}`,
        row,
      ]));
      const hasUnclassifiedActuals = actualRows.some((row) => row.productType === null);
      const selectedProductTypes = config.productTypes?.length
        ? config.productTypes
        : ["kerosene", "pvkj"] as const;
      const productTypes: Array<"kerosene" | "pvkj" | null> = [
        ...selectedProductTypes,
        ...(hasUnclassifiedActuals ? [null] : []),
      ];
      return {
        metric,
        startDate,
        endDate,
        series: basisRows.flatMap((basis) => productTypes.map((productType) => {
          const key = `${basis.id}:${productType ?? "__unclassified"}`;
          const fact = actual.get(key);
          const plannedIncomeTonnes = planned.get(`${key}:income`) ?? 0;
          const plannedExpenseTonnes = planned.get(`${key}:expense`) ?? 0;
          const actualIncomeTonnes = Number(fact?.incomeTonnes ?? 0);
          const actualExpenseTonnes = Number(fact?.expenseTonnes ?? 0);
          return {
            basisId: basis.id,
            productType,
            label: `${basis.name} · ${productType === "kerosene" ? "Керосин" : productType === "pvkj" ? "ПВКЖ" : "Без продукта"}`,
            value: plannedExpenseTonnes,
            plannedIncomeTonnes,
            plannedExpenseTonnes,
            actualIncomeTonnes,
            actualExpenseTonnes,
            incomeCompletionPercent: plannedIncomeTonnes === 0 ? null : actualIncomeTonnes / plannedIncomeTonnes * 100,
            expenseCompletionPercent: plannedExpenseTonnes === 0 ? null : actualExpenseTonnes / plannedExpenseTonnes * 100,
          };
        })),
      };
    }
    if (metric.key === "planning.plan_fact_by_warehouse") {
      if (!config.warehouseIds?.length) return { metric, startDate, endDate, series: [] };
      const authorizedWarehouses = await db.select({
        id: warehouses.id,
        name: sql<string>`COALESCE(${warehouses.webName}, ${warehouses.name})`,
        limitVolumeTonnes: warehouses.limitVolumeTonnes,
        limitProductType: warehouses.limitProductType,
        limitExpiresAt: warehouses.limitExpiresAt,
      })
        .from(warehouses)
        .where(and(
          inArray(warehouses.id, config.warehouseIds),
          eq(warehouses.isActive, true),
          isNull(warehouses.deletedAt),
          ...(warehouseScope ? [warehouseScope] : []),
        ))
        .orderBy(sql`COALESCE(${warehouses.webName}, ${warehouses.name})`);
      if (!authorizedWarehouses.length) return { metric, startDate, endDate, series: [] };
      const warehouseIds = authorizedWarehouses.map(({ id }) => id);
      const endExclusiveForPlan = new Date(Date.parse(`${endDate}T00:00:00.000Z`) + 86_400_000)
        .toISOString().slice(0, 10);
      const [plannedRows, actualRows, allocationRows] = await Promise.all([
        db.select({
          warehouseId: planEntries.warehouseId,
          type: planEntries.type,
          productType: planEntries.productType,
          tonnes: sql<string>`COALESCE(SUM(ABS(CAST(${planEntries.volumeTonnes} AS NUMERIC))), 0)::text`,
        })
          .from(planEntries)
          .where(and(
            isNull(planEntries.deletedAt),
            isNull(planEntries.scenarioId),
            inArray(planEntries.warehouseId, warehouseIds),
            gte(planEntries.date, startDate),
            lt(planEntries.date, endExclusiveForPlan),
          ))
          .groupBy(planEntries.warehouseId, planEntries.type, planEntries.productType),
        db.select({
          warehouseId: warehouseTransactions.warehouseId,
          productType: warehouseTransactions.productType,
          incomeTonnes: sql<string>`COALESCE(SUM(CASE
            WHEN ${warehouseTransactions.transactionType} IN ('receipt', 'transfer_in') THEN ABS(CAST(${warehouseTransactions.quantityTonnes} AS NUMERIC))
            WHEN ${warehouseTransactions.transactionType} = 'inventory' AND CAST(${warehouseTransactions.quantityTonnes} AS NUMERIC) >= 0 THEN CAST(${warehouseTransactions.quantityTonnes} AS NUMERIC)
            ELSE 0
          END), 0)::text`,
          expenseTonnes: sql<string>`COALESCE(SUM(CASE
            WHEN ${warehouseTransactions.transactionType} = 'inventory' AND CAST(${warehouseTransactions.quantityTonnes} AS NUMERIC) < 0 THEN ABS(CAST(${warehouseTransactions.quantityTonnes} AS NUMERIC))
            WHEN ${warehouseTransactions.transactionType} IN ('inventory', 'receipt', 'transfer_in') THEN 0
            ELSE ABS(CAST(${warehouseTransactions.quantityTonnes} AS NUMERIC))
          END), 0)::text`,
        })
          .from(warehouseTransactions)
          .where(and(
            isNull(warehouseTransactions.deletedAt),
            inArray(warehouseTransactions.warehouseId, warehouseIds),
            sql`DATE(COALESCE(${warehouseTransactions.transactionDate}, ${warehouseTransactions.createdAt})) >= ${startDate}::date`,
            sql`DATE(COALESCE(${warehouseTransactions.transactionDate}, ${warehouseTransactions.createdAt})) <= ${endDate}::date`,
            or(
              inArray(warehouseTransactions.productType, ["kerosene", "pvkj"]),
              isNull(warehouseTransactions.productType),
            ),
          ))
          .groupBy(warehouseTransactions.warehouseId, warehouseTransactions.productType),
        db.select({
          warehouseId: freeVolumeAllocations.warehouseId,
          tonnes: sql<string>`COALESCE(SUM(ABS(CAST(${freeVolumeAllocations.volumeTonnes} AS NUMERIC))), 0)::text`,
        })
          .from(freeVolumeAllocations)
          .where(and(
            isNull(freeVolumeAllocations.deletedAt),
            isNull(freeVolumeAllocations.scenarioId),
            inArray(freeVolumeAllocations.warehouseId, warehouseIds),
            gte(freeVolumeAllocations.date, startDate),
            lt(freeVolumeAllocations.date, endExclusiveForPlan),
          ))
          .groupBy(freeVolumeAllocations.warehouseId),
      ]);
      const planned = new Map<string, number>();
      for (const row of plannedRows) {
        planned.set(`${row.warehouseId}:${row.productType ?? "__unclassified"}:${row.type}`, Number(row.tonnes ?? 0));
      }
      const actual = new Map(actualRows.map((row) => [
        `${row.warehouseId}:${row.productType ?? "__unclassified"}`,
        row,
      ]));
      const allocatedByWarehouse = new Map(allocationRows.map((row) => [row.warehouseId, Number(row.tonnes ?? 0)]));
      const hasUnclassifiedActuals = actualRows.some((row) => row.productType === null);
      const selectedProductTypes = config.productTypes?.length
        ? config.productTypes
        : ["kerosene", "pvkj"] as const;
      const productTypes: Array<"kerosene" | "pvkj" | null> = [
        ...selectedProductTypes,
        ...(hasUnclassifiedActuals ? [null] : []),
      ];
      return {
        metric,
        startDate,
        endDate,
        planningScope: "warehouse" as const,
        series: authorizedWarehouses.flatMap((warehouse) => productTypes.map((productType) => {
          const key = `${warehouse.id}:${productType ?? "__unclassified"}`;
          const fact = actual.get(key);
          const plannedIncomeTonnes = planned.get(`${key}:income`) ?? 0;
          const plannedExpenseTonnes = planned.get(`${key}:expense`) ?? 0;
          const actualIncomeTonnes = Number(fact?.incomeTonnes ?? 0);
          const actualExpenseTonnes = Number(fact?.expenseTonnes ?? 0);
          return {
            warehouseId: warehouse.id,
            productType,
            label: `${warehouse.name} · ${productType === "kerosene" ? "Керосин" : productType === "pvkj" ? "ПВКЖ" : "Без продукта"}`,
            value: plannedExpenseTonnes,
            allocatedVolumeTonnes: allocatedByWarehouse.get(warehouse.id) ?? 0,
            limitVolumeTonnes: warehouse.limitProductType === productType && warehouse.limitVolumeTonnes != null
              ? Number(warehouse.limitVolumeTonnes)
              : null,
            limitProductType: warehouse.limitProductType === "kerosene" || warehouse.limitProductType === "pvkj"
              ? warehouse.limitProductType
              : null,
            limitExpiresAt: warehouse.limitExpiresAt ?? null,
            limitActive: Boolean(warehouse.limitVolumeTonnes != null
              && warehouse.limitProductType === productType
              && warehouse.limitExpiresAt
              && warehouse.limitExpiresAt >= snapshotDate),
            plannedIncomeTonnes,
            plannedExpenseTonnes,
            actualIncomeTonnes,
            actualExpenseTonnes,
            incomeCompletionPercent: plannedIncomeTonnes === 0 ? null : actualIncomeTonnes / plannedIncomeTonnes * 100,
            expenseCompletionPercent: plannedExpenseTonnes === 0 ? null : actualExpenseTonnes / plannedExpenseTonnes * 100,
          };
        })),
      };
    }
    const isActual = metric.key.includes("_actual_");
    const type = metric.key.includes(".expense_") ? "expense" : "income";
    if (isActual) {
      const dateExpression = sql`COALESCE(${warehouseTransactions.transactionDate}, ${warehouseTransactions.createdAt})`;
      const bucket = getBucketExpression(dateExpression, groupBy);
      const warehouseName = sql<string>`COALESCE(${warehouses.webName}, ${warehouses.name})`;
      const label = config.breakdownBy === "warehouse" ? warehouseName : sql<string>`to_char(${bucket}, 'YYYY-MM-DD')`;
      const group = config.breakdownBy === "warehouse" ? warehouseName : bucket;
      const quantity = sql`ABS(CAST(${warehouseTransactions.quantityTonnes} AS NUMERIC))`;
      const isExpenseExpression = sql`CASE
        WHEN ${warehouseTransactions.transactionType} = 'inventory' THEN CAST(${warehouseTransactions.quantityTonnes} AS NUMERIC) < 0
        WHEN ${warehouseTransactions.transactionType} IN ('receipt', 'transfer_in') THEN FALSE
        ELSE TRUE
      END`;
      const rows = await db.select({
        label,
        productType: warehouseTransactions.productType,
        value: sql<string>`COALESCE(SUM(${quantity}), 0)::text`,
      })
        .from(warehouseTransactions)
        .innerJoin(warehouses, eq(warehouseTransactions.warehouseId, warehouses.id))
        .where(and(
          isNull(warehouseTransactions.deletedAt),
          eq(warehouses.isActive, true),
          isNull(warehouses.deletedAt),
          sql`${dateExpression} >= ${startDate}::date AND ${dateExpression} < ${endExclusive}::date`,
          sql`${isExpenseExpression} = ${type === "expense"}`,
          or(
            inArray(warehouseTransactions.productType, ["kerosene", "pvkj"]),
            isNull(warehouseTransactions.productType),
          ),
          ...(config.warehouseIds?.length ? [inArray(warehouses.id, config.warehouseIds)] : []),
          ...(warehouseScope ? [warehouseScope] : []),
        ))
        .groupBy(group, warehouseTransactions.productType)
        .orderBy(group, warehouseTransactions.productType);
      return {
        metric,
        startDate,
        endDate,
        series: rows.map((row) => ({
          label: `${row.label} · ${row.productType === "kerosene" ? "Керосин" : row.productType === "pvkj" ? "ПВКЖ" : "Без продукта"}`,
          value: Number(row.value ?? 0),
        })),
      };
    }
    const bucket = getBucketExpression(planEntries.date, groupBy);
    const warehouseName = sql<string>`COALESCE(${warehouses.webName}, ${warehouses.name})`;
    const label = config.breakdownBy === "warehouse" ? warehouseName : sql<string>`to_char(${bucket}, 'YYYY-MM-DD')`;
    const group = config.breakdownBy === "warehouse" ? warehouseName : bucket;
    const rows = await db.select({
      label,
      productType: planEntries.productType,
      value: sql<string>`COALESCE(SUM(ABS(CAST(${planEntries.volumeTonnes} AS NUMERIC))), 0)::text`,
    })
      .from(planEntries)
      .innerJoin(warehouses, eq(planEntries.warehouseId, warehouses.id))
      .where(and(
        eq(planEntries.type, type),
        isNull(planEntries.deletedAt),
        isNull(planEntries.scenarioId),
        gte(planEntries.date, startDate),
        lt(planEntries.date, endExclusive),
        eq(warehouses.isActive, true),
        isNull(warehouses.deletedAt),
        ...(config.warehouseIds?.length ? [inArray(warehouses.id, config.warehouseIds)] : []),
        ...(warehouseScope ? [warehouseScope] : []),
      ))
      .groupBy(group, planEntries.productType)
      .orderBy(group, planEntries.productType);
    return {
      metric,
      startDate,
      endDate,
      series: rows.map((row) => ({
        label: `${row.label} · ${row.productType === "kerosene" ? "Керосин" : row.productType === "pvkj" ? "ПВКЖ" : "Без продукта"}`,
        value: Number(row.value ?? 0),
      })),
    };
  }

  if (metric.module === "movement" && metric.key === "movement.volume_tonnes") {
    const fromWarehouse = alias(warehouses, "dashboard_metric_movement_from");
    const toWarehouse = alias(warehouses, "dashboard_metric_movement_to");
    const bucket = getBucketExpression(movement.movementDate, groupBy);
    const rows = await db.select({
      label: sql<string>`to_char(${bucket}, 'YYYY-MM-DD')`,
      value: sql<string>`COALESCE(SUM(CAST(${movement.quantityTonnes} AS NUMERIC)), 0)::text`,
    })
      .from(movement)
      .leftJoin(fromWarehouse, eq(movement.fromWarehouseId, fromWarehouse.id))
      .innerJoin(toWarehouse, eq(movement.toWarehouseId, toWarehouse.id))
      .where(and(
        gte(movement.movementDate, startDate),
        lt(movement.movementDate, endExclusive),
        isNull(movement.deletedAt),
        eq(movement.isDraft, false),
        eq(movement.fromExchange, false),
        sql`${movement.exchangeId} IS NULL`,
        sql`COALESCE(${fromWarehouse.equipmentType}, '') <> 'lik'`,
        sql`COALESCE(${toWarehouse.equipmentType}, '') <> 'lik'`,
      ))
      .groupBy(bucket)
      .orderBy(bucket);
    return { metric, startDate, endDate, series: rows.map((row) => ({ label: row.label, value: Number(row.value ?? 0) })) };
  }

  if (metric.module === "exchange-deals" && metric.key === "exchange_deals.volume_tonnes") {
    const bucket = getBucketExpression(exchangeDeals.dealDate, groupBy);
    const effectiveWeight = sql`COALESCE(NULLIF(CAST(${exchangeDeals.actualWeightTon} AS NUMERIC), 0), CAST(${exchangeDeals.weightTon} AS NUMERIC), 0)`;
    const rows = await db.select({
      label: sql<string>`to_char(${bucket}, 'YYYY-MM-DD')`,
      value: sql<string>`COALESCE(SUM(${effectiveWeight}), 0)::text`,
    })
      .from(exchangeDeals)
      .where(and(
        gte(exchangeDeals.dealDate, startDate),
        lt(exchangeDeals.dealDate, endExclusive),
        isNull(exchangeDeals.deletedAt),
        eq(exchangeDeals.isDraft, false),
      ))
      .groupBy(bucket)
      .orderBy(bucket);
    return { metric, startDate, endDate, series: rows.map((row) => ({ label: row.label, value: Number(row.value ?? 0) })) };
  }

  if (metric.module === "budget" && metric.key === "budget.net_profit") {
    const bucket = getBucketExpression(budgetIncomeExpense.budgetMonth, groupBy);
    const rows = await db.select({
      label: sql<string>`to_char(${bucket}, 'YYYY-MM')`,
      value: sql<string>`COALESCE(SUM(CAST(NULLIF(${budgetIncomeExpense.netProfit}, '') AS NUMERIC)), 0)::text`,
    })
      .from(budgetIncomeExpense)
      .where(and(
        gte(budgetIncomeExpense.budgetMonth, startDate),
        lt(budgetIncomeExpense.budgetMonth, endExclusive),
        isNull(budgetIncomeExpense.deletedAt),
      ))
      .groupBy(bucket)
      .orderBy(bucket);
    return { metric, startDate, endDate, series: rows.map((row) => ({ label: row.label, value: Number(row.value ?? 0) })) };
  }

  if (metric.module === "counterparties" && metric.key === "counterparties.margin_percent") {
    const selectedCustomerIds = (config.counterpartyKeys ?? [])
      .filter((key) => key.startsWith("customer:"))
      .map((key) => key.slice("customer:".length));
    const selectedSupplierIds = (config.counterpartyKeys ?? [])
      .filter((key) => key.startsWith("supplier:"))
      .map((key) => key.slice("supplier:".length));
    const makeCounterpartyFilter = (customerColumn: SQLWrapper, supplierColumn: SQLWrapper) => {
      const filters: SQLWrapper[] = [];
      if (selectedCustomerIds.length) {
        filters.push(sql`${customerColumn} IN (${sql.join(selectedCustomerIds.map((id) => sql`${id}::uuid`), sql`, `)})`);
      }
      if (selectedSupplierIds.length) {
        filters.push(sql`${supplierColumn} IN (${sql.join(selectedSupplierIds.map((id) => sql`${id}::uuid`), sql`, `)})`);
      }
      if (!filters.length) return sql`FALSE`;
      return sql`AND (${sql.join(filters.map((filter) => sql`${filter}`), sql` OR `)})`;
    };
    const optCounterpartyFilter = config.counterpartyKeys?.length
      ? makeCounterpartyFilter(opt.buyerId, opt.supplierId)
      : sql``;
    const refuelingCounterpartyFilter = config.counterpartyKeys?.length
      ? makeCounterpartyFilter(aircraftRefueling.buyerId, aircraftRefueling.supplierId)
      : sql``;
    const result = await db.execute(sql`
      WITH sales AS (
        SELECT
          COALESCE(customers.name, suppliers.name, 'Не указан') AS label,
          CAST(${opt.profit} AS NUMERIC) AS profit,
          CAST(${opt.saleAmount} AS NUMERIC) AS sales
        FROM ${opt}
        LEFT JOIN ${customers} ON ${opt.buyerId} = ${customers.id}
        LEFT JOIN ${suppliers} ON ${opt.supplierId} = ${suppliers.id}
        WHERE ${opt.dealDate} >= ${startDate}::date
          AND ${opt.dealDate} < ${endExclusive}::date
          AND ${opt.deletedAt} IS NULL
          AND ${opt.isDraft} = false
          ${optCounterpartyFilter}
        UNION ALL
        SELECT
          COALESCE(customers.name, suppliers.name, 'Не указан') AS label,
          CAST(${aircraftRefueling.profit} AS NUMERIC) AS profit,
          CAST(${aircraftRefueling.saleAmount} AS NUMERIC) AS sales
        FROM ${aircraftRefueling}
        LEFT JOIN ${customers} ON ${aircraftRefueling.buyerId} = ${customers.id}
        LEFT JOIN ${suppliers} ON ${aircraftRefueling.supplierId} = ${suppliers.id}
        WHERE ${aircraftRefueling.refuelingDate} >= ${startDate}::date
          AND ${aircraftRefueling.refuelingDate} < ${endExclusive}::date
          AND ${aircraftRefueling.deletedAt} IS NULL
          AND ${aircraftRefueling.isDraft} = false
          ${refuelingCounterpartyFilter}
      )
      SELECT
        label,
        COALESCE(SUM(profit) / NULLIF(SUM(sales), 0) * 100, 0)::text AS value,
        COALESCE(SUM(profit), 0)::text AS numerator,
        COALESCE(SUM(sales), 0)::text AS denominator
      FROM sales
      GROUP BY label
      ORDER BY label
    `);
    const rows = (result.rows ?? []) as Array<{ label: string; value: string; numerator: string; denominator: string }>;
    return {
      metric,
      startDate,
      endDate,
      series: rows.map((row) => ({
        label: row.label,
        value: Number(row.value ?? 0),
        numerator: Number(row.numerator ?? 0),
        denominator: Number(row.denominator ?? 0),
      })),
    };
  }

  if (metric.module === "delivery" && metric.key === "delivery.average_cost_per_tonne") {
    const [row] = await db.select({
      value: sql<string>`COALESCE(AVG(CAST(${deliveryCost.costPerTonne} AS NUMERIC)), 0)::text`,
      count: sql<string>`COUNT(*)::text`,
    })
      .from(deliveryCost)
      .innerJoin(logisticsCarriers, eq(deliveryCost.carrierId, logisticsCarriers.id))
      .where(and(
        isNull(deliveryCost.deletedAt),
        eq(deliveryCost.isActive, true),
        isNull(logisticsCarriers.deletedAt),
      ));
    return {
      metric,
      startDate: snapshotDate,
      endDate: snapshotDate,
      series: Number(row?.count ?? 0) > 0
        ? [{ label: "Средний тариф", value: Number(row?.value ?? 0) }]
        : [],
    };
  }

  if (metric.module === "abroad-advances" && metric.key === "abroad.advance_balance_by_card_currency") {
    const rows = await db.select({
      label: sql<string>`CONCAT(${storageCards.name}, ' · ', COALESCE(NULLIF(${storageCards.currency}, ''), 'Не указана'))`,
      value: sql<string>`COALESCE(CAST(${storageCards.currentBalance} AS NUMERIC), 0)::text`,
    })
      .from(storageCards)
      .where(and(
        isNull(storageCards.deletedAt),
        eq(storageCards.isActive, true),
      ))
      .orderBy(storageCards.name, storageCards.currency);
    return {
      metric,
      startDate: snapshotDate,
      endDate: snapshotDate,
      series: rows.map((row) => ({ label: row.label, value: Number(row.value ?? 0) })),
    };
  }

  if (metric.module === "prices" && metric.key === "prices.active_price_count") {
    const [row] = await db.select({
      value: sql<string>`COUNT(*)::text`,
    })
      .from(prices)
      .where(and(
        isNull(prices.deletedAt),
        eq(prices.isActive, true),
        lte(prices.dateFrom, snapshotDate),
        gte(prices.dateTo, snapshotDate),
      ));
    return {
      metric,
      startDate: snapshotDate,
      endDate: snapshotDate,
      series: [{ label: snapshotDate, value: Number(row?.value ?? 0) }],
    };
  }

  if (metric.module === "lik-refueling" && metric.key === "lik_refueling.volume_tonnes") {
    const accessRows = userId
      ? await db.select({ warehouseId: userWarehouseAccess.warehouseId })
        .from(userWarehouseAccess)
        .where(eq(userWarehouseAccess.userId, userId))
      : [];
    const allowedLikIds = accessRows.map((row) => row.warehouseId);
    if (!allowedLikIds.length) return { metric, startDate, endDate, series: [] };
    const bucket = getBucketExpression(aircraftRefueling.refuelingDate, groupBy);
    const rows = await db.select({
      label: sql<string>`to_char(${bucket}, 'YYYY-MM-DD')`,
      value: sql<string>`COALESCE(SUM(CAST(${aircraftRefueling.quantityTonnes} AS NUMERIC)), 0)::text`,
    })
      .from(aircraftRefueling)
      .innerJoin(warehouses, eq(aircraftRefueling.warehouseId, warehouses.id))
      .where(and(
        gte(aircraftRefueling.refuelingDate, startDate),
        lt(aircraftRefueling.refuelingDate, endExclusive),
        isNull(aircraftRefueling.deletedAt),
        eq(aircraftRefueling.isDraft, false),
        eq(warehouses.equipmentType, "lik"),
        isNull(warehouses.deletedAt),
        inArray(warehouses.id, allowedLikIds),
      ))
      .groupBy(bucket)
      .orderBy(bucket);
    return { metric, startDate, endDate, series: rows.map((row) => ({ label: row.label, value: Number(row.value ?? 0) })) };
  }

  if (metric.module === "lik-movement" && metric.key === "lik_movement.volume_tonnes") {
    const accessRows = userId
      ? await db.select({ warehouseId: userWarehouseAccess.warehouseId })
        .from(userWarehouseAccess)
        .where(eq(userWarehouseAccess.userId, userId))
      : [];
    const allowedLikIds = accessRows.map((row) => row.warehouseId);
    if (!allowedLikIds.length) return { metric, startDate, endDate, series: [] };
    const fromWarehouse = alias(warehouses, "dashboard_lik_metric_from");
    const toWarehouse = alias(warehouses, "dashboard_lik_metric_to");
    const bucket = getBucketExpression(movement.movementDate, groupBy);
    const accessibleLikFrom = and(
      eq(fromWarehouse.equipmentType, "lik"),
      inArray(movement.fromWarehouseId, allowedLikIds),
    );
    const accessibleLikTo = and(
      eq(toWarehouse.equipmentType, "lik"),
      inArray(movement.toWarehouseId, allowedLikIds),
    );
    const rows = await db.select({
      label: sql<string>`to_char(${bucket}, 'YYYY-MM-DD')`,
      value: sql<string>`COALESCE(SUM(CAST(${movement.quantityTonnes} AS NUMERIC)), 0)::text`,
    })
      .from(movement)
      .leftJoin(fromWarehouse, eq(movement.fromWarehouseId, fromWarehouse.id))
      .innerJoin(toWarehouse, eq(movement.toWarehouseId, toWarehouse.id))
      .where(and(
        gte(movement.movementDate, startDate),
        lt(movement.movementDate, endExclusive),
        isNull(movement.deletedAt),
        eq(movement.isDraft, false),
        or(accessibleLikFrom, accessibleLikTo),
      ))
      .groupBy(bucket)
      .orderBy(bucket);
    return { metric, startDate, endDate, series: rows.map((row) => ({ label: row.label, value: Number(row.value ?? 0) })) };
  }

  if (metric.module === "equipment" && metric.key === "equipment.stock_tonnes") {
    const accessRows = userId
      ? await db.select({ warehouseId: userWarehouseAccess.warehouseId })
        .from(userWarehouseAccess)
        .where(eq(userWarehouseAccess.userId, userId))
      : [];
    const allowedLikIds = accessRows.map((row) => row.warehouseId);
    const warehouseRows = await db.select({ equipmentId: warehousesEquipment.equipmentId })
      .from(warehousesEquipment)
      .innerJoin(warehouses, eq(warehousesEquipment.warehouseId, warehouses.id))
      .where(and(
        isNull(warehousesEquipment.deletedAt),
        isNull(warehouses.deletedAt),
        eq(warehouses.isActive, true),
        or(sql`${warehouses.equipmentType} <> 'lik'`, ...(allowedLikIds.length ? [inArray(warehouses.id, allowedLikIds)] : [])),
      ));
    const accessibleEquipmentIds = [...new Set(warehouseRows.map((row) => row.equipmentId))];
    if (!accessibleEquipmentIds.length) {
      return { metric, startDate: snapshotDate, endDate: snapshotDate, series: [] };
    }
    const [row] = await db.select({
      value: sql<string>`COALESCE(SUM(CAST(${equipments.currentBalanceTonnes} AS NUMERIC) + CAST(${equipments.pvkjBalanceTonnes} AS NUMERIC)), 0)::text`,
    })
      .from(equipments)
      .where(and(
        inArray(equipments.id, accessibleEquipmentIds),
        isNull(equipments.deletedAt),
        eq(equipments.isActive, "true"),
      ));
    return {
      metric,
      startDate: snapshotDate,
      endDate: snapshotDate,
      series: [{ label: snapshotDate, value: Number(row?.value ?? 0) }],
    };
  }

  if (metric.module === "exchange") {
    const conditions = and(
        eq(exchangeAdvanceCards.isActive, true),
        isNull(exchangeAdvanceCards.deletedAt),
        isNull(suppliers.deletedAt),
      );
    if (config.breakdownBy === "seller") {
      const rows = await db.select({
        label: suppliers.name,
        value: sql<string>`COALESCE(SUM(CAST(${exchangeAdvanceCards.currentBalance} AS NUMERIC)), 0)::text`,
      })
        .from(exchangeAdvanceCards)
        .innerJoin(suppliers, eq(exchangeAdvanceCards.sellerId, suppliers.id))
        .where(conditions)
        .groupBy(suppliers.name)
        .orderBy(suppliers.name);
      return {
        metric,
        startDate,
        endDate,
        series: rows.map((row) => ({ label: row.label, value: Number(row.value ?? 0) })),
      };
    }
    const [row] = await db.select({
      value: sql<string>`COALESCE(SUM(CAST(${exchangeAdvanceCards.currentBalance} AS NUMERIC)), 0)::text`,
    })
      .from(exchangeAdvanceCards)
      .innerJoin(suppliers, eq(exchangeAdvanceCards.sellerId, suppliers.id))
      .where(conditions);
    return {
      metric,
      startDate,
      endDate,
      series: [{ label: "Итого", value: Number(row?.value ?? 0) }],
    };
  }

  if (metric.module === "logistics"
    && (metric.key === "logistics.fleet_status" || metric.key === "logistics.fleet_load_by_carrier")) {
    const vehicles = await db.select({
      id: logisticsVehicles.id,
      carrierName: logisticsCarriers.name,
      regNumber: logisticsVehicles.regNumber,
      capacityTonnes: logisticsVehicles.capacityTonnes,
      capacityM3: logisticsVehicles.capacityM3,
    })
      .from(logisticsVehicles)
      .leftJoin(logisticsCarriers, eq(logisticsVehicles.carrierId, logisticsCarriers.id))
      .where(and(
        eq(logisticsVehicles.isActive, true),
        isNull(logisticsVehicles.deletedAt),
        config.vehicleIds?.length ? inArray(logisticsVehicles.id, config.vehicleIds) : undefined,
        config.carrierIds?.length ? inArray(logisticsVehicles.carrierId, config.carrierIds) : undefined,
      ));
    const vehicleIds = vehicles.map((vehicle) => vehicle.id);
    if (!vehicleIds.length) {
      return { metric, startDate, endDate, series: [] };
    }
    const periodEndExclusive = new Date(Date.parse(`${endDate}T00:00:00.000Z`) + 86_400_000)
      .toISOString().slice(0, 10);
    const [availability, units, routes] = await Promise.all([
      db.select({
        vehicleId: logisticsVehicleAvailability.vehicleId,
        type: logisticsVehicleAvailability.type,
        dateFrom: logisticsVehicleAvailability.dateFrom,
        dateTo: logisticsVehicleAvailability.dateTo,
      })
        .from(logisticsVehicleAvailability)
        .where(and(
          inArray(logisticsVehicleAvailability.vehicleId, vehicleIds),
          isNull(logisticsVehicleAvailability.deletedAt),
          sql`${logisticsVehicleAvailability.dateFrom} < ${periodEndExclusive}::date`,
          sql`${logisticsVehicleAvailability.dateTo} >= ${startDate}::date`,
        )),
      db.select({
        id: logisticsTransportUnits.id,
        vehicleId: logisticsTransportUnits.vehicleId,
        trailerId: logisticsTransportUnits.trailerId,
        trailerCapacityM3: logisticsTransportUnits.trailerCapacityM3,
      })
        .from(logisticsTransportUnits)
        .where(and(
          inArray(logisticsTransportUnits.vehicleId, vehicleIds),
          eq(logisticsTransportUnits.isActive, true),
          isNull(logisticsTransportUnits.deletedAt),
        )),
      db.select({
        id: logisticsPlanRoutes.id,
        transportUnitId: logisticsPlanRoutes.transportUnitId,
        cargoVolumeTonnes: logisticsPlanRoutes.cargoVolumeTonnes,
        dateStart: logisticsPlanRoutes.dateStart,
        dateEnd: logisticsPlanRoutes.dateEnd,
        periodFrom: logisticsPlanRoutes.periodFrom,
        periodTo: logisticsPlanRoutes.periodTo,
        averageDensity: logisticsMonthlySyncs.averageDensity,
      })
        .from(logisticsPlanRoutes)
        .leftJoin(logisticsMonthlySyncs, eq(logisticsPlanRoutes.syncId, logisticsMonthlySyncs.id))
        .where(and(
          eq(logisticsPlanRoutes.type, "route"),
          isNull(logisticsPlanRoutes.deletedAt),
          sql`COALESCE(${logisticsPlanRoutes.dateStart}, ${logisticsPlanRoutes.periodFrom}) < ${periodEndExclusive}::date`,
          sql`COALESCE(${logisticsPlanRoutes.dateEnd}, ${logisticsPlanRoutes.dateStart}, ${logisticsPlanRoutes.periodTo}, ${logisticsPlanRoutes.periodFrom}) >= ${startDate}::date`,
        )),
    ]);
    const currentRouteUnits = new Set(routes.map((route) => route.transportUnitId).filter((id): id is string => Boolean(id)));
    const unitsByVehicle = new Map<string, typeof units>();
    for (const unit of units) {
      if (!unit.vehicleId) continue;
      unitsByVehicle.set(unit.vehicleId, [...(unitsByVehicle.get(unit.vehicleId) ?? []), unit]);
    }
    const vehicleIdByUnitId = new Map(units.map((unit) => [unit.id, unit.vehicleId]));
    const availabilityByVehicle = new Map<string, typeof availability>();
    for (const row of availability) {
      if (!row.vehicleId) continue;
      availabilityByVehicle.set(row.vehicleId, [...(availabilityByVehicle.get(row.vehicleId) ?? []), row]);
    }
    const routesByVehicle = new Map<string, typeof routes>();
    for (const route of routes) {
      if (!route.transportUnitId) continue;
      const vehicleId = vehicleIdByUnitId.get(route.transportUnitId);
      if (!vehicleId) continue;
      routesByVehicle.set(vehicleId, [...(routesByVehicle.get(vehicleId) ?? []), route]);
    }
    if (metric.key === "logistics.fleet_load_by_carrier") {
      const [trailers, periodSyncs] = await Promise.all([
        db.select({
          id: logisticsTrailers.id,
          capacityTonnes: logisticsTrailers.capacityTonnes,
          capacityM3: logisticsTrailers.capacityM3,
        }).from(logisticsTrailers),
        db.select({
          averageDensity: logisticsMonthlySyncs.averageDensity,
        })
          .from(logisticsMonthlySyncs)
          .where(and(
            eq(logisticsMonthlySyncs.status, "active"),
            sql`COALESCE(${logisticsMonthlySyncs.periodFrom}, ${startDate}::timestamp) < ${periodEndExclusive}::date`,
            sql`COALESCE(${logisticsMonthlySyncs.periodTo}, ${endDate}::timestamp) >= ${startDate}::date`,
          ))
          .orderBy(desc(logisticsMonthlySyncs.createdAt)),
      ]);
      const trailersById = new Map(trailers.map((trailer) => [trailer.id, trailer]));
      const periodDensity = Number(periodSyncs[0]?.averageDensity);
      const carrierCounts = new Map<string, {
        vehicleCount: number;
        loadedVehicleCount: number;
        idleVehicleCount: number;
        repairVehicleCount: number;
        maintenanceVehicleCount: number;
        routeCount: number;
        occupiedHours: number;
        availableHours: number;
        usedCapacityTonnesHours: number;
        availableCapacityTonnesHours: number;
        repairUnavailableHours: number;
        maintenanceUnavailableHours: number;
        otherUnavailableHours: number;
        vehiclesWithoutCapacityCount: number;
        vehicles: Array<{
          id: string;
          regNumber: string;
          occupiedHours: number;
          availableHours: number;
          timeUtilizationPercent: number;
          capacityUtilizationPercent: number | null;
          capacityIssue: "capacity" | "density" | null;
          repairPeriods: Array<{ start: string; end: string }>;
          maintenancePeriods: Array<{ start: string; end: string }>;
        }>;
      }>();
      const period = inclusiveDateRange(startDate, endDate);
      if (!period) return { metric, startDate, endDate, series: [] };
      for (const vehicle of vehicles) {
        const carrier = vehicle.carrierName || "Без перевозчика";
        const row = carrierCounts.get(carrier) ?? {
          vehicleCount: 0,
          loadedVehicleCount: 0,
          idleVehicleCount: 0,
          repairVehicleCount: 0,
          maintenanceVehicleCount: 0,
          routeCount: 0,
          occupiedHours: 0,
          availableHours: 0,
          usedCapacityTonnesHours: 0,
          availableCapacityTonnesHours: 0,
          repairUnavailableHours: 0,
          maintenanceUnavailableHours: 0,
          otherUnavailableHours: 0,
          vehiclesWithoutCapacityCount: 0,
          vehicles: [],
        };
        row.vehicleCount += 1;
        const vehicleAvailability = availabilityByVehicle.get(vehicle.id) ?? [];
        const assignedUnits = unitsByVehicle.get(vehicle.id) ?? [];
        const vehicleRoutes = routesByVehicle.get(vehicle.id) ?? [];
        const repairIntervals = vehicleAvailability
          .filter((item) => item.type === "repair")
          .map((item) => inclusiveDateRange(item.dateFrom, item.dateTo))
          .filter((interval): interval is NonNullable<typeof interval> => interval !== null);
        const maintenanceIntervals = vehicleAvailability
          .filter((item) => item.type === "maintenance" || item.type === "to")
          .map((item) => inclusiveDateRange(item.dateFrom, item.dateTo))
          .filter((interval): interval is NonNullable<typeof interval> => interval !== null);
        const otherUnavailableIntervals = vehicleAvailability
          .filter((item) => item.type !== "repair" && item.type !== "maintenance" && item.type !== "to")
          .map((item) => inclusiveDateRange(item.dateFrom, item.dateTo))
          .filter((interval): interval is NonNullable<typeof interval> => interval !== null);
        const routeIntervals = vehicleRoutes.flatMap((route) => {
          const routeStart = route.dateStart ?? route.periodFrom;
          const routeEnd = route.dateEnd ?? route.dateStart ?? route.periodTo ?? route.periodFrom;
          if (!routeStart || !routeEnd) return [];
          const interval = inclusiveDateRange(routeStart, routeEnd);
          return interval
            ? [{ ...interval, cargoTonnes: Number(route.cargoVolumeTonnes ?? 0) }]
            : [];
        });
        const hasVolumeCapacity = assignedUnits.length
          ? assignedUnits.some((unit) => {
            const trailer = unit.trailerId ? trailersById.get(unit.trailerId) : undefined;
            const capacityM3 = Number(
              unit.trailerCapacityM3 ?? trailer?.capacityM3 ?? vehicle.capacityM3,
            );
            return Number.isFinite(capacityM3) && capacityM3 > 0;
          })
          : Number.isFinite(Number(vehicle.capacityM3)) && Number(vehicle.capacityM3) > 0;
        const trailerCapacities = assignedUnits.map((unit) => {
          const trailer = unit.trailerId ? trailersById.get(unit.trailerId) : undefined;
          const capacityTonnes = Number(trailer?.capacityTonnes);
          if (Number.isFinite(capacityTonnes) && capacityTonnes > 0) return capacityTonnes;
          const capacityM3 = Number(
            unit.trailerCapacityM3 ?? trailer?.capacityM3 ?? vehicle.capacityM3,
          );
          const routeDensity = vehicleRoutes
            .map((route) => Number(route.averageDensity))
            .find((density) => Number.isFinite(density) && density > 0);
          const density = routeDensity && routeDensity > 0 ? routeDensity : periodDensity;
          return Number.isFinite(capacityM3) && capacityM3 > 0
            && Number.isFinite(density) && density > 0
            ? capacityM3 * density
            : 0;
        }).filter((capacity) => capacity > 0);
        if (!assignedUnits.length) {
          const capacityM3 = Number(vehicle.capacityM3);
          const density = Number.isFinite(periodDensity) && periodDensity > 0 ? periodDensity : 0;
          if (capacityM3 > 0 && density > 0) trailerCapacities.push(capacityM3 * density);
        }
        const vehicleCapacityTonnes = Number(vehicle.capacityTonnes);
        const capacityTonnes = Number.isFinite(vehicleCapacityTonnes) && vehicleCapacityTonnes > 0
          ? vehicleCapacityTonnes
          : trailerCapacities.length
            ? Math.max(...trailerCapacities)
            : null;
        const capacityIssue = capacityTonnes === null
          ? hasVolumeCapacity ? "density" : "capacity"
          : null;
        const vehicleLoad = calculateFleetVehicleLoad({
          period,
          repairIntervals,
          maintenanceIntervals,
          otherUnavailableIntervals,
          routes: routeIntervals,
          capacityTonnes,
        });
        row.routeCount += new Set(vehicleRoutes.map((route) => route.id)).size;
        row.occupiedHours += vehicleLoad.occupiedHours;
        row.availableHours += vehicleLoad.availableHours;
        row.usedCapacityTonnesHours += vehicleLoad.usedCapacityTonnesHours;
        row.availableCapacityTonnesHours += vehicleLoad.availableCapacityTonnesHours;
        row.repairUnavailableHours += vehicleLoad.repairUnavailableHours;
        row.maintenanceUnavailableHours += vehicleLoad.maintenanceUnavailableHours;
        row.otherUnavailableHours += vehicleLoad.otherUnavailableHours;
        if (capacityIssue) row.vehiclesWithoutCapacityCount += 1;
        row.vehicles.push({
          id: vehicle.id,
          regNumber: vehicle.regNumber,
          occupiedHours: vehicleLoad.occupiedHours,
          availableHours: vehicleLoad.availableHours,
          timeUtilizationPercent: vehicleLoad.availableHours
            ? vehicleLoad.occupiedHours / vehicleLoad.availableHours * 100
            : 0,
          capacityUtilizationPercent: vehicleLoad.availableCapacityTonnesHours
            ? vehicleLoad.usedCapacityTonnesHours / vehicleLoad.availableCapacityTonnesHours * 100
            : null,
          capacityIssue,
          repairPeriods: vehicleAvailability
            .filter((item) => item.type === "repair")
            .map((item) => ({ start: item.dateFrom.slice(0, 10), end: item.dateTo.slice(0, 10) })),
          maintenancePeriods: vehicleAvailability
            .filter((item) => item.type === "maintenance" || item.type === "to")
            .map((item) => ({ start: item.dateFrom.slice(0, 10), end: item.dateTo.slice(0, 10) })),
        });
        if (repairIntervals.length) row.repairVehicleCount += 1;
        if (maintenanceIntervals.length) row.maintenanceVehicleCount += 1;
        if (!repairIntervals.length && !maintenanceIntervals.length) {
          if (vehicleLoad.hasRoute) row.loadedVehicleCount += 1;
          else row.idleVehicleCount += 1;
        }
        carrierCounts.set(carrier, row);
      }
      return {
        metric,
        startDate,
        endDate,
        series: [...carrierCounts].map(([label, counts]) => ({
          label,
          value: counts.availableHours ? counts.occupiedHours / counts.availableHours * 100 : 0,
          timeUtilizationPercent: counts.availableHours
            ? counts.occupiedHours / counts.availableHours * 100
            : 0,
          capacityUtilizationPercent: counts.availableCapacityTonnesHours
            ? counts.usedCapacityTonnesHours / counts.availableCapacityTonnesHours * 100
            : null,
          ...counts,
        })),
      };
    }
    const counts = new Map<string, number>();
    for (const vehicle of vehicles) {
      const inactiveType = (availabilityByVehicle.get(vehicle.id) ?? []).map((row) => row.type);
      const status = inactiveType.includes("repair")
        ? "Ремонт"
        : inactiveType.some((type) => type === "maintenance" || type === "to")
          ? "Техническое обслуживание"
          : inactiveType.length
            ? "Недоступна"
            : (unitsByVehicle.get(vehicle.id) ?? []).some((unit) => currentRouteUnits.has(unit.id))
              ? "На линии"
              : "Простаивает";
      const label = config.breakdownBy === "carrier"
        ? vehicle.carrierName || "Без перевозчика"
        : status;
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    return {
      metric,
      startDate,
      endDate,
      series: [...counts].map(([label, value]) => ({ label, value })),
    };
  }

  if (metric.module === "abroad") {
    const bucket = getBucketExpression(refuelingAbroad.refuelingDate, groupBy);
    const label = config.breakdownBy === "basis"
      ? sql<string>`COALESCE(${bases.name}, 'Без базы')`
      : sql<string>`to_char(${bucket}, 'YYYY-MM-DD')`;
    const group = config.breakdownBy === "basis" ? bases.name : bucket;
    const rows = await db.select({
      label,
      value: sql<string>`COALESCE(SUM(CAST(${refuelingAbroad.profitRub} AS NUMERIC)) / NULLIF(SUM(CAST(${refuelingAbroad.saleAmountRub} AS NUMERIC)), 0) * 100, 0)::text`,
      numerator: sql<string>`COALESCE(SUM(CAST(${refuelingAbroad.profitRub} AS NUMERIC)), 0)::text`,
      denominator: sql<string>`COALESCE(SUM(CAST(${refuelingAbroad.saleAmountRub} AS NUMERIC)), 0)::text`,
    })
      .from(refuelingAbroad)
      .leftJoin(bases, eq(refuelingAbroad.basisId, bases.id))
      .where(and(
        gte(refuelingAbroad.refuelingDate, startDate),
        lt(refuelingAbroad.refuelingDate, endExclusive),
        isNull(refuelingAbroad.deletedAt),
        eq(refuelingAbroad.isDraft, false),
      ))
      .groupBy(group)
      .orderBy(group);
    return {
      metric,
      startDate,
      endDate,
      series: rows.map((row) => ({
        label: row.label,
        value: Number(row.value ?? 0),
        numerator: Number(row.numerator ?? 0),
        denominator: Number(row.denominator ?? 0),
      })),
    };
  }

  if (metric.key === "logistics.weekly_plan_summary") {
    const routeFrom = sql`COALESCE(${logisticsPlanRoutes.dateStart}, ${logisticsPlanRoutes.periodFrom})`;
    const routeTo = sql`COALESCE(${logisticsPlanRoutes.dateEnd}, ${logisticsPlanRoutes.dateStart}, ${logisticsPlanRoutes.periodTo}, ${logisticsPlanRoutes.periodFrom})`;
    const routes = await db.select({
      id: logisticsPlanRoutes.id,
      transportUnitId: logisticsPlanRoutes.transportUnitId,
      from: logisticsPlanRoutes.fromEntityName,
      to: logisticsPlanRoutes.toEntityName,
      dateStart: logisticsPlanRoutes.dateStart,
      dateEnd: logisticsPlanRoutes.dateEnd,
      periodFrom: logisticsPlanRoutes.periodFrom,
      periodTo: logisticsPlanRoutes.periodTo,
      isUnplanned: logisticsPlanRoutes.isUnplanned,
      isLate: logisticsPlanRoutes.isLate,
      volume: logisticsPlanRoutes.cargoVolumeTonnes,
    })
      .from(logisticsPlanRoutes)
      .where(and(
        eq(logisticsPlanRoutes.type, "route"),
        isNull(logisticsPlanRoutes.deletedAt),
        sql`${routeFrom} < ${endExclusive}::date`,
        sql`${routeTo} >= ${startDate}::date`,
      ))
      .orderBy(logisticsPlanRoutes.dateStart)
      .limit(500);
    const plannedRoutes = routes.filter((route) => !route.isUnplanned);
    const plannedUnitIds = [...new Set(plannedRoutes
      .map((route) => route.transportUnitId)
      .filter((id): id is string => Boolean(id)))];
    const assignedVehicles = plannedUnitIds.length
      ? await db.select({ vehicleId: logisticsTransportUnits.vehicleId })
        .from(logisticsTransportUnits)
        .where(and(
          inArray(logisticsTransportUnits.id, plannedUnitIds),
          eq(logisticsTransportUnits.isActive, true),
          isNull(logisticsTransportUnits.deletedAt),
        ))
      : [];
    const loadedVehicleCount = new Set(assignedVehicles
      .map((unit) => unit.vehicleId)
      .filter((id): id is string => Boolean(id))).size;
    const unplannedRoutes = routes.filter((route) => route.isUnplanned).map((route) => ({
      label: `${route.from ?? "Откуда не указано"} → ${route.to ?? "Куда не указано"}`,
      periodStart: route.dateStart?.slice(0, 10) ?? route.periodFrom?.slice(0, 10) ?? null,
      periodEnd: route.dateEnd?.slice(0, 10) ?? route.periodTo?.slice(0, 10) ?? route.dateStart?.slice(0, 10) ?? null,
      isLate: Boolean(route.isLate)
        || Boolean((route.dateEnd ?? route.periodTo ?? route.dateStart ?? route.periodFrom)
          && (route.dateEnd ?? route.periodTo ?? route.dateStart ?? route.periodFrom)!.slice(0, 10) < snapshotDate),
    }));
    return {
      metric,
      startDate,
      endDate,
      series: [],
      weeklyPlanSummary: {
        loadedVehicleCount,
        plannedRouteCount: plannedRoutes.length,
        plannedVolumeTonnes: plannedRoutes.reduce((total, route) => total + Number(route.volume ?? 0), 0),
        unplannedRoutes,
      },
    };
  }

  if (metric.module === "logistics"
    && (metric.key.startsWith("logistics.plan_") || metric.key === "logistics.unplanned_route_count")) {
    const dateExpression = sql`COALESCE(${logisticsPlanRoutes.dateStart}, ${logisticsPlanRoutes.periodFrom})`;
    const dateEndExpression = sql`COALESCE(${logisticsPlanRoutes.dateEnd}, ${logisticsPlanRoutes.dateStart}, ${logisticsPlanRoutes.periodTo}, ${logisticsPlanRoutes.periodFrom})`;
    const bucket = getBucketExpression(dateExpression, groupBy);
    const conditions = [
      eq(logisticsPlanRoutes.type, "route"),
      isNull(logisticsPlanRoutes.deletedAt),
      sql`${dateExpression} < ${endExclusive}::date`,
      sql`${dateEndExpression} >= ${startDate}::date`,
    ];
    if (metric.key === "logistics.plan_route_count") {
      const rows = await db.select({
        label: sql<string>`to_char(${bucket}, 'YYYY-MM-DD')`,
        value: sql<string>`COUNT(*)::text`,
      })
        .from(logisticsPlanRoutes)
        .where(and(...conditions))
        .groupBy(bucket)
        .orderBy(bucket);
      return { metric, startDate, endDate, series: rows.map((row) => ({ label: row.label, value: Number(row.value ?? 0) })) };
    }
    if (metric.key === "logistics.plan_route_volume_tonnes") {
      const rows = await db.select({
        label: sql<string>`to_char(${bucket}, 'YYYY-MM-DD')`,
        value: sql<string>`COALESCE(SUM(CAST(${logisticsPlanRoutes.cargoVolumeTonnes} AS NUMERIC)), 0)::text`,
      })
        .from(logisticsPlanRoutes)
        .where(and(...conditions))
        .groupBy(bucket)
        .orderBy(bucket);
      return { metric, startDate, endDate, series: rows.map((row) => ({ label: row.label, value: Number(row.value ?? 0) })) };
    }
    const rows = await db.select({
      routeFrom: logisticsPlanRoutes.fromEntityName,
      routeTo: logisticsPlanRoutes.toEntityName,
      dateStart: logisticsPlanRoutes.dateStart,
      dateEnd: logisticsPlanRoutes.dateEnd,
      periodFrom: logisticsPlanRoutes.periodFrom,
      periodTo: logisticsPlanRoutes.periodTo,
      isLate: logisticsPlanRoutes.isLate,
    })
      .from(logisticsPlanRoutes)
      .where(and(...conditions, eq(logisticsPlanRoutes.isUnplanned, true)))
      .orderBy(logisticsPlanRoutes.dateStart)
      .limit(200);
    return {
      metric,
      startDate,
      endDate,
      series: rows.map((row) => ({
        label: `${row.routeFrom ?? "Откуда не указано"} → ${row.routeTo ?? "Куда не указано"}`,
        value: 1,
        periodStart: row.dateStart?.slice(0, 10) ?? row.periodFrom?.slice(0, 10) ?? null,
        periodEnd: row.dateEnd?.slice(0, 10) ?? row.periodTo?.slice(0, 10) ?? row.dateStart?.slice(0, 10) ?? null,
        isLate: Boolean(row.isLate)
          || Boolean((row.dateEnd ?? row.periodTo ?? row.dateStart ?? row.periodFrom)
            && (row.dateEnd ?? row.periodTo ?? row.dateStart ?? row.periodFrom)!.slice(0, 10) < snapshotDate),
      })),
    };
  }

  if (metric.module === "logistics") {
    const bucket = getBucketExpression(transportation.dealDate, groupBy);
    const valueExpression = metric.key === "logistics.delivery_count"
      ? sql`COUNT(*)`
      : metric.key === "logistics.margin_percent"
        ? sql`COALESCE(SUM(CAST(${transportation.profit} AS NUMERIC)) / NULLIF(SUM(CAST(${transportation.saleAmount} AS NUMERIC)), 0) * 100, 0)`
      : sql`COALESCE(SUM(CAST(${transportation.quantityTonnes} AS NUMERIC)), 0)`;
    const previousPeriod = getPreviousPeriod(startDate, endDate);
    const [rows, [previousTotals]] = await Promise.all([
      db.select({
        label: sql<string>`to_char(${bucket}, 'YYYY-MM-DD')`,
        value: sql<string>`${valueExpression}::text`,
        numerator: sql<string>`COALESCE(SUM(CAST(${transportation.profit} AS NUMERIC)), 0)::text`,
        denominator: sql<string>`COALESCE(SUM(CAST(${transportation.saleAmount} AS NUMERIC)), 0)::text`,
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
      series: rows.map((row) => ({
        label: row.label,
        value: Number(row.value ?? 0),
        ...(metric.key === "logistics.margin_percent"
          ? { numerator: Number(row.numerator ?? 0), denominator: Number(row.denominator ?? 0) }
          : {}),
      })),
      previousPeriod: {
        ...previousPeriod,
        value: Number(previousTotals?.value ?? 0),
        operationCount: Number(previousTotals?.operationCount ?? 0),
      },
    };
  }

  throw new Error("Unsupported custom dashboard metric module");
}
