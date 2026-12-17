import assert from "node:assert/strict";
import test from "node:test";
import {
  customWidgetConfigSchema,
  customWidgetDefinitionInputSchema,
  customWidgetSupportsBreakdown,
  customWidgetSupportsConfig,
  getCustomWidgetConfigValidationMessage,
  getCustomWidgetMetric,
  getCustomWidgetRecordSource,
} from "./custom-widget-contract";
import { hasWidgetPermissions } from "./dashboard-contract";

test("custom widget contract accepts pie charts and safe breakdowns", () => {
  assert.equal(customWidgetDefinitionInputSchema.safeParse({
    name: "Выручка по аэропортам",
    metricKey: "refueling.revenue",
    visualization: "pie",
    defaultConfig: { range: "month", breakdownBy: "basis" },
  }).success, true);
  assert.equal(customWidgetSupportsBreakdown(getCustomWidgetMetric("refueling.revenue")!, "basis"), true);
  assert.equal(customWidgetSupportsBreakdown(getCustomWidgetMetric("warehouse.stock_tonnes")!, "warehouse"), true);
  assert.equal(customWidgetSupportsBreakdown(getCustomWidgetMetric("warehouse.stock_tonnes")!, "basis"), false);
  assert.equal(customWidgetDefinitionInputSchema.safeParse({
    name: "Маржа по контрагентам",
    metricKey: "opt.margin_percent",
    visualization: "pie",
    defaultConfig: { range: "month", breakdownBy: "counterparty" },
  }).success, true);
  assert.equal(customWidgetDefinitionInputSchema.safeParse({
    name: "Показать остаток аванса",
    metricKey: "exchange.advance_balance",
    visualization: "kpi",
    defaultConfig: { breakdownBy: "seller" },
  }).success, true);
});

test("custom widget comparison periods require a valid bounded range", () => {
  assert.equal(customWidgetConfigSchema.safeParse({
    range: "custom",
    from: "2026-12-01",
    to: "2026-12-31",
    compareFrom: "2026-11-01",
    compareTo: "2026-11-30",
  }).success, true);
  assert.equal(customWidgetConfigSchema.safeParse({
    range: "custom",
    from: "2026-12-01",
    to: "2026-12-31",
    compareFrom: "2026-12-31",
  }).success, false);
  assert.equal(customWidgetConfigSchema.safeParse({
    range: "custom",
    from: "2026-12-01",
    to: "2026-12-31",
    compareFrom: "2025-01-01",
    compareTo: "2026-02-01",
  }).success, false);
});

test("delivery carrier comparison only allows route-based averages or counts", () => {
  const metric = getCustomWidgetMetric("builder.delivery")!;
  const validConfig = {
    builder: {
      dimension: "route",
      compareBy: "carrier",
      measure: "costPerTonne",
      aggregation: "average" as const,
      filters: [],
    },
  };
  assert.equal(customWidgetConfigSchema.safeParse(validConfig).success, true);
  assert.equal(customWidgetSupportsConfig(metric, "bar", validConfig), true);
  assert.equal(customWidgetSupportsConfig(metric, "table", {
    builder: { ...validConfig.builder, aggregation: "count", measure: undefined },
  }), true);
  assert.equal(customWidgetSupportsConfig(metric, "pie", validConfig), false);
  assert.equal(customWidgetSupportsConfig(metric, "bar", {
    builder: { ...validConfig.builder, dimension: "carrier" },
  }), false);
  assert.equal(customWidgetConfigSchema.safeParse({
    builder: { ...validConfig.builder, compareBy: "supplier" },
  }).success, false);
});

test("planning execution accepts up to ten unique airport filters", () => {
  const ids = Array.from({ length: 10 }, (_, index) => `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`);
  assert.equal(customWidgetConfigSchema.safeParse({ range: "month", basisIds: ids }).success, true);
  assert.equal(customWidgetConfigSchema.safeParse({ range: "month", basisIds: [...ids, "10000000-0000-4000-8000-000000000001"] }).success, false);
  assert.equal(customWidgetConfigSchema.safeParse({ range: "month", basisIds: [ids[0], ids[0]] }).success, false);
  assert.equal(customWidgetConfigSchema.safeParse({ range: "month", basisIds: ids.join(",") }).success, true);
  assert.equal(customWidgetConfigSchema.safeParse({
    visibleProfitDirections: "opt",
  }).success, true);
  assert.equal(customWidgetConfigSchema.safeParse({
    visibleProfitDirections: ["opt", "opt"],
  }).success, false);
  assert.equal(customWidgetSupportsBreakdown(getCustomWidgetMetric("planning.expense_execution_by_basis")!, "basis"), true);
  assert.equal(customWidgetSupportsBreakdown(getCustomWidgetMetric("planning.expense_execution_by_basis")!, "warehouse"), false);
  assert.equal(hasWidgetPermissions(
    [...getCustomWidgetMetric("planning.expense_execution_by_basis")!.requiredPermissions],
    ["planning.view", "warehouses.view"],
  ), true);
  assert.equal(hasWidgetPermissions(
    [...getCustomWidgetMetric("planning.expense_execution_by_basis")!.requiredPermissions],
    ["planning-logistics.view", "warehouses.view"],
  ), false);
});

test("fleet and counterparty selections are bounded and validation tells users how to fix setup", () => {
  const carrierId = "00000000-0000-4000-8000-000000000001";
  const vehicleId = "00000000-0000-4000-8000-000000000002";
  const counterpartyKey = "customer:00000000-0000-4000-8000-000000000003";
  assert.equal(customWidgetConfigSchema.safeParse({
    carrierIds: [carrierId],
    vehicleIds: [vehicleId],
    counterpartyKeys: [counterpartyKey],
  }).success, true);
  assert.equal(customWidgetConfigSchema.safeParse({
    carrierIds: [carrierId, carrierId],
  }).success, false);
  assert.equal(customWidgetConfigSchema.safeParse({
    counterpartyKeys: [counterpartyKey, counterpartyKey],
  }).success, false);

  assert.match(
    getCustomWidgetConfigValidationMessage(getCustomWidgetMetric("builder.opt")!, "bar", {}) ?? "",
    /показатель|группиров/i,
  );
  assert.match(
    getCustomWidgetConfigValidationMessage(getCustomWidgetMetric("records.opt")!, "bar", { visibleFields: ["date"] }) ?? "",
    /только таблиц/i,
  );
  assert.match(
    getCustomWidgetConfigValidationMessage(getCustomWidgetMetric("records.opt")!, "table", { visibleFields: ["privateField"] }) ?? "",
    /доступные поля/i,
  );
});

test("warehouse economics uses the selected dashboard period", () => {
  const metric = getCustomWidgetMetric("warehouse.monthly_stock_economics");
  assert.equal(metric?.periodType, "period");
  assert.equal(customWidgetDefinitionInputSchema.safeParse({
    name: "История склада",
    metricKey: "warehouse.monthly_stock_economics",
    visualization: "line",
    defaultConfig: {
      warehouseIds: ["00000000-0000-4000-8000-000000000001"],
      productTypes: ["kerosene", "pvkj"],
    },
  }).success, true);
  assert.equal(customWidgetConfigSchema.safeParse({
    range: "custom",
    from: "2026-12-01",
    to: "2026-12-31",
    productTypes: ["kerosene", "kerosene"],
  }).success, false);
  assert.equal(customWidgetConfigSchema.safeParse({
    range: "custom",
    from: "2026-12-01",
    to: "2026-12-31",
    warehouseIds: ["00000000-0000-4000-8000-000000000001"],
    productTypes: ["kerosene", "pvkj"],
    stockSeriesMode: "warehouse_product",
  }).success, true);
  assert.equal(customWidgetConfigSchema.safeParse({
    stockSeriesMode: "by-warehouse",
  }).success, false);
  assert.equal(customWidgetConfigSchema.safeParse({
    historyFrom: "2010-01-01",
    historyTo: "2026-12-31",
  }).success, false);
});

test("recent-record widgets expose only curated fields and bounded row counts", () => {
  const metric = getCustomWidgetMetric("records.opt")!;
  const validConfig = { rowLimit: 20, visibleFields: ["date", "buyer"] };
  assert.equal(customWidgetSupportsConfig(metric, "table", validConfig), true);
  assert.equal(customWidgetSupportsConfig(metric, "line", validConfig), false);
  assert.equal(customWidgetSupportsConfig(metric, "table", { ...validConfig, visibleFields: ["password"] }), false);
  assert.equal(customWidgetConfigSchema.safeParse({ rowLimit: 51, visibleFields: ["date"] }).success, false);
  assert.equal(customWidgetConfigSchema.safeParse({ rowLimit: "10", visibleFields: "date,buyer" }).success, true);

  const builderSourceKeys = [
    "builder.opt",
    "builder.refueling",
    "builder.warehouse",
    "builder.exchange_deals",
    "builder.abroad",
    "builder.movement",
    "builder.logistics",
    "builder.exchange_advances",
    "builder.prices",
    "builder.delivery",
  ];
  const recordSourceKeys = [
    "records.opt",
    "records.refueling",
    "records.warehouse",
    "records.planning",
    "records.exchange",
    "records.abroad",
    "records.logistics",
    "records.movement",
    "records.exchange_deals",
    "records.exchange_railway",
    "records.abroad_advances",
    "records.budget",
    "records.prices",
    "records.delivery",
    "records.lik_refueling",
    "records.lik_movement",
    "records.equipment",
  ];
  assert.deepEqual(builderSourceKeys.map((key) => getCustomWidgetMetric(key)?.key), builderSourceKeys);
  assert.deepEqual(recordSourceKeys.map((key) => getCustomWidgetRecordSource(key)?.key), recordSourceKeys);
  for (const [key, permission] of [
    ["builder.exchange_deals", "exchange-deals.view"],
    ["builder.abroad", "abroad.view"],
    ["builder.movement", "movement.view"],
    ["builder.logistics", "transportation.view"],
    ["builder.exchange_advances", "exchange-advances.view"],
    ["builder.prices", "prices.view"],
    ["builder.delivery", "delivery.view"],
    ["records.movement", "movement.view"],
    ["records.exchange_deals", "exchange-deals.view"],
    ["records.exchange_railway", "exchange-deals.view"],
    ["records.abroad_advances", "abroad.view"],
    ["records.budget", "budget.view"],
    ["records.prices", "prices.view"],
    ["records.delivery", "delivery.view"],
    ["records.lik_refueling", "lik-refueling.view"],
    ["records.lik_movement", "lik-movement.view"],
    ["records.equipment", "equipment.view"],
  ]) {
    const source = key.startsWith("builder.")
      ? getCustomWidgetMetric(key)!
      : getCustomWidgetRecordSource(key)!;
    assert.ok("fields" in source && source.fields.length > 0, `${key} must expose curated fields`);
    assert.ok(source.requiredPermissions.includes(permission), `${key} must require ${permission}`);
    assert.equal(hasWidgetPermissions([...source.requiredPermissions], []), false,
      `${key} must not be available without its permissions`);
    assert.equal(hasWidgetPermissions([...source.requiredPermissions], [...source.requiredPermissions]), true);
  }
  assert.equal(getCustomWidgetMetric("counterparties.margin_percent")?.requiredPermissions.includes("opt.view"), true);
  assert.equal(getCustomWidgetMetric("counterparties.margin_percent")?.requiredPermissions.includes("refueling.view"), true);
  assert.equal(getCustomWidgetMetric("counterparties.margin_percent")?.requiredPermissions.includes("counterparties.view"), true);
  assert.equal(getCustomWidgetMetric("records.finance"), undefined);
  assert.equal(getCustomWidgetMetric("records.reports"), undefined);
});

test("custom widget builders restrict dimensions, measures, operators, and filter values", () => {
  const metric = getCustomWidgetMetric("builder.opt")!;
  const base = {
    range: "custom" as const,
    from: "2026-01-01",
    to: "2026-01-31",
    builder: {
      dimension: "basis",
      measure: "amount",
      aggregation: "sum" as const,
      filters: [{ field: "buyer", operator: "contains" as const, value: "Example" }],
    },
  };
  assert.equal(customWidgetSupportsConfig(metric, "bar", base), true);
  assert.equal(customWidgetSupportsConfig(metric, "bar", {
    ...base,
    builder: { dimension: "date", measure: "volume", aggregation: "average", filters: [] },
  }), true);
  assert.equal(customWidgetSupportsConfig(metric, "bar", {
    ...base,
    builder: { ...base.builder, compareMeasures: ["profit"] },
  }), true);
  assert.equal(customWidgetSupportsConfig(metric, "line", {
    ...base,
    builder: { ...base.builder, compareMeasures: ["profit"] },
  }), true);
  assert.equal(customWidgetSupportsConfig(metric, "pie", {
    ...base,
    builder: { ...base.builder, compareMeasures: ["profit"] },
  }), false);
  assert.equal(customWidgetSupportsConfig(metric, "bar", {
    ...base,
    builder: { ...base.builder, compareMeasures: ["volume"] },
  }), false);
  assert.match(
    getCustomWidgetConfigValidationMessage(metric, "bar", {
      ...base,
      builder: { ...base.builder, compareMeasures: ["volume"] },
    }) ?? "",
    /одинаковыми единицами/i,
  );
  assert.equal(customWidgetSupportsConfig(metric, "bar", {
    ...base,
    builder: { ...base.builder, compareMeasures: ["profit", "volume"] },
  }), false);
  assert.equal(customWidgetSupportsConfig(metric, "bar", {
    ...base,
    builder: { ...base.builder, aggregation: "count", compareMeasures: ["profit"] },
  }), false);
  assert.equal(customWidgetConfigSchema.safeParse({
    builder: { ...base.builder, compareMeasures: ["profit", "profit"] },
  }).success, false);
  assert.equal(customWidgetSupportsConfig(metric, "bar", {
    ...base,
    builder: { dimension: "date", aggregation: "count", filters: [] },
  }), true);
  assert.equal(customWidgetSupportsConfig(metric, "bar", {
    ...base,
    builder: { ...base.builder, dimension: "sale_amount" },
  }), false);
  assert.equal(customWidgetSupportsConfig(metric, "bar", {
    ...base,
    builder: { ...base.builder, measure: "buyer" },
  }), false);
  assert.equal(customWidgetSupportsConfig(metric, "bar", {
    ...base,
    builder: {
      ...base.builder,
      filters: [{ field: "profit", operator: "gte", value: "1; DROP TABLE opt" }],
    },
  }), false);
  assert.equal(customWidgetSupportsConfig(metric, "bar", {
    ...base,
    builder: {
      ...base.builder,
      filters: [{ field: "date", operator: "eq", value: "2026-99-99" }],
    },
  }), false);
  assert.equal(customWidgetConfigSchema.safeParse({
    ...base,
    builder: {
      ...base.builder,
      filters: Array.from({ length: 9 }, () => ({ field: "buyer", operator: "eq", value: "x" })),
    },
  }).success, false);
  assert.equal(customWidgetConfigSchema.safeParse({
    ...base,
    table: "opt",
  }).success, false);
  assert.equal(customWidgetDefinitionInputSchema.safeParse({
    name: "ОПТ по базам",
    metricKey: metric.key,
    visualization: "bar",
    defaultConfig: base,
  }).success, true);
});

test("price and delivery builders restrict their aggregates and protect price currencies", () => {
  const prices = getCustomWidgetMetric("builder.prices")!;
  const delivery = getCustomWidgetMetric("builder.delivery")!;
  const priceConfig = {
    range: "custom" as const,
    from: "2026-01-01",
    to: "2026-01-31",
    builder: {
      dimension: "product",
      measure: "price",
      aggregation: "average" as const,
      filters: [
        { field: "currency", operator: "eq" as const, value: "RUB" },
        { field: "priceUnit", operator: "eq" as const, value: "tonne" },
      ],
    },
  };
  assert.equal(customWidgetSupportsConfig(prices, "bar", priceConfig), true);
  assert.equal(customWidgetSupportsConfig(prices, "bar", {
    ...priceConfig,
    builder: { ...priceConfig.builder, filters: [] },
  }), false);
  assert.equal(customWidgetSupportsConfig(prices, "bar", {
    ...priceConfig,
    builder: {
      ...priceConfig.builder,
      filters: [{ field: "currency", operator: "eq", value: "RUB" }],
    },
  }), false);
  assert.equal(customWidgetSupportsConfig(prices, "bar", {
    ...priceConfig,
    builder: { ...priceConfig.builder, aggregation: "sum" },
  }), false);
  assert.equal(customWidgetSupportsConfig(prices, "bar", {
    ...priceConfig,
    builder: { dimension: "currency", aggregation: "count", filters: [] },
  }), true);
  assert.equal(customWidgetSupportsConfig(prices, "bar", {
    ...priceConfig,
    builder: {
      dimension: "currency",
      measure: "price",
      aggregation: "average",
      filters: [{ field: "priceUnit", operator: "eq", value: "tonne" }],
    },
  }), true);
  assert.equal(customWidgetSupportsConfig(delivery, "bar", {
    ...priceConfig,
    builder: { dimension: "carrier", measure: "costPerTonne", aggregation: "average", filters: [] },
  }), true);
  assert.equal(customWidgetSupportsConfig(delivery, "bar", {
    ...priceConfig,
    builder: { dimension: "carrier", measure: "costPerTonne", aggregation: "sum", filters: [] },
  }), false);
});
