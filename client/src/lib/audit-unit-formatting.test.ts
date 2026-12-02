import assert from "node:assert/strict";
import test from "node:test";
import {
  formatPricePerTonne,
  formatTonnes,
} from "@shared/units";
import {
  computeChanges,
  formatValue,
  getAuditActorLabel,
  getEntitySummary,
  isFieldVisible,
} from "./audit-helpers";
import { getFieldLabel } from "./field-labels";

test("audit shows legacy kilogram quantities as tonnes", () => {
  assert.equal(formatValue("1234.56789", "quantityKg"), formatTonnes(1.23456789));
});

test("audit displays explicit tonne quantities without converting twice", () => {
  assert.equal(formatValue("1.23456", "quantityTonnes"), formatTonnes(1.23456));
});

test("audit displays explicit per-tonne prices with two decimals", () => {
  for (const field of [
    "purchasePricePerTonne",
    "salePricePerTonne",
    "purchasePriceUsdPerTonne",
    "purchasePriceRubPerTonne",
    "salePriceUsdPerTonne",
    "salePriceRubPerTonne",
    "deliveryTariffPerTonne",
    "agentFeeRatePerTonne",
  ]) {
    assert.equal(
      formatValue("1234.567", field),
      formatPricePerTonne(1234.567),
    );
  }
});

test("legacy foreign prices convert to per-tonne values using the deal input unit", () => {
  const litreSnapshot = { inputMode: "liters", density: "0.8" };
  assert.equal(
    formatValue("8", "purchasePriceUsd", null, litreSnapshot),
    formatPricePerTonne(10000),
  );
  assert.equal(
    formatValue("8", "salePriceRub", null, litreSnapshot),
    formatPricePerTonne(10000),
  );
  assert.equal(
    formatValue("8", "purchasePriceUsd", null, { inputMode: "kg" }),
    formatPricePerTonne(8000),
  );
});

test("audit shows per-kilogram rates as two-decimal per-tonne prices", () => {
  assert.equal(
    formatValue("1.234567", "costPerKg"),
    formatPricePerTonne(1234.567),
  );
  assert.equal(
    formatValue("0.025", "agentFeeRate"),
    formatPricePerTonne(25),
  );
  assert.equal(
    formatValue("2.5", "otherServiceValue", null, { otherServiceType: "per_kg" }),
    formatPricePerTonne(2500),
  );
});

test("audit converts both structured and legacy text price snapshots", () => {
  assert.equal(
    formatValue(
      ['{"price":1.2345}', '{"price":2.5}'],
      "priceValues",
      null,
      { priceUnit: "kg" },
    ),
    `${formatPricePerTonne(1234.5)}, ${formatPricePerTonne(2500)}`,
  );
  assert.equal(
    formatValue("1.2345, 2.5", "priceValues", null, { priceUnit: "kg" }),
    `${formatPricePerTonne(1234.5)}, ${formatPricePerTonne(2500)}`,
  );
  assert.equal(
    formatValue("1.2345", "priceValues", null, { priceUnit: "liter" }),
    formatPricePerTonne(1.2345),
  );
  assert.equal(
    formatValue("1.2345", "priceValues", null, { priceUnit: "per_liter" }),
    formatPricePerTonne(1.2345),
  );
});

test("audit converts old service summaries while preserving explicit tonne summaries", () => {
  assert.equal(
    formatValue("Услуга: 0.001 (за кг)", "services"),
    `Услуга: ${formatPricePerTonne(1)} (за т)`,
  );
  assert.equal(
    formatValue(
      "Базис: сервис: 0.01, ПВКЖ: 0.02, агент: 0.03",
      "basisPrices",
    ),
    `Базис: сервис: ${formatPricePerTonne(10)} ₽/т, ПВКЖ: ${formatPricePerTonne(20)} ₽/т, агент: ${formatPricePerTonne(30)} ₽/т`,
  );
  assert.equal(formatValue("kg", "priceUnit"), "За тонну");
});

test("logistics route history summary shows the scenario, period, and density change", () => {
  const summary = getEntitySummary(
    {
      operation: "CREATE",
      newData: {
        fromEntityName: "База А",
        toEntityName: "Склад Б",
        periodFrom: "2026-10-01",
        periodTo: "2026-10-31",
        scenarioId: "scenario-id",
      },
      entityMeta: {
        "scenario-id": "Сценарий А",
        __auditNote: "Плотность сценария: 0.800 → 0.900 т/м³",
      },
    } as any,
    "logistics_plan_routes",
  );

  assert.match(summary ?? "", /База А/);
  assert.match(summary ?? "", /Склад Б/);
  assert.match(summary ?? "", /Сценарий А/);
  assert.match(summary ?? "", /01\.10\.26–31\.10\.26/);
  assert.match(summary ?? "", /0\.800 → 0\.900 т\/м³/);
});

test("warehouse audit shows exact 1C IDs and hides calculated stock fields", () => {
  const oldId = "00000000-0000-4000-8000-000000000001";
  const newId = "00000000-0000-4000-8000-000000000002";
  const changes = computeChanges(
    {
      operation: "UPDATE",
      oldData: {
        id1c: oldId,
        baseIds: ["base-old"],
        equipmentType: "common",
        currentBalanceTonnes: "10.00000",
        averageCostPerTonne: "123.450000",
      },
      newData: {
        id1c: newId,
        baseIds: ["base-new"],
        equipmentType: "lik",
        currentBalanceTonnes: "12.00000",
        averageCostPerTonne: "234.560000",
      },
      changedFields: [
        "id1c",
        "baseIds",
        "equipmentType",
        "currentBalanceTonnes",
        "averageCostPerTonne",
      ],
    } as any,
    "warehouses",
  );

  assert.deepEqual(
    changes.map((change) => change.field),
    ["id1c", "baseIds", "equipmentType"],
  );
  assert.equal(changes.find((change) => change.field === "id1c")?.isFK, false);
  assert.equal(formatValue(oldId, "id1c"), oldId);
  assert.equal(formatValue(newId, "id1c"), newId);
  assert.equal(getFieldLabel("warehouses", "id1c"), "ID 1С");
  assert.equal(getFieldLabel("warehouses", "baseIds"), "Базисы");
  assert.equal(getFieldLabel("warehouses", "services"), "Услуги склада");
  assert.equal(getFieldLabel("warehouses", "isPinned"), "Закреплён сверху");
  assert.equal(isFieldVisible("warehouses", "isPinned"), true);
  assert.equal(isFieldVisible("warehouses", "currentBalanceTonnes"), false);
  assert.equal(isFieldVisible("warehouses", "averageCostPerTonne"), false);
});

test("warehouse conflict cleanup is visible and names the 1C reference", () => {
  const changes = computeChanges(
    {
      operation: "UPDATE",
      oldData: { supplier1cConflictId: "00000000-0000-0000-0000-000000000000" },
      newData: { supplier1cConflictId: null },
      changedFields: ["supplier1cConflictId"],
    } as any,
    "warehouses",
  );

  assert.equal(changes.length, 1);
  assert.equal(changes[0].label, "ID поставщика 1С без привязки");
  assert.equal(changes[0].isFK, false);
  assert.equal(formatValue(changes[0].oldVal, changes[0].field), "Нулевой ID 1С");
  assert.equal(formatValue(changes[0].newVal, changes[0].field), "Не задано");
  assert.equal(isFieldVisible("warehouses", "supplier1cConflictId"), true);
});

test("audit actor label uses the related user when older rows lack a saved name", () => {
  assert.equal(
    getAuditActorLabel({
      userName: null,
      user: { id: "user-1", firstName: "Иван", lastName: "Петров", email: "ivan@example.test" },
    } as any),
    "Иван Петров",
  );
  assert.equal(
    getAuditActorLabel({ userName: null, user: null } as any),
    "Неизвестно",
  );
});

test("warehouse storage-cost audit preserves six decimal places", () => {
  const changes = computeChanges(
    {
      operation: "UPDATE",
      oldData: { storageCost: "1.123456" },
      newData: { storageCost: "1.123457" },
      changedFields: ["storageCost"],
    } as any,
    "warehouses",
  );

  assert.equal(changes.length, 1);
  assert.equal(formatValue("1.123456", "storageCost"), "1,123456");
  assert.equal(formatValue("1.123457", "storageCost"), "1,123457");
});
