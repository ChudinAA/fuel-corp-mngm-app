import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import pg from "pg";

const { Pool } = pg;
const baseUrl = process.env.E2E_BASE_URL;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
let sessionCookie;

after(async () => {
  await pool.end();
});

async function api(path, { method = "GET", body, expectedStatus = 200 } = {}) {
  const response = await fetch(new URL(path, baseUrl), {
    method,
    headers: {
      ...(sessionCookie ? { Cookie: sessionCookie } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const setCookie = response.headers.get("set-cookie");
  if (setCookie) sessionCookie = setCookie.split(";", 1)[0];
  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  assert.equal(
    response.status,
    expectedStatus,
    `${method} ${path}: expected ${expectedStatus}, received ${response.status}: ${text}`,
  );
  return data;
}

async function assertNomenclatureRequiredOnCreate(path, body) {
  const response = await api(path, {
    method: "POST",
    body,
    expectedStatus: 400,
  });
  assert.equal(response.message, "Выберите номенклатуру", `${path} create guard`);
}

async function getInventory(warehouseId, equipmentId) {
  const [warehouse, equipment] = await Promise.all([
    pool.query(
      `SELECT current_balance_tonnes, pvkj_balance_tonnes
       FROM warehouses WHERE id = $1`,
      [warehouseId],
    ),
    pool.query(
      `SELECT current_balance_tonnes, pvkj_balance_tonnes FROM equipments WHERE id = $1`,
      [equipmentId],
    ),
  ]);
  const warehouseRow = warehouse.rows[0];
  return {
    warehouseKerosene: Number(warehouseRow?.current_balance_tonnes),
    warehousePvkj: Number(warehouseRow?.pvkj_balance_tonnes),
    equipmentKerosene: Number(equipment.rows[0]?.current_balance_tonnes),
    equipmentPvkj: Number(equipment.rows[0]?.pvkj_balance_tonnes),
  };
}

async function latestAuditId(entityType, entityId, operation = "DELETE") {
  // Middleware audit writes finish asynchronously after the HTTP response.
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const result = await pool.query(
      `SELECT id FROM audit_log
       WHERE entity_type = $1 AND entity_id = $2 AND operation = $3
       ORDER BY created_at DESC, id DESC
       LIMIT 1`,
      [entityType, entityId, operation],
    );
    if (result.rows[0]?.id) return result.rows[0].id;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.fail(`Timed out waiting for ${operation} audit row for ${entityType}:${entityId}`);
}

async function waitForAuditOperations(entityType, entityId, operations) {
  const expected = new Set(operations);
  const deadline = Date.now() + 10_000;
  let found = new Set();
  while (Date.now() < deadline) {
    const result = await pool.query(
      `SELECT operation FROM audit_log
       WHERE entity_type = $1 AND entity_id = $2`,
      [entityType, entityId],
    );
    found = new Set(result.rows.map((row) => row.operation));
    if ([...expected].every((operation) => found.has(operation))) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.fail(
    `Audit history for ${entityType}:${entityId} is missing ${[...expected]
      .filter((operation) => !found.has(operation))
      .join(", ")}`,
  );
}

async function getStock(table, id, productType = "kerosene") {
  assert.ok(
    table === "warehouses" || table === "equipments",
    `unsupported stock table: ${table}`,
  );
  assert.ok(
    productType === "kerosene" || productType === "pvkj",
    `unsupported stock product: ${productType}`,
  );
  const quantityColumn =
    productType === "pvkj" ? "pvkj_balance_tonnes" : "current_balance_tonnes";
  const costColumn =
    productType === "pvkj"
      ? "pvkj_average_cost_per_tonne"
      : "average_cost_per_tonne";
  const result = await pool.query(
    `SELECT ${quantityColumn} AS current_balance_tonnes,
            ${costColumn} AS average_cost_per_tonne
     FROM ${table} WHERE id = $1`,
    [id],
  );
  assert.ok(result.rows[0], `${table} stock record exists`);
  return {
    quantityTonnes: Number(result.rows[0].current_balance_tonnes),
    averageCostPerTonne: Number(result.rows[0].average_cost_per_tonne),
  };
}

function assertStock(actual, quantityTonnes, averageCostPerTonne, label) {
  assert.ok(
    Math.abs(actual.quantityTonnes - quantityTonnes) < 0.000001,
    `${label} tonne balance: expected ${quantityTonnes}, received ${actual.quantityTonnes}`,
  );
  assert.ok(
    Math.abs(actual.averageCostPerTonne - averageCostPerTonne) < 0.011,
    `${label} average cost per tonne: expected ${averageCostPerTonne}, received ${actual.averageCostPerTonne}`,
  );
}

async function waitForCompletedQueue(
  table,
  ownerColumn,
  ownerId,
  productType,
  { requireTask = true } = {},
) {
  const deadline = Date.now() + 45_000;
  let rows = [];
  while (Date.now() < deadline) {
    const result = await pool.query(
      `SELECT status FROM ${table}
       WHERE ${ownerColumn} = $1 AND product_type = $2
       ORDER BY created_at`,
      [ownerId, productType],
    );
    rows = result.rows;
    assert.ok(
      !rows.some((row) => row.status === "failed"),
      `${table} has no failed recalculation tasks`,
    );
    if (rows.length === 0 && !requireTask) return rows;
    if (rows.length > 0 && rows.every((row) => row.status === "completed")) {
      return rows;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  assert.fail(
    `Timed out waiting for ${table} recalculation; last states: ${JSON.stringify(rows)}`,
  );
}

function makeRefuelingDeal({
  productType,
  date,
  supplierId,
  buyerId,
  warehouseId,
  equipmentId,
  nomenclatureId,
  quantityTonnes,
  purchasePricePerTonne,
  salePricePerTonne,
}) {
  const purchaseAmount = quantityTonnes * purchasePricePerTonne;
  const saleAmount = quantityTonnes * salePricePerTonne;
  return {
    refuelingDate: date,
    productType,
    supplierId,
    buyerId,
    nomenclatureId,
    warehouseId: warehouseId ?? null,
    equipmentId: equipmentId ?? null,
    equipmentType: "common",
    inputMode: "tonnes",
    quantityTonnes,
    purchasePricePerTonne,
    purchaseAmount,
    salePricePerTonne,
    saleAmount,
    profit: saleAmount - purchaseAmount,
    isDraft: false,
    isAgentFeeEnabled: true,
    isOtherServiceEnabled: true,
  };
}

function assertDealEconomics(deals) {
  for (const deal of deals) {
    const enabledAgentFee =
      deal.isAgentFeeEnabled === false ? 0 : Number(deal.agentFee || 0);
    const enabledOtherFee =
      deal.isOtherServiceEnabled === false
        ? 0
        : Number(deal.otherServiceFee || 0);
    const expectedProfit =
      Number(deal.saleAmount || 0) -
      Number(deal.purchaseAmount || 0) -
      enabledAgentFee -
      enabledOtherFee;
    assert.ok(
      Math.abs(Number(deal.profit || 0) - expectedProfit) < 0.011,
      `profit reconciles for ${deal.productType}`,
    );
  }
}

test("authenticated refueling and OPT flows reconcile inventory, audit, and retroactive changes", async () => {
  assert.ok(baseUrl, "E2E_BASE_URL is required");
  assert.ok(process.env.E2E_ADMIN_EMAIL, "E2E_ADMIN_EMAIL is required");
  assert.ok(process.env.E2E_ADMIN_PASSWORD, "E2E_ADMIN_PASSWORD is required");

  const unauthorized = await api("/api/auth/user", { expectedStatus: 401 });
  assert.equal(unauthorized.message, "Не авторизован");

  const registered = await api("/api/auth/register", {
    method: "POST",
    expectedStatus: 201,
    body: {
      email: process.env.E2E_ADMIN_EMAIL,
      password: process.env.E2E_ADMIN_PASSWORD,
      confirmPassword: process.env.E2E_ADMIN_PASSWORD,
      firstName: "Critical",
      lastName: "Flow",
    },
  });
  assert.equal(registered.role?.name, "Админ");
  assert.ok(sessionCookie, "registration establishes an HTTP session");

  await api("/api/auth/logout", { method: "POST" });
  sessionCookie = undefined;
  const loggedIn = await api("/api/auth/login", {
    method: "POST",
    body: {
      email: process.env.E2E_ADMIN_EMAIL,
      password: process.env.E2E_ADMIN_PASSWORD,
    },
  });
  assert.equal(loggedIn.role?.name, "Админ");

  const draftDate = new Date().toISOString();
  const unresolvedId = "00000000-0000-4000-8000-000000000001";
  const missingNomenclatureDraft = {
    isDraft: true,
    productType: "kerosene",
    nomenclatureId: null,
  };
  await assertNomenclatureRequiredOnCreate("/api/opt", {
    ...missingNomenclatureDraft,
    supplierId: unresolvedId,
    buyerId: unresolvedId,
    dealDate: draftDate,
  });
  await assertNomenclatureRequiredOnCreate("/api/refueling", {
    ...missingNomenclatureDraft,
    supplierId: unresolvedId,
    buyerId: unresolvedId,
    refuelingDate: draftDate,
    equipmentType: "common",
  });
  await assertNomenclatureRequiredOnCreate("/api/refueling/bulk", {
    deals: [
      {
        ...missingNomenclatureDraft,
        supplierId: unresolvedId,
        buyerId: unresolvedId,
        refuelingDate: draftDate,
        equipmentType: "common",
      },
    ],
  });
  await assertNomenclatureRequiredOnCreate("/api/refueling-abroad", {
    ...missingNomenclatureDraft,
    supplierId: unresolvedId,
    buyerId: unresolvedId,
    refuelingDate: draftDate,
    currency: "USD",
  });
  await assertNomenclatureRequiredOnCreate("/api/movement", {
    ...missingNomenclatureDraft,
    movementDate: draftDate,
    movementType: "transfer",
    toWarehouseId: unresolvedId,
    quantityTonnes: 1,
  });
  await assertNomenclatureRequiredOnCreate("/api/equipment-movement", {
    ...missingNomenclatureDraft,
    movementDate: draftDate,
    movementType: "transfer",
  });
  await assertNomenclatureRequiredOnCreate("/api/transportation", {
    ...missingNomenclatureDraft,
    buyerId: unresolvedId,
    dealDate: draftDate,
  });

  let deliveryCarrierId;
  let deliveryCostId;
  try {
    deliveryCarrierId = (
      await pool.query(
        `INSERT INTO logistics_carriers (name)
         VALUES ($1)
         RETURNING id`,
        [`Critical delivery carrier ${randomUUID()}`],
      )
    ).rows[0].id;

    const deliveryCost = await api("/api/delivery-costs", {
      method: "POST",
      expectedStatus: 201,
      body: {
        carrierId: deliveryCarrierId,
        fromEntityType: "base",
        fromEntityId: "00000000-0000-4000-8000-000000000001",
        fromLocation: "Critical source",
        toEntityType: "base",
        toEntityId: "00000000-0000-4000-8000-000000000002",
        toLocation: "Critical destination",
        costPerTonne: "12345.67",
      },
    });
    deliveryCostId = deliveryCost.id;
    assert.equal(Number(deliveryCost.costPerTonne), 12345.67);

    let storedDeliveryCost = await pool.query(
      `SELECT cost_per_tonne
       FROM delivery_cost WHERE id = $1`,
      [deliveryCostId],
    );
    assert.equal(Number(storedDeliveryCost.rows[0].cost_per_tonne), 12345.67);

    const tonneEdit = await api(`/api/delivery-costs/${deliveryCostId}`, {
      method: "PATCH",
      body: { costPerTonne: "250" },
    });
    assert.equal(Number(tonneEdit.costPerTonne), 250);
    storedDeliveryCost = await pool.query(
      `SELECT cost_per_tonne
       FROM delivery_cost WHERE id = $1`,
      [deliveryCostId],
    );
    assert.equal(Number(storedDeliveryCost.rows[0].cost_per_tonne), 250);

    const fetchedDeliveryCost = await api(
      `/api/delivery-costs/${deliveryCostId}`,
    );
    assert.equal(Number(fetchedDeliveryCost.costPerTonne), 250);
  } finally {
    if (deliveryCostId) {
      await pool.query("DELETE FROM delivery_cost WHERE id = $1", [
        deliveryCostId,
      ]);
    }
    if (deliveryCarrierId) {
      await pool.query("DELETE FROM logistics_carriers WHERE id = $1", [
        deliveryCarrierId,
      ]);
    }
  }

  const foreignDraftUnit = (
    await pool.query(
      `INSERT INTO units_of_measure (short_name, full_name)
       VALUES ($1, $2) RETURNING id`,
      [`critical-${randomUUID()}`, "Critical test unit"],
    )
  ).rows[0];
  const foreignDraftNomenclature = (
    await pool.query(
      `INSERT INTO nomenclature (product_type, name, unit_id)
       VALUES ('kerosene', $1, $2) RETURNING id`,
      [`Critical foreign draft ${randomUUID()}`, foreignDraftUnit.id],
    )
  ).rows[0];
  const pvkjNomenclature = (
    await pool.query(
      `INSERT INTO nomenclature (product_type, name, unit_id)
       VALUES ('pvkj', $1, $2) RETURNING id`,
      [`Critical PVKJ ${randomUUID()}`, foreignDraftUnit.id],
    )
  ).rows[0];
  const serviceNomenclature = (
    await pool.query(
      `INSERT INTO nomenclature (product_type, name, unit_id)
       VALUES ('service', $1, $2) RETURNING id`,
      [`Critical service ${randomUUID()}`, foreignDraftUnit.id],
    )
  ).rows[0];
  const nomenclatureIdByProductType = {
    kerosene: foreignDraftNomenclature.id,
    pvkj: pvkjNomenclature.id,
    service: serviceNomenclature.id,
  };
  const makeValidRefuelingDeal = (deal) => {
    const nomenclatureId = nomenclatureIdByProductType[deal.productType];
    assert.ok(nomenclatureId, `fixture nomenclature exists for ${deal.productType}`);
    return makeRefuelingDeal({
      ...deal,
      nomenclatureId,
    });
  };
  const foreignDraft = await api("/api/refueling-abroad", {
    method: "POST",
    expectedStatus: 201,
    body: {
      isDraft: true,
      productType: "kerosene",
      nomenclatureId: foreignDraftNomenclature.id,
      inputMode: "tonnes",
      quantityTonnes: 0.01234,
      density: 0.8,
      purchasePriceUsdPerTonne: 20000,
      purchasePriceRubPerTonne: 1600000,
      salePriceUsdPerTonne: 25000,
      salePriceRubPerTonne: 2000000,
      purchaseAmountUsd: 246.8,
      purchaseAmountRub: 19744,
      saleAmountUsd: 308.5,
      saleAmountRub: 24680,
    },
  });
  assert.equal(Number(foreignDraft.quantityTonnes), 0.01234);
  assert.equal(foreignDraft.inputMode, "tonnes");
  assert.ok(Math.abs(foreignDraft.purchasePriceUsdPerTonne - 20000) < 0.001);
  assert.ok(Math.abs(foreignDraft.purchasePriceRubPerTonne - 1600000) < 0.001);
  const fetchedForeignDraft = await api(`/api/refueling-abroad/${foreignDraft.id}`);
  assert.equal(Number(fetchedForeignDraft.quantityTonnes), 0.01234);
  const storedForeignDraft = await pool.query(
    `SELECT quantity_tonnes, input_mode,
            purchase_price_usd_per_tonne, purchase_price_rub_per_tonne,
            product_type, nomenclature_id
     FROM refueling_abroad WHERE id = $1`,
    [foreignDraft.id],
  );
  assert.equal(Number(storedForeignDraft.rows[0].quantity_tonnes), 0.01234);
  assert.equal(storedForeignDraft.rows[0].input_mode, "tonnes");
  assert.equal(
    Number(storedForeignDraft.rows[0].purchase_price_usd_per_tonne),
    20000,
  );
  assert.equal(
    Number(storedForeignDraft.rows[0].purchase_price_rub_per_tonne),
    1600000,
  );
  assert.equal(storedForeignDraft.rows[0].product_type, "kerosene");
  assert.equal(
    storedForeignDraft.rows[0].nomenclature_id,
    foreignDraftNomenclature.id,
  );

  const foreignId = foreignDraft.id;
  const intermediaryUrl = `/api/refueling-abroad/${foreignId}/intermediaries`;
  const exchangeRatesUrl = `/api/refueling-abroad/${foreignId}/chain-exchange-rates`;
  const bankCommissionsUrl = `/api/refueling-abroad/${foreignId}/chain-bank-commissions`;

  const initialIntermediaries = [{
    orderIndex: 0,
    commissionFormula: "fixed",
    manualCommissionUsd: 12,
    commissionUsd: 12,
    commissionRub: 960,
    notes: "initial intermediary chain",
  }];
  const replacementIntermediaries = [{
    ...initialIntermediaries[0],
    manualCommissionUsd: 15,
    commissionUsd: 15,
    commissionRub: 1200,
    notes: "replacement intermediary chain",
  }];
  const initialExchangeRates = [{
    chainPosition: 0,
    fromCurrencyCode: "USD",
    toCurrencyCode: "EUR",
    rate: 0.91,
    rateDate: "2026-10-01",
    notes: "initial exchange-rate chain",
  }];
  const replacementExchangeRates = [{
    ...initialExchangeRates[0],
    rate: 0.92,
    notes: "replacement exchange-rate chain",
  }];
  const initialBankCommissions = [{
    chainPosition: 0,
    commissionType: "percent",
    percent: 1.25,
    minValue: 4,
    bankName: "Initial bank",
    notes: "initial bank commission chain",
  }];
  const replacementBankCommissions = [{
    ...initialBankCommissions[0],
    percent: 1.5,
    minValue: 5,
    bankName: "Replacement bank",
    notes: "replacement bank commission chain",
  }];

  for (const [url, initial, replacement, field] of [
    [intermediaryUrl, initialIntermediaries, replacementIntermediaries, "intermediaries"],
    [exchangeRatesUrl, initialExchangeRates, replacementExchangeRates, "chainExchangeRates"],
    [bankCommissionsUrl, initialBankCommissions, replacementBankCommissions, "bankCommissions"],
  ]) {
    const assertReplacementValues = (items, label) => {
      assert.equal(items.length, 1, `${field} ${label} contains one row`);
      assert.equal(items[0].notes, replacement[0].notes);
      if (field === "intermediaries") {
        assert.equal(Number(items[0].manualCommissionUsd), replacement[0].manualCommissionUsd);
        assert.equal(Number(items[0].commissionUsd), replacement[0].commissionUsd);
        assert.equal(Number(items[0].commissionRub), replacement[0].commissionRub);
      } else if (field === "chainExchangeRates") {
        assert.equal(items[0].fromCurrencyCode, replacement[0].fromCurrencyCode);
        assert.equal(items[0].toCurrencyCode, replacement[0].toCurrencyCode);
        assert.equal(Number(items[0].rate), replacement[0].rate);
      } else {
        assert.equal(items[0].bankName, replacement[0].bankName);
        assert.equal(Number(items[0].percent), replacement[0].percent);
        assert.equal(Number(items[0].minValue), replacement[0].minValue);
      }
    };

    await api(url, { method: "PUT", body: initial });
    await api(url, { method: "PUT", body: replacement });
    const savedReplacement = await api(url);
    assertReplacementValues(savedReplacement, "replacement");

    await waitForAuditOperations("aircraft_refueling_abroad", foreignId, ["UPDATE"]);
    const successfulAudit = await pool.query(
      `SELECT old_data, new_data FROM audit_log
       WHERE entity_type = 'aircraft_refueling_abroad'
         AND entity_id = $1 AND operation = 'UPDATE'
         AND new_data ? $2
       ORDER BY created_at DESC, id DESC LIMIT 1`,
      [foreignId, field],
    );
    assert.ok(successfulAudit.rows[0], `${field} successful replacement is audited`);
    assert.match(
      JSON.stringify(successfulAudit.rows[0].new_data),
      /replacement/,
      `${field} audit contains the replacement value`,
    );

    const auditCountBeforeFailure = await pool.query(
      `SELECT COUNT(*)::int AS count FROM audit_log
       WHERE entity_type = 'aircraft_refueling_abroad'
         AND entity_id = $1 AND operation = 'UPDATE' AND new_data ? $2`,
      [foreignId, field],
    );
    const invalidReplacement = field === "intermediaries"
      ? [{ ...replacement[0], intermediaryId: randomUUID() }]
      : field === "chainExchangeRates"
        ? [{ ...replacement[0], exchangeRateId: randomUUID() }]
        : [{ ...replacement[0], percent: 100000000 }];
    await api(url, {
      method: "PUT",
      body: invalidReplacement,
      expectedStatus: 500,
    });
    const retainedAfterFailure = await api(url);
    assertReplacementValues(retainedAfterFailure, "chain after failed insert");
    const auditCountAfterFailure = await pool.query(
      `SELECT COUNT(*)::int AS count FROM audit_log
       WHERE entity_type = 'aircraft_refueling_abroad'
         AND entity_id = $1 AND operation = 'UPDATE' AND new_data ? $2`,
      [foreignId, field],
    );
    assert.equal(
      auditCountAfterFailure.rows[0].count,
      auditCountBeforeFailure.rows[0].count,
      `${field} failed replacement does not write audit`,
    );
  }

  const supplier = (
    await pool.query(
      `INSERT INTO suppliers (name) VALUES ('critical-flow-supplier') RETURNING id`,
    )
  ).rows[0];
  const supplierBasis = (
    await pool.query(
      `INSERT INTO bases (name, base_type)
       VALUES ('critical-flow-supplier-basis', 'wholesale')
       RETURNING id`,
    )
  ).rows[0];
  const basisPriceInput = {
    basisId: supplierBasis.id,
    servicePricePerTonne: 12345.678901,
    pvkjPricePerTonne: 250.251234,
    agentFeePerTonne: 1234.567891,
    otherServiceType: "fixed",
    otherServiceValue: "25.50",
    otherServiceName: "Critical fixed service",
    otherServiceQuantity: "3",
  };
  await api(`/api/suppliers/${supplier.id}`, {
    method: "PATCH",
    body: { basisPrices: [basisPriceInput] },
  });
  let savedSupplier = await api(`/api/suppliers/${supplier.id}`);
  let savedBasisPrice = savedSupplier.basisPrices.find(
    (price) => price.basisId === supplierBasis.id,
  );
  assert.equal(Number(savedBasisPrice.servicePricePerTonne), 12345.678901);
  assert.equal(savedBasisPrice.servicePrice, undefined);
  assert.equal(Number(savedBasisPrice.pvkjPricePerTonne), 250.251234);
  assert.equal(savedBasisPrice.pvkjPrice, undefined);
  assert.equal(Number(savedBasisPrice.agentFeePerTonne), 1234.567891);
  assert.equal(savedBasisPrice.agentFee, undefined);

  await api(`/api/suppliers/${supplier.id}`, {
    method: "PATCH",
    body: {
      basisPrices: [
        {
          ...basisPriceInput,
          servicePricePerTonne: "12345.68",
          pvkjPricePerTonne: "250.25",
          agentFeePerTonne: "1234.57",
        },
      ],
    },
  });
  savedSupplier = await api(`/api/suppliers/${supplier.id}`);
  savedBasisPrice = savedSupplier.basisPrices.find(
    (price) => price.basisId === supplierBasis.id,
  );
  assert.equal(Number(savedBasisPrice.servicePricePerTonne), 12345.678901);
  assert.equal(Number(savedBasisPrice.pvkjPricePerTonne), 250.251234);
  assert.equal(Number(savedBasisPrice.agentFeePerTonne), 1234.567891);
  assert.equal(Number(savedBasisPrice.otherServiceValue), 25.5);
  assert.equal(Number(savedBasisPrice.otherServiceQuantity), 3);

  await api(`/api/suppliers/${supplier.id}`, {
    method: "PATCH",
    expectedStatus: 400,
    body: {
      basisPrices: [
        {
          basisId: supplierBasis.id,
          servicePrice: "0.200000",
        },
      ],
    },
  });
  savedSupplier = await api(`/api/suppliers/${supplier.id}`);
  savedBasisPrice = savedSupplier.basisPrices.find(
    (price) => price.basisId === supplierBasis.id,
  );
  assert.equal(Number(savedBasisPrice.servicePricePerTonne), 12345.678901);

  await api(`/api/suppliers/${supplier.id}`, {
    method: "PATCH",
    body: {
      basisPrices: [
        {
          ...basisPriceInput,
          servicePricePerTonne: "250",
          pvkjPricePerTonne: "250.25",
          agentFeePerTonne: "1234.57",
        },
      ],
    },
  });
  const savedBasisRateColumns = await pool.query(
    `SELECT service_price_per_tonne, pvkj_price_per_tonne,
            agent_fee_per_tonne,
            other_service_value, other_service_quantity
     FROM supplier_basis_prices
     WHERE supplier_id = $1 AND basis_id = $2`,
    [supplier.id, supplierBasis.id],
  );
  assert.equal(Number(savedBasisRateColumns.rows[0].service_price_per_tonne), 250);
  assert.equal(Number(savedBasisRateColumns.rows[0].pvkj_price_per_tonne), 250.251234);
  assert.equal(Number(savedBasisRateColumns.rows[0].agent_fee_per_tonne), 1234.567891);
  assert.equal(Number(savedBasisRateColumns.rows[0].other_service_value), 25.5);
  await pool.query("DELETE FROM supplier_basis_prices WHERE supplier_id = $1", [
    supplier.id,
  ]);
  await pool.query("DELETE FROM bases WHERE id = $1", [supplierBasis.id]);

  const tonnePrice = await api("/api/prices", {
    method: "POST",
    expectedStatus: 201,
    body: {
      productType: "critical-flow-price-unit",
      counterpartyId: supplier.id,
      counterpartyType: "abroad",
      counterpartyRole: "supplier",
      basis: "critical-flow-price-unit-basis",
      currency: "RUB",
      limitType: "volume",
      contractLimitEnabled: true,
      contractVolume: { limitUnit: "tonne", limit: 1.23456 },
      priceRate: { unit: "tonne", values: [1234.567] },
      dateFrom: "2026-11-01",
      dateTo: "2026-11-30",
    },
  });
  assert.equal(tonnePrice.priceUnit, "tonne");
  assert.equal(tonnePrice.volumeUnit, "tonne");
  assert.equal(tonnePrice.contractVolume.limit, 1.23456);

  await pool.query(
    `UPDATE prices
     SET price_values = ARRAY['{"price":1234.567}']::text[],
         volume = 1.23456,
         sold_volume = 0.34567
     WHERE id = $1`,
    [tonnePrice.id],
  );
  const updatedTonnePrice = await api(`/api/prices/${tonnePrice.id}`, {
    method: "PATCH",
    body: {
      productType: "critical-flow-price-unit",
      counterpartyId: supplier.id,
      counterpartyType: "abroad",
      counterpartyRole: "supplier",
      basis: "critical-flow-price-unit-basis",
      currency: "RUB",
      limitType: "volume",
      contractLimitEnabled: true,
      contractVolume: { limitUnit: "tonne", limit: 1.23456 },
      priceRate: { unit: "tonne", values: [1234.567] },
      dateFrom: "2026-11-01",
      dateTo: "2026-11-30",
    },
  });
  assert.equal(updatedTonnePrice.priceUnit, "tonne");
  assert.equal(updatedTonnePrice.volumeUnit, "tonne");
  assert.equal(updatedTonnePrice.contractVolume.used, 0.34567);
  const persistedTonnePrice = await pool.query(
    `SELECT price_unit, price_values, volume_unit, volume, sold_volume
     FROM prices WHERE id = $1`,
    [tonnePrice.id],
  );
  assert.equal(persistedTonnePrice.rows[0].price_unit, "tonne");
  assert.equal(
    JSON.parse(persistedTonnePrice.rows[0].price_values[0]).price,
    1234.567,
  );
  assert.equal(persistedTonnePrice.rows[0].volume_unit, "tonne");
  assert.equal(Number(persistedTonnePrice.rows[0].volume), 1.23456);
  assert.equal(Number(persistedTonnePrice.rows[0].sold_volume), 0.34567);

  const contractPrice = (
    await pool.query(
      `INSERT INTO prices (
         product_type, counterparty_id, counterparty_type, counterparty_role,
         basis, volume, volume_unit, date_from, date_to, price_unit
       )
       VALUES ('kerosene', $1, 'supplier', 'supplier', 'critical-flow-basis',
              1000, 'tonne', CURRENT_DATE, CURRENT_DATE, 'liter')
       RETURNING id`,
      [supplier.id],
    )
  ).rows[0];
  await pool.query(
    `UPDATE refueling_abroad
     SET is_draft = false, purchase_price_id = $2,
         quantity_liters = 15.5, density = 0.8
     WHERE id = $1`,
    [foreignDraft.id, contractPrice.id],
  );
  const foreignContractUsage = await api(
    `/api/refueling-abroad/contract-used/${contractPrice.id}`,
  );
  // Saved tonne mass remains authoritative if litres and density are edited later.
  assert.ok(
    Math.abs(Number(foreignContractUsage.usedVolumeTonnes) - 0.01234) <
      0.000001,
  );

  const domesticContractUsage = await api(
    `/api/refueling/contract-used/${contractPrice.id}`,
  );
  assert.equal(Number(domesticContractUsage.usedVolumeTonnes), 0);
  const optContractUsage = await api(
    `/api/opt/contract-used/${contractPrice.id}`,
  );
  assert.equal(Number(optContractUsage.usedVolumeTonnes), 0);

  const refuelingBuyer = (
    await pool.query(
      `INSERT INTO customers (name, module)
       VALUES ('critical-flow-refueling-buyer', 'refueling') RETURNING id`,
    )
  ).rows[0];
  const wholesaleBuyer = (
    await pool.query(
      `INSERT INTO customers (name, module)
       VALUES ('critical-flow-wholesale-buyer', 'wholesale') RETURNING id`,
    )
  ).rows[0];
  const transportationDeal = await api("/api/transportation", {
    method: "POST",
    expectedStatus: 201,
    body: {
      buyerId: refuelingBuyer.id,
      dealDate: "2026-10-27",
      productType: "kerosene",
      nomenclatureId: foreignDraftNomenclature.id,
      inputMode: "tonnes",
      quantityTonnes: 0.01234,
      salePricePerTonne: 160_000,
      saleAmount: 1_974.4,
      deliveryTariffPerTonne: 2_500,
      deliveryCost: 30.85,
      profit: 1_943.55,
      isDraft: true,
    },
  });
  assert.equal(Number(transportationDeal.quantityTonnes), 0.01234);
  assert.equal(Number(transportationDeal.salePricePerTonne), 160_000);
  assert.equal(Number(transportationDeal.deliveryTariffPerTonne), 2_500);
  assert.equal(Number(transportationDeal.saleAmount), 1_974.4);
  const storedTransportationDeal = await pool.query(
    `SELECT quantity_tonnes, sale_price_per_tonne,
            delivery_tariff_per_tonne, sale_amount, delivery_cost,
            product_type, nomenclature_id
     FROM transportation WHERE id = $1`,
    [transportationDeal.id],
  );
  assert.equal(Number(storedTransportationDeal.rows[0].quantity_tonnes), 0.01234);
  assert.equal(
    Number(storedTransportationDeal.rows[0].sale_price_per_tonne),
    160_000,
  );
  assert.equal(
    Number(storedTransportationDeal.rows[0].delivery_tariff_per_tonne),
    2_500,
  );
  assert.equal(Number(storedTransportationDeal.rows[0].sale_amount), 1_974.4);
  assert.equal(Number(storedTransportationDeal.rows[0].delivery_cost), 30.85);
  assert.equal(storedTransportationDeal.rows[0].product_type, "kerosene");
  assert.equal(
    storedTransportationDeal.rows[0].nomenclature_id,
    foreignDraftNomenclature.id,
  );
  const fetchedTransportationDeal = await api(
    `/api/transportation/${transportationDeal.id}`,
  );
  assert.equal(Number(fetchedTransportationDeal.quantityTonnes), 0.01234);
  const clearTransportationNomenclature = await api(
    `/api/transportation/${transportationDeal.id}`,
    {
      method: "PATCH",
      expectedStatus: 400,
      body: { productType: "kerosene", nomenclatureId: null },
    },
  );
  assert.equal(clearTransportationNomenclature.message, "Выберите номенклатуру");
  await pool.query(
    "UPDATE transportation SET nomenclature_id = NULL WHERE id = $1",
    [transportationDeal.id],
  );
  const legacyTransportationEdit = await api(
    `/api/transportation/${transportationDeal.id}`,
    {
      method: "PATCH",
      body: {
        productType: "kerosene",
        nomenclatureId: null,
        notes: "legacy nomenclature remains empty",
      },
    },
  );
  assert.equal(legacyTransportationEdit.nomenclatureId, null);
  const legacyTransportationTypeChange = await api(
    `/api/transportation/${transportationDeal.id}`,
    {
      method: "PATCH",
      expectedStatus: 400,
      body: { productType: "pvkj", nomenclatureId: null },
    },
  );
  assert.equal(
    legacyTransportationTypeChange.message,
    "Выберите номенклатуру",
  );
  const storedLegacyTransportation = await pool.query(
    `SELECT product_type, nomenclature_id
     FROM transportation WHERE id = $1`,
    [transportationDeal.id],
  );
  assert.equal(storedLegacyTransportation.rows[0].product_type, "kerosene");
  assert.equal(storedLegacyTransportation.rows[0].nomenclature_id, null);

  const warehouse = (
    await pool.query(
      `INSERT INTO warehouses
         (name, current_balance_tonnes, average_cost_per_tonne,
          pvkj_balance_tonnes, pvkj_average_cost_per_tonne)
       VALUES ('critical-flow-warehouse', 1.00000, 10000, 1.00000, 12000)
       RETURNING id`,
    )
  ).rows[0];
  const equipment = (
    await pool.query(
      `INSERT INTO equipments
         (name, current_balance_tonnes, average_cost_per_tonne,
          pvkj_balance_tonnes, pvkj_average_cost_per_tonne)
       VALUES ('critical-flow-equipment', 1.00000, 10000, 1.00000, 12000)
       RETURNING id`,
    )
  ).rows[0];
  await pool.query(
    `INSERT INTO warehouse_transactions
       (warehouse_id, transaction_type, product_type, quantity_tonnes,
        source_type, balance_before_tonnes, balance_after_tonnes,
        average_cost_before_per_tonne, average_cost_after_per_tonne,
        sum, price_per_tonne, transaction_date)
     VALUES ($1, 'receipt', 'kerosene', 1.00000, 'critical_flow_seed',
             0.00000, 1.00000, 0, 10000, 10000, 10000,
             '2026-10-01T00:00:00.000Z')`,
    [warehouse.id],
  );

  const planningWarehouse = (
    await pool.query(
      `INSERT INTO warehouses
         (name, current_balance_tonnes, average_cost_per_tonne,
          pvkj_balance_tonnes, pvkj_average_cost_per_tonne)
       VALUES ('critical-flow-planning-warehouse', 0, 0, 0, 0)
       RETURNING id`,
    )
  ).rows[0];
  const planningEntry = await api("/api/planning/entries", {
    method: "POST",
    expectedStatus: 201,
    body: {
      warehouseId: planningWarehouse.id,
      date: "2030-01-15T12:00:00.000Z",
      type: "income",
      volumeTonnes: "0.12345",
    },
  });
  assert.equal(Number(planningEntry.volumeTonnes), 0.12345);
  const tonnePlanningEdit = await api(
    `/api/planning/entries/${planningEntry.id}`,
    {
      method: "PATCH",
      body: { volumeTonnes: "0.34567" },
    },
  );
  assert.equal(Number(tonnePlanningEdit.volumeTonnes), 0.34567);
  const storedPlanningMass = await pool.query(
    `SELECT volume_tonnes, balance_after_tonnes
     FROM plan_entries WHERE id = $1`,
    [planningEntry.id],
  );
  assert.equal(Number(storedPlanningMass.rows[0].volume_tonnes), 0.34567);
  assert.equal(Number(storedPlanningMass.rows[0].balance_after_tonnes), 0.34567);

  await pool.query(
    `INSERT INTO equipment_transactions
       (equipment_id, transaction_type, product_type, quantity_tonnes,
        source_type, balance_before_tonnes, balance_after_tonnes,
        average_cost_before_per_tonne, average_cost_after_per_tonne,
        sum, price_per_tonne, transaction_date)
     VALUES ($1, 'receipt', 'pvkj', 1.00000, 'critical_flow_seed',
             0.00000, 1.00000, 0, 12000, 12000, 12000,
             '2026-10-01T00:00:00.000Z')`,
    [equipment.id],
  );

  const initialDeals = [
    makeValidRefuelingDeal({
      productType: "kerosene",
      date: "2026-10-20T12:00:00.000Z",
      supplierId: supplier.id,
      buyerId: refuelingBuyer.id,
      warehouseId: warehouse.id,
      quantityTonnes: 0.01,
      purchasePricePerTonne: 10_000,
      salePricePerTonne: 15_000,
    }),
    makeValidRefuelingDeal({
      productType: "pvkj",
      date: "2026-10-20T12:00:00.000Z",
      supplierId: supplier.id,
      buyerId: refuelingBuyer.id,
      equipmentId: equipment.id,
      quantityTonnes: 0.007,
      purchasePricePerTonne: 12_000,
      salePricePerTonne: 18_000,
    }),
    makeValidRefuelingDeal({
      productType: "service",
      date: "2026-10-20T12:00:00.000Z",
      supplierId: supplier.id,
      buyerId: refuelingBuyer.id,
      quantityTonnes: 0.017,
      purchasePricePerTonne: 0,
      salePricePerTonne: 2_000,
    }),
  ];
  const createdOrder = await api("/api/refueling/bulk", {
    method: "POST",
    expectedStatus: 201,
    body: { deals: initialDeals },
  });
  assert.equal(createdOrder.length, 3);
  for (const deal of createdOrder) {
    assert.equal(
      deal.nomenclatureId,
      nomenclatureIdByProductType[deal.productType],
    );
  }
  assert.deepEqual(
    createdOrder.map((deal) => Number(deal.quantityTonnes)).sort((a, b) => a - b),
    [0.007, 0.01, 0.017],
  );
  assert.equal(Number(createdOrder[0].purchasePricePerTonne), 10000);
  assert.equal(new Set(createdOrder.map((deal) => deal.refuelingOrderId)).size, 1);
  assertDealEconomics(createdOrder);
  const legacyServiceId = createdOrder.find(
    (deal) => deal.productType === "service",
  ).id;
  await pool.query(
    "UPDATE aircraft_refueling SET nomenclature_id = NULL WHERE id = $1",
    [legacyServiceId],
  );
  const storedRefuelingRate = await pool.query(
    "SELECT quantity_tonnes, purchase_price_per_tonne, sale_price_per_tonne FROM aircraft_refueling WHERE id = $1",
    [createdOrder.find((deal) => deal.productType === "kerosene").id],
  );
  assert.equal(Number(storedRefuelingRate.rows[0].quantity_tonnes), 0.01);
  assert.equal(
    Number(storedRefuelingRate.rows[0].purchase_price_per_tonne),
    10000,
  );
  assert.equal(Number(storedRefuelingRate.rows[0].sale_price_per_tonne), 15000);
  const tonneReport = await api("/api/management-report/generate", {
    method: "POST",
    body: {
      periodStart: "2026-10-20T00:00:00.000Z",
      periodEnd: "2026-10-20T23:59:59.999Z",
    },
  });
  assert.equal(Number(tonneReport.salesMetrics.refuelingSales.totalVolumeTonnes), 0.034);
  assert.equal(Number(tonneReport.salesMetrics.optSales.totalVolumeTonnes), 0);
  assert.equal(Number(tonneReport.salesMetrics.combined.totalVolumeTonnes), 0.034);
  assert.equal(tonneReport.salesMetrics.refuelingSales.totalVolume, undefined);
  const analyticsSummary = await api(
    "/api/analytics/summary?startDate=2026-10-20T00:00:00.000Z&endDate=2026-10-20T23:59:59.999Z&module=refueling",
  );
  assert.equal(Number(analyticsSummary.totalVolumeTonnes), 0.034);
  assert.equal(
    analyticsSummary.productTypeDistribution.reduce(
      (sum, item) => sum + Number(item.volumeTonnes),
      0,
    ),
    0.034,
  );
  const comparativeAnalytics = await api("/api/analytics/comparative", {
    method: "POST",
    body: {
      periods: [{
        startDate: "2026-10-20T00:00:00.000Z",
        endDate: "2026-10-20T23:59:59.999Z",
        label: "tonne-check",
      }],
      metrics: ["sales"],
    },
  });
  assert.equal(
    Number(comparativeAnalytics["tonne-check"].sales.refuelingVolumeTonnes),
    0.034,
  );
  const anchorId = createdOrder.find((deal) => deal.productType === "kerosene").id;
  const originalIds = new Map(
    createdOrder.map((deal) => [deal.productType, deal.id]),
  );
  assert.deepEqual(await getInventory(warehouse.id, equipment.id), {
    warehouseKerosene: 0.99,
    warehousePvkj: 1,
    equipmentKerosene: 1,
    equipmentPvkj: 0.993,
  });

  const laterOrder = await api("/api/refueling/bulk", {
    method: "POST",
    expectedStatus: 201,
    body: {
      deals: [
        makeValidRefuelingDeal({
          productType: "kerosene",
          date: "2026-10-26T12:00:00.000Z",
          supplierId: supplier.id,
          buyerId: refuelingBuyer.id,
          warehouseId: warehouse.id,
          quantityTonnes: 0.002,
          purchasePricePerTonne: 10_000,
          salePricePerTonne: 15_000,
        }),
        makeValidRefuelingDeal({
          productType: "pvkj",
          date: "2026-10-26T12:00:00.000Z",
          supplierId: supplier.id,
          buyerId: refuelingBuyer.id,
          equipmentId: equipment.id,
          quantityTonnes: 0.002,
          purchasePricePerTonne: 12_000,
          salePricePerTonne: 18_000,
        }),
      ],
    },
  });
  assert.equal(laterOrder.length, 2);
  assert.equal(Number(laterOrder[0].quantityTonnes), 0.002);

  const backdatedDeals = [
    makeValidRefuelingDeal({
      productType: "kerosene",
      date: "2026-10-15T12:00:00.000Z",
      supplierId: supplier.id,
      buyerId: refuelingBuyer.id,
      warehouseId: warehouse.id,
      quantityTonnes: 0.011,
      purchasePricePerTonne: 10_000,
      salePricePerTonne: 15_000,
    }),
    makeValidRefuelingDeal({
      productType: "pvkj",
      date: "2026-10-15T12:00:00.000Z",
      supplierId: supplier.id,
      buyerId: refuelingBuyer.id,
      equipmentId: equipment.id,
      quantityTonnes: 0.008,
      purchasePricePerTonne: 12_000,
      salePricePerTonne: 18_000,
    }),
    makeValidRefuelingDeal({
      productType: "service",
      date: "2026-10-15T12:00:00.000Z",
      supplierId: supplier.id,
      buyerId: refuelingBuyer.id,
      quantityTonnes: 0.019,
      purchasePricePerTonne: 0,
      salePricePerTonne: 2_000,
    }),
  ];
  backdatedDeals.find((deal) => deal.productType === "service").nomenclatureId =
    null;
  backdatedDeals.forEach((deal) => {
    deal.id = originalIds.get(deal.productType);
  });
  const editedOrder = await api(`/api/refueling/order/${anchorId}`, {
    method: "PUT",
    body: { deals: backdatedDeals },
  });
  assert.equal(editedOrder.length, 3);
  assert.equal(
    editedOrder.find((deal) => deal.productType === "kerosene").id,
    originalIds.get("kerosene"),
  );
  assert.equal(
    editedOrder.find((deal) => deal.productType === "pvkj").id,
    originalIds.get("pvkj"),
  );
  assert.equal(
    editedOrder.find((deal) => deal.productType === "service").id,
    originalIds.get("service"),
    "retained product rows keep their IDs",
  );
  assert.equal(
    editedOrder.find((deal) => deal.productType === "service").nomenclatureId,
    null,
  );
  for (const deal of editedOrder.filter(
    (entry) => entry.productType !== "service",
  )) {
    assert.equal(
      deal.nomenclatureId,
      nomenclatureIdByProductType[deal.productType],
    );
  }
  assertDealEconomics(editedOrder);

  const laterService = makeValidRefuelingDeal({
    productType: "service",
    date: "2026-10-15T12:00:00.000Z",
    supplierId: supplier.id,
    buyerId: refuelingBuyer.id,
    quantityTonnes: 0.019,
    purchasePricePerTonne: 0,
    salePricePerTonne: 2_000,
  });
  const withoutService = backdatedDeals.filter(
    (deal) => deal.productType !== "service",
  );
  const removedServiceId = editedOrder.find(
    (deal) => deal.productType === "service",
  ).id;
  const removedServiceEdit = await api(`/api/refueling/order/${anchorId}`, {
    method: "PUT",
    body: { deals: withoutService },
  });
  assert.equal(removedServiceEdit.length, 2);
  const removedService = await pool.query(
    `SELECT deleted_at FROM aircraft_refueling WHERE id = $1`,
    [removedServiceId],
  );
  assert.ok(removedService.rows[0]?.deleted_at, "removed product is soft-deleted");

  const addedServiceWithoutNomenclature = await api(
    `/api/refueling/order/${anchorId}`,
    {
      method: "PUT",
      expectedStatus: 400,
      body: {
        deals: [
          ...withoutService,
          { ...laterService, nomenclatureId: null },
        ],
      },
    },
  );
  assert.equal(
    addedServiceWithoutNomenclature.message,
    "Выберите номенклатуру",
  );

  const addedServiceEdit = await api(`/api/refueling/order/${anchorId}`, {
    method: "PUT",
    body: {
      deals: [...withoutService, laterService],
    },
  });
  assert.equal(addedServiceEdit.length, 3);
  assert.notEqual(
    addedServiceEdit.find((deal) => deal.productType === "service").id,
    removedServiceId,
    "re-adding a removed product creates a fresh row",
  );
  assert.deepEqual(await getInventory(warehouse.id, equipment.id), {
    warehouseKerosene: 0.987,
    warehousePvkj: 1,
    equipmentKerosene: 1,
    equipmentPvkj: 0.99,
  });

  await waitForCompletedQueue(
    "recalculation_queue",
    "warehouse_id",
    warehouse.id,
    "kerosene",
  );
  await waitForCompletedQueue(
    "equipment_recalculation_queue",
    "equipment_id",
    equipment.id,
    "pvkj",
  );

  const refuelingAuditEntries = await pool.query(
    `SELECT COUNT(*)::int AS count
     FROM audit_log
     WHERE entity_type = 'aircraft_refueling'
       AND entity_id = ANY($1::uuid[])`,
    [addedServiceEdit.map((deal) => deal.id)],
  );
  assert.ok(refuelingAuditEntries.rows[0].count >= 6);

  const deleteOrder = await api(`/api/refueling/order/${anchorId}`, {
    method: "DELETE",
  });
  assert.equal(deleteOrder.deletedDeals, 3);
  assert.deepEqual(await getInventory(warehouse.id, equipment.id), {
    warehouseKerosene: 0.998,
    warehousePvkj: 1,
    equipmentKerosene: 1,
    equipmentPvkj: 0.998,
  });
  const refuelingDeleteAuditId = await latestAuditId(
    "aircraft_refueling",
    anchorId,
  );
  const restoredOrder = await api(
    `/api/audit/rollback/${refuelingDeleteAuditId}`,
    { method: "POST", body: {} },
  );
  assert.equal(restoredOrder.success, true);
  const restoredRefuelingDeals = await api(`/api/refueling/order/${anchorId}`);
  assert.equal(restoredRefuelingDeals.length, 3);
  const previouslyRemovedService = await pool.query(
    `SELECT deleted_at FROM aircraft_refueling WHERE id = $1`,
    [removedServiceId],
  );
  assert.ok(
    previouslyRemovedService.rows[0]?.deleted_at,
    "restoring an order does not revive a product removed in an earlier edit",
  );
  assert.deepEqual(await getInventory(warehouse.id, equipment.id), {
    warehouseKerosene: 0.987,
    warehousePvkj: 1,
    equipmentKerosene: 1,
    equipmentPvkj: 0.99,
  });
  assertDealEconomics(restoredRefuelingDeals);

  const optCreated = await api("/api/opt", {
    method: "POST",
    expectedStatus: 201,
    body: {
      supplierId: supplier.id,
      buyerId: wholesaleBuyer.id,
      warehouseId: warehouse.id,
      dealDate: "2026-10-26T12:00:00.000Z",
      productType: "kerosene",
      nomenclatureId: foreignDraftNomenclature.id,
      quantityTonnes: 0.02,
      inputMode: "tonnes",
      purchasePricePerTonne: 10000.001,
      salePricePerTonne: 15000.004,
      deliveryTariffPerTonne: 500,
      purchaseAmount: 200,
      saleAmount: 300,
      profit: 100,
      isDraft: false,
      isNoDeliveryRequired: true,
    },
  });
  assert.equal(Number(optCreated.quantityTonnes), 0.02);
  assert.equal(Number(optCreated.purchasePricePerTonne), 10000.001);
  assert.equal(Number(optCreated.salePricePerTonne), 15000.004);
  assert.equal(Number(optCreated.profit), 100);
  const storedOptMass = await pool.query(
    `SELECT quantity_tonnes, purchase_price_per_tonne,
            sale_price_per_tonne, delivery_tariff_per_tonne,
            product_type, nomenclature_id
     FROM opt WHERE id = $1`,
    [optCreated.id],
  );
  assert.equal(Number(storedOptMass.rows[0].quantity_tonnes), 0.02);
  assert.equal(Number(storedOptMass.rows[0].purchase_price_per_tonne), 10000.001);
  assert.equal(Number(storedOptMass.rows[0].sale_price_per_tonne), 15000.004);
  assert.equal(Number(storedOptMass.rows[0].delivery_tariff_per_tonne), 500);
  assert.equal(storedOptMass.rows[0].product_type, "kerosene");
  assert.equal(
    storedOptMass.rows[0].nomenclature_id,
    foreignDraftNomenclature.id,
  );
  const unchangedRateUpdate = await api(`/api/opt/${optCreated.id}`, {
    method: "PATCH",
    body: {
      purchasePricePerTonne: 10000.001,
      salePricePerTonne: 15000.004,
    },
  });
  assert.equal(Number(unchangedRateUpdate.purchasePricePerTonne), 10000.001);
  assert.equal(Number(unchangedRateUpdate.salePricePerTonne), 15000.004);
  const storedOptRateNoop = await pool.query(
    "SELECT purchase_price_per_tonne, sale_price_per_tonne FROM opt WHERE id = $1",
    [optCreated.id],
  );
  assert.equal(Number(storedOptRateNoop.rows[0].purchase_price_per_tonne), 10000.001);
  assert.equal(Number(storedOptRateNoop.rows[0].sale_price_per_tonne), 15000.004);
  const optList = await api("/api/opt?pageSize=100");
  const listedOpt = optList.data.find((deal) => deal.id === optCreated.id);
  assert.equal(Number(listedOpt.quantityTonnes), 0.02);
  const dailyOptReport = await api("/api/reports/daily-opt?date=2026-10-26");
  const dailyOptDeal = dailyOptReport.find((deal) => deal.id === optCreated.id);
  assert.ok(dailyOptDeal, "daily OPT report includes the deal for the selected date");
  assert.equal(Number(dailyOptDeal.quantityTonnes), 0.02);
  const customPeriodReport = await api("/api/reports/custom-period", {
    method: "POST",
    body: {
      startDate: "2026-10-26T00:00:00.000Z",
      endDate: "2026-10-26T23:59:59.999Z",
      reportTypes: ["opt", "refueling", "movement"],
    },
  });
  const customReportOptDeal = customPeriodReport.opt.find(
    (deal) => deal.id === optCreated.id,
  );
  assert.ok(customReportOptDeal, "custom-period report includes the selected OPT deal");
  assert.equal(Number(customReportOptDeal.quantityTonnes), 0.02);
  for (const reportType of ["refueling", "movement"]) {
    for (const deal of customPeriodReport[reportType]) {
      assert.ok(Number.isFinite(Number(deal.quantityTonnes)));
    }
  }

  const tonneMassList = await api("/api/opt?pageSize=100");
  const tonneMassOpt = tonneMassList.data.find(
    (deal) => deal.id === optCreated.id,
  );
  assert.equal(Number(tonneMassOpt.quantityTonnes), 0.02);

  // The removed kg-only field must not be accepted by the tonne API.
  await api(`/api/opt/${optCreated.id}`, {
    method: "PATCH",
    expectedStatus: 400,
    body: { quantityKg: 20 },
  });
  const inventoryBeforeTonneMassEdit = await getInventory(
    warehouse.id,
    equipment.id,
  );
  await api(`/api/opt/${optCreated.id}`, {
    method: "PATCH",
    body: { quantityTonnes: 0.03 },
  });
  const inventoryAfterTonneMassEdit = await getInventory(
    warehouse.id,
    equipment.id,
  );
  assert.ok(
    Math.abs(
      Math.abs(
      inventoryAfterTonneMassEdit.warehouseKerosene -
          inventoryBeforeTonneMassEdit.warehouseKerosene,
      ) - 0.01,
    ) < 1e-9,
    "editing an OPT deal adjusts stock using the tonne delta",
  );
  await api(`/api/opt/${optCreated.id}`, {
    method: "PATCH",
    body: { quantityTonnes: 0.02 },
  });
  assert.deepEqual(
    await getInventory(warehouse.id, equipment.id),
    inventoryBeforeTonneMassEdit,
    "restoring the original tonne quantity restores the warehouse balance",
  );

  const governmentContract = await api("/api/gov-contracts", {
    method: "POST",
    expectedStatus: 201,
    body: {
      contractNumber: "critical-flow-contract",
      contractName: "critical-flow-tonne-contract",
      customerId: wholesaleBuyer.id,
      contractDate: "2026-10-20T00:00:00.000Z",
      startDate: "2026-10-01T00:00:00.000Z",
      endDate: "2026-11-01T00:00:00.000Z",
      totalAmount: "1000.00",
      productType: "RT",
      plannedVolumeTonnes: "0.5",
      status: "active",
      notes: "",
    },
  });
  assert.equal(Number(governmentContract.plannedVolumeTonnes), 0.5);
  const storedContractMass = await pool.query(
    "SELECT planned_volume_tonnes FROM government_contracts WHERE id = $1",
    [governmentContract.id],
  );
  assert.equal(Number(storedContractMass.rows[0].planned_volume_tonnes), 0.5);
  const listedContracts = await api("/api/gov-contracts");
  const listedContract = listedContracts.find((contract) => contract.id === governmentContract.id);
  assert.equal(Number(listedContract.plannedVolumeTonnes), 0.5);

  const contractSalesSync = await api(
    `/api/gov-contracts/${governmentContract.id}/update-from-sales`,
    { method: "POST" },
  );
  assert.equal(Number(contractSalesSync.plannedVolumeTonnes), 0.5);
  assert.ok(Number(contractSalesSync.actualVolumeTonnes) >= 0.02);

  const contractCompletion = await api(
    `/api/gov-contracts/${governmentContract.id}/completion-status`,
  );
  assert.equal(Number(contractCompletion.planned.volumeTonnes), 0.5);
  const updatedGovernmentContract = await api(
    `/api/gov-contracts/${governmentContract.id}`,
    {
      method: "PATCH",
      body: { plannedVolumeTonnes: "0.75" },
    },
  );
  assert.equal(Number(updatedGovernmentContract.plannedVolumeTonnes), 0.75);
  const updatedStoredContractMass = await pool.query(
    "SELECT planned_volume_tonnes FROM government_contracts WHERE id = $1",
    [governmentContract.id],
  );
  assert.equal(Number(updatedStoredContractMass.rows[0].planned_volume_tonnes), 0.75);

  const budgetEntry = await api("/api/budget", {
    method: "POST",
    expectedStatus: 201,
    body: {
      budgetMonth: "2026-10-01T00:00:00.000Z",
      salesVolumeTonnes: 0.00001,
      salesRevenue: "777.00",
      marginality: "12.50",
      operatingExpenses: "10.00",
      personnelExpenses: "0.00",
      logisticsExpenses: "0.00",
      otherExpenses: "0.00",
      totalExpenses: "10.00",
      netProfit: "767.00",
      notes: "critical flow tonne API",
    },
  });
  assert.equal(Number(budgetEntry.salesVolumeTonnes), 0.00001);
  const storedBudgetBeforeAutofill = await pool.query(
    "SELECT sales_volume_tonnes, sales_revenue FROM budget_income_expense WHERE id = $1",
    [budgetEntry.id],
  );
  assert.equal(Number(storedBudgetBeforeAutofill.rows[0].sales_volume_tonnes), 0.00001);
  assert.equal(Number(storedBudgetBeforeAutofill.rows[0].sales_revenue), 777);
  const listedBudgetEntries = await api("/api/budget");
  const listedBudgetEntry = listedBudgetEntries.find((entry) => entry.id === budgetEntry.id);
  assert.equal(Number(listedBudgetEntry.salesVolumeTonnes), 0.00001);
  const updatedBudgetEntry = await api(`/api/budget/${budgetEntry.id}`, {
    method: "PATCH",
    body: { salesVolumeTonnes: 0.00002 },
  });
  assert.equal(Number(updatedBudgetEntry.salesVolumeTonnes), 0.00002);
  const storedBudgetAfterPatch = await pool.query(
    "SELECT sales_volume_tonnes FROM budget_income_expense WHERE id = $1",
    [budgetEntry.id],
  );
  assert.equal(Number(storedBudgetAfterPatch.rows[0].sales_volume_tonnes), 0.00002);

  const budgetSalesRows = await pool.query(
    `SELECT quantity_tonnes, quantity_liters, density FROM opt
       WHERE deal_date >= '2026-10-01' AND deal_date < '2026-11-01'
         AND deleted_at IS NULL
     UNION ALL
     SELECT quantity_tonnes, quantity_liters, density FROM aircraft_refueling
       WHERE refueling_date >= '2026-10-01' AND refueling_date < '2026-11-01'
         AND deleted_at IS NULL`,
  );
  const expectedBudgetVolumeTonnes = budgetSalesRows.rows.reduce((sum, deal) => {
    const litres = Number(deal.quantity_liters ?? 0);
    const density = Number(deal.density ?? 0);
    const massTonnes = litres > 0 && density > 0
      ? (litres * density) / 1000
      : Number(deal.quantity_tonnes ?? 0);
    return sum + massTonnes;
  }, 0);

  const budgetAutofill = await api(
    `/api/budget/${budgetEntry.id}/auto-fill`,
    { method: "POST" },
  );
  assert.ok(
    Math.abs(Number(budgetAutofill.salesVolumeTonnes) - expectedBudgetVolumeTonnes) < 1e-9,
  );
  const storedBudgetAfterAutofill = await pool.query(
    "SELECT sales_volume_tonnes, sales_revenue FROM budget_income_expense WHERE id = $1",
    [budgetEntry.id],
  );
  assert.ok(
    Math.abs(Number(storedBudgetAfterAutofill.rows[0].sales_volume_tonnes) - expectedBudgetVolumeTonnes) < 1e-9,
  );
  assert.equal(Number(storedBudgetAfterAutofill.rows[0].sales_revenue), 777);

  assert.equal((await getInventory(warehouse.id, equipment.id)).warehouseKerosene, 0.967);

  const optUpdated = await api(`/api/opt/${optCreated.id}`, {
    method: "PATCH",
    body: {
      dealDate: "2026-10-10T12:00:00.000Z",
      quantityTonnes: 0.025,
      purchasePricePerTonne: 10_000,
      salePricePerTonne: 15_000,
      purchaseAmount: 250,
      saleAmount: 375,
      profit: 125,
    },
  });
  assert.equal(Number(optUpdated.quantityTonnes), 0.025);
  assert.equal(Number(optUpdated.purchasePricePerTonne), 10000);
  assert.equal(Number(optUpdated.salePricePerTonne), 15000);
  assert.equal(Number(optUpdated.profit), 125);
  const storedOptAfterUpdate = await pool.query(
    "SELECT quantity_tonnes FROM opt WHERE id = $1",
    [optCreated.id],
  );
  assert.equal(Number(storedOptAfterUpdate.rows[0].quantity_tonnes), 0.025);
  assert.equal((await getInventory(warehouse.id, equipment.id)).warehouseKerosene, 0.962);
  await waitForCompletedQueue(
    "recalculation_queue",
    "warehouse_id",
    warehouse.id,
    "kerosene",
  );

  const optMovement = await pool.query(
    `SELECT quantity_tonnes, transaction_date, deleted_at
     FROM warehouse_transactions WHERE id = $1`,
    [optUpdated.transactionId],
  );
  assert.equal(Number(optMovement.rows[0]?.quantity_tonnes), -0.025);
  assert.equal(optMovement.rows[0]?.deleted_at, null);
  assert.equal(
    new Date(optMovement.rows[0]?.transaction_date).toISOString().slice(0, 10),
    "2026-10-10",
  );
  assertDealEconomics([optUpdated]);

  const deleteOpt = await api(`/api/opt/${optCreated.id}`, { method: "DELETE" });
  assert.equal(deleteOpt.message, "Сделка удалена");
  assert.equal((await getInventory(warehouse.id, equipment.id)).warehouseKerosene, 0.987);
  const optDeleteAuditId = await latestAuditId("opt", optCreated.id);
  const restoredOpt = await api(`/api/audit/rollback/${optDeleteAuditId}`, {
    method: "POST",
    body: {},
  });
  assert.equal(restoredOpt.success, true);
  const activeOpt = await api(`/api/opt/${optCreated.id}`);
  assert.equal(Number(activeOpt.quantityTonnes), 0.025);
  assert.equal(Number(activeOpt.purchasePricePerTonne), 10000);
  assert.equal(Number(activeOpt.salePricePerTonne), 15000);
  assert.equal(Number(activeOpt.profit), 125);
  assert.equal((await getInventory(warehouse.id, equipment.id)).warehouseKerosene, 0.962);

  const auditCounts = await pool.query(
    `SELECT entity_type, COUNT(*)::int AS count
     FROM audit_log
     WHERE entity_id = ANY($1::uuid[])
     GROUP BY entity_type`,
    [[...addedServiceEdit.map((deal) => deal.id), optCreated.id]],
  );
  assert.ok(auditCounts.rows.some((row) => row.entity_type === "aircraft_refueling"));
  assert.ok(auditCounts.rows.some((row) => row.entity_type === "opt"));

  const receiptRestoreWarehouse = (
    await pool.query(
      `INSERT INTO warehouses
         (name, current_balance_tonnes, average_cost_per_tonne,
          pvkj_balance_tonnes, pvkj_average_cost_per_tonne)
       VALUES ($1, 1, 10000, 0, 0)
       RETURNING id`,
      [`critical-flow-receipt-restore-${randomUUID()}`],
    )
  ).rows[0];
  await pool.query(
    `INSERT INTO warehouse_transactions
       (warehouse_id, transaction_type, product_type, quantity_tonnes,
        source_type, balance_before_tonnes, balance_after_tonnes,
        average_cost_before_per_tonne, average_cost_after_per_tonne,
        sum, price_per_tonne, transaction_date)
     VALUES ($1, 'receipt', 'kerosene', 1, 'critical_flow_receipt_seed',
             0, 1, 0, 10000, 10000, 10000, '2026-10-01T00:00:00.000Z')`,
    [receiptRestoreWarehouse.id],
  );
  const receiptForRestore = await api("/api/movement", {
    method: "POST",
    expectedStatus: 201,
    body: {
      movementDate: "2026-10-15T12:00:00.000Z",
      movementType: "supply",
      productType: "kerosene",
      nomenclatureId: nomenclatureIdByProductType.kerosene,
      supplierId: supplier.id,
      toWarehouseId: receiptRestoreWarehouse.id,
      quantityTonnes: 1,
      purchasePricePerTonne: 20_000,
      totalCost: 20_000,
      costPerTonne: 20_000,
      isDraft: false,
      notes: `critical flow receipt restore ${randomUUID()}`,
    },
  });
  assert.ok(receiptForRestore.id, "the warehouse receipt is created through API");
  assertStock(
    await getStock("warehouses", receiptRestoreWarehouse.id),
    2,
    15_000,
    "warehouse receipt after API create",
  );
  const createdReceiptLedger = await pool.query(
    `SELECT id, transaction_type, quantity_tonnes, sum, price_per_tonne,
            deleted_at
     FROM warehouse_transactions
     WHERE source_type = 'movement' AND source_id = $1`,
    [receiptForRestore.id],
  );
  assert.equal(createdReceiptLedger.rows.length, 1);
  const receiptTransactionId = createdReceiptLedger.rows[0].id;
  assert.equal(createdReceiptLedger.rows[0].transaction_type, "receipt");
  assert.equal(Number(createdReceiptLedger.rows[0].quantity_tonnes), 1);
  assert.equal(Number(createdReceiptLedger.rows[0].sum), 20_000);
  assert.equal(Number(createdReceiptLedger.rows[0].price_per_tonne), 20_000);
  assert.equal(createdReceiptLedger.rows[0].deleted_at, null);
  const legacyWarehouseVatLock = await pool.query(
    `SELECT vat_rate_assigned, vat_rate_id, vat_rate
     FROM warehouses WHERE id = $1`,
    [receiptRestoreWarehouse.id],
  );
  assert.deepEqual(legacyWarehouseVatLock.rows[0], {
    vat_rate_assigned: true,
    vat_rate_id: null,
    vat_rate: null,
  });

  const vatRates = await pool.query(
    `INSERT INTO vat_rates (name, rate)
     VALUES ('critical-flow VAT 20%', 20), ('critical-flow VAT 10%', 10)
     RETURNING id, rate`,
  );
  const vat20 = vatRates.rows.find((row) => Number(row.rate) === 20);
  const vat10 = vatRates.rows.find((row) => Number(row.rate) === 10);
  assert.ok(vat20?.id && vat10?.id);
  const createVatReceipt = (toWarehouseId, vatRate, note, productType = "kerosene", expectedStatus = 201) => api("/api/movement", {
    method: "POST",
    expectedStatus,
    body: {
      movementDate: "2026-10-15T13:00:00.000Z",
      movementType: "supply",
      productType,
      nomenclatureId: nomenclatureIdByProductType[productType],
      supplierId: supplier.id,
      toWarehouseId,
      quantityTonnes: 1,
      purchasePricePerTonne: 12_000,
      totalCost: 12_000,
      costPerTonne: 12_000,
      vatRateId: vatRate.id,
      vatRate: Number(vatRate.rate),
      vatPerTonne: 12_000 * Number(vatRate.rate) / (100 + Number(vatRate.rate)),
      isDraft: false,
      notes: note,
    },
  });
  const noVatMismatch = await createVatReceipt(
    receiptRestoreWarehouse.id,
    vat20,
    "a no-VAT warehouse must reject a VAT rate",
    "kerosene",
    400,
  );
  assert.match(noVatMismatch.message, /закреплена ставка НДС неуказанной ставке НДС/);

  const legacyHistoryWarehouse = (
    await pool.query(
      `INSERT INTO warehouses
         (name, current_balance_tonnes, average_cost_per_tonne,
          pvkj_balance_tonnes, pvkj_average_cost_per_tonne)
       VALUES ($1, 0, 0, 0, 0)
       RETURNING id`,
      [`critical-flow-vat-history-${randomUUID()}`],
    )
  ).rows[0];
  await createVatReceipt(legacyHistoryWarehouse.id, vat20, "legacy 20% history");
  await pool.query(
    `UPDATE warehouses
     SET vat_rate_assigned = FALSE, vat_rate_id = NULL, vat_rate = NULL
     WHERE id = $1`,
    [legacyHistoryWarehouse.id],
  );
  await createVatReceipt(legacyHistoryWarehouse.id, vat10, "first new 10% receipt");
  const firstNewRateAfterHistory = await pool.query(
    `SELECT vat_rate_assigned, vat_rate_id, vat_rate
     FROM warehouses WHERE id = $1`,
    [legacyHistoryWarehouse.id],
  );
  assert.deepEqual(firstNewRateAfterHistory.rows[0], {
    vat_rate_assigned: true,
    vat_rate_id: vat10.id,
    vat_rate: "10.0000",
  });
  await pool.query(
    `UPDATE warehouses
     SET vat_rate_assigned = FALSE, vat_rate_id = NULL, vat_rate = NULL
     WHERE id = $1`,
    [legacyHistoryWarehouse.id],
  );
  const latestRateTransferDestination = (
    await pool.query(
      `INSERT INTO warehouses
         (name, current_balance_tonnes, average_cost_per_tonne,
          pvkj_balance_tonnes, pvkj_average_cost_per_tonne)
       VALUES ($1, 0, 0, 0, 0)
       RETURNING id`,
      [`critical-flow-latest-vat-destination-${randomUUID()}`],
    )
  ).rows[0];
  const latestRateTransfer = await api("/api/movement", {
    method: "POST",
    expectedStatus: 201,
    body: {
      movementDate: "2026-10-17T12:00:00.000Z",
      movementType: "internal",
      productType: "kerosene",
      nomenclatureId: nomenclatureIdByProductType.kerosene,
      fromWarehouseId: legacyHistoryWarehouse.id,
      toWarehouseId: latestRateTransferDestination.id,
      quantityTonnes: 0.25,
      totalCost: 3_000,
      costPerTonne: 12_000,
      isDraft: false,
      notes: "first transfer uses latest historical VAT rate",
    },
  });
  assert.equal(latestRateTransfer.vatRateId, vat10.id);
  const latestRateDestinationLock = await pool.query(
    `SELECT vat_rate_assigned, vat_rate_id, vat_rate
     FROM warehouses WHERE id = $1`,
    [latestRateTransferDestination.id],
  );
  assert.deepEqual(latestRateDestinationLock.rows[0], {
    vat_rate_assigned: true,
    vat_rate_id: vat10.id,
    vat_rate: "10.0000",
  });
  const legacyNoLedgerWarehouse = (
    await pool.query(
      `INSERT INTO warehouses
         (name, current_balance_tonnes, average_cost_per_tonne,
          pvkj_balance_tonnes, pvkj_average_cost_per_tonne)
       VALUES ($1, 0.2, 12_000, 0, 0)
       RETURNING id`,
      [`critical-flow-legacy-stock-${randomUUID()}`],
    )
  ).rows[0];
  await createVatReceipt(legacyNoLedgerWarehouse.id, vat10, "first VAT receipt for legacy balance");
  const legacyStockVatAssignment = await pool.query(
    `SELECT vat_rate_assigned, vat_rate_id
     FROM warehouses WHERE id = $1`,
    [legacyNoLedgerWarehouse.id],
  );
  assert.deepEqual(legacyStockVatAssignment.rows[0], {
    vat_rate_assigned: true,
    vat_rate_id: vat10.id,
  });
  const vat20Warehouse = (
    await pool.query(
      `INSERT INTO warehouses
         (name, current_balance_tonnes, average_cost_per_tonne,
          pvkj_balance_tonnes, pvkj_average_cost_per_tonne)
       VALUES ($1, 0, 0, 0, 0)
       RETURNING id`,
      [`critical-flow-vat-20-${randomUUID()}`],
    )
  ).rows[0];
  const firstVat20Receipt = await createVatReceipt(
    vat20Warehouse.id,
    vat20,
    "first 20% VAT receipt",
  );
  const savedVat20Warehouse = await pool.query(
    `SELECT vat_rate_assigned, vat_rate_id, vat_rate
     FROM warehouses WHERE id = $1`,
    [vat20Warehouse.id],
  );
  assert.deepEqual(savedVat20Warehouse.rows[0], {
    vat_rate_assigned: true,
    vat_rate_id: vat20.id,
    vat_rate: "20.0000",
  });
  const mismatchedEdit = await api(`/api/movement/${firstVat20Receipt.id}`, {
    method: "PATCH",
    expectedStatus: 400,
    body: {
      vatRateId: vat10.id,
      vatRate: 10,
      vatPerTonne: 12_000 * 10 / 110,
    },
  });
  assert.match(mismatchedEdit.message, /закреплена ставка НДС 20%/);

  const mismatchedVatDraft = await api("/api/movement", {
    method: "POST",
    expectedStatus: 201,
    body: {
      movementDate: "2026-10-15T13:30:00.000Z",
      movementType: "supply",
      productType: "kerosene",
      nomenclatureId: nomenclatureIdByProductType.kerosene,
      supplierId: supplier.id,
      toWarehouseId: vat20Warehouse.id,
      quantityTonnes: 1,
      purchasePricePerTonne: 12_000,
      totalCost: 12_000,
      costPerTonne: 12_000,
      vatRateId: vat10.id,
      vatRate: 10,
      vatPerTonne: 12_000 * 10 / 110,
      isDraft: true,
      notes: "a draft cannot bypass the warehouse VAT lock",
    },
  });
  const mismatchedDraftPublish = await api(`/api/movement/${mismatchedVatDraft.id}`, {
    method: "PATCH",
    expectedStatus: 400,
    body: {
      movementDate: "2026-10-15T13:30:00.000Z",
      movementType: "supply",
      productType: "kerosene",
      nomenclatureId: nomenclatureIdByProductType.kerosene,
      supplierId: supplier.id,
      toWarehouseId: vat20Warehouse.id,
      quantityTonnes: 1,
      purchasePricePerTonne: 12_000,
      totalCost: 12_000,
      costPerTonne: 12_000,
      vatRateId: vat10.id,
      vatRate: 10,
      vatPerTonne: 12_000 * 10 / 110,
      isDraft: false,
    },
  });
  assert.match(mismatchedDraftPublish.message, /закреплена ставка НДС 20%/);

  await createVatReceipt(vat20Warehouse.id, vat20, "same VAT rate is allowed for PVKJ", "pvkj");
  const mismatchedPvkjReceipt = await createVatReceipt(
    vat20Warehouse.id,
    vat10,
    "one warehouse cannot mix rates across products",
    "pvkj",
    400,
  );
  assert.match(mismatchedPvkjReceipt.message, /закреплена ставка НДС 20%/);

  const sameRateTransferWarehouse = (
    await pool.query(
      `INSERT INTO warehouses
         (name, current_balance_tonnes, average_cost_per_tonne,
          pvkj_balance_tonnes, pvkj_average_cost_per_tonne)
       VALUES ($1, 0, 0, 0, 0)
       RETURNING id`,
      [`critical-flow-vat-transfer-${randomUUID()}`],
    )
  ).rows[0];
  const sameRateTransfer = await api("/api/movement", {
    method: "POST",
    expectedStatus: 201,
    body: {
      movementDate: "2026-10-15T14:00:00.000Z",
      movementType: "internal",
      productType: "kerosene",
      nomenclatureId: nomenclatureIdByProductType.kerosene,
      fromWarehouseId: vat20Warehouse.id,
      toWarehouseId: sameRateTransferWarehouse.id,
      quantityTonnes: 0.25,
      totalCost: 3_000,
      costPerTonne: 12_000,
      isDraft: false,
      notes: "same-rate transfer carries VAT identity",
    },
  });
  assert.equal(sameRateTransfer.vatRateId, vat20.id);
  const transferredVat = await pool.query(
    `SELECT transaction.vat_rate_id, transaction.vat_rate,
            warehouse.vat_rate_assigned, warehouse.vat_rate_id AS warehouse_vat_rate_id
     FROM warehouse_transactions transaction
     JOIN warehouses warehouse ON warehouse.id = transaction.warehouse_id
     WHERE transaction.source_type = 'movement' AND transaction.source_id = $1
       AND transaction.transaction_type = 'transfer_in'`,
    [sameRateTransfer.id],
  );
  assert.deepEqual(transferredVat.rows[0], {
    vat_rate_id: vat20.id,
    vat_rate: "20.0000",
    vat_rate_assigned: true,
    warehouse_vat_rate_id: vat20.id,
  });
  const mismatchedSupply = await api("/api/movement", {
    method: "POST",
    expectedStatus: 400,
    body: {
      movementDate: "2026-10-16T13:00:00.000Z",
      movementType: "supply",
      productType: "kerosene",
      nomenclatureId: nomenclatureIdByProductType.kerosene,
      supplierId: supplier.id,
      toWarehouseId: vat20Warehouse.id,
      quantityTonnes: 1,
      purchasePricePerTonne: 12_000,
      totalCost: 12_000,
      costPerTonne: 12_000,
      vatRateId: vat10.id,
      vatRate: 10,
      vatPerTonne: 12_000 * 10 / 110,
      isDraft: false,
      notes: "must reject mixed VAT rate",
    },
  });
  assert.match(mismatchedSupply.message, /закреплена ставка НДС 20%/);

  const vat10Warehouse = (
    await pool.query(
      `INSERT INTO warehouses
         (name, current_balance_tonnes, average_cost_per_tonne,
          pvkj_balance_tonnes, pvkj_average_cost_per_tonne)
       VALUES ($1, 0, 0, 0, 0)
       RETURNING id`,
      [`critical-flow-vat-10-${randomUUID()}`],
    )
  ).rows[0];
  await createVatReceipt(vat10Warehouse.id, vat10, "first 10% VAT receipt");
  const mismatchedTransfer = await api("/api/movement", {
    method: "POST",
    expectedStatus: 400,
    body: {
      movementDate: "2026-10-17T13:00:00.000Z",
      movementType: "internal",
      productType: "kerosene",
      nomenclatureId: nomenclatureIdByProductType.kerosene,
      fromWarehouseId: vat20Warehouse.id,
      toWarehouseId: vat10Warehouse.id,
      quantityTonnes: 0.25,
      totalCost: 3_000,
      costPerTonne: 12_000,
      isDraft: false,
      notes: "must reject transfer between different VAT rates",
    },
  });
  assert.match(mismatchedTransfer.message, /закреплена ставка НДС 10%/);
  await waitForAuditOperations("movement", receiptForRestore.id, ["CREATE"]);

  await api(`/api/movement/${receiptForRestore.id}`, { method: "DELETE" });
  assertStock(
    await getStock("warehouses", receiptRestoreWarehouse.id),
    1,
    10_000,
    "warehouse receipt after API delete",
  );
  const deletedReceiptLedger = await pool.query(
    `SELECT id, sum, price_per_tonne, deleted_at
     FROM warehouse_transactions
     WHERE source_type = 'movement' AND source_id = $1`,
    [receiptForRestore.id],
  );
  assert.equal(deletedReceiptLedger.rows.length, 1);
  assert.equal(deletedReceiptLedger.rows[0].id, receiptTransactionId);
  assert.equal(Number(deletedReceiptLedger.rows[0].sum), 20_000);
  assert.equal(Number(deletedReceiptLedger.rows[0].price_per_tonne), 20_000);
  assert.ok(deletedReceiptLedger.rows[0].deleted_at);
  const receiptDeleteAuditId = await latestAuditId(
    "movement",
    receiptForRestore.id,
  );
  const receiptRestoreResult = await api(
    `/api/audit/rollback/${receiptDeleteAuditId}`,
    { method: "POST", body: {} },
  );
  assert.equal(receiptRestoreResult.success, true);
  assertStock(
    await getStock("warehouses", receiptRestoreWarehouse.id),
    2,
    15_000,
    "warehouse receipt after API restore",
  );
  const restoredReceipt = await pool.query(
    `SELECT purchase_price_per_tonne, total_cost, deleted_at
     FROM movement WHERE id = $1`,
    [receiptForRestore.id],
  );
  assert.equal(Number(restoredReceipt.rows[0].purchase_price_per_tonne), 20_000);
  assert.equal(Number(restoredReceipt.rows[0].total_cost), 20_000);
  assert.equal(restoredReceipt.rows[0].deleted_at, null);
  const restoredReceiptLedger = await pool.query(
    `SELECT id, transaction_type, quantity_tonnes, sum, price_per_tonne,
            balance_after_tonnes, average_cost_after_per_tonne, deleted_at
     FROM warehouse_transactions
     WHERE source_type = 'movement' AND source_id = $1`,
    [receiptForRestore.id],
  );
  assert.equal(restoredReceiptLedger.rows.length, 1);
  assert.equal(restoredReceiptLedger.rows[0].id, receiptTransactionId);
  assert.equal(restoredReceiptLedger.rows[0].transaction_type, "receipt");
  assert.equal(Number(restoredReceiptLedger.rows[0].quantity_tonnes), 1);
  assert.equal(Number(restoredReceiptLedger.rows[0].sum), 20_000);
  assert.equal(Number(restoredReceiptLedger.rows[0].price_per_tonne), 20_000);
  assert.equal(Number(restoredReceiptLedger.rows[0].balance_after_tonnes), 2);
  assert.equal(
    Number(restoredReceiptLedger.rows[0].average_cost_after_per_tonne),
    15_000,
  );
  assert.equal(restoredReceiptLedger.rows[0].deleted_at, null);
  const receiptLedgerCounts = await pool.query(
    `SELECT COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE deleted_at IS NULL)::int AS active
     FROM warehouse_transactions
     WHERE source_type = 'movement' AND source_id = $1`,
    [receiptForRestore.id],
  );
  assert.deepEqual(receiptLedgerCounts.rows[0], { total: 1, active: 1 });
  await waitForAuditOperations("movement", receiptForRestore.id, [
    "CREATE",
    "DELETE",
    "RESTORE",
  ]);
  const rolledBackReceiptDelete = await pool.query(
    "SELECT rolled_back_at FROM audit_log WHERE id = $1",
    [receiptDeleteAuditId],
  );
  assert.ok(rolledBackReceiptDelete.rows[0]?.rolled_back_at);

  // Internal warehouse transfers must keep both ledgers and weighted cost in sync,
  // including when an existing transfer is edited to an earlier business date.
  const transferWarehouse = (
    await pool.query(
      `INSERT INTO warehouses
         (name, current_balance_tonnes, average_cost_per_tonne,
          pvkj_balance_tonnes, pvkj_average_cost_per_tonne)
       VALUES ('critical-flow-transfer-warehouse', 0, 0, 0, 0)
       RETURNING id`,
    )
  ).rows[0];
  const sourceBeforeTransfer = await getStock("warehouses", warehouse.id);
  const transferCreated = await api("/api/movement", {
    method: "POST",
    expectedStatus: 201,
    body: {
      movementDate: "2026-10-26T08:00:00.000Z",
      movementType: "internal",
      productType: "kerosene",
      nomenclatureId: foreignDraftNomenclature.id,
      fromWarehouseId: warehouse.id,
      toWarehouseId: transferWarehouse.id,
      quantityTonnes: 0.02,
      purchasePricePerTonne: 10_000,
      totalCost: 200,
      costPerTonne: 10_000,
      isDraft: false,
      notes: "critical flow warehouse transfer",
    },
  });
  const transferId = transferCreated.id;
  assert.ok(transferId, "warehouse transfer is created");
  assert.equal(Number(transferCreated.quantityTonnes), 0.02);
  assert.equal(Number(transferCreated.purchasePricePerTonne), 10_000);
  assert.equal(Number(transferCreated.totalCost), 200);
  const storedMovement = await pool.query(
    `SELECT quantity_tonnes, purchase_price_per_tonne,
            total_cost, cost_per_tonne, product_type, nomenclature_id
     FROM movement WHERE id = $1`,
    [transferId],
  );
  assert.equal(Number(storedMovement.rows[0].quantity_tonnes), 0.02);
  assert.equal(Number(storedMovement.rows[0].purchase_price_per_tonne), 10_000);
  assert.equal(Number(storedMovement.rows[0].total_cost), 200);
  assert.equal(Number(storedMovement.rows[0].cost_per_tonne), 10_000);
  assert.equal(storedMovement.rows[0].product_type, "kerosene");
  assert.equal(
    storedMovement.rows[0].nomenclature_id,
    foreignDraftNomenclature.id,
  );
  const listedMovements = await api("/api/movement?pageSize=500");
  const listedTransfer = listedMovements.data.find(
    (item) => item.id === transferId,
  );
  assert.equal(Number(listedTransfer.quantityTonnes), 0.02);
  assertStock(
    await getStock("warehouses", warehouse.id),
    sourceBeforeTransfer.quantityTonnes - 0.02,
    sourceBeforeTransfer.averageCostPerTonne,
    "warehouse transfer source after create",
  );
  assertStock(
    await getStock("warehouses", transferWarehouse.id),
    0.02,
    10_000,
    "warehouse transfer destination after create",
  );

  const transferUpdated = await api(`/api/movement/${transferId}`, {
    method: "PATCH",
    body: {
      movementDate: "2026-10-05T08:00:00.000Z",
      movementType: "internal",
      productType: "kerosene",
      fromWarehouseId: warehouse.id,
      toWarehouseId: transferWarehouse.id,
      quantityTonnes: 0.025,
      totalCost: 250,
      costPerTonne: 10_000,
      isDraft: false,
      notes: "critical flow warehouse transfer edited retroactively",
    },
  });
  assert.equal(transferUpdated.id, transferId);
  assert.equal(Number(transferUpdated.quantityTonnes), 0.025);
  await waitForCompletedQueue(
    "recalculation_queue",
    "warehouse_id",
    warehouse.id,
    "kerosene",
  );
  await waitForCompletedQueue(
    "recalculation_queue",
    "warehouse_id",
    transferWarehouse.id,
    "kerosene",
  );
  assertStock(
    await getStock("warehouses", warehouse.id),
    sourceBeforeTransfer.quantityTonnes - 0.025,
    sourceBeforeTransfer.averageCostPerTonne,
    "warehouse transfer source after backdated edit",
  );
  assertStock(
    await getStock("warehouses", transferWarehouse.id),
    0.025,
    10_000,
    "warehouse transfer destination after backdated edit",
  );
  const activeWarehouseTransactions = await pool.query(
    `SELECT transaction_type, quantity_tonnes, sum, deleted_at
     FROM warehouse_transactions
     WHERE source_type = 'movement' AND source_id = $1
     ORDER BY transaction_type`,
    [transferId],
  );
  assert.equal(activeWarehouseTransactions.rows.length, 2);
  assert.deepEqual(
    activeWarehouseTransactions.rows.map((row) => row.transaction_type).sort(),
    ["transfer_in", "transfer_out"],
  );
  assert.ok(
    activeWarehouseTransactions.rows.every((row) => row.deleted_at === null),
    "both active warehouse transactions remain linked to the transfer",
  );
  assert.deepEqual(
    activeWarehouseTransactions.rows.map((row) => Number(row.quantity_tonnes)).sort((a, b) => a - b),
    [-0.025, 0.025],
    "transfer source and destination quantities reconcile",
  );
  assert.ok(
    Math.abs(Number(activeWarehouseTransactions.rows.find((row) => row.transaction_type === "transfer_in").sum) - 250) < 0.011,
    "the destination movement retains the transferred acquisition cost",
  );
  await waitForAuditOperations("movement", transferId, ["CREATE", "UPDATE"]);
  await api(`/api/movement/${transferId}`, { method: "DELETE" });
  await waitForCompletedQueue(
    "recalculation_queue",
    "warehouse_id",
    warehouse.id,
    "kerosene",
  );
  await waitForCompletedQueue(
    "recalculation_queue",
    "warehouse_id",
    transferWarehouse.id,
    "kerosene",
  );
  assertStock(
    await getStock("warehouses", warehouse.id),
    sourceBeforeTransfer.quantityTonnes,
    sourceBeforeTransfer.averageCostPerTonne,
    "warehouse transfer source after delete",
  );
  assertStock(
    await getStock("warehouses", transferWarehouse.id),
    0,
    0,
    "warehouse transfer destination after delete",
  );
  const deletedWarehouseTransactions = await pool.query(
    `SELECT COUNT(*)::int AS count
     FROM warehouse_transactions
     WHERE source_type = 'movement' AND source_id = $1 AND deleted_at IS NOT NULL`,
    [transferId],
  );
  assert.equal(
    deletedWarehouseTransactions.rows[0].count,
    2,
    "deleting a transfer soft-deletes both inventory movements",
  );
  const transferDeleteAuditId = await latestAuditId("movement", transferId);
  const restoredTransfer = await api(
    `/api/audit/rollback/${transferDeleteAuditId}`,
    { method: "POST", body: {} },
  );
  assert.equal(restoredTransfer.success, true);
  await waitForCompletedQueue(
    "recalculation_queue",
    "warehouse_id",
    warehouse.id,
    "kerosene",
  );
  await waitForCompletedQueue(
    "recalculation_queue",
    "warehouse_id",
    transferWarehouse.id,
    "kerosene",
  );
  assertStock(
    await getStock("warehouses", warehouse.id),
    sourceBeforeTransfer.quantityTonnes - 0.025,
    sourceBeforeTransfer.averageCostPerTonne,
    "warehouse transfer source after restore",
  );
  assertStock(
    await getStock("warehouses", transferWarehouse.id),
    0.025,
    10_000,
    "warehouse transfer destination after restore",
  );
  const restoredWarehouseTransactions = await pool.query(
    `SELECT COUNT(*)::int AS count
     FROM warehouse_transactions
     WHERE source_type = 'movement' AND source_id = $1 AND deleted_at IS NULL`,
    [transferId],
  );
  assert.equal(
    restoredWarehouseTransactions.rows[0].count,
    2,
    "restoring a transfer restores both inventory movements",
  );
  await waitForAuditOperations("movement", transferId, ["CREATE", "UPDATE", "DELETE", "RESTORE"]);

  // A transfer between a warehouse and fuel equipment has the same lifecycle.
  const transferEquipment = (
    await pool.query(
      `INSERT INTO equipments
       (name, current_balance_tonnes, average_cost_per_tonne)
       VALUES ('critical-flow-transfer-equipment', 0, 0)
       RETURNING id`,
    )
  ).rows[0];
  const tonneUnit = (
    await pool.query(
      `INSERT INTO units_of_measure (short_name, full_name)
       VALUES ('t-critical-flow', 'Tonne critical flow')
       RETURNING id`,
    )
  ).rows[0];
  const keroseneNomenclature = (
    await pool.query(
      `INSERT INTO nomenclature (product_type, name, unit_id)
       VALUES ('kerosene', 'critical-flow-kerosene', $1)
       RETURNING id`,
      [tonneUnit.id],
    )
  ).rows[0];
  const sourceBeforeEquipmentTransfer = await getStock("warehouses", warehouse.id);
  const equipmentTransferCreated = await api("/api/equipment-movement", {
    method: "POST",
    expectedStatus: 201,
    body: {
      movementDate: "2026-10-26T09:00:00.000Z",
      movementType: "storage_to_tzk",
      productType: "kerosene",
      nomenclatureId: keroseneNomenclature.id,
      fromWarehouseId: warehouse.id,
      toEquipmentId: transferEquipment.id,
      quantityTonnes: 0.01,
      totalCost: 100,
      costPerTonne: 10_000,
      isDraft: false,
      notes: "critical flow warehouse to equipment",
    },
  });
  const equipmentTransferId = equipmentTransferCreated.id;
  assert.ok(equipmentTransferId, "warehouse-to-equipment transfer is created");
  assert.equal(Number(equipmentTransferCreated.quantityTonnes), 0.01);
  assert.equal(Number(equipmentTransferCreated.costPerTonne), 10_000);
  const storedEquipmentTransfer = await pool.query(
    `SELECT quantity_tonnes, cost_per_tonne, total_cost
     FROM equipment_movement WHERE id = $1`,
    [equipmentTransferId],
  );
  assert.equal(Number(storedEquipmentTransfer.rows[0].quantity_tonnes), 0.01);
  assert.equal(Number(storedEquipmentTransfer.rows[0].cost_per_tonne), 10_000);
  assert.equal(Number(storedEquipmentTransfer.rows[0].total_cost), 100);
  const listedEquipmentMovements = await api(
    "/api/equipment-movement?pageSize=500",
  );
  const listedEquipmentTransfer = listedEquipmentMovements.items.find(
    (item) => item.id === equipmentTransferId,
  );
  assert.equal(Number(listedEquipmentTransfer.quantityTonnes), 0.01);
  assertStock(
    await getStock("warehouses", warehouse.id),
    sourceBeforeEquipmentTransfer.quantityTonnes - 0.01,
    sourceBeforeEquipmentTransfer.averageCostPerTonne,
    "equipment transfer warehouse source after create",
  );
  assertStock(
    await getStock("equipments", transferEquipment.id),
    0.01,
    10_000,
    "equipment transfer destination after create",
  );

  const equipmentTransferUpdated = await api(`/api/equipment-movement/${equipmentTransferId}`, {
    method: "PATCH",
    body: {
      movementDate: "2026-10-06T09:00:00.000Z",
      movementType: "storage_to_tzk",
      productType: "kerosene",
      nomenclatureId: keroseneNomenclature.id,
      fromWarehouseId: warehouse.id,
      toEquipmentId: transferEquipment.id,
      quantityTonnes: 0.015,
      totalCost: 150,
      costPerTonne: 10_000,
      isDraft: false,
      notes: "critical flow warehouse to equipment edited retroactively",
    },
  });
  assert.equal(Number(equipmentTransferUpdated.quantityTonnes), 0.015);
  await waitForCompletedQueue(
    "recalculation_queue",
    "warehouse_id",
    warehouse.id,
    "kerosene",
  );
  assertStock(
    await getStock("warehouses", warehouse.id),
    sourceBeforeEquipmentTransfer.quantityTonnes - 0.015,
    sourceBeforeEquipmentTransfer.averageCostPerTonne,
    "equipment transfer warehouse source after backdated edit",
  );
  assertStock(
    await getStock("equipments", transferEquipment.id),
    0.015,
    10_000,
    "equipment transfer destination after backdated edit",
  );
  const equipmentTransferRecord = await api(
    `/api/equipment-movement/${equipmentTransferId}`,
  );
  const equipmentTransferWarehouseRow = await pool.query(
    `SELECT transaction_type, quantity_tonnes, deleted_at
     FROM warehouse_transactions WHERE id = $1`,
    [equipmentTransferRecord.sourceWarehouseTransactionId],
  );
  assert.equal(equipmentTransferWarehouseRow.rows.length, 1);
  assert.equal(equipmentTransferWarehouseRow.rows[0].transaction_type, "transfer_out");
  assert.equal(Number(equipmentTransferWarehouseRow.rows[0].quantity_tonnes), -0.015);
  assert.equal(
    equipmentTransferWarehouseRow.rows[0].deleted_at,
    null,
    "the warehouse source movement remains active",
  );
  const equipmentTransferEquipmentRow = await pool.query(
    `SELECT transaction_type, quantity_tonnes, sum, deleted_at
     FROM equipment_transactions WHERE id = $1`,
    [equipmentTransferRecord.transactionId],
  );
  assert.equal(equipmentTransferEquipmentRow.rows.length, 1);
  assert.equal(equipmentTransferEquipmentRow.rows[0].transaction_type, "transfer_in");
  assert.equal(Number(equipmentTransferEquipmentRow.rows[0].quantity_tonnes), 0.015);
  assert.ok(
    Math.abs(Number(equipmentTransferEquipmentRow.rows[0].sum) - 150) < 0.011,
    "equipment receipt keeps the source transfer cost",
  );
  assert.equal(
    equipmentTransferEquipmentRow.rows[0].deleted_at,
    null,
    "the equipment destination movement remains active",
  );
  const equipmentTransferDeleteAuditWait = waitForAuditOperations(
    "equipment_movement",
    equipmentTransferId,
    ["CREATE", "UPDATE"],
  );
  await equipmentTransferDeleteAuditWait;
  await api(`/api/equipment-movement/${equipmentTransferId}`, { method: "DELETE" });
  await waitForCompletedQueue(
    "recalculation_queue",
    "warehouse_id",
    warehouse.id,
    "kerosene",
  );
  assertStock(
    await getStock("warehouses", warehouse.id),
    sourceBeforeEquipmentTransfer.quantityTonnes,
    sourceBeforeEquipmentTransfer.averageCostPerTonne,
    "equipment transfer warehouse source after delete",
  );
  assertStock(
    await getStock("equipments", transferEquipment.id),
    0,
    10_000,
    "equipment transfer destination after delete",
  );
  const equipmentTransferDeleteAuditId = await latestAuditId(
    "equipment_movement",
    equipmentTransferId,
  );
  const restoredEquipmentTransfer = await api(
    `/api/audit/rollback/${equipmentTransferDeleteAuditId}`,
    { method: "POST", body: {} },
  );
  assert.equal(restoredEquipmentTransfer.success, true);
  await waitForCompletedQueue(
    "recalculation_queue",
    "warehouse_id",
    warehouse.id,
    "kerosene",
  );
  assertStock(
    await getStock("warehouses", warehouse.id),
    sourceBeforeEquipmentTransfer.quantityTonnes - 0.015,
    sourceBeforeEquipmentTransfer.averageCostPerTonne,
    "equipment transfer warehouse source after restore",
  );
  assertStock(
    await getStock("equipments", transferEquipment.id),
    0.015,
    10_000,
    "equipment transfer destination after restore",
  );
  await waitForAuditOperations(
    "equipment_movement",
    equipmentTransferId,
    ["CREATE", "UPDATE", "DELETE", "RESTORE"],
  );
  const restoredEquipmentTransactions = await pool.query(
    `SELECT COUNT(*)::int AS count
     FROM equipment_transactions
     WHERE source_type = 'movement' AND source_id = $1 AND deleted_at IS NULL`,
    [equipmentTransferId],
  );
  assert.equal(
    restoredEquipmentTransactions.rows[0].count,
    1,
    "restoring the equipment transfer restores its equipment ledger entry",
  );

  // A later, higher-cost receipt makes a backdated equipment return recalculate
  // its source cost and cascade that cost into the receiving warehouse.
  const equipmentTopUp = await api("/api/equipment-movement", {
    method: "POST",
    expectedStatus: 201,
    body: {
      movementDate: "2026-11-01T09:00:00.000Z",
      movementType: "storage_to_tzk",
      productType: "kerosene",
      nomenclatureId: keroseneNomenclature.id,
      fromWarehouseId: warehouse.id,
      toEquipmentId: transferEquipment.id,
      quantityTonnes: "0.005",
      totalCost: 100,
      costPerTonne: 20_000,
      isDraft: false,
      notes: "critical flow equipment cost checkpoint",
    },
  });
  assert.ok(equipmentTopUp.id, "later equipment receipt is created");
  assertStock(
    await getStock("equipments", transferEquipment.id),
    0.02,
    12_500,
    "equipment after later higher-cost receipt",
  );

  const returnWarehouseBefore = await getStock(
    "warehouses",
    transferWarehouse.id,
  );
  const equipmentReturn = await api("/api/equipment-movement", {
    method: "POST",
    expectedStatus: 201,
    body: {
      movementDate: "2026-11-02T09:00:00.000Z",
      movementType: "tzk_to_storage",
      productType: "kerosene",
      nomenclatureId: keroseneNomenclature.id,
      fromEquipmentId: transferEquipment.id,
      toWarehouseId: transferWarehouse.id,
      quantityTonnes: "0.005",
      totalCost: 62.5,
      costPerTonne: 12_500,
      isDraft: false,
      notes: "critical flow equipment to warehouse",
    },
  });
  const equipmentReturnId = equipmentReturn.id;
  assert.ok(equipmentReturnId, "equipment-to-warehouse transfer is created");
  assertStock(
    await getStock("equipments", transferEquipment.id),
    0.015,
    12_500,
    "equipment return source after create",
  );
  assertStock(
    await getStock("warehouses", transferWarehouse.id),
    returnWarehouseBefore.quantityTonnes + 0.005,
    (returnWarehouseBefore.quantityTonnes * returnWarehouseBefore.averageCostPerTonne + 62.5) /
      (returnWarehouseBefore.quantityTonnes + 0.005),
    "equipment return warehouse destination after create",
  );

  await api(`/api/equipment-movement/${equipmentReturnId}`, {
    method: "PATCH",
    body: {
      movementDate: "2026-10-15T09:00:00.000Z",
      movementType: "tzk_to_storage",
      productType: "kerosene",
      nomenclatureId: keroseneNomenclature.id,
      fromEquipmentId: transferEquipment.id,
      toWarehouseId: transferWarehouse.id,
      quantityTonnes: "0.006",
      totalCost: 75,
      costPerTonne: 12_500,
      isDraft: false,
      notes: "critical flow equipment return edited retroactively",
    },
  });
  await waitForCompletedQueue(
    "equipment_recalculation_queue",
    "equipment_id",
    transferEquipment.id,
    "kerosene",
  );
  await waitForCompletedQueue(
    "recalculation_queue",
    "warehouse_id",
    transferWarehouse.id,
    "kerosene",
  );
  assertStock(
    await getStock("equipments", transferEquipment.id),
    0.014,
    190 / 0.014,
    "equipment return source after backdated edit",
  );
  assertStock(
    await getStock("warehouses", transferWarehouse.id),
    returnWarehouseBefore.quantityTonnes + 0.006,
    (returnWarehouseBefore.quantityTonnes * returnWarehouseBefore.averageCostPerTonne + 60) /
      (returnWarehouseBefore.quantityTonnes + 0.006),
    "equipment return warehouse destination after backdated edit",
  );
  const equipmentReturnRecord = await api(
    `/api/equipment-movement/${equipmentReturnId}`,
  );
  assert.ok(
    Math.abs(Number(equipmentReturnRecord.totalCost) - 60) < 0.011,
    "retroactive equipment recalculation updates the return's transferred cost",
  );
  assert.ok(
    Math.abs(Number(equipmentReturnRecord.costPerTonne) - 10_000) < 0.011,
    "return cost uses the equipment average at the backdated date",
  );
  const equipmentReturnEquipmentRow = await pool.query(
    `SELECT id, transaction_type, quantity_tonnes, sum, deleted_at
     FROM equipment_transactions WHERE id = $1`,
    [equipmentReturnRecord.sourceTransactionId],
  );
  assert.equal(equipmentReturnEquipmentRow.rows.length, 1);
  assert.equal(equipmentReturnEquipmentRow.rows[0].transaction_type, "transfer_out");
  assert.equal(Number(equipmentReturnEquipmentRow.rows[0].quantity_tonnes), -0.006);
  assert.ok(
    Math.abs(Number(equipmentReturnEquipmentRow.rows[0].sum) - 60) < 0.011,
    "equipment source ledger reflects the recalculated transferred cost",
  );
  assert.equal(equipmentReturnEquipmentRow.rows[0].deleted_at, null);
  const equipmentReturnWarehouseRow = await pool.query(
    `SELECT id, transaction_type, quantity_tonnes, sum, deleted_at
     FROM warehouse_transactions WHERE id = $1`,
    [equipmentReturnRecord.warehouseTransactionId],
  );
  assert.equal(equipmentReturnWarehouseRow.rows.length, 1);
  assert.equal(equipmentReturnWarehouseRow.rows[0].transaction_type, "transfer_in");
  assert.equal(Number(equipmentReturnWarehouseRow.rows[0].quantity_tonnes), 0.006);
  assert.ok(
    Math.abs(Number(equipmentReturnWarehouseRow.rows[0].sum) - 60) < 0.011,
    "warehouse destination ledger receives the recalculated transfer cost",
  );
  assert.equal(equipmentReturnWarehouseRow.rows[0].deleted_at, null);
  const originalEquipmentReturnLedgerIds = {
    equipment: equipmentReturnEquipmentRow.rows[0].id,
    warehouse: equipmentReturnWarehouseRow.rows[0].id,
  };

  await waitForAuditOperations("equipment_movement", equipmentReturnId, ["CREATE", "UPDATE"]);
  await api(`/api/equipment-movement/${equipmentReturnId}`, { method: "DELETE" });
  await waitForCompletedQueue(
    "equipment_recalculation_queue",
    "equipment_id",
    transferEquipment.id,
    "kerosene",
  );
  assertStock(
    await getStock("equipments", transferEquipment.id),
    0.02,
    12_500,
    "equipment return source after delete",
  );
  assertStock(
    await getStock("warehouses", transferWarehouse.id),
    returnWarehouseBefore.quantityTonnes,
    returnWarehouseBefore.averageCostPerTonne,
    "equipment return warehouse destination after delete",
  );
  const deletedReturnRows = await pool.query(
    `SELECT
       (SELECT COUNT(*)::int FROM equipment_transactions
        WHERE source_type = 'movement' AND source_id = $1 AND deleted_at IS NOT NULL) AS equipment_count,
       (SELECT COUNT(*)::int FROM warehouse_transactions
        WHERE source_type = 'movement' AND source_id = $1 AND deleted_at IS NOT NULL) AS warehouse_count`,
    [equipmentReturnId],
  );
  assert.equal(deletedReturnRows.rows[0].equipment_count, 1);
  assert.equal(deletedReturnRows.rows[0].warehouse_count, 1);

  const equipmentReturnDeleteAuditId = await latestAuditId(
    "equipment_movement",
    equipmentReturnId,
  );
  const restoredEquipmentReturn = await api(
    `/api/audit/rollback/${equipmentReturnDeleteAuditId}`,
    { method: "POST", body: {} },
  );
  assert.equal(restoredEquipmentReturn.success, true);
  await waitForCompletedQueue(
    "equipment_recalculation_queue",
    "equipment_id",
    transferEquipment.id,
    "kerosene",
  );
  assertStock(
    await getStock("equipments", transferEquipment.id),
    0.014,
    190 / 0.014,
    "equipment return source after audit restore",
  );
  assertStock(
    await getStock("warehouses", transferWarehouse.id),
    returnWarehouseBefore.quantityTonnes + 0.006,
    (returnWarehouseBefore.quantityTonnes * returnWarehouseBefore.averageCostPerTonne + 60) /
      (returnWarehouseBefore.quantityTonnes + 0.006),
    "equipment return warehouse destination after audit restore",
  );
  await waitForAuditOperations(
    "equipment_movement",
    equipmentReturnId,
    ["CREATE", "UPDATE", "DELETE", "RESTORE"],
  );
  const restoredReturnRows = await pool.query(
    `SELECT
       (SELECT COUNT(*)::int FROM equipment_transactions
        WHERE source_type = 'movement' AND source_id = $1) AS equipment_total,
       (SELECT COUNT(*)::int FROM equipment_transactions
        WHERE source_type = 'movement' AND source_id = $1
          AND deleted_at IS NULL) AS equipment_active,
       (SELECT COUNT(*)::int FROM warehouse_transactions
        WHERE source_type = 'movement' AND source_id = $1) AS warehouse_total,
       (SELECT COUNT(*)::int FROM warehouse_transactions
        WHERE source_type = 'movement' AND source_id = $1
          AND deleted_at IS NULL) AS warehouse_active`,
    [equipmentReturnId],
  );
  assert.deepEqual(restoredReturnRows.rows[0], {
    equipment_total: 1,
    equipment_active: 1,
    warehouse_total: 1,
    warehouse_active: 1,
  });
  const restoredEquipmentReturnLedgers = await pool.query(
    `SELECT id, transaction_type, quantity_tonnes, sum, deleted_at
     FROM equipment_transactions
     WHERE source_type = 'movement' AND source_id = $1`,
    [equipmentReturnId],
  );
  assert.equal(restoredEquipmentReturnLedgers.rows.length, 1);
  assert.equal(
    restoredEquipmentReturnLedgers.rows[0].id,
    originalEquipmentReturnLedgerIds.equipment,
    "audit restore reactivates the original equipment ledger row",
  );
  assert.equal(restoredEquipmentReturnLedgers.rows[0].transaction_type, "transfer_out");
  assert.equal(Number(restoredEquipmentReturnLedgers.rows[0].quantity_tonnes), -0.006);
  assert.ok(
    Math.abs(Number(restoredEquipmentReturnLedgers.rows[0].sum) - 60) < 0.011,
  );
  assert.equal(restoredEquipmentReturnLedgers.rows[0].deleted_at, null);
  const restoredWarehouseReturnLedgers = await pool.query(
    `SELECT id, transaction_type, quantity_tonnes, sum, deleted_at
     FROM warehouse_transactions
     WHERE source_type = 'movement' AND source_id = $1`,
    [equipmentReturnId],
  );
  assert.equal(restoredWarehouseReturnLedgers.rows.length, 1);
  assert.equal(
    restoredWarehouseReturnLedgers.rows[0].id,
    originalEquipmentReturnLedgerIds.warehouse,
    "audit restore reactivates the original warehouse ledger row",
  );
  assert.equal(restoredWarehouseReturnLedgers.rows[0].transaction_type, "transfer_in");
  assert.equal(Number(restoredWarehouseReturnLedgers.rows[0].quantity_tonnes), 0.006);
  assert.ok(
    Math.abs(Number(restoredWarehouseReturnLedgers.rows[0].sum) - 60) < 0.011,
  );
  assert.equal(restoredWarehouseReturnLedgers.rows[0].deleted_at, null);

  // PVKJ returns use the separate PVKJ balances and restore one row in each
  // inventory ledger, independently of the kerosene lifecycle above.
  const pvkjReturnFixture = randomUUID();
  const pvkjReturnWarehouse = (
    await pool.query(
      `INSERT INTO warehouses
         (name, current_balance_tonnes, average_cost_per_tonne,
          pvkj_balance_tonnes, pvkj_average_cost_per_tonne)
       VALUES ($1, 0, 0, 0, 0)
       RETURNING id`,
      [`critical-flow-pvkj-return-warehouse-${pvkjReturnFixture}`],
    )
  ).rows[0];
  const pvkjReturnEquipment = (
    await pool.query(
      `INSERT INTO equipments
         (name, current_balance_tonnes, average_cost_per_tonne,
          pvkj_balance_tonnes, pvkj_average_cost_per_tonne)
       VALUES ($1, 0, 0, 0.02, 12000)
       RETURNING id`,
      [`critical-flow-pvkj-return-equipment-${pvkjReturnFixture}`],
    )
  ).rows[0];
  await pool.query(
    `INSERT INTO equipment_transactions
       (equipment_id, transaction_type, product_type, source_type,
        quantity_tonnes, price_per_tonne, balance_before_tonnes,
        balance_after_tonnes, average_cost_before_per_tonne,
        average_cost_after_per_tonne, sum, transaction_date)
     VALUES ($1, 'receipt', 'pvkj', 'critical_flow_seed',
             0.02, 12000, 0, 0.02, 0, 12000, 240, '2026-10-01T00:00:00.000Z')`,
    [pvkjReturnEquipment.id],
  );
  const pvkjReturnQuantityTonnes = 0.005;
  const pvkjReturnCostPerTonne = 12_000;
  const pvkjReturnTotalCost =
    pvkjReturnQuantityTonnes * pvkjReturnCostPerTonne;
  const pvkjEquipmentBeforeReturn = await getStock(
    "equipments",
    pvkjReturnEquipment.id,
    "pvkj",
  );
  const pvkjWarehouseBeforeReturn = await getStock(
    "warehouses",
    pvkjReturnWarehouse.id,
    "pvkj",
  );
  const pvkjEquipmentReturn = await api("/api/equipment-movement", {
    method: "POST",
    expectedStatus: 201,
    body: {
      movementDate: "2026-10-30T09:00:00.000Z",
      movementType: "tzk_to_storage",
      productType: "pvkj",
      nomenclatureId: pvkjNomenclature.id,
      fromEquipmentId: pvkjReturnEquipment.id,
      toWarehouseId: pvkjReturnWarehouse.id,
      quantityTonnes: String(pvkjReturnQuantityTonnes),
      totalCost: pvkjReturnTotalCost,
      costPerTonne: pvkjReturnCostPerTonne,
      isDraft: false,
      notes: `critical flow PVKJ equipment return ${pvkjReturnFixture}`,
    },
  });
  const pvkjEquipmentReturnId = pvkjEquipmentReturn.id;
  assert.ok(pvkjEquipmentReturnId, "PVKJ equipment return is created");
  assert.equal(pvkjEquipmentReturn.productType, "pvkj");
  assert.equal(pvkjEquipmentReturn.nomenclatureId, pvkjNomenclature.id);
  assertStock(
    await getStock("equipments", pvkjReturnEquipment.id, "pvkj"),
    pvkjEquipmentBeforeReturn.quantityTonnes - pvkjReturnQuantityTonnes,
    pvkjReturnCostPerTonne,
    "PVKJ equipment after return create",
  );
  assertStock(
    await getStock("warehouses", pvkjReturnWarehouse.id, "pvkj"),
    pvkjWarehouseBeforeReturn.quantityTonnes + pvkjReturnQuantityTonnes,
    pvkjReturnCostPerTonne,
    "PVKJ warehouse after return create",
  );
  const pvkjReturnRecord = await pool.query(
    `SELECT product_type, nomenclature_id, quantity_tonnes, cost_per_tonne,
            total_cost, deleted_at
     FROM equipment_movement WHERE id = $1`,
    [pvkjEquipmentReturnId],
  );
  assert.equal(pvkjReturnRecord.rows[0].product_type, "pvkj");
  assert.equal(pvkjReturnRecord.rows[0].nomenclature_id, pvkjNomenclature.id);
  assert.equal(
    Number(pvkjReturnRecord.rows[0].quantity_tonnes),
    pvkjReturnQuantityTonnes,
  );
  assert.ok(
    Math.abs(Number(pvkjReturnRecord.rows[0].cost_per_tonne) -
      pvkjReturnCostPerTonne) < 0.011,
  );
  assert.ok(
    Math.abs(Number(pvkjReturnRecord.rows[0].total_cost) -
      pvkjReturnTotalCost) < 0.011,
  );
  const createdPvkjReturnLedgers = await pool.query(
    `SELECT
       (SELECT COUNT(*)::int FROM equipment_transactions
        WHERE source_type = 'movement' AND source_id = $1
          AND deleted_at IS NULL) AS equipment_active,
       (SELECT COUNT(*)::int FROM warehouse_transactions
        WHERE source_type = 'movement' AND source_id = $1
          AND deleted_at IS NULL) AS warehouse_active`,
    [pvkjEquipmentReturnId],
  );
  assert.deepEqual(createdPvkjReturnLedgers.rows[0], {
    equipment_active: 1,
    warehouse_active: 1,
  });
  await waitForAuditOperations(
    "equipment_movement",
    pvkjEquipmentReturnId,
    ["CREATE"],
  );

  await api(`/api/equipment-movement/${pvkjEquipmentReturnId}`, {
    method: "DELETE",
  });
  await waitForCompletedQueue(
    "equipment_recalculation_queue",
    "equipment_id",
    pvkjReturnEquipment.id,
    "pvkj",
    { requireTask: false },
  );
  await waitForCompletedQueue(
    "recalculation_queue",
    "warehouse_id",
    pvkjReturnWarehouse.id,
    "pvkj",
    { requireTask: false },
  );
  assertStock(
    await getStock("equipments", pvkjReturnEquipment.id, "pvkj"),
    pvkjEquipmentBeforeReturn.quantityTonnes,
    pvkjEquipmentBeforeReturn.averageCostPerTonne,
    "PVKJ equipment after return delete",
  );
  assertStock(
    await getStock("warehouses", pvkjReturnWarehouse.id, "pvkj"),
    pvkjWarehouseBeforeReturn.quantityTonnes,
    pvkjWarehouseBeforeReturn.averageCostPerTonne,
    "PVKJ warehouse after return delete",
  );
  const deletedPvkjReturnLedgers = await pool.query(
    `SELECT
       (SELECT COUNT(*)::int FROM equipment_transactions
        WHERE source_type = 'movement' AND source_id = $1
          AND deleted_at IS NOT NULL) AS equipment_deleted,
       (SELECT COUNT(*)::int FROM warehouse_transactions
        WHERE source_type = 'movement' AND source_id = $1
          AND deleted_at IS NOT NULL) AS warehouse_deleted`,
    [pvkjEquipmentReturnId],
  );
  assert.deepEqual(deletedPvkjReturnLedgers.rows[0], {
    equipment_deleted: 1,
    warehouse_deleted: 1,
  });
  const pvkjReturnDeleteAuditId = await latestAuditId(
    "equipment_movement",
    pvkjEquipmentReturnId,
  );
  const restoredPvkjEquipmentReturn = await api(
    `/api/audit/rollback/${pvkjReturnDeleteAuditId}`,
    { method: "POST", body: {} },
  );
  assert.equal(restoredPvkjEquipmentReturn.success, true);
  await waitForCompletedQueue(
    "equipment_recalculation_queue",
    "equipment_id",
    pvkjReturnEquipment.id,
    "pvkj",
    { requireTask: false },
  );
  await waitForCompletedQueue(
    "recalculation_queue",
    "warehouse_id",
    pvkjReturnWarehouse.id,
    "pvkj",
    { requireTask: false },
  );
  assertStock(
    await getStock("equipments", pvkjReturnEquipment.id, "pvkj"),
    pvkjEquipmentBeforeReturn.quantityTonnes - pvkjReturnQuantityTonnes,
    pvkjReturnCostPerTonne,
    "PVKJ equipment after audit restore",
  );
  assertStock(
    await getStock("warehouses", pvkjReturnWarehouse.id, "pvkj"),
    pvkjWarehouseBeforeReturn.quantityTonnes + pvkjReturnQuantityTonnes,
    pvkjReturnCostPerTonne,
    "PVKJ warehouse after audit restore",
  );
  await waitForAuditOperations(
    "equipment_movement",
    pvkjEquipmentReturnId,
    ["CREATE", "DELETE", "RESTORE"],
  );
  const restoredPvkjReturnLedgers = await pool.query(
    `SELECT
       (SELECT COUNT(*)::int FROM equipment_transactions
        WHERE source_type = 'movement' AND source_id = $1) AS equipment_total,
       (SELECT COUNT(*)::int FROM equipment_transactions
        WHERE source_type = 'movement' AND source_id = $1
          AND deleted_at IS NULL) AS equipment_active,
       (SELECT COUNT(*)::int FROM warehouse_transactions
        WHERE source_type = 'movement' AND source_id = $1) AS warehouse_total,
       (SELECT COUNT(*)::int FROM warehouse_transactions
        WHERE source_type = 'movement' AND source_id = $1
          AND deleted_at IS NULL) AS warehouse_active`,
    [pvkjEquipmentReturnId],
  );
  assert.deepEqual(restoredPvkjReturnLedgers.rows[0], {
    equipment_total: 1,
    equipment_active: 1,
    warehouse_total: 1,
    warehouse_active: 1,
  });

  // Cashflow transactions are the monetary ledger: CRUD and audit rollback
  // must preserve date-based totals and linked movement references.
  const cashflowWindow = "/api/cashflow/summary?startDate=2026-10-01&endDate=2026-10-31";
  const baselineCashflow = await api(cashflowWindow);
  const summaryAmount = (summary, category) =>
    Number(summary.find((row) => row.category === category)?.total || 0);
  const baselineIncome = summaryAmount(baselineCashflow, "income");
  const baselineExpense = summaryAmount(baselineCashflow, "expense");
  const cashflowCreated = await api("/api/cashflow", {
    method: "POST",
    expectedStatus: 201,
    body: {
      transactionDate: "2026-10-26T10:00:00.000Z",
      category: "income",
      subcategory: "critical_flow",
      amount: 1000,
      currency: "RUB",
      description: "critical-flow movement settlement",
      counterparty: "critical-flow-counterparty",
      paymentMethod: "bank_transfer",
      referenceType: "movement",
      referenceId: transferId,
      isPlanned: false,
    },
  });
  const cashflowId = cashflowCreated.id;
  assert.ok(cashflowId, "cashflow transaction is created");
  assert.equal(summaryAmount(await api(cashflowWindow), "income"), baselineIncome + 1000);
  const cashflowReference = await pool.query(
    `SELECT reference_type, reference_id FROM cashflow_transactions WHERE id = $1`,
    [cashflowId],
  );
  assert.equal(cashflowReference.rows[0]?.reference_type, "movement");
  assert.equal(cashflowReference.rows[0]?.reference_id, transferId);

  const cashflowUpdated = await api(`/api/cashflow/${cashflowId}`, {
    method: "PATCH",
    body: {
      transactionDate: "2026-10-10T10:00:00.000Z",
      category: "expense",
      amount: 275,
      description: "critical-flow movement settlement corrected retroactively",
    },
  });
  assert.equal(Number(cashflowUpdated.amount), 275);
  assert.equal(
    new Date(cashflowUpdated.transactionDate).toISOString().slice(0, 10),
    "2026-10-10",
  );
  const updatedCashflowSummary = await api(cashflowWindow);
  assert.equal(summaryAmount(updatedCashflowSummary, "income"), baselineIncome);
  assert.equal(summaryAmount(updatedCashflowSummary, "expense"), baselineExpense + 275);
  await waitForAuditOperations(
    "cashflow_transactions",
    cashflowId,
    ["CREATE", "UPDATE"],
  );

  await api(`/api/cashflow/${cashflowId}`, { method: "DELETE" });
  const deletedCashflow = await pool.query(
    `SELECT deleted_at FROM cashflow_transactions WHERE id = $1`,
    [cashflowId],
  );
  assert.ok(deletedCashflow.rows[0]?.deleted_at, "cashflow transaction is soft-deleted");
  const deletedCashflowSummary = await api(cashflowWindow);
  assert.equal(summaryAmount(deletedCashflowSummary, "income"), baselineIncome);
  assert.equal(summaryAmount(deletedCashflowSummary, "expense"), baselineExpense);
  const cashflowDeleteAuditId = await latestAuditId(
    "cashflow_transactions",
    cashflowId,
  );
  const restoredCashflow = await api(
    `/api/audit/rollback/${cashflowDeleteAuditId}`,
    { method: "POST", body: {} },
  );
  assert.equal(restoredCashflow.success, true);
  const restoredCashflowRow = await pool.query(
    `SELECT deleted_at, amount, category, transaction_date
     FROM cashflow_transactions WHERE id = $1`,
    [cashflowId],
  );
  assert.equal(restoredCashflowRow.rows[0]?.deleted_at, null);
  assert.equal(Number(restoredCashflowRow.rows[0]?.amount), 275);
  assert.equal(restoredCashflowRow.rows[0]?.category, "expense");
  assert.equal(
    new Date(restoredCashflowRow.rows[0]?.transaction_date).toISOString().slice(0, 10),
    "2026-10-10",
  );
  const restoredCashflowSummary = await api(cashflowWindow);
  assert.equal(summaryAmount(restoredCashflowSummary, "income"), baselineIncome);
  assert.equal(summaryAmount(restoredCashflowSummary, "expense"), baselineExpense + 275);
  await waitForAuditOperations(
    "cashflow_transactions",
    cashflowId,
    ["CREATE", "UPDATE", "DELETE", "RESTORE"],
  );

  // Exchange advance card movements must change the balance and restore it
  // correctly when a transaction is removed.
  const advanceCardCreated = await api("/api/exchange-advances", {
    method: "POST",
    expectedStatus: 201,
    body: { sellerId: supplier.id, notes: "critical-flow advance card" },
  });
  assert.ok(advanceCardCreated.id, "exchange advance card is created");
  const advanceTxn = await api(
    `/api/exchange-advances/${advanceCardCreated.id}/transactions`,
    {
      method: "POST",
      expectedStatus: 201,
      body: {
        transactionType: "income",
        amount: 450,
        transactionDate: "2026-10-09T12:00:00.000Z",
        description: "critical-flow advance funding",
      },
    },
  );
  assert.equal(Number(advanceTxn.balanceBefore), 0);
  assert.equal(Number(advanceTxn.balanceAfter), 450);
  const advanceCardAfterCredit = await api(
    `/api/exchange-advances/${advanceCardCreated.id}`,
  );
  assert.equal(Number(advanceCardAfterCredit.currentBalance), 450);
  const advanceTransactions = await api(
    `/api/exchange-advances/${advanceCardCreated.id}/transactions`,
  );
  assert.equal(advanceTransactions.total, 1);
  assert.equal(advanceTransactions.data[0]?.id, advanceTxn.id);
  await api(`/api/exchange-advances/transactions/${advanceTxn.id}`, {
    method: "DELETE",
  });
  const advanceCardAfterDelete = await api(
    `/api/exchange-advances/${advanceCardCreated.id}`,
  );
  assert.equal(
    Number(advanceCardAfterDelete.currentBalance),
    0,
    "deleting the advance transaction restores its prior card balance",
  );
  const deletedAdvanceTxn = await pool.query(
    `SELECT deleted_at FROM exchange_advance_transactions WHERE id = $1`,
    [advanceTxn.id],
  );
  assert.ok(deletedAdvanceTxn.rows[0]?.deleted_at);
  await waitForAuditOperations(
    "exchange_advance_cards",
    advanceCardCreated.id,
    ["CREATE"],
  );
});

test("warehouse inventory endpoint operates on tonne-only stock fields", async () => {
  const inventoryUnitId = (
    await pool.query(
      "INSERT INTO units_of_measure (short_name, full_name) VALUES ($1, $2) RETURNING id",
      [`inventory-${randomUUID()}`, "Inventory test unit"],
    )
  ).rows[0].id;
  const inventoryNomenclatureName = `Inventory nomenclature ${randomUUID()}`;
  const inventoryNomenclatureId = (
    await pool.query(
      "INSERT INTO nomenclature (product_type, name, unit_id) VALUES ('kerosene', $1, $2) RETURNING id",
      [inventoryNomenclatureName, inventoryUnitId],
    )
  ).rows[0].id;
  const inventoryNomenclatureOptions = await api(
    "/api/warehouses/inventory-nomenclature?productType=kerosene",
  );
  assert.ok(
    inventoryNomenclatureOptions.some((item) => item.id === inventoryNomenclatureId),
    "warehouse editors can load nomenclature options for inventory",
  );
  await api("/api/warehouses/inventory-nomenclature?productType=service", {
    expectedStatus: 400,
  });
  const warehouseId = (
    await pool.query(
      `INSERT INTO warehouses
         (name, current_balance_tonnes, average_cost_per_tonne,
          pvkj_balance_tonnes, pvkj_average_cost_per_tonne)
       VALUES ('warehouse-inventory-tonne-check', 1.00000, 10000, 0, 0)
       RETURNING id`,
    )
  ).rows[0].id;
  await pool.query(
    `INSERT INTO warehouse_transactions
       (warehouse_id, transaction_type, product_type, quantity_tonnes,
        source_type, balance_before_tonnes, balance_after_tonnes,
        average_cost_before_per_tonne, average_cost_after_per_tonne,
        sum, price_per_tonne, transaction_date)
     VALUES ($1, 'receipt', 'kerosene', 1.00000, 'inventory_test_seed',
             0.00000, 1.00000, 0, 10000, 10000, 10000,
             '2026-10-01T00:00:00.000Z')`,
    [warehouseId],
  );

  await api(`/api/warehouses/${warehouseId}/inventory`, {
    method: "POST",
    body: {
      productType: "kerosene",
      targetDate: "2026-10-02",
      targetBalanceTonnes: 1.23456,
      targetAverageCostPerTonne: 12345.67,
      nomenclatureId: inventoryNomenclatureId,
    },
  });
  await waitForCompletedQueue(
    "recalculation_queue",
    "warehouse_id",
    warehouseId,
    "kerosene",
  );

  const persisted = await pool.query(
    `SELECT
       w.current_balance_tonnes,
       tx.quantity_tonnes,
       tx.balance_before_tonnes,
       tx.balance_after_tonnes,
       tx.sum,
       tx.price_per_tonne,
       tx.average_cost_after_per_tonne,
       tx.nomenclature_id
     FROM warehouses AS w
     JOIN warehouse_transactions AS tx ON tx.warehouse_id = w.id
     WHERE w.id = $1 AND tx.source_type = 'inventory'
     ORDER BY tx.created_at DESC, tx.id DESC
     LIMIT 1`,
    [warehouseId],
  );
  const row = persisted.rows[0];
  assert.ok(row, "inventory movement is persisted");
  assert.equal(Number(row.current_balance_tonnes), 1.23456);
  assert.equal(Number(row.quantity_tonnes), 0.23456);
  assert.equal(Number(row.balance_before_tonnes), 1);
  assert.equal(Number(row.balance_after_tonnes), 1.23456);
  assert.equal(Number(row.average_cost_after_per_tonne), 12345.67);
  assert.ok(Number.isFinite(Number(row.sum)));
  assert.equal(Number(row.price_per_tonne), 12345.67);
  assert.equal(row.nomenclature_id, inventoryNomenclatureId);

  const transactionHistory = await api(`/api/warehouses/${warehouseId}/transactions`);
  const inventoryTransaction = transactionHistory.transactions.find((tx) => tx.sourceType === "inventory");
  assert.equal(inventoryTransaction.nomenclatureName, inventoryNomenclatureName);
});

test("parallel warehouse and equipment recalculations preserve stock and report queue latency", async () => {
  const productType = "kerosene";
  const entityCount = 3;
  const transactionsPerEntity = 16;
  const saleQuantityTonnes = 0.001;
  const initialBalanceTonnes = 2;
  const expectedBalanceTonnes =
    initialBalanceTonnes - (transactionsPerEntity - 1) * saleQuantityTonnes;
  const expectedAverageCostPerTonne = 12_000;
  const afterDate = "2026-10-01T00:00:00.000Z";
  const loadId = randomUUID();
  const warehousesForLoad = [];
  const equipmentsForLoad = [];
  const warehouseTaskIds = [];
  const equipmentTaskIds = [];
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    for (let index = 0; index < entityCount; index++) {
      const warehouse = (
        await client.query(
          `INSERT INTO warehouses
             (name, current_balance_tonnes, average_cost_per_tonne,
              pvkj_balance_tonnes, pvkj_average_cost_per_tonne)
           VALUES ($1, $2, $3, 0, 0)
           RETURNING id`,
          [`recalc-load-${loadId}-warehouse-${index}`, initialBalanceTonnes, expectedAverageCostPerTonne],
        )
      ).rows[0];
      const equipment = (
        await client.query(
          `INSERT INTO equipments
             (name, current_balance_tonnes, average_cost_per_tonne,
              pvkj_balance_tonnes, pvkj_average_cost_per_tonne)
           VALUES ($1, $2, $3, 0, 0)
           RETURNING id`,
          [`recalc-load-${loadId}-equipment-${index}`, initialBalanceTonnes, expectedAverageCostPerTonne],
        )
      ).rows[0];
      warehousesForLoad.push(warehouse.id);
      equipmentsForLoad.push(equipment.id);

      await client.query(
        `INSERT INTO warehouse_transactions
           (warehouse_id, transaction_type, product_type, quantity_tonnes,
            source_type, balance_before_tonnes, balance_after_tonnes,
            average_cost_before_per_tonne, average_cost_after_per_tonne,
            sum, price_per_tonne, transaction_date)
         VALUES ($1, 'inventory', $2, $3, 'critical_recalculation_load',
                 0, $3, 0, $4, $5, $4, '2026-09-30T00:00:00.000Z')`,
        [
          warehouse.id,
          productType,
          initialBalanceTonnes,
          expectedAverageCostPerTonne,
          initialBalanceTonnes * expectedAverageCostPerTonne,
        ],
      );
      await client.query(
        `INSERT INTO equipment_transactions
           (equipment_id, transaction_type, product_type, quantity_tonnes,
            source_type, balance_before_tonnes, balance_after_tonnes,
            average_cost_before_per_tonne, average_cost_after_per_tonne,
            sum, price_per_tonne, transaction_date)
         VALUES ($1, 'inventory', $2, $3, 'critical_recalculation_load',
                 0, $3, 0, $4, $5, $4, '2026-09-30T00:00:00.000Z')`,
        [
          equipment.id,
          productType,
          initialBalanceTonnes,
          expectedAverageCostPerTonne,
          initialBalanceTonnes * expectedAverageCostPerTonne,
        ],
      );

      await client.query(
        `INSERT INTO warehouse_transactions
           (warehouse_id, transaction_type, product_type, quantity_tonnes,
            sum, price_per_tonne, transaction_date)
         SELECT $1, 'expense', $2, -$3::numeric,
                $3::numeric * $4::numeric, $4::numeric,
                $5::timestamp + (n * interval '1 minute')
         FROM generate_series(1, $6) AS n`,
        [
          warehouse.id,
          productType,
          saleQuantityTonnes,
          expectedAverageCostPerTonne,
          afterDate,
          transactionsPerEntity - 1,
        ],
      );
      await client.query(
        `INSERT INTO equipment_transactions
           (equipment_id, transaction_type, product_type, quantity_tonnes,
            sum, price_per_tonne, transaction_date)
         SELECT $1, 'expense', $2, $3::numeric,
                $4::numeric * $5::numeric, $5::numeric,
                $6::timestamp + (n * interval '1 minute')
         FROM generate_series(1, $7) AS n`,
        [
          equipment.id,
          productType,
          saleQuantityTonnes,
          saleQuantityTonnes,
          expectedAverageCostPerTonne,
          afterDate,
          transactionsPerEntity - 1,
        ],
      );

      warehouseTaskIds.push(
        (
          await client.query(
            `INSERT INTO recalculation_queue
               (warehouse_id, product_type, after_date, status)
             VALUES ($1, $2, $3, 'pending')
             RETURNING id`,
            [warehouse.id, productType, afterDate],
          )
        ).rows[0].id,
      );
      equipmentTaskIds.push(
        (
          await client.query(
            `INSERT INTO equipment_recalculation_queue
               (equipment_id, product_type, after_date, status)
             VALUES ($1, $2, $3, 'pending')
             RETURNING id`,
            [equipment.id, productType, afterDate],
          )
        ).rows[0].id,
      );
    }
    await client.query("COMMIT");

    const waitForLoadTasks = async (table, taskIds) => {
      const deadline = Date.now() + 60_000;
      let tasks = [];
      while (Date.now() < deadline) {
        const result = await pool.query(
          `SELECT id, status, error_message,
                  EXTRACT(EPOCH FROM (processing_started_at - created_at)) * 1000
                    AS queue_wait_ms,
                  EXTRACT(EPOCH FROM (processed_at - processing_started_at)) * 1000
                    AS processing_ms,
                  EXTRACT(EPOCH FROM (processed_at - created_at)) * 1000
                    AS end_to_end_ms
           FROM ${table}
           WHERE id = ANY($1::uuid[])
           ORDER BY created_at, id`,
          [taskIds],
        );
        tasks = result.rows;
        assert.equal(tasks.length, taskIds.length, `${table} load tasks are present`);
        assert.ok(
          !tasks.some((task) => task.status === "failed"),
          `${table} load tasks have no failures: ${JSON.stringify(tasks)}`,
        );
        if (tasks.every((task) => task.status === "completed")) return tasks;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      assert.fail(`Timed out waiting for ${table} load tasks: ${JSON.stringify(tasks)}`);
    };

    const [warehouseTasks, equipmentTasks] = await Promise.all([
      waitForLoadTasks("recalculation_queue", warehouseTaskIds),
      waitForLoadTasks("equipment_recalculation_queue", equipmentTaskIds),
    ]);
    const tasks = [...warehouseTasks, ...equipmentTasks];
    const durations = (key) => tasks.map((task) => Number(task[key]));
    const summarize = (values) => ({
      average: Math.round(values.reduce((sum, value) => sum + value, 0) / values.length),
      max: Math.round(Math.max(...values)),
    });
    const metrics = {
      taskCount: tasks.length,
      perWorker: entityCount,
      transactionsPerTask: transactionsPerEntity,
      queueWaitMs: summarize(durations("queue_wait_ms")),
      processingMs: summarize(durations("processing_ms")),
      endToEndMs: summarize(durations("end_to_end_ms")),
    };
    console.log(`[RecalculationLoadTest] ${JSON.stringify(metrics)}`);
    assert.ok(
      tasks.every(
        (task) =>
          Number.isFinite(Number(task.queue_wait_ms)) &&
          Number.isFinite(Number(task.processing_ms)) &&
          Number.isFinite(Number(task.end_to_end_ms)),
      ),
      "queue wait and end-to-end durations are recorded for every task",
    );

    for (const warehouseId of warehousesForLoad) {
      assertStock(
        await getStock("warehouses", warehouseId),
        expectedBalanceTonnes,
        expectedAverageCostPerTonne,
        `warehouse ${warehouseId} after parallel recalculation`,
      );
    }
    for (const equipmentId of equipmentsForLoad) {
      assertStock(
        await getStock("equipments", equipmentId),
        expectedBalanceTonnes,
        expectedAverageCostPerTonne,
        `equipment ${equipmentId} after parallel recalculation`,
      );
    }
  } finally {
    await client.query("ROLLBACK").catch(() => {});
    await client.query("BEGIN");
    try {
      await client.query(
        `DELETE FROM recalculation_queue WHERE id = ANY($1::uuid[])`,
        [warehouseTaskIds],
      );
      await client.query(
        `DELETE FROM equipment_recalculation_queue WHERE id = ANY($1::uuid[])`,
        [equipmentTaskIds],
      );
      await client.query(
        `DELETE FROM warehouse_transactions WHERE warehouse_id = ANY($1::uuid[])`,
        [warehousesForLoad],
      );
      await client.query(
        `DELETE FROM equipment_transactions WHERE equipment_id = ANY($1::uuid[])`,
        [equipmentsForLoad],
      );
      await client.query(`DELETE FROM warehouses WHERE id = ANY($1::uuid[])`, [
        warehousesForLoad,
      ]);
      await client.query(`DELETE FROM equipments WHERE id = ANY($1::uuid[])`, [
        equipmentsForLoad,
      ]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
});

test("concurrent warehouse and equipment recalculations keep linked transfer costs current", async () => {
  const productType = "kerosene";
  const afterDate = "2026-10-02T00:00:00.000Z";
  const transferDate = "2026-10-03T00:00:00.000Z";
  const quantityTonnes = 0.25;
  const correctedCostPerTonne = 20_000;
  const correctedTotalCost = quantityTonnes * correctedCostPerTonne;
  const fixtureId = randomUUID();
  const warehouseTaskIds = [];
  const equipmentTaskIds = [];
  let warehouseId;
  let equipmentId;
  let sourceTransactionId;
  let destinationTransactionId;
  let movementId;
  let fixtureTransactionOpen = false;
  let productLockHeld = false;
  const fixtureClient = await pool.connect();
  const lockClient = await pool.connect();

  const readTaskStates = async () => {
    const [warehouseTasks, equipmentTasks] = await Promise.all([
      pool.query(
        `SELECT id, status FROM recalculation_queue WHERE id = ANY($1::uuid[])`,
        [warehouseTaskIds],
      ),
      pool.query(
        `SELECT id, status FROM equipment_recalculation_queue WHERE id = ANY($1::uuid[])`,
        [equipmentTaskIds],
      ),
    ]);
    return [...warehouseTasks.rows, ...equipmentTasks.rows];
  };
  const waitForTaskStates = async (expectedStatus, timeoutMs = 30_000) => {
    const deadline = Date.now() + timeoutMs;
    let tasks = [];
    while (Date.now() < deadline) {
      tasks = await readTaskStates();
      assert.equal(
        tasks.length,
        warehouseTaskIds.length + equipmentTaskIds.length,
        "both linked recalculation tasks are queued",
      );
      assert.ok(
        !tasks.some((task) => task.status === "failed"),
        `linked recalculation tasks have no failures: ${JSON.stringify(tasks)}`,
      );
      if (tasks.every((task) => task.status === expectedStatus)) return tasks;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.fail(
      `Timed out waiting for linked recalculation tasks to become ${expectedStatus}: ${JSON.stringify(tasks)}`,
    );
  };

  try {
    // Hold the same product lock as the workers until both have claimed their
    // tasks. This makes the two-worker overlap deterministic instead of relying
    // on the workers' polling timers to happen to line up.
    await lockClient.query(
      `SELECT pg_advisory_lock(hashtext('stock-recalculation:' || $1)::bigint)`,
      [productType],
    );
    productLockHeld = true;

    await fixtureClient.query("BEGIN");
    fixtureTransactionOpen = true;
    warehouseId = (
      await fixtureClient.query(
        `INSERT INTO warehouses
           (name, current_balance_tonnes, average_cost_per_tonne,
            pvkj_balance_tonnes, pvkj_average_cost_per_tonne)
         VALUES ($1, 1, 10000, 0, 0)
         RETURNING id`,
        [`critical-linked-recalc-warehouse-${fixtureId}`],
      )
    ).rows[0].id;
    equipmentId = (
      await fixtureClient.query(
        `INSERT INTO equipments
           (name, current_balance_tonnes, average_cost_per_tonne,
            pvkj_balance_tonnes, pvkj_average_cost_per_tonne)
         VALUES ($1, 0, 0, 0, 0)
         RETURNING id`,
        [`critical-linked-recalc-equipment-${fixtureId}`],
      )
    ).rows[0].id;

    await fixtureClient.query(
      `INSERT INTO warehouse_transactions
         (warehouse_id, transaction_type, product_type, quantity_tonnes,
          source_type, balance_before_tonnes, balance_after_tonnes,
          average_cost_before_per_tonne, average_cost_after_per_tonne,
          sum, price_per_tonne, transaction_date)
       VALUES ($1, 'inventory', $2, 1, 'critical_linked_recalc',
               0, 1, 0, 10000, 10000, 10000, '2026-10-01T00:00:00.000Z')`,
      [warehouseId, productType],
    );
    await fixtureClient.query(
      `INSERT INTO warehouse_transactions
         (warehouse_id, transaction_type, product_type, quantity_tonnes,
          source_type, balance_before_tonnes, balance_after_tonnes,
          average_cost_before_per_tonne, average_cost_after_per_tonne,
          sum, price_per_tonne, transaction_date)
       VALUES ($1, 'inventory', $2, 1, 'critical_linked_recalc',
               1, 1, 10000, 20000, 10000, 20000, $3)`,
      [warehouseId, productType, afterDate],
    );

    movementId = (
      await fixtureClient.query(
        `INSERT INTO equipment_movement
           (movement_date, movement_type, product_type, from_warehouse_id,
            to_equipment_id, quantity_tonnes, cost_per_tonne, total_cost,
            is_draft, notes)
         VALUES ($1, 'storage_to_tzk', $2, $3, $4, $5, 10000, 2500,
                 false, 'critical linked recalculation transfer')
         RETURNING id`,
        [transferDate, productType, warehouseId, equipmentId, quantityTonnes],
      )
    ).rows[0].id;
    sourceTransactionId = (
      await fixtureClient.query(
        `INSERT INTO warehouse_transactions
           (warehouse_id, transaction_type, product_type, quantity_tonnes,
            source_type, source_id, balance_before_tonnes, balance_after_tonnes,
            average_cost_before_per_tonne, average_cost_after_per_tonne,
            sum, price_per_tonne, transaction_date)
         VALUES ($1, 'transfer_out', $2, $3, 'movement', $4,
                 1, 0.75, 20000, 20000, 2500, 10000, $5)
         RETURNING id`,
        [
          warehouseId,
          productType,
          -quantityTonnes,
          movementId,
          transferDate,
        ],
      )
    ).rows[0].id;
    destinationTransactionId = (
      await fixtureClient.query(
        `INSERT INTO equipment_transactions
           (equipment_id, transaction_type, product_type, quantity_tonnes,
            source_type, source_id, balance_before_tonnes, balance_after_tonnes,
            average_cost_before_per_tonne, average_cost_after_per_tonne,
            sum, price_per_tonne, transaction_date)
         VALUES ($1, 'transfer_in', $2, $3, 'movement', $4,
                 0, $3, 0, 10000, 2500, 10000, $5)
         RETURNING id`,
        [equipmentId, productType, quantityTonnes, movementId, transferDate],
      )
    ).rows[0].id;
    await fixtureClient.query(
      `UPDATE equipment_movement
       SET transaction_id = $2, source_warehouse_transaction_id = $3
       WHERE id = $1`,
      [movementId, destinationTransactionId, sourceTransactionId],
    );

    warehouseTaskIds.push(
      (
        await fixtureClient.query(
          `INSERT INTO recalculation_queue (warehouse_id, product_type, after_date)
           VALUES ($1, $2, $3) RETURNING id`,
          [warehouseId, productType, afterDate],
        )
      ).rows[0].id,
    );
    equipmentTaskIds.push(
      (
        await fixtureClient.query(
          `INSERT INTO equipment_recalculation_queue
             (equipment_id, product_type, after_date)
           VALUES ($1, $2, $3) RETURNING id`,
          [equipmentId, productType, afterDate],
        )
      ).rows[0].id,
    );
    await fixtureClient.query("COMMIT");
    fixtureTransactionOpen = false;

    const processingTasks = await waitForTaskStates("processing");
    assert.equal(processingTasks.length, 2);

    await lockClient.query(
      `SELECT pg_advisory_unlock(hashtext('stock-recalculation:' || $1)::bigint)`,
      [productType],
    );
    productLockHeld = false;
    await waitForTaskStates("completed");

    assertStock(
      await getStock("warehouses", warehouseId),
      1 - quantityTonnes,
      correctedCostPerTonne,
      "warehouse source after linked concurrent recalculation",
    );
    assertStock(
      await getStock("equipments", equipmentId),
      quantityTonnes,
      correctedCostPerTonne,
      "equipment destination after linked concurrent recalculation",
    );

    const transfer = await pool.query(
      `SELECT cost_per_tonne, total_cost
       FROM equipment_movement WHERE id = $1`,
      [movementId],
    );
    assert.equal(transfer.rows.length, 1);
    assert.ok(
      Math.abs(Number(transfer.rows[0].cost_per_tonne) - correctedCostPerTonne) < 0.011,
      "the corrected transfer unit cost is not overwritten by an older value",
    );
    assert.ok(
      Math.abs(Number(transfer.rows[0].total_cost) - correctedTotalCost) < 0.011,
      "the corrected transfer total cost persists",
    );

    const sourceLedger = await pool.query(
      `SELECT transaction_type, quantity_tonnes, sum, balance_after_tonnes,
              average_cost_after_per_tonne, deleted_at
       FROM warehouse_transactions WHERE id = $1`,
      [sourceTransactionId],
    );
    assert.equal(sourceLedger.rows.length, 1);
    assert.equal(sourceLedger.rows[0].transaction_type, "transfer_out");
    assert.equal(Number(sourceLedger.rows[0].quantity_tonnes), -quantityTonnes);
    assert.equal(Number(sourceLedger.rows[0].balance_after_tonnes), 0.75);
    assert.ok(
      Math.abs(Number(sourceLedger.rows[0].sum) - correctedTotalCost) < 0.011,
      "the warehouse source ledger records the corrected transfer cost",
    );
    assert.equal(Number(sourceLedger.rows[0].average_cost_after_per_tonne), correctedCostPerTonne);
    assert.equal(sourceLedger.rows[0].deleted_at, null);

    const destinationLedger = await pool.query(
      `SELECT transaction_type, quantity_tonnes, sum, balance_after_tonnes,
              average_cost_after_per_tonne, deleted_at
       FROM equipment_transactions WHERE id = $1`,
      [destinationTransactionId],
    );
    assert.equal(destinationLedger.rows.length, 1);
    assert.equal(destinationLedger.rows[0].transaction_type, "transfer_in");
    assert.equal(Number(destinationLedger.rows[0].quantity_tonnes), quantityTonnes);
    assert.equal(Number(destinationLedger.rows[0].balance_after_tonnes), quantityTonnes);
    assert.ok(
      Math.abs(Number(destinationLedger.rows[0].sum) - correctedTotalCost) < 0.011,
      "the equipment destination ledger receives the corrected transfer cost",
    );
    assert.equal(Number(destinationLedger.rows[0].average_cost_after_per_tonne), correctedCostPerTonne);
    assert.equal(destinationLedger.rows[0].deleted_at, null);
  } finally {
    if (productLockHeld) {
      await lockClient
        .query(
          `SELECT pg_advisory_unlock(hashtext('stock-recalculation:' || $1)::bigint)`,
          [productType],
        )
        .catch(() => {});
    }
    if (fixtureTransactionOpen) {
      await fixtureClient.query("ROLLBACK").catch(() => {});
      fixtureTransactionOpen = false;
    }
    try {
      await fixtureClient.query("BEGIN");
      await fixtureClient.query(
        `DELETE FROM recalculation_queue WHERE id = ANY($1::uuid[])`,
        [warehouseTaskIds],
      );
      await fixtureClient.query(
        `DELETE FROM equipment_recalculation_queue WHERE id = ANY($1::uuid[])`,
        [equipmentTaskIds],
      );
      if (movementId) {
        await fixtureClient.query(
          `DELETE FROM equipment_movement WHERE id = $1`,
          [movementId],
        );
      }
      if (equipmentId) {
        await fixtureClient.query(
          `DELETE FROM equipment_transactions WHERE equipment_id = $1`,
          [equipmentId],
        );
      }
      if (warehouseId) {
        await fixtureClient.query(
          `DELETE FROM warehouse_transactions WHERE warehouse_id = $1`,
          [warehouseId],
        );
        await fixtureClient.query(`DELETE FROM warehouses WHERE id = $1`, [
          warehouseId,
        ]);
      }
      if (equipmentId) {
        await fixtureClient.query(`DELETE FROM equipments WHERE id = $1`, [
          equipmentId,
        ]);
      }
      await fixtureClient.query("COMMIT");
      fixtureTransactionOpen = false;
    } catch (error) {
      if (fixtureTransactionOpen) {
        await fixtureClient.query("ROLLBACK");
        fixtureTransactionOpen = false;
      }
      throw error;
    } finally {
      fixtureClient.release();
      lockClient.release();
    }
  }
});
