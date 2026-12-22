import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { after, test } from "node:test";
import pg from "pg";

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const baseUrl = process.env.E2E_BASE_URL;
const apiRoot = "/api/integrations/1c/v1";
const suffix = randomUUID().replaceAll("-", "").slice(0, 8);
const ids = {
  supplier: randomUUID(),
  customer: randomUUID(),
  carrier: randomUUID(),
  matchedSupplier: randomUUID(),
  longInnSupplier: randomUUID(),
  unknownDeletion: randomUUID(),
  ambiguous: randomUUID(),
  contract: randomUUID(),
  contractWithoutFields: randomUUID(),
  contractWithExplicitNulls: randomUUID(),
  orphanContract: randomUUID(),
  orphanCounterparty: randomUUID(),
  orphanCustomerContract: randomUUID(),
  orphanCarrierContract: randomUUID(),
  legacyOrphanContract: randomUUID(),
  validContractBesideErrors: randomUUID(),
  deletedCounterparty: randomUUID(),
  contractForDeletedCounterparty: randomUUID(),
  sharedContract: randomUUID(),
  sharedAppendix: randomUUID(),
  sharedBuyerContract: randomUUID(),
  nomenclatureType: randomUUID(),
  unit: randomUUID(),
  unitByCode: randomUUID(),
  unitConflictingCode: randomUUID(),
  nomenclature: randomUUID(),
  nomenclatureWithoutUnit: randomUUID(),
  existingCurrency: randomUUID(),
  targetCurrency: randomUUID(),
  currencyNew: randomUUID(),
  existingRate: randomUUID(),
  newRate: randomUUID(),
  vatRateOne: randomUUID(),
  vatRateTwo: randomUUID(),
  supplierWarehouse: randomUUID(),
  stationaryWarehouse: randomUUID(),
  warehouseCounterparty: randomUUID(),
  mobileTank: randomUUID(),
  unlinkedMobileTank: randomUUID(),
  manualWarehouse: randomUUID(),
  zeroCounterpartyWarehouse: randomUUID(),
  manualEquipment: randomUUID(),
  manualSupplier: randomUUID(),
  manualSupplierGroupId: randomUUID(),
  manualSupplierReassignedId: randomUUID(),
  manualSupplierMismatch: randomUUID(),
  manualCustomer: randomUUID(),
  manualCustomerAssignedId: randomUUID(),
  manualCarrier: randomUUID(),
  manualCarrierAssignedId: randomUUID(),
  manualCarrierReassignedId: randomUUID(),
};
const manualEntityIds = {
  supplier: randomUUID(),
  supplierMismatch: randomUUID(),
  customer: randomUUID(),
  carrier: randomUUID(),
};
const currencyCodes = {
  existing: `T${suffix}`,
  target: `U${suffix}`,
  new: `V${suffix}`,
};
const inns = {
  supplier: `1C-TEST-${suffix}-S`,
  customer: `1C-TEST-${suffix}-C`,
  carrier: `1C-TEST-${suffix}-T`,
  matched: `1C-TEST-${suffix}-M`,
  ambiguous: `1C-TEST-${suffix}-A`,
  ambiguousCustomer: `1C-TEST-${suffix}-AC`,
  ambiguousCarrier: `1C-TEST-${suffix}-AT`,
  manualSupplier: `1C-MANUAL-${suffix}-S`,
  manualSupplierMismatch: `1C-MANUAL-${suffix}-S2`,
  manualCustomer: `1C-MANUAL-${suffix}-C`,
  manualCarrier: `1C-MANUAL-${suffix}-T`,
};
const trackedRequestIds = new Set();
const apiKeyIds = new Set();
const paginationLogIds = [];
let editorContractId;
let editorAppendixId;
let editorNomenclatureId;
let adminCookie;
let testEditorRoleId;
let previousKeroseneDefaultId;
let localContractId;
let localNomenclatureTypeId;
let localUnitId;
let duplicateUnitId;
let concurrentUnitId;
let localNomenclatureId;
let localBaseId;
let localPriceId;
let ambiguousSupplierPriceId;
let ambiguousSupplierCandidateIds = [];
let ambiguousCustomerCandidateIds = [];
let ambiguousCarrierCandidateIds = [];
let ambiguousSupplierContractId;
let sharedAppendixId;
let sharedGroupPriceId;
let oneCFixture;
const testEditorEmail = `1c-editor-${suffix}@example.test`;

async function fetchJson(path, { method = "GET", body, token, cookie = adminCookie } = {}) {
  const response = await fetch(new URL(path, baseUrl), {
    method,
    headers: {
      "User-Agent": "1C-integration-test",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const requestId = response.headers.get("x-request-id");
  if (requestId) trackedRequestIds.add(requestId);
  const raw = await response.text();
  let data;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    data = raw;
  }
  return { response, data, requestId, setCookie: response.headers.get("set-cookie") };
}

async function loginAdmin() {
  const credentials = {
    email: process.env.E2E_ADMIN_EMAIL,
    password: process.env.E2E_ADMIN_PASSWORD,
  };
  assert.ok(credentials.email && credentials.password, "isolated admin credentials are available");

  let response = await fetch(new URL("/api/auth/login", baseUrl), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(credentials),
  });
  let expectedStatus = 200;
  if (response.status === 401) {
    expectedStatus = 201;
    response = await fetch(new URL("/api/auth/register", baseUrl), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...credentials,
        confirmPassword: credentials.password,
        firstName: "1C",
        lastName: "Integration Test",
      }),
    });
  }
  assert.equal(response.status, expectedStatus, `test administrator login/registration: ${response.status}`);
  adminCookie = response.headers.get("set-cookie")?.split(";", 1)[0];
  assert.ok(adminCookie, "administrator session cookie is set");
}

async function waitForRequestLog(requestId) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const result = await pool.query(
      "SELECT * FROM integration_request_logs WHERE request_id = $1",
      [requestId],
    );
    if (result.rows[0]) return result.rows[0];
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  assert.fail(`Timed out waiting for integration request log ${requestId}`);
}

async function verifyCatalogMigration() {
  const client = await pool.connect();
  const migrationSql = await readFile(new URL("../migrations/0111_1c_catalog_integration.sql", import.meta.url), "utf8");
  const tempTables = ["counterparty_contracts", "nomenclature_types", "units_of_measure", "nomenclature"];
  try {
    await client.query("CREATE TEMP TABLE counterparty_contracts (id_1c text)");
    await client.query("CREATE TEMP TABLE nomenclature_types (id_1c text)");
    await client.query("CREATE TEMP TABLE units_of_measure (id_1c text)");
    await client.query("CREATE TEMP TABLE nomenclature (id_1c text)");
    const validId = randomUUID();
    await client.query("INSERT INTO counterparty_contracts (id_1c) VALUES ($1)", [validId]);
    await client.query(migrationSql);
    const migratedType = await client.query(
      "SELECT pg_typeof(id_1c)::text AS type FROM counterparty_contracts WHERE id_1c = $1::uuid",
      [validId],
    );
    assert.equal(migratedType.rows[0]?.type, "uuid", "the migration converts existing text UUIDs");
    const linkType = await client.query(
      "SELECT pg_typeof(counterparty_id_1c)::text AS type FROM counterparty_contracts LIMIT 1",
    );
    assert.equal(linkType.rows[0]?.type, "uuid", "the contract counterparty link is a UUID");

    await client.query(`DROP TABLE ${tempTables.join(", ")}`);
    await client.query("CREATE TEMP TABLE counterparty_contracts (id_1c text)");
    await client.query("CREATE TEMP TABLE nomenclature_types (id_1c text)");
    await client.query("CREATE TEMP TABLE units_of_measure (id_1c text)");
    await client.query("CREATE TEMP TABLE nomenclature (id_1c text)");
    await client.query("INSERT INTO nomenclature (id_1c) VALUES ('not-a-uuid')");
    await assert.rejects(client.query(migrationSql), /non-UUID values/i);
    await client.query("ROLLBACK");
  } finally {
    // This connection created temporary tables while exercising the migration.
    // Destroy it instead of returning temp-table names to the shared test pool.
    client.release(true);
  }
}

async function verifyOptionalContractDetailsMigration() {
  const client = await pool.connect();
  const migrationSql = await readFile(
    new URL("../migrations/0120_optional_1c_contract_number_date.sql", import.meta.url),
    "utf8",
  );
  try {
    await client.query(`
      CREATE TEMP TABLE counterparty_contracts (
        contract_number text NOT NULL,
        contract_date date NOT NULL
      )
    `);
    await client.query(
      "INSERT INTO counterparty_contracts (contract_number, contract_date) VALUES ('OLD-1', '2026-01-15')",
    );
    await client.query(migrationSql);

    const nullability = await client.query(
      `SELECT attname, attnotnull
       FROM pg_attribute
       WHERE attrelid = 'counterparty_contracts'::regclass
         AND attname IN ('contract_number', 'contract_date')`,
    );
    assert.equal(nullability.rows.length, 2);
    assert.ok(nullability.rows.every((column) => !column.attnotnull), "the migration makes both contract details nullable");
    const existing = await client.query("SELECT contract_number, contract_date::text AS contract_date FROM counterparty_contracts");
    assert.equal(existing.rows[0].contract_number, "OLD-1");
    assert.equal(existing.rows[0].contract_date, "2026-01-15", "existing contract details are preserved");
    await client.query(
      "INSERT INTO counterparty_contracts (contract_number, contract_date) VALUES (NULL, NULL)",
    );
  } finally {
    client.release(true);
  }
}

async function verifySingleContractDefaultsMigration() {
  const migrationSql = await readFile(
    new URL("../migrations/0138_backfill_single_contract_defaults.sql", import.meta.url),
    "utf8",
  );
  const ids = {
    supplier: randomUUID(),
    customer: randomUUID(),
    carrier: randomUUID(),
    multipleSupplier: randomUUID(),
    deletedSupplier: randomUUID(),
    unlinkedCarrierContract: randomUUID(),
  };
  const contractIds = [];
  try {
    await pool.query(
      `INSERT INTO suppliers (id, name, is_foreign)
       VALUES ($1, $2, false), ($3, $4, false), ($5, $6, false)`,
      [
        ids.supplier, `Default migration supplier ${suffix}`,
        ids.multipleSupplier, `Multiple migration supplier ${suffix}`,
        ids.deletedSupplier, `Deleted migration supplier ${suffix}`,
      ],
    );
    await pool.query(
      "INSERT INTO customers (id, name, module, is_foreign) VALUES ($1, $2, 'both', false)",
      [ids.customer, `Default migration customer ${suffix}`],
    );
    await pool.query(
      "INSERT INTO logistics_carriers (id, name) VALUES ($1, $2)",
      [ids.carrier, `Default migration carrier ${suffix}`],
    );
    const contracts = await pool.query(
      `INSERT INTO counterparty_contracts
         (contract_name, contract_number, contract_date, supplier_id, buyer_id, carrier_id,
          counterparty_id_1c, counterparty_type, deleted_at)
       VALUES
         ($1, $2, '2026-01-01', $3, NULL, NULL, NULL, NULL, NULL),
         ($4, $5, '2026-01-01', NULL, $6, NULL, NULL, NULL, NULL),
         ($7, $8, '2026-01-01', NULL, NULL, $9, NULL, NULL, NULL),
         ($10, $11, '2026-01-01', $12, NULL, NULL, NULL, NULL, NULL),
         ($13, $14, '2026-01-01', $15, NULL, NULL, NULL, NULL, NULL),
         ($16, $17, '2026-01-01', $18, NULL, NULL, NULL, NULL, now()),
         ($19, $20, '2026-01-01', NULL, NULL, NULL, $21, 'carrier', NULL)
       RETURNING id, contract_name`,
      [
        `Single supplier ${suffix}`, `SM-S-${suffix}`, ids.supplier,
        `Single customer ${suffix}`, `SM-C-${suffix}`, ids.customer,
        `Single carrier ${suffix}`, `SM-T-${suffix}`, ids.carrier,
        `Multiple supplier A ${suffix}`, `SM-M1-${suffix}`, ids.multipleSupplier,
        `Multiple supplier B ${suffix}`, `SM-M2-${suffix}`, ids.multipleSupplier,
        `Deleted supplier contract ${suffix}`, `SM-DX-${suffix}`, ids.deletedSupplier,
        `Unlinked carrier ${suffix}`, `SM-UT-${suffix}`, randomUUID(),
      ],
    );
    contractIds.push(...contracts.rows.map((row) => row.id));
    await pool.query(migrationSql);
    await pool.query(migrationSql);
    const flags = await pool.query(
      `SELECT contract_name, is_default
       FROM counterparty_contracts
       WHERE id = ANY($1::uuid[])`,
      [contractIds],
    );
    const defaultByName = new Map(flags.rows.map((row) => [row.contract_name, row.is_default]));
    assert.equal(defaultByName.get(`Single supplier ${suffix}`), true);
    assert.equal(defaultByName.get(`Single customer ${suffix}`), true);
    assert.equal(defaultByName.get(`Single carrier ${suffix}`), true);
    assert.equal(defaultByName.get(`Unlinked carrier ${suffix}`), true);
    assert.equal(defaultByName.get(`Multiple supplier A ${suffix}`), false);
    assert.equal(defaultByName.get(`Multiple supplier B ${suffix}`), false);
    assert.equal(defaultByName.get(`Deleted supplier contract ${suffix}`), false);
  } finally {
    if (contractIds.length) await pool.query("DELETE FROM counterparty_contracts WHERE id = ANY($1::uuid[])", [contractIds]);
    await pool.query("DELETE FROM suppliers WHERE id = ANY($1::uuid[])", [[ids.supplier, ids.multipleSupplier, ids.deletedSupplier]]);
    await pool.query("DELETE FROM customers WHERE id = $1", [ids.customer]);
    await pool.query("DELETE FROM logistics_carriers WHERE id = $1", [ids.carrier]);
  }
}

async function verifyContractNomenclatureTemplates() {
  const ids = {
    nonforeignSupplier: randomUUID(),
    foreignSupplier: randomUUID(),
    mappedSupplier: randomUUID(),
    nonforeignCustomer: randomUUID(),
    foreignCustomer: randomUUID(),
    carrier: randomUUID(),
    nonforeignContract: randomUUID(),
    foreignContract: randomUUID(),
    mappedContract: randomUUID(),
    nonforeignCustomerContract: randomUUID(),
    foreignCustomerContract: randomUUID(),
    carrierContract: randomUUID(),
    unlinkedCarrierContract: randomUUID(),
    unclassifiedSupplierContract: randomUUID(),
    mappedSupplierExternalId: randomUUID(),
    unlinkedCarrierExternalId: randomUUID(),
    unclassifiedSupplierExternalId: randomUUID(),
  };
  const contractIds = [
    ids.nonforeignContract,
    ids.foreignContract,
    ids.mappedContract,
    ids.nonforeignCustomerContract,
    ids.foreignCustomerContract,
    ids.carrierContract,
    ids.unlinkedCarrierContract,
    ids.unclassifiedSupplierContract,
  ];
  try {
    await pool.query(
      `INSERT INTO suppliers (id, name, is_foreign, id_1c)
       VALUES ($1, $2, false, NULL), ($3, $4, true, NULL), ($5, $6, false, $7)`,
      [
        ids.nonforeignSupplier, `Template supplier ${suffix}`,
        ids.foreignSupplier, `Template foreign supplier ${suffix}`,
        ids.mappedSupplier, `Template mapped supplier ${suffix}`, ids.mappedSupplierExternalId,
      ],
    );
    await pool.query(
      `INSERT INTO customers (id, name, module, is_foreign)
       VALUES ($1, $2, 'both', NULL), ($3, $4, 'both', true)`,
      [
        ids.nonforeignCustomer, `Template customer ${suffix}`,
        ids.foreignCustomer, `Template foreign customer ${suffix}`,
      ],
    );
    await pool.query(
      "INSERT INTO logistics_carriers (id, name) VALUES ($1, $2)",
      [ids.carrier, `Template carrier ${suffix}`],
    );
    await pool.query(
      `INSERT INTO counterparty_contracts
         (id, contract_name, contract_number, contract_date, supplier_id, buyer_id, carrier_id,
          counterparty_id_1c, counterparty_type)
       VALUES
         ($1, $2, $3, '2026-01-01', $4, NULL, NULL, NULL, NULL),
         ($5, $6, $7, '2026-01-01', $8, NULL, NULL, NULL, NULL),
         ($9, $10, $11, '2026-01-01', NULL, NULL, NULL, $12, 'supplier'),
         ($13, $14, $15, '2026-01-01', NULL, $16, NULL, NULL, NULL),
         ($17, $18, $19, '2026-01-01', NULL, $20, NULL, NULL, NULL),
         ($21, $22, $23, '2026-01-01', NULL, NULL, $24, NULL, NULL),
         ($25, $26, $27, '2026-01-01', NULL, NULL, NULL, $28, 'carrier'),
         ($29, $30, $31, '2026-01-01', NULL, NULL, NULL, $32, 'supplier')`,
      [
        ids.nonforeignContract, `Template nonforeign supplier contract ${suffix}`, `TPL-NF-S-${suffix}`, ids.nonforeignSupplier,
        ids.foreignContract, `Template foreign supplier contract ${suffix}`, `TPL-F-S-${suffix}`, ids.foreignSupplier,
        ids.mappedContract, `Template mapped supplier contract ${suffix}`, `TPL-M-S-${suffix}`, ids.mappedSupplierExternalId,
        ids.nonforeignCustomerContract, `Template nonforeign customer contract ${suffix}`, `TPL-NF-C-${suffix}`, ids.nonforeignCustomer,
        ids.foreignCustomerContract, `Template foreign customer contract ${suffix}`, `TPL-F-C-${suffix}`, ids.foreignCustomer,
        ids.carrierContract, `Template carrier contract ${suffix}`, `TPL-C-${suffix}`, ids.carrier,
        ids.unlinkedCarrierContract, `Template unlinked carrier contract ${suffix}`, `TPL-UC-${suffix}`, ids.unlinkedCarrierExternalId,
        ids.unclassifiedSupplierContract, `Template unclassified supplier contract ${suffix}`, `TPL-US-${suffix}`, ids.unclassifiedSupplierExternalId,
      ],
    );

    const nonforeign = await fetchJson("/api/contracts/apply-nomenclature-template", {
      method: "PUT",
      body: {
        isForeign: false,
        nomenclatureSelections: [{ nomenclatureId: localNomenclatureId, productType: "service", isDefault: true }],
      },
    });
    assert.equal(nonforeign.response.status, 200, JSON.stringify(nonforeign.data));
    assert.ok(nonforeign.data.updatedContracts >= 5, "nonforeign templates include local and linked suppliers, buyers, and carriers");
    assert.ok(nonforeign.data.unclassifiedContracts >= 1, "unmapped supplier contracts are reported instead of silently assigned");
    const nonforeignAssignments = await pool.query(
      "SELECT contract_id FROM contract_nomenclature WHERE contract_id = ANY($1::uuid[])",
      [contractIds],
    );
    assert.deepEqual(
      new Set(nonforeignAssignments.rows.map((row) => row.contract_id)),
      new Set([
        ids.nonforeignContract,
        ids.mappedContract,
        ids.nonforeignCustomerContract,
        ids.carrierContract,
        ids.unlinkedCarrierContract,
      ]),
      "the nonforeign template updates every classifiable active contract and excludes foreign parties",
    );

    const foreign = await fetchJson("/api/contracts/apply-nomenclature-template", {
      method: "PUT",
      body: {
        isForeign: true,
        nomenclatureSelections: [{ nomenclatureId: localNomenclatureId, productType: "service", isDefault: true }],
      },
    });
    assert.equal(foreign.response.status, 200, JSON.stringify(foreign.data));
    assert.ok(foreign.data.updatedContracts >= 2, "the foreign template includes foreign suppliers and buyers");
    const foreignAssignments = await pool.query(
      "SELECT contract_id FROM contract_nomenclature WHERE contract_id = ANY($1::uuid[])",
      [contractIds],
    );
    assert.ok(foreignAssignments.rows.some((row) => row.contract_id === ids.foreignContract));
    assert.ok(foreignAssignments.rows.some((row) => row.contract_id === ids.foreignCustomerContract));
    assert.ok(!foreignAssignments.rows.some((row) => row.contract_id === ids.unclassifiedSupplierContract));
  } finally {
    await pool.query("DELETE FROM contract_nomenclature WHERE contract_id = ANY($1::uuid[])", [contractIds]);
    await pool.query("DELETE FROM counterparty_contracts WHERE id = ANY($1::uuid[])", [contractIds]);
    await pool.query("DELETE FROM suppliers WHERE id = ANY($1::uuid[])", [[ids.nonforeignSupplier, ids.foreignSupplier, ids.mappedSupplier]]);
    await pool.query("DELETE FROM customers WHERE id = ANY($1::uuid[])", [[ids.nonforeignCustomer, ids.foreignCustomer]]);
    await pool.query("DELETE FROM logistics_carriers WHERE id = $1", [ids.carrier]);
  }
}

async function verifyOptionalNomenclatureUnitMigration() {
  const client = await pool.connect();
  const migrationSql = await readFile(
    new URL("../migrations/0129_optional_1c_nomenclature_unit.sql", import.meta.url),
    "utf8",
  );
  try {
    await client.query("CREATE TEMP TABLE nomenclature (unit_id uuid NOT NULL)");
    const existingUnitId = randomUUID();
    await client.query("INSERT INTO nomenclature (unit_id) VALUES ($1)", [existingUnitId]);
    await client.query(migrationSql);
    const nullability = await client.query(
      `SELECT attnotnull FROM pg_attribute
       WHERE attrelid = 'nomenclature'::regclass AND attname = 'unit_id'`,
    );
    assert.equal(nullability.rows[0]?.attnotnull, false, "unit_id becomes nullable");
    const existing = await client.query("SELECT unit_id FROM nomenclature");
    assert.equal(existing.rows[0].unit_id, existingUnitId, "existing unit links are preserved");
    await client.query("INSERT INTO nomenclature (unit_id) VALUES (NULL)");
  } finally {
    client.release(true);
  }
}

async function verifyInternationalUnitCodeMigration() {
  const client = await pool.connect();
  const migrationSql = await readFile(
    new URL("../migrations/0130_unit_international_code.sql", import.meta.url),
    "utf8",
  );
  try {
    await client.query("CREATE TEMP TABLE units_of_measure (id uuid PRIMARY KEY, short_name text NOT NULL)");
    const existingId = randomUUID();
    await client.query("INSERT INTO units_of_measure (id, short_name) VALUES ($1, 'legacy')", [existingId]);
    await client.query(migrationSql);
    const existing = await client.query(
      "SELECT short_name, international_code FROM units_of_measure WHERE id = $1",
      [existingId],
    );
    assert.deepEqual(existing.rows[0], { short_name: "legacy", international_code: null }, "migration adds no guessed values");
    await client.query(
      "INSERT INTO units_of_measure (id, short_name, international_code) VALUES ($1, 'tonne', 'TNE')",
      [randomUUID()],
    );
    await assert.rejects(
      client.query("INSERT INTO units_of_measure (id, short_name, international_code) VALUES ($1, 'duplicate', ' tne ')", [randomUUID()]),
      (error) => error.code === "23505",
      "the database enforces uniqueness after trimming and case normalization",
    );
  } finally {
    client.release(true);
  }
}

after(async () => {
  try {
    if (oneCFixture) {
      await pool.query("DELETE FROM opt WHERE id = $1", [oneCFixture.deal]);
      await pool.query("DELETE FROM aircraft_refueling WHERE id = $1", [oneCFixture.warehouseDeal]);
      await pool.query("DELETE FROM suppliers WHERE id = $1", [oneCFixture.warehouseSupplier]);
      await pool.query("DELETE FROM warehouses WHERE id = $1", [oneCFixture.warehouseId]);
      await pool.query("DELETE FROM prices WHERE id = ANY($1::uuid[])", [[oneCFixture.purchasePrice, oneCFixture.salePrice]]);
      await pool.query("DELETE FROM counterparty_contracts WHERE id = ANY($1::uuid[])", [[oneCFixture.supplierContract, oneCFixture.buyerContract]]);
      await pool.query("DELETE FROM nomenclature WHERE id = $1", [oneCFixture.nomenclature]);
      await pool.query("DELETE FROM nomenclature_types WHERE id = $1", [oneCFixture.nomenclatureType]);
      await pool.query("DELETE FROM vat_rates WHERE id = ANY($1::uuid[])", [[oneCFixture.purchaseVat, oneCFixture.saleVat]]);
      await pool.query("DELETE FROM currencies WHERE id = $1", [oneCFixture.currency]);
      if (oneCFixture.createdRubCurrency) {
        await pool.query("DELETE FROM currencies WHERE id = $1", [oneCFixture.rubCurrency]);
      } else if (oneCFixture.rubCurrencyOriginalId1c === null && oneCFixture.rubCurrency) {
        await pool.query("UPDATE currencies SET id_1c = NULL WHERE id = $1", [oneCFixture.rubCurrency]);
      }
      await pool.query("DELETE FROM suppliers WHERE id = $1", [oneCFixture.supplier]);
      await pool.query("DELETE FROM customers WHERE id = $1", [oneCFixture.buyer]);
    }
    const manualIdsByTable = {
      suppliers: [manualEntityIds.supplier, manualEntityIds.supplierMismatch],
      customers: [manualEntityIds.customer],
      logistics_carriers: [manualEntityIds.carrier],
    };
    const manualIds1c = [
      ids.manualSupplier, ids.manualSupplierGroupId, ids.manualSupplierReassignedId,
      ids.manualCustomerAssignedId, ids.manualCarrierAssignedId, ids.manualCarrierReassignedId,
    ];
    const manualMappings = await pool.query(
      `SELECT integration_mapping_id AS id FROM suppliers WHERE id = ANY($1::uuid[]) AND integration_mapping_id IS NOT NULL
       UNION SELECT integration_mapping_id FROM customers WHERE id = ANY($2::uuid[]) AND integration_mapping_id IS NOT NULL
       UNION SELECT integration_mapping_id FROM logistics_carriers WHERE id = ANY($3::uuid[]) AND integration_mapping_id IS NOT NULL`,
      [manualIdsByTable.suppliers, manualIdsByTable.customers, manualIdsByTable.logistics_carriers],
    );
    await pool.query("UPDATE suppliers SET id_1c = NULL, integration_mapping_id = NULL WHERE id = ANY($1::uuid[])", [manualIdsByTable.suppliers]);
    await pool.query("UPDATE customers SET id_1c = NULL, integration_mapping_id = NULL WHERE id = ANY($1::uuid[])", [manualIdsByTable.customers]);
    await pool.query("UPDATE logistics_carriers SET id_1c = NULL, integration_mapping_id = NULL WHERE id = ANY($1::uuid[])", [manualIdsByTable.logistics_carriers]);
    await pool.query("DELETE FROM counterparty_1c_mappings WHERE id = ANY($1::uuid[]) OR id_1c = ANY($2::text[])", [
      manualMappings.rows.map((row) => row.id),
      manualIds1c,
    ]);
    await pool.query("DELETE FROM suppliers WHERE id = ANY($1::uuid[])", [manualIdsByTable.suppliers]);
    await pool.query("DELETE FROM customers WHERE id = ANY($1::uuid[])", [manualIdsByTable.customers]);
    await pool.query("DELETE FROM logistics_carriers WHERE id = ANY($1::uuid[])", [manualIdsByTable.logistics_carriers]);
    await pool.query("DELETE FROM integration_change_logs WHERE id_1c = ANY($1::text[])", [manualIds1c]);

    if (trackedRequestIds.size) {
      const requestIds = [...trackedRequestIds];
      await pool.query("DELETE FROM integration_change_logs WHERE request_id = ANY($1::uuid[])", [requestIds]);
      await pool.query("DELETE FROM integration_request_logs WHERE request_id = ANY($1::uuid[])", [requestIds]);
    }
    if (paginationLogIds.length) {
      await pool.query("DELETE FROM integration_request_logs WHERE id = ANY($1::int[])", [paginationLogIds]);
    }
    const testWarehouseIds = [
      ids.supplierWarehouse,
      ids.stationaryWarehouse,
      ids.mobileTank,
      ids.unlinkedMobileTank,
      ids.manualWarehouse,
      ids.zeroCounterpartyWarehouse,
    ];
    await pool.query(
      `DELETE FROM audit_log
       WHERE entity_type = 'warehouses'
         AND entity_id IN (SELECT id FROM warehouses WHERE id_1c = ANY($1::uuid[]))`,
      [testWarehouseIds],
    );
    await pool.query(
      `UPDATE suppliers SET warehouse_id = NULL, is_warehouse = false
       WHERE warehouse_id IN (SELECT id FROM warehouses WHERE id_1c = ANY($1::uuid[]))`,
      [testWarehouseIds],
    );
    await pool.query("DELETE FROM warehouses WHERE id_1c = ANY($1::uuid[])", [testWarehouseIds]);
    await pool.query("DELETE FROM suppliers WHERE id_1c = ANY($1::text[])", [[ids.warehouseCounterparty]]);
    await pool.query("DELETE FROM equipments WHERE id_1c = ANY($1::uuid[])", [[ids.mobileTank, ids.manualEquipment]]);
    if (editorAppendixId) await pool.query("DELETE FROM counterparty_contracts WHERE id = $1", [editorAppendixId]);
    await pool.query("DELETE FROM integration_change_logs WHERE id_1c = ANY($1::text[])", [[
      ids.supplier, ids.customer, ids.carrier, ids.matchedSupplier, ids.longInnSupplier, ids.unknownDeletion, ids.ambiguous, ids.orphanCounterparty, ids.deletedCounterparty,
      ids.contract, ids.contractWithoutFields, ids.contractWithExplicitNulls, ids.orphanContract, ids.orphanCustomerContract, ids.orphanCarrierContract, ids.legacyOrphanContract, ids.validContractBesideErrors, ids.contractForDeletedCounterparty, ids.sharedContract, ids.sharedAppendix, ids.sharedBuyerContract, ids.nomenclatureType, ids.unit, ids.unitByCode, ids.unitConflictingCode, ids.nomenclature, ids.nomenclatureWithoutUnit,
      ids.existingCurrency, ids.targetCurrency, ids.currencyNew, ids.existingRate, ids.newRate,
      ids.vatRateOne, ids.vatRateTwo,
    ]]);
    if (sharedAppendixId) await pool.query("DELETE FROM counterparty_contracts WHERE id = $1", [sharedAppendixId]);
    await pool.query("DELETE FROM counterparty_contracts WHERE id_1c = $1::uuid", [ids.sharedAppendix]);
    if (sharedGroupPriceId) await pool.query("DELETE FROM prices WHERE id = $1", [sharedGroupPriceId]);
    await pool.query("DELETE FROM counterparty_contracts WHERE id = $1 OR id_1c = ANY($2::uuid[])", [editorContractId ?? null, [ids.contract, ids.contractWithoutFields, ids.contractWithExplicitNulls, ids.orphanContract, ids.orphanCustomerContract, ids.orphanCarrierContract, ids.legacyOrphanContract, ids.validContractBesideErrors, ids.contractForDeletedCounterparty, ids.sharedContract, ids.sharedBuyerContract]]);
    if (ambiguousSupplierContractId) await pool.query("DELETE FROM counterparty_contracts WHERE id = $1", [ambiguousSupplierContractId]);
    await pool.query("DELETE FROM nomenclature WHERE id = $1 OR id_1c = ANY($2::uuid[])", [editorNomenclatureId ?? null, [ids.nomenclature, ids.nomenclatureWithoutUnit]]);
    if (localContractId) await pool.query("DELETE FROM counterparty_contracts WHERE id = $1", [localContractId]);
    if (localNomenclatureId) await pool.query("DELETE FROM nomenclature WHERE id = $1", [localNomenclatureId]);
    if (localNomenclatureTypeId) await pool.query("DELETE FROM nomenclature_types WHERE id = $1", [localNomenclatureTypeId]);
    for (const unitId of [localUnitId, duplicateUnitId, concurrentUnitId].filter(Boolean)) {
      await pool.query("DELETE FROM audit_log WHERE entity_type = 'units_of_measure' AND entity_id = $1", [unitId]);
      await pool.query("DELETE FROM units_of_measure WHERE id = $1", [unitId]);
    }
    if (localPriceId) await pool.query("DELETE FROM prices WHERE id = $1", [localPriceId]);
    if (ambiguousSupplierPriceId) await pool.query("DELETE FROM prices WHERE id = $1", [ambiguousSupplierPriceId]);
    if (localBaseId) await pool.query("DELETE FROM bases WHERE id = $1", [localBaseId]);
    await pool.query("DELETE FROM exchange_rates WHERE id_1c = ANY($1::uuid[])", [[ids.existingRate, ids.newRate]]);
  await pool.query("DELETE FROM vat_rates WHERE id_1c = ANY($1::uuid[])", [[ids.vatRateOne, ids.vatRateTwo]]);
    await pool.query("DELETE FROM currencies WHERE id_1c = ANY($1::uuid[]) OR code = ANY($2::text[])", [
      [ids.currencyNew],
      Object.values(currencyCodes),
    ]);
    if (previousKeroseneDefaultId) {
      await pool.query("UPDATE nomenclature SET is_default = true WHERE id = $1", [previousKeroseneDefaultId]);
    }
    await pool.query("DELETE FROM nomenclature_types WHERE id_1c = $1::uuid", [ids.nomenclatureType]);
    await pool.query("DELETE FROM units_of_measure WHERE id_1c = $1::uuid", [ids.unit]);
    await pool.query("DELETE FROM suppliers WHERE id_1c = ANY($1::text[]) OR inn = ANY($2::text[]) OR id = ANY($3::uuid[])", [
      [ids.supplier, ids.matchedSupplier, ids.longInnSupplier, ids.ambiguous, ids.deletedCounterparty],
      [inns.supplier, inns.matched, inns.ambiguous],
      ambiguousSupplierCandidateIds,
    ]);
    await pool.query("DELETE FROM customers WHERE id_1c = $1 OR inn = $2 OR id = ANY($3::uuid[])", [
      ids.customer, inns.ambiguousCustomer, ambiguousCustomerCandidateIds,
    ]);
    await pool.query("DELETE FROM logistics_carriers WHERE id_1c = $1 OR inn = $2 OR id = ANY($3::uuid[])", [
      ids.carrier, inns.ambiguousCarrier, ambiguousCarrierCandidateIds,
    ]);
    await pool.query("DELETE FROM counterparty_1c_mappings WHERE id_1c = $1", [ids.ambiguous]);
    if (apiKeyIds.size) {
      const keys = [...apiKeyIds];
      await pool.query("DELETE FROM integration_request_logs WHERE api_key_id = ANY($1::uuid[])", [keys]);
      await pool.query("DELETE FROM integration_api_keys WHERE id = ANY($1::uuid[])", [keys]);
    }
    await pool.query(
      "DELETE FROM audit_log WHERE user_id IN (SELECT id FROM users WHERE email = $1)",
      [testEditorEmail],
    );
    await pool.query("DELETE FROM users WHERE email = $1", [testEditorEmail]);
    if (testEditorRoleId) await pool.query("DELETE FROM roles WHERE id = $1", [testEditorRoleId]);
    await pool.query("DELETE FROM integration_settings WHERE id = 1");
  } finally {
    await pool.end();
  }
});

test("1C API authenticates and syncs counterparties, contracts and catalogs with audit and access control", async () => {
  assert.ok(baseUrl, "E2E_BASE_URL is required");
  await verifyCatalogMigration();
  await verifyOptionalContractDetailsMigration();
  await verifySingleContractDefaultsMigration();
  await verifyOptionalNomenclatureUnitMigration();
  await verifyInternationalUnitCodeMigration();
  await loginAdmin();

  const initialStatus = await fetchJson("/api/admin/integrations/1c/status");
  assert.equal(initialStatus.response.status, 200);
  assert.equal(initialStatus.data.activeKey, null);

  const created = await fetchJson("/api/admin/integrations/1c/api-key", { method: "POST", body: {} });
  assert.equal(created.response.status, 201);
  const firstKey = created.data.apiKey;
  assert.match(firstKey, /^1c_live_/);
  apiKeyIds.add(created.data.activeKey.id);
  assert.equal(created.data.activeKey.keyPrefix.length > 0, true);
  assert.equal(Object.hasOwn(created.data.activeKey, "keyHash"), false);

  const activeStatus = await fetchJson("/api/admin/integrations/1c/status");
  assert.equal(Object.hasOwn(activeStatus.data, "apiKey"), false);
  await pool.query(
    `INSERT INTO integration_settings (id, counterparty_master_data_enabled, updated_at)
     VALUES (1, false, now())
     ON CONFLICT (id) DO UPDATE SET counterparty_master_data_enabled = false`,
  );
  const masterDataMode = await fetchJson("/api/integrations/1c/mode");
  assert.equal(masterDataMode.data.counterpartyMasterDataEnabled, true);

  const missingAuth = await fetchJson(`${apiRoot}/health`, { cookie: null });
  assert.equal(missingAuth.response.status, 401);
  assert.match(missingAuth.data.description, /требуется API-ключ/i);
  const invalidAuth = await fetchJson(`${apiRoot}/health`, { token: "not-a-valid-key", cookie: null });
  assert.equal(invalidAuth.response.status, 401);
  assert.match(invalidAuth.data.description, /API-ключ неверен или отозван/i);
  const health = await fetchJson(`${apiRoot}/health`, { token: firstKey, cookie: null });
  assert.equal(health.response.status, 200);
  assert.equal(health.data.status, "ok");

  const invalidPayload = await fetchJson(`${apiRoot}/counterparties/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      type: "supplier",
      id_1c: ids.supplier,
      inn: inns.supplier,
      name: "Запрещённое поле",
      isActive: false,
    }] },
  });
  assert.equal(invalidPayload.response.status, 400);
  assert.match(invalidPayload.data.description, /Проверьте структуру запроса/);

  const malformedJsonResponse = await fetch(new URL(`${apiRoot}/counterparties/sync`, baseUrl), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${firstKey}`,
      "Content-Type": "application/json",
    },
    body: "{",
  });
  const malformedJson = await malformedJsonResponse.json();
  assert.equal(malformedJsonResponse.status, 400);
  assert.equal(malformedJson.code, "malformed_json");
  assert.match(malformedJson.description, /некорректный JSON/);

  const largeContractBatch = await fetchJson(`${apiRoot}/contracts/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: {
      items: Array.from({ length: 400 }, (_, index) => ({
        id_1c: randomUUID(),
        contract_name: `Large 400-contract batch ${"x".repeat(450)}`,
        contract_number: `LARGE-${suffix}-${index}`,
        contract_date: "2026-11-05",
        counterparty_type: "supplier",
        counterparty_id_1c: randomUUID(),
        status: "deleted",
      })),
    },
  });
  assert.equal(largeContractBatch.response.status, 200, "a 400-item contract batch larger than 100 KB is accepted");
  assert.equal(largeContractBatch.data.count, 400);
  assert.equal(largeContractBatch.data.counts.error, 400, "a missing counterparty is still rejected in a large batch");
  assert.ok(largeContractBatch.data.results.every((result) =>
    result.outcome === "error" && result.code === "counterparty_not_linked"));
  await pool.query("DELETE FROM integration_change_logs WHERE request_id = $1", [largeContractBatch.requestId]);

  const beyondIntegrationLimitResponse = await fetch(new URL(`${apiRoot}/contracts/sync`, baseUrl), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${firstKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      items: [{
        id_1c: randomUUID(),
        contract_name: "Large request test",
        contract_number: `LARGE-${suffix}`,
        contract_date: "2026-11-05",
        counterparty_type: "supplier",
        counterparty_id_1c: randomUUID(),
      }],
      padding: "x".repeat(2_100_000),
    }),
  });
  const beyondIntegrationLimit = await beyondIntegrationLimitResponse.json();
  assert.equal(beyondIntegrationLimitResponse.status, 413);
  assert.equal(beyondIntegrationLimit.code, "payload_too_large");

  const matchSeed = await pool.query(
    `INSERT INTO suppliers (name, full_name, inn, is_active, integration_pending_review)
     VALUES ($1, $2, $3, true, false) RETURNING id`,
    ["Старое название из справочника", "Старое полное название", inns.matched],
  );
  const matchedSupplierId = matchSeed.rows[0].id;
  const localUnit = await fetchJson("/api/units-of-measure", {
    method: "POST",
    body: {
      shortName: `LOCAL-${suffix}`,
      fullName: `Local unit ${suffix}`,
      internationalCode: " tne ",
    },
  });
  assert.equal(localUnit.response.status, 201);
  assert.equal(localUnit.data.internationalCode, "TNE", "manual unit creation stores a normalized international code");
  localUnitId = localUnit.data.id;
  const editLocalUnitCode = await fetchJson(`/api/units-of-measure/${localUnitId}`, {
    method: "PATCH",
    body: { internationalCode: " tNe " },
  });
  assert.equal(editLocalUnitCode.response.status, 200);
  assert.equal(editLocalUnitCode.data.internationalCode, "TNE", "manual unit editing normalizes the international code");
  const duplicateUnit = await fetchJson("/api/units-of-measure", {
    method: "POST",
    body: { shortName: `DUP-${suffix}`, fullName: `Duplicate ${suffix}` },
  });
  assert.equal(duplicateUnit.response.status, 201);
  duplicateUnitId = duplicateUnit.data.id;
  const duplicateUnitCode = await fetchJson(`/api/units-of-measure/${duplicateUnitId}`, {
    method: "PATCH",
    body: { internationalCode: "tne" },
  });
  assert.equal(duplicateUnitCode.response.status, 409, "a code cannot be assigned to a different unit");
  assert.equal(duplicateUnitCode.data.message, "Международное сокращение уже используется другой единицей измерения");
  assert.equal((await pool.query("SELECT international_code FROM units_of_measure WHERE id = $1", [duplicateUnitId])).rows[0].international_code, null);
  const concurrentUnit = await fetchJson("/api/units-of-measure", {
    method: "POST",
    body: {
      shortName: `RACE-${suffix}`,
      fullName: `Concurrent unit ${suffix}`,
      internationalCode: "KGM",
    },
  });
  assert.equal(concurrentUnit.response.status, 201);
  concurrentUnitId = concurrentUnit.data.id;
  const localType = await pool.query(
    "INSERT INTO nomenclature_types (code, name) VALUES ($1, $2) RETURNING id",
    [`LOCAL-${suffix}`, `Local type ${suffix}`],
  );
  localNomenclatureTypeId = localType.rows[0].id;
  const localItem = await pool.query(
    `INSERT INTO nomenclature (product_type, nomenclature_type_id, name, unit_id)
     VALUES ('service', $1, $2, $3) RETURNING id`,
    [localNomenclatureTypeId, `Local item ${suffix}`, localUnitId],
  );
  localNomenclatureId = localItem.rows[0].id;
  const localContract = await pool.query(
    `INSERT INTO counterparty_contracts (contract_name, contract_number, contract_date, supplier_id)
     VALUES ($1, $2, '2026-11-10', $3) RETURNING id`,
    [`Local contract ${suffix}`, `LOCAL-${suffix}`, matchedSupplierId],
  );
  localContractId = localContract.rows[0].id;
  await verifyContractNomenclatureTemplates();

  const localCatalogExports = await Promise.all([
    fetchJson(`${apiRoot}/contracts`, { token: firstKey, cookie: null }),
    fetchJson(`${apiRoot}/nomenclature-types`, { token: firstKey, cookie: null }),
    fetchJson(`${apiRoot}/units-of-measure`, { token: firstKey, cookie: null }),
    fetchJson(`${apiRoot}/nomenclature`, { token: firstKey, cookie: null }),
  ]);
  assert.ok(localCatalogExports[0].data.items.some((item) => item.contract_number === `LOCAL-${suffix}` && item.id_1c === null));
  assert.ok(localCatalogExports[1].data.items.some((item) => item.name === `Local type ${suffix}` && item.id_1c === null));
  assert.ok(localCatalogExports[2].data.items.some((item) => item.full_name === `Local unit ${suffix}` && item.id_1c === null));
  assert.ok(localCatalogExports[3].data.items.some((item) => item.name === `Local item ${suffix}` && item.id_1c === null));
  for (const result of localCatalogExports) {
    assert.equal(result.data.count, result.data.items.length, "GET count matches records, including unlinked local rows");
  }

  const batch = [
    { type: "supplier", id_1c: ids.supplier, inn: inns.supplier, name: "1С: новый поставщик", full_name: "Полное название поставщика", status: "active" },
    { type: "customer", id_1c: ids.customer, inn: inns.customer, name: "1С: новый покупатель", full_name: "Полное название покупателя", status: "enabled" },
    { type: "carrier", id_1c: ids.carrier, inn: inns.carrier, name: "1С: новый перевозчик", full_name: "Полное название перевозчика", status: "активен" },
    { type: "supplier", id_1c: ids.matchedSupplier, inn: inns.matched, name: "1С: сопоставленный поставщик", full_name: "Обновлённое полное название", status: "active" },
  ];
  const imported = await fetchJson(`${apiRoot}/counterparties/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: batch },
  });
  assert.equal(imported.response.status, 200, JSON.stringify(imported.data));
  assert.deepEqual(imported.data.counts, { created: 3, updated: 1 });
  assert.equal(imported.data.request_id, imported.requestId);
  assert.ok(imported.data.results.every((result) => typeof result.description === "string" && result.description.length > 0));

  const [supplier, customer, carrier, matched] = await Promise.all([
    pool.query("SELECT * FROM suppliers WHERE id_1c = $1", [ids.supplier]),
    pool.query("SELECT * FROM customers WHERE id_1c = $1", [ids.customer]),
    pool.query("SELECT * FROM logistics_carriers WHERE id_1c = $1", [ids.carrier]),
    pool.query("SELECT * FROM suppliers WHERE id = $1", [matchedSupplierId]),
  ]);
  assert.equal(supplier.rows[0].integration_pending_review, true);
  assert.equal(customer.rows[0].module, "both");
  assert.equal(customer.rows[0].integration_pending_review, true);
  assert.equal(carrier.rows[0].full_name, "Полное название перевозчика");
  assert.equal(carrier.rows[0].integration_pending_review, true);
  assert.equal(matched.rows[0].id_1c, ids.matchedSupplier);
  assert.equal(matched.rows[0].integration_pending_review, false);

  const pendingPageOne = await fetchJson("/api/admin/integrations/1c/pending?limit=2");
  assert.equal(pendingPageOne.response.status, 200);
  assert.equal(pendingPageOne.data.items.length, 2);
  assert.equal(pendingPageOne.data.pageSize, 2);
  assert.equal(pendingPageOne.data.hasMore, true);
  const pendingPageTwo = await fetchJson(`/api/admin/integrations/1c/pending?limit=2&beforeId=${pendingPageOne.data.nextCursor}`);
  assert.equal(pendingPageTwo.data.items.length, 1);
  assert.equal(pendingPageTwo.data.hasMore, false);
  const pendingImportedItems = [...pendingPageOne.data.items, ...pendingPageTwo.data.items];
  assert.equal(
    new Set(pendingImportedItems.map((item) => item.entityId)).size,
    3,
    "pending review pages do not duplicate imported entities",
  );
  const filteredPending = await fetchJson(
    `/api/admin/integrations/1c/pending?search=${encodeURIComponent(`SUPPLIER ${ids.supplier}`)}`,
  );
  assert.equal(filteredPending.response.status, 200);
  assert.equal(filteredPending.data.totalCount, 1);
  assert.equal(filteredPending.data.items[0].external1cId, ids.supplier);

  const changePageOne = await fetchJson("/api/admin/integrations/1c/changes?limit=2");
  assert.equal(changePageOne.response.status, 200);
  assert.equal(changePageOne.data.pageSize, 2);
  assert.equal(changePageOne.data.changes.length, 2);
  assert.equal(changePageOne.data.totalCount, 4);
  assert.equal(changePageOne.data.hasMore, true);
  const changePageTwo = await fetchJson(`/api/admin/integrations/1c/changes?limit=2&beforeId=${changePageOne.data.nextCursor}`);
  assert.equal(changePageTwo.data.changes.length, 2);
  assert.equal(changePageTwo.data.hasMore, false);
  const firstChangeIds = new Set(changePageOne.data.changes.map((item) => item.id));
  assert.ok(changePageTwo.data.changes.every((item) => !firstChangeIds.has(item.id)));
  const changeSearch = await fetchJson(
    `/api/admin/integrations/1c/changes?search=${encodeURIComponent(`СТАРОЕ ${ids.matchedSupplier}`)}`,
  );
  assert.equal(changeSearch.response.status, 200);
  assert.equal(changeSearch.data.totalCount, 1, "search covers old structured field values and all terms");
  assert.equal(changeSearch.data.changes[0].external1cId, ids.matchedSupplier);
  assert.equal(changeSearch.data.changes[0].oldData.full_name, "Старое полное название");

  const syncedUnit = await fetchJson(`${apiRoot}/units-of-measure/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{ id_1c: ids.unit, short_name: `u${suffix}`, full_name: `Unit ${suffix}`, status: "active" }] },
  });
  assert.equal(syncedUnit.response.status, 200);
  assert.equal(syncedUnit.data.results[0].outcome, "created");
  const unitMatchedByCode = await fetchJson(`${apiRoot}/units-of-measure/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      id_1c: ids.unitByCode,
      short_name: `1C-TNE-${suffix}`,
      full_name: `1C tonne ${suffix}`,
      international_code: " tNe ",
      status: "active",
    }] },
  });
  assert.equal(unitMatchedByCode.data.results[0].outcome, "updated", "the international code links a pre-existing local unit");
  assert.equal(unitMatchedByCode.data.results[0].entity_id, localUnitId);
  const unitCodeMatchState = await pool.query(
    "SELECT id_1c, short_name, full_name, international_code, conversion_factor FROM units_of_measure WHERE id = $1",
    [localUnitId],
  );
  assert.deepEqual(unitCodeMatchState.rows[0], {
    id_1c: ids.unitByCode,
    short_name: `1C-TNE-${suffix}`,
    full_name: `1C tonne ${suffix}`,
    international_code: "TNE",
    conversion_factor: null,
  });
  const legacyIdOnlySync = await fetchJson(`${apiRoot}/units-of-measure/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      id_1c: ids.unitByCode,
      short_name: `Legacy update ${suffix}`,
      full_name: `Legacy update ${suffix}`,
      status: "active",
    }] },
  });
  assert.equal(legacyIdOnlySync.data.results[0].outcome, "updated", "old messages with only id_1c still update the same unit");
  assert.equal((await pool.query(
    "SELECT international_code FROM units_of_measure WHERE id = $1",
    [localUnitId],
  )).rows[0].international_code, "TNE", "omitting international_code does not erase the saved code");
  const unitCodeConflict = await fetchJson(`${apiRoot}/units-of-measure/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      id_1c: ids.unitConflictingCode,
      short_name: `Must not replace ${suffix}`,
      full_name: `Conflicting tonne ${suffix}`,
      international_code: "TNE",
      status: "active",
    }] },
  });
  assert.equal(unitCodeConflict.data.results[0].outcome, "conflict");
  assert.equal(unitCodeConflict.data.results[0].code, "record_linked_to_other_id_1c");
  const unitAfterCodeConflict = await pool.query(
    "SELECT id_1c, short_name, full_name, international_code FROM units_of_measure WHERE id = $1",
    [localUnitId],
  );
  assert.deepEqual(unitAfterCodeConflict.rows[0], {
    id_1c: ids.unitByCode,
    short_name: `Legacy update ${suffix}`,
    full_name: `Legacy update ${suffix}`,
    international_code: "TNE",
  }, "a conflicting Id_1c never replaces or mutates the matched unit");
  const concurrentUnitIds = [randomUUID(), randomUUID()];
  const concurrentMatches = await Promise.all(concurrentUnitIds.map((id1c, index) => fetchJson(
    `${apiRoot}/units-of-measure/sync`,
    {
      method: "POST",
      token: firstKey,
      cookie: null,
      body: { items: [{
        id_1c: id1c,
        short_name: `Concurrent ${index} ${suffix}`,
        full_name: `Concurrent ${index} ${suffix}`,
        international_code: "kgm",
        status: "active",
      }] },
    },
  )));
  const concurrentResults = concurrentMatches.map((response) => response.data.results[0]);
  assert.deepEqual(
    concurrentResults.map((result) => result.outcome).sort(),
    ["conflict", "updated"],
    "parallel syncs cannot silently claim one local unit for two different 1C IDs",
  );
  const concurrentWinner = concurrentResults.find((result) => result.outcome === "updated");
  const concurrentLoser = concurrentResults.find((result) => result.outcome === "conflict");
  assert.ok(concurrentUnitIds.includes(concurrentWinner.id_1c));
  assert.equal(concurrentLoser.code, "record_linked_to_other_id_1c");
  assert.equal(concurrentWinner.entity_id, concurrentUnitId);
  assert.equal((await pool.query(
    "SELECT id_1c FROM units_of_measure WHERE id = $1",
    [concurrentUnitId],
  )).rows[0].id_1c, concurrentWinner.id_1c);
  const syncedType = await fetchJson(`${apiRoot}/nomenclature-types/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{ id_1c: ids.nomenclatureType, code: `1C-${suffix}`, name: `Kind ${suffix}`, status: "active" }] },
  });
  assert.equal(syncedType.data.results[0].outcome, "created");
  const syncedNomenclature = await fetchJson(`${apiRoot}/nomenclature/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      id_1c: ids.nomenclature,
      product_type: "service",
      nomenclature_type_id_1c: ids.nomenclatureType,
      name: `1C Item ${suffix}`,
      unit_international_code: " tNe ",
      status: "active",
    }] },
  });
  assert.equal(syncedNomenclature.response.status, 200);
  assert.equal(syncedNomenclature.data.results[0].outcome, "created");
  const nomenclatureUnit = await pool.query(
    "SELECT unit_id FROM nomenclature WHERE id_1c = $1::uuid",
    [ids.nomenclature],
  );
  assert.equal(nomenclatureUnit.rows[0].unit_id, localUnitId, "nomenclature resolves a local unit by normalized international code");
  const invalidNomenclatureUnit = await fetchJson(`${apiRoot}/nomenclature/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      id_1c: ids.nomenclature,
      name: `Must not overwrite ${suffix}`,
      unit_international_code: "ZZZ",
      status: "active",
    }] },
  });
  assert.equal(invalidNomenclatureUnit.response.status, 200);
  assert.equal(invalidNomenclatureUnit.data.results[0].outcome, "error");
  assert.equal(invalidNomenclatureUnit.data.results[0].code, "unit_not_found");
  const nomenclatureAfterUnknownCode = await pool.query(
    "SELECT name, unit_id FROM nomenclature WHERE id_1c = $1::uuid",
    [ids.nomenclature],
  );
  assert.equal(nomenclatureAfterUnknownCode.rows[0].name, `1C Item ${suffix}`);
  assert.equal(nomenclatureAfterUnknownCode.rows[0].unit_id, localUnitId, "an unknown code cannot clear or replace the existing unit");
  const unitlessNomenclature = await fetchJson(`${apiRoot}/nomenclature/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{ id_1c: ids.nomenclatureWithoutUnit, name: `Unitless item ${suffix}`, status: "active" }] },
  });
  assert.equal(unitlessNomenclature.response.status, 200);
  assert.equal(unitlessNomenclature.data.results[0].outcome, "created");
  const unitlessRow = await pool.query(
    "SELECT product_type, nomenclature_type_id, unit_id FROM nomenclature WHERE id_1c = $1::uuid",
    [ids.nomenclatureWithoutUnit],
  );
  assert.equal(unitlessRow.rows[0].product_type, null);
  assert.equal(unitlessRow.rows[0].nomenclature_type_id, null);
  assert.equal(unitlessRow.rows[0].unit_id, null);
  const unitlessCatalogRow = (await fetchJson("/api/nomenclature")).data.find((item) => item.id1c === ids.nomenclatureWithoutUnit);
  assert.ok(unitlessCatalogRow, "the directory API includes an item without a unit");
  assert.equal(unitlessCatalogRow.unitId, null);
  assert.equal(unitlessCatalogRow.unitShortName, null);
  const setUnitlessProductType = await fetchJson(`/api/nomenclature/${unitlessCatalogRow.id}/product-type`, {
    method: "PATCH",
    body: { productType: "service" },
  });
  assert.equal(setUnitlessProductType.response.status, 200);
  const unusableServiceItems = await fetchJson("/api/nomenclature?typeCode=service");
  assert.ok(!unusableServiceItems.data.some((item) => item.id === unitlessCatalogRow.id), "items without a unit are excluded from operation choices");
  const updateUnitlessLinks = await fetchJson(`${apiRoot}/nomenclature/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      id_1c: ids.nomenclatureWithoutUnit,
      product_type: "kerosene",
      nomenclature_type_id_1c: ids.nomenclatureType,
      name: `Unitless item linked ${suffix}`,
      unit_international_code: "TNE",
      status: "active",
    }] },
  });
  assert.equal(updateUnitlessLinks.data.results[0].outcome, "updated");
  const linkedUnitlessRow = await pool.query(
    "SELECT product_type, nomenclature_type_id, unit_id FROM nomenclature WHERE id_1c = $1::uuid",
    [ids.nomenclatureWithoutUnit],
  );
  assert.equal(linkedUnitlessRow.rows[0].product_type, "service", "1C cannot overwrite the administrator-assigned product type");
  assert.equal(linkedUnitlessRow.rows[0].unit_id, localUnitId);
  const linkedDirectoryItem = (await fetchJson("/api/nomenclature")).data.find((item) => item.id1c === ids.nomenclatureWithoutUnit);
  assert.equal(linkedDirectoryItem.unitShortName, `Legacy update ${suffix}`, "the directory API shows the unit linked by international code");
  assert.ok(linkedUnitlessRow.rows[0].nomenclature_type_id);
  const clearUnitlessLinks = await fetchJson(`${apiRoot}/nomenclature/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      id_1c: ids.nomenclatureWithoutUnit,
      product_type: null,
      nomenclature_type_id_1c: null,
      name: `Unitless item cleared ${suffix}`,
      unit_international_code: null,
      status: "active",
    }] },
  });
  assert.equal(clearUnitlessLinks.response.status, 200, "the API accepts an explicit null product_type");
  assert.equal(clearUnitlessLinks.data.results[0].outcome, "updated");
  const clearedUnitlessRow = await pool.query(
    "SELECT product_type, nomenclature_type_id, unit_id FROM nomenclature WHERE id_1c = $1::uuid",
    [ids.nomenclatureWithoutUnit],
  );
  assert.equal(clearedUnitlessRow.rows[0].product_type, "service");
  assert.equal(clearedUnitlessRow.rows[0].nomenclature_type_id, null);
  assert.equal(clearedUnitlessRow.rows[0].unit_id, null);
  const rejectedProductType = await fetchJson(`${apiRoot}/nomenclature/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      id_1c: ids.nomenclatureWithoutUnit,
      product_type: "unknown",
      name: `Rejected product type ${suffix}`,
    }] },
  });
  assert.equal(rejectedProductType.response.status, 400, "invalid non-null product_type values remain rejected");
  const rejectedDefaultField = await fetchJson(`${apiRoot}/nomenclature/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      id_1c: ids.nomenclature,
      product_type: "kerosene",
      name: `1C Item ${suffix}`,
      unit_international_code: "TNE",
      is_default: true,
    }] },
  });
  assert.equal(rejectedDefaultField.response.status, 400, "1C cannot send the app-only default flag");
  const rejectedOldUnitField = await fetchJson(`${apiRoot}/nomenclature/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      id_1c: ids.nomenclature,
      name: `Old unit field ${suffix}`,
      unit_id_1c: ids.unit,
    }] },
  });
  assert.equal(rejectedOldUnitField.response.status, 400, "nomenclature sync requires the international unit code field instead of the old UUID field");
  const syncedContract = await fetchJson(`${apiRoot}/contracts/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      id_1c: ids.contract,
      contract_name: `1C contract ${suffix}`,
      contract_number: `C-${suffix}`,
      contract_date: "2026-11-05",
      counterparty_type: "supplier",
      counterparty_id_1c: ids.supplier,
      status: "updated",
    }] },
  });
  assert.equal(syncedContract.response.status, 200);
  assert.equal(syncedContract.data.results[0].outcome, "created");
  const syncedContractDefault = await pool.query(
    "SELECT is_default FROM counterparty_contracts WHERE id_1c = $1::uuid",
    [ids.contract],
  );
  assert.equal(syncedContractDefault.rows[0]?.is_default, true, "the first 1C contract becomes the counterparty default");
  const updatedContractSync = await fetchJson(`${apiRoot}/contracts/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      id_1c: ids.contract,
      contract_name: `1C contract updated ${suffix}`,
      contract_number: `C-${suffix}`,
      contract_date: "2026-11-05",
      counterparty_type: "supplier",
      counterparty_id_1c: ids.supplier,
      status: "active",
    }] },
  });
  assert.equal(updatedContractSync.data.results[0].outcome, "updated", "repeated Id_1c updates the existing contract");
  const contractBeforeInvalidUpdate = await pool.query(
    "SELECT contract_name, contract_number, contract_date::text AS contract_date, supplier_id FROM counterparty_contracts WHERE id_1c = $1::uuid",
    [ids.contract],
  );
  const invalidCounterpartyUpdate = await fetchJson(`${apiRoot}/contracts/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      id_1c: ids.contract,
      contract_name: `Must not be saved ${suffix}`,
      contract_number: `BROKEN-${suffix}`,
      contract_date: "2026-11-06",
      counterparty_type: "supplier",
      counterparty_id_1c: ids.orphanCounterparty,
    }] },
  });
  assert.equal(invalidCounterpartyUpdate.response.status, 200);
  assert.equal(invalidCounterpartyUpdate.data.results[0].outcome, "error");
  assert.equal(invalidCounterpartyUpdate.data.results[0].code, "counterparty_not_linked");
  const contractAfterInvalidUpdate = await pool.query(
    "SELECT contract_name, contract_number, contract_date::text AS contract_date, supplier_id FROM counterparty_contracts WHERE id_1c = $1::uuid",
    [ids.contract],
  );
  assert.deepEqual(contractAfterInvalidUpdate.rows[0], contractBeforeInvalidUpdate.rows[0], "an unresolved counterparty must not mutate an existing contract");
  const omittedContractDetails = await fetchJson(`${apiRoot}/contracts/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      id_1c: ids.contractWithoutFields,
      contract_name: `1C contract without details ${suffix}`,
      counterparty_type: "supplier",
      counterparty_id_1c: ids.supplier,
    }] },
  });
  assert.equal(omittedContractDetails.response.status, 200, "1C may omit contract number and date");
  assert.equal(omittedContractDetails.data.results[0].outcome, "created");
  const omittedContractRow = await pool.query(
    "SELECT contract_number, contract_date FROM counterparty_contracts WHERE id_1c = $1::uuid",
    [ids.contractWithoutFields],
  );
  assert.deepEqual(omittedContractRow.rows[0], { contract_number: null, contract_date: null });

  const explicitEmptyContractDetails = await fetchJson(`${apiRoot}/contracts/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      id_1c: ids.contractWithExplicitNulls,
      contract_name: `1C contract with empty details ${suffix}`,
      contract_number: null,
      contract_date: "",
      counterparty_type: "supplier",
      counterparty_id_1c: ids.supplier,
    }] },
  });
  assert.equal(explicitEmptyContractDetails.response.status, 200, "1C may send null or empty details");
  assert.equal(explicitEmptyContractDetails.data.results[0].outcome, "created");
  const explicitEmptyContractRow = await pool.query(
    "SELECT contract_number, contract_date FROM counterparty_contracts WHERE id_1c = $1::uuid",
    [ids.contractWithExplicitNulls],
  );
  assert.deepEqual(explicitEmptyContractRow.rows[0], { contract_number: null, contract_date: null });

  const updateContractDetails = async (details) => fetchJson(`${apiRoot}/contracts/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      id_1c: ids.contractWithExplicitNulls,
      contract_name: `1C contract with empty details ${suffix}`,
      counterparty_type: "supplier",
      counterparty_id_1c: ids.supplier,
      ...details,
    }] },
  });
  const fillContractDetails = await updateContractDetails({
    contract_number: `OPT-${suffix}`,
    contract_date: "2026-11-05",
  });
  assert.equal(fillContractDetails.data.results[0].outcome, "updated");
  const clearWithExplicitEmpty = await updateContractDetails({
    contract_number: "",
    contract_date: null,
  });
  assert.equal(clearWithExplicitEmpty.data.results[0].outcome, "updated", "blank strings and null clear synced values");
  const clearContractDetails = await updateContractDetails({});
  assert.equal(clearContractDetails.data.results[0].outcome, "updated", "a resync without details clears previous values");
  const clearedContractRow = await pool.query(
    "SELECT contract_number, contract_date FROM counterparty_contracts WHERE id_1c = $1::uuid",
    [ids.contractWithExplicitNulls],
  );
  assert.deepEqual(clearedContractRow.rows[0], { contract_number: null, contract_date: null });

  const invalidContractDate = await fetchJson(`${apiRoot}/contracts/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      id_1c: randomUUID(),
      contract_name: "Договор с некорректной датой",
      contract_number: "INVALID-DATE",
      contract_date: "2026-02-30",
      counterparty_type: "supplier",
      counterparty_id_1c: ids.supplier,
    }] },
  });
  assert.equal(invalidContractDate.response.status, 400, "non-empty invalid dates remain rejected");
  const localCurrencies = await pool.query(
    `INSERT INTO currencies (code, name, symbol, is_active)
     VALUES ($1, 'Local base name', '¤', true), ($2, 'Local target name', '¤¤', true)
     RETURNING id, code`,
    [currencyCodes.existing, currencyCodes.target],
  );
  const localCurrencyIds = new Map(localCurrencies.rows.map((row) => [row.code, row.id]));
  const localRate = await pool.query(
    `INSERT INTO exchange_rates
       (currency, target_currency, currency_id, target_currency_id, rate, rate_date, source)
     VALUES ($1, $2, $3, $4, '10.000000', '2026-11-05', 'local')
     RETURNING id`,
    [currencyCodes.existing, currencyCodes.target, localCurrencyIds.get(currencyCodes.existing), localCurrencyIds.get(currencyCodes.target)],
  );
  const unlinkedCurrencies = await fetchJson(`${apiRoot}/currencies`, { token: firstKey, cookie: null });
  const unlinkedRates = await fetchJson(`${apiRoot}/exchange-rates?limit=10`, { token: firstKey, cookie: null });
  assert.equal(unlinkedCurrencies.data.count, unlinkedCurrencies.data.items.length);
  assert.ok(unlinkedCurrencies.data.items.some((item) => item.code === currencyCodes.existing && item.id_1c === null));
  assert.ok(unlinkedCurrencies.data.items.every((item) => !Object.hasOwn(item, "symbol")), "application-owned currency symbols are not exported");
  assert.equal(unlinkedRates.data.total_count, 1);
  assert.equal(unlinkedRates.data.items[0].id_1c, null);
  assert.equal(unlinkedRates.data.total_count, unlinkedRates.data.items.length);
  const invalidRatePage = await fetchJson(`${apiRoot}/exchange-rates?limit=501`, { token: firstKey, cookie: null });
  const invalidPricePage = await fetchJson(`${apiRoot}/prices?limit=0`, { token: firstKey, cookie: null });
  assert.equal(invalidRatePage.response.status, 400);
  assert.equal(invalidPricePage.response.status, 400);
  const syncedCurrencies = await fetchJson(`${apiRoot}/currencies/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [
      { id_1c: ids.existingCurrency, code: currencyCodes.existing, name: `1C base ${suffix}`, status: "active" },
      { id_1c: ids.targetCurrency, code: currencyCodes.target, name: `1C target ${suffix}`, status: "active" },
      { id_1c: ids.currencyNew, code: currencyCodes.new, name: `1C new currency ${suffix}`, status: "active" },
    ] },
  });
  assert.equal(syncedCurrencies.response.status, 200);
  assert.deepEqual(syncedCurrencies.data.results.map((item) => item.outcome), ["updated", "updated", "created"]);
  const currencyUpdateById = await fetchJson(`${apiRoot}/currencies/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{ id_1c: ids.existingCurrency, code: currencyCodes.existing, name: `1C base updated ${suffix}`, status: "active" }] },
  });
  assert.equal(currencyUpdateById.data.results[0].outcome, "updated", "subsequent currency sync resolves by Id_1c");
  const syncedRates = await fetchJson(`${apiRoot}/exchange-rates/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [
      {
        id_1c: ids.existingRate,
        currency_code: currencyCodes.existing,
        target_currency_code: currencyCodes.target,
        rate: "11.125",
        rate_date: "2026-11-05",
        status: "active",
      },
      {
        id_1c: ids.newRate,
        currency_code: currencyCodes.existing,
        target_currency_code: currencyCodes.target,
        rate: "11.250",
        rate_date: "2026-11-06",
        status: "active",
      },
    ] },
  });
  assert.equal(syncedRates.response.status, 200);
  assert.deepEqual(syncedRates.data.results.map((item) => item.outcome), ["updated", "created"]);
  const rateUpdateById = await fetchJson(`${apiRoot}/exchange-rates/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      id_1c: ids.newRate,
      currency_code: currencyCodes.existing,
      target_currency_code: currencyCodes.target,
      rate: "11.375",
      rate_date: "2026-11-07",
      status: "active",
    }] },
  });
  assert.equal(rateUpdateById.data.results[0].outcome, "updated", "subsequent rate sync resolves by Id_1c");
  const syncedVatRates = await fetchJson(`${apiRoot}/vat-rates/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [
      { id_1c: ids.vatRateOne, name: `VAT 20 ${suffix}`, rate: 20 },
      { id_1c: ids.vatRateTwo, name: `VAT 10 ${suffix}`, rate: "10" },
    ] },
  });
  assert.equal(syncedVatRates.response.status, 200);
  assert.deepEqual(syncedVatRates.data.results.map((item) => item.outcome), ["created", "created"]);
  const vatRows = await pool.query(
    "SELECT id, id_1c, name, rate, is_default FROM vat_rates WHERE id_1c = ANY($1::uuid[]) ORDER BY name",
    [[ids.vatRateOne, ids.vatRateTwo]],
  );
  assert.equal(vatRows.rows.filter((item) => item.is_default).length, 1, "first 1C rate becomes the sole default");
  const vatRowOne = vatRows.rows.find((item) => item.id_1c === ids.vatRateOne);
  const vatRowTwo = vatRows.rows.find((item) => item.id_1c === ids.vatRateTwo);
  assert.ok(vatRowOne && vatRowTwo);

  const adminVatRows = await fetchJson("/api/vat-rates");
  const displayedVatOne = adminVatRows.data.find((item) => item.id === vatRowOne.id);
  assert.equal(displayedVatOne.name, `VAT 20 ${suffix}`);
  assert.equal(Number(displayedVatOne.rate), 20);
  assert.equal(displayedVatOne.isDefault, true);

  const defaultSwitch = await fetchJson(`/api/vat-rates/${vatRowTwo.id}/default`, {
    method: "PATCH",
    body: { isDefault: true },
  });
  assert.equal(defaultSwitch.response.status, 200);
  const onlyOneDefault = await pool.query(
    "SELECT count(*)::int AS count FROM vat_rates WHERE is_default = true AND deleted_at IS NULL",
  );
  assert.equal(onlyOneDefault.rows[0].count, 1, "enabling one default clears the previous one");

  const adminEditVat = await fetchJson(`/api/vat-rates/${vatRowOne.id}`, {
    method: "PATCH",
    body: { name: `Local VAT ${suffix}`, rate: 19 },
  });
  assert.equal(adminEditVat.response.status, 200);
  const vatSyncAfterAdminEdit = await fetchJson(`${apiRoot}/vat-rates/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{ id_1c: ids.vatRateOne, name: `VAT 21 ${suffix}`, rate: 21 }] },
  });
  assert.equal(vatSyncAfterAdminEdit.data.results[0].outcome, "updated");
  const vatAfterUpdate = await pool.query(
    "SELECT name, rate, is_default FROM vat_rates WHERE id_1c = $1::uuid",
    [ids.vatRateOne],
  );
  assert.equal(vatAfterUpdate.rows[0].name, `VAT 21 ${suffix}`);
  assert.equal(Number(vatAfterUpdate.rows[0].rate), 21);
  assert.equal(vatAfterUpdate.rows[0].is_default, false, "1C sync does not overwrite the application-owned default flag");
  const vatForOneC = await fetchJson(`${apiRoot}/vat-rates`, {
    token: firstKey,
    cookie: null,
  });
  assert.equal(vatForOneC.response.status, 200);
  assert.equal(Object.hasOwn(vatForOneC.data.items.find((item) => item.id_1c === ids.vatRateOne), "is_default"), false);
  const [contractFromDb, itemFromDb] = await Promise.all([
    pool.query("SELECT * FROM counterparty_contracts WHERE id_1c = $1::uuid", [ids.contract]),
    pool.query("SELECT * FROM nomenclature WHERE id_1c = $1::uuid", [ids.nomenclature]),
  ]);
  assert.equal(contractFromDb.rows[0].contract_name, `1C contract updated ${suffix}`);
  assert.equal(contractFromDb.rows[0].supplier_id, supplier.rows[0].id);
  assert.equal(contractFromDb.rows[0].counterparty_id_1c, ids.supplier);
  const ordinarySupplierContracts = await fetchJson(`/api/contracts?supplierId=${supplier.rows[0].id}`);
  const ordinaryContract = ordinarySupplierContracts.data.find((item) => item.id1c === ids.contract);
  assert.ok(ordinaryContract, "contracts for an ordinary single-linked supplier remain available");
  assert.equal(ordinaryContract.counterpartyGroupNames, undefined, "single-linked contracts are not mislabeled as groups");
  assert.equal(itemFromDb.rows[0].unit_id, localUnitId);
  assert.equal(itemFromDb.rows[0].nomenclature_type_id, (await pool.query("SELECT id FROM nomenclature_types WHERE id_1c = $1::uuid", [ids.nomenclatureType])).rows[0].id);
  assert.equal(itemFromDb.rows[0].product_type, null, "incoming product_type is ignored for a new 1C item");
  const matchedCurrency = await pool.query("SELECT * FROM currencies WHERE code = $1", [currencyCodes.existing]);
  assert.equal(matchedCurrency.rows[0].id_1c, syncedCurrencies.data.results[0].id_1c);
  assert.equal(matchedCurrency.rows[0].name, `1C base updated ${suffix}`);
  assert.equal(matchedCurrency.rows[0].symbol, "¤", "local currency symbol is preserved by 1C sync");
  const matchedRate = await pool.query("SELECT * FROM exchange_rates WHERE id = $1", [localRate.rows[0].id]);
  assert.equal(matchedRate.rows[0].id_1c, ids.existingRate);
  assert.equal(matchedRate.rows[0].rate, "11.125000");
  assert.equal(matchedRate.rows[0].source, "1С");
  const updatedRate = await pool.query("SELECT rate_date FROM exchange_rates WHERE id_1c = $1::uuid", [ids.newRate]);
  const updatedRateDate = updatedRate.rows[0].rate_date;
  assert.equal(updatedRateDate instanceof Date ? updatedRateDate.toISOString().slice(0, 10) : String(updatedRateDate).slice(0, 10), "2026-11-07", "rate date updates through the external UUID");
  const existingDefault = await pool.query(
    "SELECT id FROM nomenclature WHERE product_type = 'kerosene' AND is_default = true AND deleted_at IS NULL LIMIT 1",
  );
  previousKeroseneDefaultId = existingDefault.rows[0]?.id ?? null;
  const setProductType = await fetchJson(`/api/nomenclature/${itemFromDb.rows[0].id}/product-type`, {
    method: "PATCH",
    body: { productType: "kerosene" },
  });
  assert.equal(setProductType.response.status, 200, "administrators can assign a local product type to a linked item");
  const markDefault = await fetchJson(`/api/nomenclature/${itemFromDb.rows[0].id}`, {
    method: "PATCH",
    body: { isDefault: true },
  });
  assert.equal(markDefault.response.status, 200, "administrators can set the app-only nomenclature default");
  const nomenclatureSyncAgain = await fetchJson(`${apiRoot}/nomenclature/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      id_1c: ids.nomenclature,
      product_type: "service",
      name: `1C Item updated ${suffix}`,
      status: "active",
    }] },
  });
  assert.equal(nomenclatureSyncAgain.data.results[0].outcome, "updated");
  const localDefaultAfterSync = await pool.query(
    "SELECT is_default, product_type, unit_id, nomenclature_type_id FROM nomenclature WHERE id = $1",
    [itemFromDb.rows[0].id],
  );
  assert.equal(localDefaultAfterSync.rows[0].is_default, true, "1C sync preserves the locally managed default flag");
  assert.equal(localDefaultAfterSync.rows[0].product_type, "kerosene", "1C sync preserves the administrator-assigned product type");
  assert.equal(localDefaultAfterSync.rows[0].unit_id, itemFromDb.rows[0].unit_id, "omitting unit_international_code preserves the existing unit");
  assert.equal(localDefaultAfterSync.rows[0].nomenclature_type_id, itemFromDb.rows[0].nomenclature_type_id, "omitting nomenclature_type_id_1c preserves the existing kind");
  const id1cColumns = await pool.query(
    `SELECT table_name, data_type
     FROM information_schema.columns
     WHERE table_schema = current_schema()
       AND table_name = ANY($1::text[])
       AND column_name = 'id_1c'`,
    [["counterparty_contracts", "nomenclature_types", "units_of_measure", "nomenclature", "currencies", "exchange_rates"]],
  );
  assert.equal(id1cColumns.rows.length, 6);
  assert.ok(id1cColumns.rows.every((column) => column.data_type === "uuid"), "catalog Id_1c fields use UUID columns");
  const contractLinkColumns = await pool.query(
    `SELECT column_name, data_type FROM information_schema.columns
     WHERE table_schema = current_schema() AND table_name = 'counterparty_contracts'
       AND column_name IN ('counterparty_id_1c', 'parent_id_1c')`,
  );
  assert.equal(contractLinkColumns.rows.length, 2);
  assert.ok(contractLinkColumns.rows.every((column) => column.data_type === "uuid"));
  const optionalContractColumns = await pool.query(
    `SELECT column_name, is_nullable FROM information_schema.columns
     WHERE table_schema = current_schema() AND table_name = 'counterparty_contracts'
       AND column_name IN ('contract_number', 'contract_date')`,
  );
  assert.equal(optionalContractColumns.rows.length, 2);
  assert.ok(optionalContractColumns.rows.every((column) => column.is_nullable === "YES"));

  const contractWithoutParty = await fetchJson(`${apiRoot}/contracts/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [
      {
        id_1c: ids.orphanContract,
        contract_name: "Договор с неизвестным поставщиком",
        contract_number: `MISSING-S-${suffix}`,
        contract_date: "2026-11-05",
        counterparty_type: "supplier",
        counterparty_id_1c: ids.orphanCounterparty,
      },
      {
        id_1c: ids.orphanCustomerContract,
        contract_name: "Договор с неизвестным покупателем",
        counterparty_type: "customer",
        counterparty_id_1c: ids.orphanCounterparty,
      },
      {
        id_1c: ids.orphanCarrierContract,
        contract_name: "Договор с неизвестным перевозчиком",
        counterparty_type: "carrier",
        counterparty_id_1c: ids.orphanCounterparty,
      },
      {
        id_1c: ids.validContractBesideErrors,
        contract_name: `Valid beside errors ${suffix}`,
        counterparty_type: "supplier",
        counterparty_id_1c: ids.supplier,
      },
    ] },
  });
  assert.equal(contractWithoutParty.response.status, 200);
  assert.deepEqual(contractWithoutParty.data.counts, { error: 3, created: 1 });
  assert.ok(contractWithoutParty.data.results.slice(0, 3).every((result) =>
    result.outcome === "error" && result.code === "counterparty_not_linked"));
  assert.equal(contractWithoutParty.data.results[3].outcome, "created", "a valid element in the same batch still succeeds");
  assert.match(contractWithoutParty.data.results[0].description, /не найден или удалён/);
  const orphanContractRow = await pool.query(
    "SELECT id FROM counterparty_contracts WHERE id_1c = ANY($1::uuid[])",
    [[ids.orphanContract, ids.orphanCustomerContract, ids.orphanCarrierContract]],
  );
  assert.equal(orphanContractRow.rows.length, 0, "contracts with an unresolved counterparty are not inserted");
  const validBesideErrors = await pool.query(
    "SELECT id FROM counterparty_contracts WHERE id_1c = $1::uuid",
    [ids.validContractBesideErrors],
  );
  assert.equal(validBesideErrors.rows.length, 1);

  const deletedCounterpartyCreate = await fetchJson(`${apiRoot}/counterparties/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      type: "supplier",
      id_1c: ids.deletedCounterparty,
      inn: `1C-TEST-${suffix}-DEL`,
      name: `Deleted supplier ${suffix}`,
      full_name: `Deleted supplier ${suffix}`,
    }] },
  });
  assert.equal(deletedCounterpartyCreate.data.results[0].outcome, "created");
  const deletedCounterpartySync = await fetchJson(`${apiRoot}/counterparties/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      type: "supplier",
      id_1c: ids.deletedCounterparty,
      inn: `1C-TEST-${suffix}-DEL`,
      name: `Deleted supplier ${suffix}`,
      full_name: `Deleted supplier ${suffix}`,
      status: "deleted",
    }] },
  });
  assert.equal(deletedCounterpartySync.data.results[0].outcome, "deleted");
  const deletedPartyContract = await fetchJson(`${apiRoot}/contracts/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      id_1c: ids.contractForDeletedCounterparty,
      contract_name: "Договор с удалённым контрагентом",
      counterparty_type: "supplier",
      counterparty_id_1c: ids.deletedCounterparty,
    }] },
  });
  assert.equal(deletedPartyContract.data.results[0].outcome, "error");
  assert.equal(deletedPartyContract.data.results[0].code, "counterparty_not_linked");
  const deletedPartyContractRow = await pool.query(
    "SELECT id FROM counterparty_contracts WHERE id_1c = $1::uuid",
    [ids.contractForDeletedCounterparty],
  );
  assert.equal(deletedPartyContractRow.rows.length, 0, "contracts for a soft-deleted counterparty are not inserted");
  const deleteWithDeletedCounterparty = await fetchJson(`${apiRoot}/contracts/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      id_1c: ids.contract,
      contract_name: `1C contract updated ${suffix}`,
      counterparty_type: "supplier",
      counterparty_id_1c: ids.deletedCounterparty,
      status: "deleted",
    }] },
  });
  assert.equal(deleteWithDeletedCounterparty.data.results[0].outcome, "error");
  assert.equal(deleteWithDeletedCounterparty.data.results[0].code, "counterparty_not_linked");
  const contractAfterInvalidDelete = await pool.query(
    "SELECT contract_name, contract_number, contract_date::text AS contract_date, supplier_id FROM counterparty_contracts WHERE id_1c = $1::uuid",
    [ids.contract],
  );
  assert.deepEqual(contractAfterInvalidDelete.rows[0], contractBeforeInvalidUpdate.rows[0], "an unresolved counterparty must not delete an existing contract");

  // Keep coverage for historical unlinked records: new imports are rejected,
  // but an existing legacy row may still be linked when its counterparty arrives.
  const legacyOrphanContract = await pool.query(
    `INSERT INTO counterparty_contracts
       (id_1c, counterparty_id_1c, counterparty_type, contract_name, contract_number, contract_date)
     VALUES ($1::uuid, $2::uuid, 'supplier', 'Legacy pending contract', $3, '2026-11-05')
     RETURNING id, id_1c, counterparty_id_1c, counterparty_type, supplier_id, buyer_id, carrier_id`,
    [ids.legacyOrphanContract, ids.orphanCounterparty, `LEGACY-${suffix}`],
  );
  assert.equal(legacyOrphanContract.rows.length, 1);
  const orphanContractFromUiApi = await fetchJson("/api/contracts");
  const orphanContractForUi = orphanContractFromUiApi.data.find((row) => row.id === legacyOrphanContract.rows[0].id);
  assert.equal(orphanContractForUi.counterparty1cId, ids.orphanCounterparty);
  assert.equal(orphanContractForUi.counterpartyName, "Контрагент из 1С не найден");
  assert.equal(orphanContractForUi.counterpartyType, "supplier");

  const syncedLateCounterparty = await fetchJson(`${apiRoot}/counterparties/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      type: "supplier",
      id_1c: ids.orphanCounterparty,
      inn: `1C-TEST-${suffix}-LATE`,
      name: `Late supplier ${suffix}`,
      full_name: `Late supplier ${suffix}`,
      status: "active",
    }] },
  });
  assert.equal(syncedLateCounterparty.data.results[0].outcome, "created");
  const linkedOrphan = await pool.query(
    `SELECT c.supplier_id, s.id_1c AS supplier_id_1c
     FROM counterparty_contracts c
     JOIN suppliers s ON s.id = c.supplier_id
     WHERE c.id_1c = $1::uuid`,
    [ids.legacyOrphanContract],
  );
  assert.equal(linkedOrphan.rows.length, 1, "syncing the missing supplier links a pre-existing legacy contract");
  assert.equal(linkedOrphan.rows[0].supplier_id_1c, ids.orphanCounterparty);
  const linkedContractFromUiApi = await fetchJson("/api/contracts");
  const linkedContractForUi = linkedContractFromUiApi.data.find((row) => row.id === legacyOrphanContract.rows[0].id);
  assert.equal(linkedContractForUi.counterpartyName, `Late supplier ${suffix}`);
  assert.equal(linkedContractForUi.supplierId, linkedOrphan.rows[0].supplier_id);
  const retriedRejectedContract = await fetchJson(`${apiRoot}/contracts/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      id_1c: ids.orphanContract,
      contract_name: "Повторно переданный договор",
      counterparty_type: "supplier",
      counterparty_id_1c: ids.orphanCounterparty,
    }] },
  });
  assert.equal(retriedRejectedContract.data.results[0].outcome, "created");
  const retriedContractRow = await pool.query(
    "SELECT supplier_id FROM counterparty_contracts WHERE id_1c = $1::uuid",
    [ids.orphanContract],
  );
  assert.equal(retriedContractRow.rows[0].supplier_id, linkedOrphan.rows[0].supplier_id);

  const localBase = await pool.query(
    "INSERT INTO bases (name, base_type, location) VALUES ($1, 'wholesale', $2) RETURNING id",
    [`Local base ${suffix}`, `Local location ${suffix}`],
  );
  localBaseId = localBase.rows[0].id;
  await pool.query(
    `INSERT INTO warehouses
       (id_1c, name, web_name, warehouse_type, current_balance_tonnes,
        pvkj_balance_tonnes, equipment_type, is_active)
     VALUES ($1::uuid, $2, $3, 'stationary_warehouse', 0, 0, 'lik', true)`,
    [ids.mobileTank, `Old 1C name ${suffix}`, `Custom base name ${suffix}`],
  );
  await pool.query(
    "INSERT INTO equipments (id_1c, name) VALUES ($1::uuid, $2)",
    [ids.mobileTank, `Legacy equipment name ${suffix}`],
  );

  const syncedWarehouses = await fetchJson(`${apiRoot}/warehouses/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [
      {
        id_1c: ids.supplierWarehouse,
        warehouse_type: "supplier_warehouse",
        name: `1C supplier warehouse ${suffix}`,
        counterparty_id_1c: ids.warehouseCounterparty,
        status: "active",
      },
      {
        id_1c: ids.stationaryWarehouse,
        warehouse_type: "stationary_warehouse",
        name: `1C stationary warehouse ${suffix}`,
        responsible_person_name: "Иванов Иван Иванович",
        responsible_person_position: "Заведующий складом",
        status: "active",
      },
      {
        id_1c: ids.mobileTank,
        warehouse_type: "mobile_tank",
        name: `1C mobile tank ${suffix}`,
        status: "active",
      },
      {
        id_1c: ids.unlinkedMobileTank,
        warehouse_type: "mobile_tank",
        name: `1C unlinked mobile tank ${suffix}`,
        status: "active",
      },
    ] },
  });
  assert.equal(syncedWarehouses.response.status, 200, JSON.stringify(syncedWarehouses.data));
  assert.deepEqual(syncedWarehouses.data.results.map((item) => item.outcome), ["created", "created", "updated", "conflict"]);
  assert.deepEqual(syncedWarehouses.data.results.map((item) => item.type), ["warehouses", "warehouses", "warehouses", "warehouses"]);
  assert.equal(syncedWarehouses.data.results[3].code, "mobile_tank_requires_manual_base_link");

  const [supplierWarehouseRow, stationaryWarehouseRow, mobileTankRow, mobileTankEquipmentRow, unlinkedMobileRows, unlinkedMobileEquipmentRows, generatedSupplier] = await Promise.all([
    pool.query("SELECT id, id_1c, warehouse_type, supplier_id, supplier_1c_conflict_id FROM warehouses WHERE id_1c = $1::uuid", [ids.supplierWarehouse]),
    pool.query("SELECT warehouse_type, responsible_person_name, responsible_person_position FROM warehouses WHERE id_1c = $1::uuid", [ids.stationaryWarehouse]),
    pool.query("SELECT id, name, web_name, id_1c, equipment_type FROM warehouses WHERE id_1c = $1::uuid", [ids.mobileTank]),
    pool.query("SELECT id, name FROM equipments WHERE id_1c = $1::uuid", [ids.mobileTank]),
    pool.query("SELECT id FROM warehouses WHERE id_1c = $1::uuid", [ids.unlinkedMobileTank]),
    pool.query("SELECT id FROM equipments WHERE id_1c = $1::uuid", [ids.unlinkedMobileTank]),
    pool.query("SELECT id, name, id_1c, warehouse_id FROM suppliers WHERE id_1c = $1", [ids.warehouseCounterparty]),
  ]);
  assert.equal(supplierWarehouseRow.rows[0].warehouse_type, "supplier_warehouse");
  assert.ok(supplierWarehouseRow.rows[0].supplier_id);
  assert.equal(generatedSupplier.rows[0].name, `1C supplier warehouse ${suffix}`);
  assert.equal(generatedSupplier.rows[0].warehouse_id, supplierWarehouseRow.rows[0].id);
  assert.equal(stationaryWarehouseRow.rows[0].responsible_person_name, "Иванов Иван Иванович");
  assert.equal(stationaryWarehouseRow.rows[0].responsible_person_position, "Заведующий складом");
  assert.equal(mobileTankRow.rows[0].name, `1C mobile tank ${suffix}`);
  assert.equal(mobileTankRow.rows[0].web_name, `Custom base name ${suffix}`, "sync keeps the user-facing warehouse name");
  assert.equal(mobileTankRow.rows[0].equipment_type, "lik", "mobile tank sync updates the explicitly linked LIK warehouse");
  assert.equal(mobileTankEquipmentRow.rows.length, 1, "the legacy equipment record remains intact");
  assert.equal(mobileTankEquipmentRow.rows[0].name, `Legacy equipment name ${suffix}`);
  assert.equal(unlinkedMobileRows.rows.length, 0, "an unlinked mobile tank is not created as a warehouse");
  assert.equal(unlinkedMobileEquipmentRows.rows.length, 0, "an unlinked mobile tank is not created as equipment");

  const repeatedWarehouseSync = await fetchJson(`${apiRoot}/warehouses/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      id_1c: ids.supplierWarehouse,
      warehouse_type: "supplier_warehouse",
      name: `1C supplier warehouse updated ${suffix}`,
      counterparty_id_1c: ids.warehouseCounterparty,
      status: "active",
    }] },
  });
  assert.equal(repeatedWarehouseSync.data.results[0].outcome, "updated", "repeating Id_1c updates the existing warehouse");
  assert.ok(repeatedWarehouseSync.data.results[0].entity_id);
  assert.equal(Object.hasOwn(repeatedWarehouseSync.data.results[0], "entityId"), false);
  const warehouseDeletion = await fetchJson(`${apiRoot}/warehouses/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      id_1c: ids.stationaryWarehouse,
      warehouse_type: "stationary_warehouse",
      name: `1C stationary warehouse ${suffix}`,
      status: "deleted",
    }] },
  });
  assert.equal(warehouseDeletion.data.results[0].outcome, "deleted");
  assert.ok((await pool.query(
    "SELECT deleted_at FROM warehouses WHERE id_1c = $1::uuid",
    [ids.stationaryWarehouse],
  )).rows[0].deleted_at, "1C deletions are represented as soft deletes");
  const warehouseRestore = await fetchJson(`${apiRoot}/warehouses/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      id_1c: ids.stationaryWarehouse,
      warehouse_type: "stationary_warehouse",
      name: `1C stationary warehouse ${suffix}`,
      responsible_person_name: "Иванов Иван Иванович",
      responsible_person_position: "Заведующий складом",
      status: "active",
    }] },
  });
  assert.equal(warehouseRestore.data.results[0].outcome, "updated");
  assert.equal((await pool.query(
    "SELECT deleted_at FROM warehouses WHERE id_1c = $1::uuid",
    [ids.stationaryWarehouse],
  )).rows[0].deleted_at, null, "active status restores the existing warehouse");
  const mismatchedCounterpartyId = randomUUID();
  const mismatchSync = await fetchJson(`${apiRoot}/warehouses/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      id_1c: ids.supplierWarehouse,
      warehouse_type: "supplier_warehouse",
      name: `1C supplier warehouse updated ${suffix}`,
      counterparty_id_1c: mismatchedCounterpartyId,
      status: "active",
    }] },
  });
  assert.equal(mismatchSync.data.results[0].outcome, "conflict");
  assert.equal(mismatchSync.data.results[0].code, "warehouse_counterparty_mismatch");
  const mismatchState = await pool.query(
    "SELECT supplier_id, supplier_1c_conflict_id FROM warehouses WHERE id_1c = $1::uuid",
    [ids.supplierWarehouse],
  );
  assert.equal(mismatchState.rows[0].supplier_id, supplierWarehouseRow.rows[0].supplier_id);
  assert.equal(mismatchState.rows[0].supplier_1c_conflict_id, mismatchedCounterpartyId);
  const warehouseUiState = await fetchJson("/api/warehouses");
  assert.equal(
    warehouseUiState.data.find((item) => item.id === supplierWarehouseRow.rows[0].id)?.supplier1cConflictId,
    mismatchedCounterpartyId,
    "the mismatch is exposed to the warehouse UI without replacing the linked supplier",
  );
  const unauthenticatedWarehouseConflicts = await fetchJson(
    "/api/admin/integrations/1c/warehouse-conflicts",
    { cookie: null },
  );
  assert.equal(unauthenticatedWarehouseConflicts.response.status, 401, "warehouse conflict management requires an administrator session");
  const listedWarehouseConflicts = await fetchJson("/api/admin/integrations/1c/warehouse-conflicts");
  assert.equal(listedWarehouseConflicts.response.status, 200);
  assert.ok(listedWarehouseConflicts.data.conflicts.some((conflict) =>
    conflict.id === supplierWarehouseRow.rows[0].id &&
    conflict.supplier1cConflictId === mismatchedCounterpartyId,
  ), "admin conflict list includes the linked warehouse and its unresolved 1C ID");
  const unauthenticatedConflictClear = await fetchJson(
    `/api/admin/integrations/1c/warehouse-conflicts/${supplierWarehouseRow.rows[0].id}`,
    { method: "DELETE", cookie: null },
  );
  assert.equal(unauthenticatedConflictClear.response.status, 401, "clearing a warehouse conflict requires an administrator session");
  const clearWarehouseConflict = await fetchJson(
    `/api/admin/integrations/1c/warehouse-conflicts/${supplierWarehouseRow.rows[0].id}`,
    { method: "DELETE" },
  );
  assert.equal(clearWarehouseConflict.response.status, 200);
  const clearedWarehouseConflict = await pool.query(
    "SELECT supplier_id, supplier_1c_conflict_id FROM warehouses WHERE id = $1",
    [supplierWarehouseRow.rows[0].id],
  );
  assert.equal(clearedWarehouseConflict.rows[0].supplier_id, supplierWarehouseRow.rows[0].supplier_id, "clearing a conflict preserves the valid supplier link");
  assert.equal(clearedWarehouseConflict.rows[0].supplier_1c_conflict_id, null);
  const warehouseConflictAudit = await pool.query(
    `SELECT old_data, new_data, user_id, user_name FROM audit_log
     WHERE entity_type = 'warehouses' AND entity_id = $1
       AND old_data->>'supplier1cConflictId' = $2
       AND new_data->>'supplier1cConflictId' IS NULL
     ORDER BY created_at DESC LIMIT 1`,
    [supplierWarehouseRow.rows[0].id, mismatchedCounterpartyId],
  );
  assert.equal(warehouseConflictAudit.rows.length, 1, "clearing a 1C conflict is recorded in the audit log");
  assert.ok(warehouseConflictAudit.rows[0].user_id, "clearing a 1C conflict records its actor");
  assert.ok(warehouseConflictAudit.rows[0].user_name, "clearing a 1C conflict records the actor's name");

  const zeroCounterpartyId = "00000000-0000-0000-0000-000000000000";
  await pool.query(
    "UPDATE warehouses SET supplier_1c_conflict_id = $1 WHERE id = $2",
    [zeroCounterpartyId, supplierWarehouseRow.rows[0].id],
  );
  const zeroCounterpartySync = await fetchJson(`${apiRoot}/warehouses/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      id_1c: ids.supplierWarehouse,
      warehouse_type: "supplier_warehouse",
      name: `1C supplier warehouse updated ${suffix}`,
      counterparty_id_1c: zeroCounterpartyId,
      status: "active",
    }] },
  });
  assert.equal(zeroCounterpartySync.data.results[0].outcome, "updated");
  const zeroCounterpartyExistingState = await pool.query(
    "SELECT supplier_id, supplier_1c_conflict_id FROM warehouses WHERE id = $1",
    [supplierWarehouseRow.rows[0].id],
  );
  assert.equal(zeroCounterpartyExistingState.rows[0].supplier_id, supplierWarehouseRow.rows[0].supplier_id, "nil UUID does not replace a valid local supplier");
  assert.equal(zeroCounterpartyExistingState.rows[0].supplier_1c_conflict_id, null, "resync removes a previously stored nil-UUID conflict");

  const zeroCounterpartyCreate = await fetchJson(`${apiRoot}/warehouses/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      id_1c: ids.zeroCounterpartyWarehouse,
      warehouse_type: "supplier_warehouse",
      name: `1C warehouse with empty counterparty ${suffix}`,
      counterparty_id_1c: zeroCounterpartyId,
      status: "active",
    }] },
  });
  assert.equal(zeroCounterpartyCreate.data.results[0].outcome, "created");
  const zeroCounterpartyCreatedWarehouse = await pool.query(
    "SELECT supplier_id, supplier_1c_conflict_id FROM warehouses WHERE id_1c = $1::uuid",
    [ids.zeroCounterpartyWarehouse],
  );
  assert.equal(zeroCounterpartyCreatedWarehouse.rows[0].supplier_id, null, "nil UUID does not create an untrusted supplier");
  assert.equal(zeroCounterpartyCreatedWarehouse.rows[0].supplier_1c_conflict_id, null, "nil UUID is not stored as a conflict");

  await pool.query(
    "INSERT INTO warehouse_bases (warehouse_id, base_id) VALUES ($1, $2)",
    [supplierWarehouseRow.rows[0].id, localBaseId],
  );
  const exportedWarehouses = await fetchJson(`${apiRoot}/warehouses`, { token: firstKey, cookie: null });
  assert.equal(exportedWarehouses.response.status, 200);
  assert.equal(exportedWarehouses.data.count, exportedWarehouses.data.items.length);
  const exportedWarehouse = exportedWarehouses.data.items.find((item) => item.id_1c === ids.supplierWarehouse);
  assert.ok(exportedWarehouse);
  assert.ok(exportedWarehouse.bases.some((base) => base.id === localBaseId));
  assert.equal((await fetchJson(`${apiRoot}/warehouses`, { cookie: null })).response.status, 401);
  const invalidWarehousePayload = await fetchJson(`${apiRoot}/warehouses/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{ id_1c: randomUUID(), warehouse_type: "unknown", name: "Invalid" }] },
  });
  assert.equal(invalidWarehousePayload.response.status, 400);
  const crossTypeIdConflict = await fetchJson(`${apiRoot}/warehouses/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      id_1c: ids.mobileTank,
      warehouse_type: "stationary_warehouse",
      name: `Wrong warehouse type ${suffix}`,
      status: "active",
    }] },
  });
  assert.equal(crossTypeIdConflict.data.results[0].code, "warehouse_id_used_by_other_type");

  const localPrice = await pool.query(
    `INSERT INTO prices
       (product_type, counterparty_type, basis, date_from, date_to, counterparty_id,
        counterparty_role, price_values, volume, currency, basis_id, price_unit, volume_unit)
     VALUES ('kerosene', 'wholesale', $1, '2026-11-01', '2026-12-31', $2,
        'supplier', ARRAY['95000']::text[], 10, $3, $4, 'tonne', 'tonne') RETURNING id`,
    [`Local base ${suffix}`, matchedSupplierId, currencyCodes.existing, localBaseId],
  );
  localPriceId = localPrice.rows[0].id;

  const exportedCatalog = await fetchJson(`${apiRoot}/contracts`, { token: firstKey, cookie: null });
  assert.ok(exportedCatalog.data.items.some((item) => item.id_1c === ids.contract));
  assert.ok(exportedCatalog.data.items.some((item) => item.contract_number === `LOCAL-${suffix}` && item.id_1c === null));
  const exportedWithoutDetails = exportedCatalog.data.items.find((item) => item.id_1c === ids.contractWithoutFields);
  assert.ok(exportedWithoutDetails, "the integration export includes contracts without details");
  assert.equal(exportedWithoutDetails.contract_number, null);
  assert.equal(exportedWithoutDetails.contract_date, null);
  const exportedAfterClearingDetails = exportedCatalog.data.items.find((item) => item.id_1c === ids.contractWithExplicitNulls);
  assert.equal(exportedAfterClearingDetails?.contract_number, null);
  assert.equal(exportedAfterClearingDetails?.contract_date, null);
  assert.equal(exportedCatalog.data.count, exportedCatalog.data.items.length);
  const [exportedTypes, exportedUnits, exportedNomenclature] = await Promise.all([
    fetchJson(`${apiRoot}/nomenclature-types`, { token: firstKey, cookie: null }),
    fetchJson(`${apiRoot}/units-of-measure`, { token: firstKey, cookie: null }),
    fetchJson(`${apiRoot}/nomenclature`, { token: firstKey, cookie: null }),
  ]);
  assert.ok(exportedTypes.data.items.some((item) => item.id_1c === ids.nomenclatureType));
  assert.ok(exportedUnits.data.items.some((item) =>
    item.id_1c === ids.unitByCode && item.international_code === "TNE",
  ), "unit export includes the international code used for matching");
  assert.ok(exportedNomenclature.data.items.some((item) => item.id_1c === ids.nomenclature));
  const exportedMainNomenclature = exportedNomenclature.data.items.find((item) => item.id_1c === ids.nomenclature);
  assert.equal(Object.hasOwn(exportedMainNomenclature, "product_type"), false, "product_type is omitted from the 1C export");
  const exportedUnitlessNomenclature = exportedNomenclature.data.items.find((item) => item.id_1c === ids.nomenclatureWithoutUnit);
  assert.ok(exportedUnitlessNomenclature);
  assert.equal(exportedUnitlessNomenclature.unit_id_1c, null);
  assert.ok(exportedTypes.data.items.some((item) => item.name === `Local type ${suffix}` && item.id_1c === null));
  assert.ok(exportedUnits.data.items.some((item) =>
    item.full_name === `Duplicate ${suffix}` && item.id_1c === null && item.international_code === null,
  ));
  assert.ok(exportedNomenclature.data.items.some((item) => item.name === `Local item ${suffix}` && item.id_1c === null));
  for (const result of [exportedTypes, exportedUnits, exportedNomenclature]) {
    assert.equal(result.data.count, result.data.items.length);
  }
  const exportedCurrencies = await fetchJson(`${apiRoot}/currencies`, { token: firstKey, cookie: null });
  const exportedRatesFirstPage = await fetchJson(`${apiRoot}/exchange-rates?limit=1`, { token: firstKey, cookie: null });
  const exportedRatesSecondPage = await fetchJson(`${apiRoot}/exchange-rates?limit=1&offset=1`, { token: firstKey, cookie: null });
  const exportedBases = await fetchJson(`${apiRoot}/bases`, { token: firstKey, cookie: null });
  const exportedPrices = await fetchJson(`${apiRoot}/prices?limit=1`, { token: firstKey, cookie: null });
  assert.ok(exportedCurrencies.data.items.some((item) => item.id_1c === matchedCurrency.rows[0].id_1c));
  assert.equal(exportedCurrencies.data.count, exportedCurrencies.data.items.length);
  assert.equal(exportedRatesFirstPage.data.items.length, 1);
  assert.equal(exportedRatesFirstPage.data.has_more, true);
  assert.equal(exportedRatesFirstPage.data.total_count, 2);
  assert.equal(exportedRatesSecondPage.data.items.length, 1);
  assert.notEqual(exportedRatesFirstPage.data.items[0].id_1c, exportedRatesSecondPage.data.items[0].id_1c);
  assert.equal(exportedBases.response.status, 200);
  assert.ok(Array.isArray(exportedBases.data.items));
  assert.equal(exportedBases.data.count, exportedBases.data.items.length);
  assert.ok(exportedBases.data.items.some((item) => item.name === `Local base ${suffix}`));
  assert.equal(exportedPrices.response.status, 200);
  assert.equal(exportedPrices.data.limit, 1);
  assert.ok(Array.isArray(exportedPrices.data.items));
  assert.ok(exportedPrices.data.items.some((item) => item.basis === `Local base ${suffix}`));
  assert.ok(exportedPrices.data.total_count >= 1, "the API reports the fixture price among all existing prices");
  assert.equal(Object.hasOwn(exportedNomenclature.data.items.find((item) => item.id_1c === ids.nomenclature), "is_default"), false);
  const publicOpenApi = await fetchJson("/api/integrations/1c/openapi.json", { cookie: null });
  assert.equal(publicOpenApi.response.status, 200);
  assert.ok(publicOpenApi.data.paths["/warehouses"]);
  assert.ok(publicOpenApi.data.paths["/warehouses/sync"]);
  assert.deepEqual(
    publicOpenApi.data.components.schemas.WarehouseSyncItem.properties.warehouse_type.enum,
    ["supplier_warehouse", "custodian_warehouse", "stationary_warehouse", "mobile_tank"],
  );
  assert.ok(publicOpenApi.data.paths["/contracts/sync"]);
  const contractSyncSchema = publicOpenApi.data.components.schemas.ContractSyncItem;
  assert.deepEqual(contractSyncSchema.required, ["id_1c", "contract_name", "counterparty_type", "counterparty_id_1c"]);
  assert.equal(contractSyncSchema.properties.contract_number.nullable, true);
  assert.equal(contractSyncSchema.properties.contract_date.nullable, true);
  assert.ok(publicOpenApi.data.paths["/currencies/sync"]);
  assert.ok(publicOpenApi.data.paths["/exchange-rates"]);
  assert.ok(publicOpenApi.data.paths["/bases"]);
  assert.ok(publicOpenApi.data.paths["/prices"]);
  assert.ok(publicOpenApi.data.paths["/deals"]);
  assert.ok(publicOpenApi.data.paths["/deals/status"]);
  assert.deepEqual(
    publicOpenApi.data.paths["/deals"].get.parameters.find((parameter) => parameter.name === "operation_key").schema.enum,
    ["opt", "refueling", "lik_refueling", "abroad"],
  );
  assert.equal(
    publicOpenApi.data.paths["/deals/status"].post.requestBody.content["application/json"].schema.$ref,
    "#/components/schemas/DealStatusUpdateRequest",
  );
  assert.deepEqual(
    publicOpenApi.data.components.schemas.DealStatusUpdateRequest.required,
    ["operation_key", "id_web", "status", "version"],
  );
  const dealExportSchema = publicOpenApi.data.components.schemas.DealExportItem;
  assert.ok(dealExportSchema, "GET deal payload is documented in Schemas");
  for (const field of [
    "id_web", "operation_key", "deal_date", "supplier_id_1c", "supplier_contract_id_1c",
    "warehouse_id_1c", "buyer_id_1c", "buyer_contract_id_1c", "nomenclature_id_1c",
    "nomenclature_type_id_1c", "purchase_vat_rate_id_1c", "purchase_currency_id_1c",
    "sale_vat_rate_id_1c", "sale_currency_id_1c", "supplier_basis_id", "buyer_basis_id",
    "purchase_price_without_vat", "sale_price_without_vat", "quantity", "unit_code",
    "document_1c", "deal_url", "version",
  ]) {
    assert.ok(dealExportSchema.properties[field], `DealExportItem documents ${field}`);
  }
  assert.deepEqual(
    publicOpenApi.data.components.schemas.DealStatus.enum,
    ["exported", "posted"],
  );
  assert.deepEqual(
    publicOpenApi.data.components.schemas.DealLifecycleStatus.enum,
    ["ready", "exported", "posted"],
  );
  assert.deepEqual(
    publicOpenApi.data.components.schemas.DealOperationKey.enum,
    ["opt", "refueling", "lik_refueling", "abroad"],
  );
  assert.match(
    publicOpenApi.data.components.schemas.DealStatusUpdateRequest.properties.version.description,
    /409 stale_deal_version/,
  );
  assert.ok(publicOpenApi.data.paths["/deals"].get.responses["200"].content["application/json"].schema);
  assert.ok(publicOpenApi.data.paths["/deals/status"].post.responses["200"].content["application/json"].schema);
  for (const legacyPath of [
    "/deals/opt",
    "/deals/refueling",
    "/deals/lik_refueling",
    "/deals/abroad",
    "/deals/opt/{dealId}/status",
    "/deals/refueling/{dealId}/status",
    "/deals/lik_refueling/{dealId}/status",
    "/deals/abroad/{dealId}/status",
  ]) {
    assert.equal(Object.hasOwn(publicOpenApi.data.paths, legacyPath), false, `${legacyPath} is not advertised`);
  }
  const removedOperationRoute = await fetchJson(`${apiRoot}/deals/opt`, { token: firstKey, cookie: null });
  assert.equal(removedOperationRoute.response.status, 404, "operation-specific GET routes are removed");
  const removedStatusRoute = await fetchJson(`${apiRoot}/deals/opt/${randomUUID()}/status`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { status: "posted", version: 0 },
  });
  assert.equal(removedStatusRoute.response.status, 404, "operation-specific status routes are removed");
  const documentedErrorStatuses = ["400", "401", "404", "405", "413", "500", "503"];
  let methodMismatch;
  for (const [path, operations] of Object.entries(publicOpenApi.data.paths)) {
    for (const supportedMethod of ["get", "post"].filter((method) => operations[method])) {
      assert.ok(operations[supportedMethod].responses["405"], `${supportedMethod.toUpperCase()} ${path} documents 405`);
      for (const status of documentedErrorStatuses) {
        const response = operations[supportedMethod].responses[status];
        if (!response) continue;
        const errorSchema = response.content?.["application/json"]?.schema;
        assert.ok(errorSchema?.required?.includes("description"), `${status} ${supportedMethod.toUpperCase()} ${path} documents description`);
        assert.equal(errorSchema.properties.description.type, "string");
      }
      if (supportedMethod === "post" && path.endsWith("/sync")) {
        const resultSchema = operations[supportedMethod].responses["200"].content["application/json"].schema;
        assert.ok(resultSchema.properties.results.items.required.includes("description"), `${path} results document description`);
      }
      const wrongMethod = supportedMethod === "get" ? "POST" : "GET";
      const mismatch = await fetchJson(`${apiRoot}${path}`, {
        method: wrongMethod,
        cookie: null,
      });
      assert.equal(mismatch.response.status, 405, `${wrongMethod} ${path} is rejected`);
      assert.match(mismatch.response.headers.get("content-type") ?? "", /application\/json/);
      assert.equal(mismatch.data.code, "method_not_allowed");
      assert.ok(mismatch.data.description);
      assert.match(mismatch.response.headers.get("allow") ?? "", new RegExp(`\\b${supportedMethod.toUpperCase()}\\b`));
      if (path === "/counterparties/sync") methodMismatch = mismatch;
    }
  }
  assert.ok(methodMismatch?.requestId, "wrong-method request includes a traceable request ID");
  const unknownEndpoint = await fetchJson(`${apiRoot}/not-a-real-endpoint`, { cookie: null });
  assert.equal(unknownEndpoint.response.status, 404);
  assert.match(unknownEndpoint.response.headers.get("content-type") ?? "", /application\/json/);
  assert.equal(unknownEndpoint.data.code, "endpoint_not_found");
  assert.ok(unknownEndpoint.data.description);
  assert.equal(Object.hasOwn(publicOpenApi.data.components.schemas.NomenclatureSyncItem.properties, "is_default"), false);
  for (const [path, methods] of Object.entries(publicOpenApi.data.paths)) {
    for (const operation of Object.values(methods)) {
      assert.ok(operation.tags?.length, `${path} is assigned to a Swagger category`);
    }
  }
  assert.deepEqual(publicOpenApi.data.components.schemas.Status.enum, ["active", "updated", "deleted"]);
  assert.deepEqual(publicOpenApi.data.components.schemas.CounterpartyType.enum, ["supplier", "customer", "carrier"]);
  assert.deepEqual(publicOpenApi.data.components.schemas.ProductType.enum, ["kerosene", "pvkj", "service"]);
  assert.equal(publicOpenApi.data.components.schemas.CounterpartySyncItem.properties.type.$ref, "#/components/schemas/CounterpartyType");
  assert.equal(publicOpenApi.data.components.schemas.ContractSyncItem.properties.counterparty_type.$ref, "#/components/schemas/CounterpartyType");
  const nomenclatureSyncSchema = publicOpenApi.data.components.schemas.NomenclatureSyncItem;
  assert.deepEqual(nomenclatureSyncSchema.required, ["id_1c", "name"]);
  assert.equal(Object.hasOwn(nomenclatureSyncSchema.properties, "product_type"), false);
  assert.equal(nomenclatureSyncSchema.properties.unit_international_code.nullable, true);
  assert.equal(Object.hasOwn(nomenclatureSyncSchema.properties, "unit_id_1c"), false);
  const swaggerDocs = await fetch(new URL("/api/integrations/1c/docs/", baseUrl));
  assert.equal(swaggerDocs.status, 200);
  assert.match(await swaggerDocs.text(), /swagger-ui/);

  const adminEdit = await fetchJson(`/api/suppliers/${supplier.rows[0].id}`, {
    method: "PATCH",
    body: {
      name: "Ручная корректировка администратора",
      fullName: "Полное название после корректировки",
      inn: "1C-TEST-ADMIN-EDIT",
    },
  });
  assert.equal(adminEdit.response.status, 200, "administrators retain the ability to edit 1C master fields");

  const editorRole = await pool.query(
    `INSERT INTO roles (name, description, permissions, is_default, is_system)
     VALUES ($1, 'Temporary integration-test editor',
       ARRAY['counterparties.edit', 'directories.edit', 'counterparties.create',
             'directories.create', 'counterparties.delete', 'directories.delete',
             'warehouses.view', 'warehouses.create', 'warehouses.edit', 'warehouses.delete',
             'equipment.view', 'equipment.create', 'equipment.edit', 'equipment.delete',
             'refueling.edit', 'refueling.delete'],
       false, false)
     RETURNING id`,
    [`1C editor ${suffix}`],
  );
  testEditorRoleId = editorRole.rows[0].id;
  const editorPassword = `1C-editor-${randomUUID()}`;
  const editorRegistration = await fetchJson("/api/auth/register", {
    method: "POST",
    cookie: null,
    body: {
      email: testEditorEmail,
      password: editorPassword,
      confirmPassword: editorPassword,
      firstName: "1C",
      lastName: "Editor",
    },
  });
  assert.equal(editorRegistration.response.status, 201);
  const editorCookie = editorRegistration.setCookie?.split(";", 1)[0];
  assert.ok(editorCookie, "ordinary editor session cookie is set");
  await pool.query(
    "UPDATE users SET role_id = $1 WHERE email = $2",
    [testEditorRoleId, testEditorEmail],
  );
  const editorProductTypeChange = await fetchJson(`/api/nomenclature/${itemFromDb.rows[0].id}/product-type`, {
    method: "PATCH",
    cookie: editorCookie,
    body: { productType: "service" },
  });
  assert.equal(editorProductTypeChange.response.status, 403, "a non-admin cannot set a linked item's product type");
  const directorRole = await pool.query("SELECT id FROM roles WHERE name = 'Ген.дир' LIMIT 1");
  if (directorRole.rows[0]) {
    await pool.query(
      "UPDATE users SET role_id = $1 WHERE email = $2",
      [directorRole.rows[0].id, testEditorEmail],
    );
    const directorProductTypeChange = await fetchJson(`/api/nomenclature/${itemFromDb.rows[0].id}/product-type`, {
      method: "PATCH",
      cookie: editorCookie,
      body: { productType: "service" },
    });
    assert.equal(directorProductTypeChange.response.status, 403, "the general-director role cannot assign a product type");
    const directorGenericProductTypeChange = await fetchJson(`/api/nomenclature/${itemFromDb.rows[0].id}`, {
      method: "PATCH",
      cookie: editorCookie,
      body: { productType: "service" },
    });
    assert.equal(directorGenericProductTypeChange.response.status, 403, "the general-director role cannot bypass the dedicated admin-only control");
    await pool.query(
      "UPDATE users SET role_id = $1 WHERE email = $2",
      [testEditorRoleId, testEditorEmail],
    );
  }

  await pool.query(
    `INSERT INTO suppliers (id, name, inn, is_active) VALUES
       ($1, $2, $4, true), ($3, $5, $6, true)`,
    [
      manualEntityIds.supplier,
      `Manual supplier A ${suffix}`,
      manualEntityIds.supplierMismatch,
      inns.manualSupplier,
      `Manual supplier mismatch ${suffix}`,
      inns.manualSupplierMismatch,
    ],
  );
  await pool.query(
    "INSERT INTO customers (id, name, inn, module, is_active) VALUES ($1, $2, $3, 'both', true)",
    [manualEntityIds.customer, `Manual customer ${suffix}`, inns.manualCustomer],
  );
  await pool.query(
    "INSERT INTO logistics_carriers (id, name, inn, is_active) VALUES ($1, $2, $3, true)",
    [manualEntityIds.carrier, `Manual carrier ${suffix}`, inns.manualCarrier],
  );

  const adminLinkList = await fetchJson("/api/admin/integrations/1c/counterparty-links");
  assert.equal(adminLinkList.response.status, 200);
  const editorCannotListLinks = await fetchJson("/api/admin/integrations/1c/counterparty-links", { cookie: editorCookie });
  assert.equal(editorCannotListLinks.response.status, 403, "only administrators can manage shared links");
  const editorCannotViewLinkHistory = await fetchJson(
    `/api/admin/integrations/1c/counterparty-links/supplier/${manualEntityIds.supplier}/history`,
    { cookie: editorCookie },
  );
  assert.equal(editorCannotViewLinkHistory.response.status, 403, "only administrators can view manual link history");
  const editorCannotAssignId = await fetchJson(`/api/admin/integrations/1c/counterparty-links/supplier/${manualEntityIds.supplier}`, {
    method: "POST",
    cookie: editorCookie,
    body: { id1c: ids.manualSupplier },
  });
  assert.equal(editorCannotAssignId.response.status, 403, "ordinary editors cannot assign 1C IDs");

  const invalidManualId = await fetchJson(`/api/admin/integrations/1c/counterparty-links/supplier/${manualEntityIds.supplier}`, {
    method: "POST",
    body: { id1c: "not-a-uuid" },
  });
  assert.equal(invalidManualId.response.status, 400, "manual links validate UUID format");
  const firstSupplierLink = await fetchJson(`/api/admin/integrations/1c/counterparty-links/supplier/${manualEntityIds.supplier}`, {
    method: "POST",
    body: { id1c: ids.manualSupplier },
  });
  assert.equal(firstSupplierLink.response.status, 200);
  const supplierLinkHistory = await fetchJson(
    `/api/admin/integrations/1c/counterparty-links/supplier/${manualEntityIds.supplier}/history`,
  );
  assert.equal(supplierLinkHistory.response.status, 200);
  assert.equal(supplierLinkHistory.data.history.length, 1);
  assert.equal(supplierLinkHistory.data.history[0].oldData.id_1c, null);
  assert.equal(supplierLinkHistory.data.history[0].newData.id_1c, ids.manualSupplier);
  assert.ok(supplierLinkHistory.data.history[0].adminName, "history includes the administrator name");
  const secondSupplierLink = await fetchJson(`/api/admin/integrations/1c/counterparty-links/supplier/${manualEntityIds.supplierMismatch}`, {
    method: "POST",
    body: { id1c: ids.manualSupplier },
  });
  assert.equal(secondSupplierLink.response.status, 409, "a different INN cannot be added to a shared link");
  const secondSupplier = await pool.query("SELECT id_1c, integration_mapping_id FROM suppliers WHERE id = $1", [manualEntityIds.supplierMismatch]);
  assert.equal(secondSupplier.rows[0].id_1c, null);
  assert.equal(secondSupplier.rows[0].integration_mapping_id, null);

  await pool.query(
    "UPDATE suppliers SET inn = $1 WHERE id = $2",
    [inns.manualSupplier, manualEntityIds.supplierMismatch],
  );
  const joinedSupplierLink = await fetchJson(`/api/admin/integrations/1c/counterparty-links/supplier/${manualEntityIds.supplierMismatch}`, {
    method: "POST",
    body: { id1c: ids.manualSupplier },
  });
  assert.equal(joinedSupplierLink.response.status, 200);
  assert.equal(joinedSupplierLink.data.group, true, "assigning an occupied ID groups compatible supplier cards");
  const visibleGroup = await fetchJson("/api/admin/integrations/1c/counterparty-links");
  const adminManagedSupplierGroup = visibleGroup.data.groups.find((group) => group.id1c === ids.manualSupplier && group.type === "supplier");
  assert.equal(adminManagedSupplierGroup.members.length, 2, "the admin UI endpoint exposes all shared group members");
  assert.equal(adminManagedSupplierGroup.candidates.some((candidate) => candidate.id === manualEntityIds.supplierMismatch), false);

  const changedGroupId = await fetchJson(`/api/admin/integrations/1c/counterparty-links/supplier/${adminManagedSupplierGroup.mappingId}`, {
    method: "PUT",
    body: { id1c: ids.manualSupplierGroupId },
  });
  assert.equal(changedGroupId.response.status, 200);
  const groupAfterIdChange = await pool.query(
    "SELECT id, id_1c, integration_mapping_id FROM suppliers WHERE integration_mapping_id = $1 ORDER BY id",
    [adminManagedSupplierGroup.mappingId],
  );
  assert.equal(groupAfterIdChange.rows.length, 2);
  assert.equal(groupAfterIdChange.rows.filter((row) => row.id_1c === ids.manualSupplierGroupId).length, 1);
  assert.ok(groupAfterIdChange.rows.every((row) => row.integration_mapping_id === adminManagedSupplierGroup.mappingId));
  const sharedSupplierHistory = await fetchJson(
    `/api/admin/integrations/1c/counterparty-links/supplier/${manualEntityIds.supplierMismatch}/history`,
  );
  const groupIdChange = sharedSupplierHistory.data.history.find(
    (entry) => entry.oldData.integration_mapping_id && entry.newData.integration_mapping_id,
  );
  assert.equal(groupIdChange.oldData.id_1c, ids.manualSupplier, "shared history keeps the previous group ID");
  assert.equal(groupIdChange.newData.id_1c, ids.manualSupplierGroupId, "shared history shows the new group ID");

  const primaryBeforeRemoval = groupAfterIdChange.rows.find((row) => row.id_1c === ids.manualSupplierGroupId);
  const removePrimary = await fetchJson(`/api/admin/integrations/1c/counterparty-links/supplier/${adminManagedSupplierGroup.mappingId}/members`, {
    method: "POST",
    body: { action: "remove", entityId: primaryBeforeRemoval.id },
  });
  assert.equal(removePrimary.response.status, 200);
  const remainingSupplier = await pool.query(
    "SELECT id, id_1c, integration_mapping_id FROM suppliers WHERE id = $1",
    [groupAfterIdChange.rows.find((row) => row.id !== primaryBeforeRemoval.id).id],
  );
  assert.equal(remainingSupplier.rows[0].id_1c, ids.manualSupplierGroupId, "a one-member group converts to a direct ID");
  assert.equal(remainingSupplier.rows[0].integration_mapping_id, null);

  const customerLink = await fetchJson(`/api/admin/integrations/1c/counterparty-links/customer/${manualEntityIds.customer}`, {
    method: "POST",
    body: { id1c: ids.manualCustomerAssignedId },
  });
  assert.equal(customerLink.response.status, 200);
  const clearCustomerLink = await fetchJson(`/api/admin/integrations/1c/counterparty-links/customer/${manualEntityIds.customer}`, {
    method: "POST",
    body: { id1c: null },
  });
  assert.equal(clearCustomerLink.response.status, 200, "an administrator can clear a direct link");
  const customerLinkHistory = await fetchJson(
    `/api/admin/integrations/1c/counterparty-links/customer/${manualEntityIds.customer}/history`,
  );
  assert.ok(customerLinkHistory.data.history.some(
    (entry) => entry.oldData.id_1c === ids.manualCustomerAssignedId && entry.newData.id_1c === null,
  ), "customer history shows a removed link");
  const unlinkedCustomer = await pool.query("SELECT id_1c FROM customers WHERE id = $1", [manualEntityIds.customer]);
  assert.equal(unlinkedCustomer.rows[0].id_1c, null);

  const carrierLink = await fetchJson(`/api/admin/integrations/1c/counterparty-links/carrier/${manualEntityIds.carrier}`, {
    method: "POST",
    body: { id1c: ids.manualCarrierAssignedId },
  });
  assert.equal(carrierLink.response.status, 200);
  const carrierRebind = await fetchJson(`/api/admin/integrations/1c/counterparty-links/carrier/${manualEntityIds.carrier}`, {
    method: "POST",
    body: { id1c: ids.manualCarrierReassignedId },
  });
  assert.equal(carrierRebind.response.status, 200, "an administrator can rebind a carrier to another free ID");
  const carrierLinkHistory = await fetchJson(
    `/api/admin/integrations/1c/counterparty-links/carrier/${manualEntityIds.carrier}/history`,
  );
  assert.ok(carrierLinkHistory.data.history.some(
    (entry) => entry.oldData.id_1c === ids.manualCarrierAssignedId &&
      entry.newData.id_1c === ids.manualCarrierReassignedId,
  ), "carrier history shows the old and new links");
  const carrierStoredId = await pool.query("SELECT id_1c FROM logistics_carriers WHERE id = $1", [manualEntityIds.carrier]);
  assert.equal(carrierStoredId.rows[0].id_1c, ids.manualCarrierReassignedId);
  const manualLinkAudit = await pool.query(
    "SELECT count(*)::int AS count FROM integration_change_logs WHERE entity_id = ANY($1::uuid[]) AND operation = 'admin_link'",
    [[manualEntityIds.supplier, manualEntityIds.supplierMismatch, manualEntityIds.customer, manualEntityIds.carrier]],
  );
  assert.ok(manualLinkAudit.rows[0].count >= 8, "manual link changes and group membership updates are audited");

  await pool.query(
    `INSERT INTO integration_change_logs
       (request_id, entity_type, entity_id, id_1c, operation, outcome, old_data, new_data, created_at)
     SELECT gen_random_uuid(), 'supplier', $1, $2, 'admin_link', 'updated',
            '{"id_1c":null,"integration_mapping_id":null}'::jsonb,
            '{"id_1c":"history-page-test","integration_mapping_id":null}'::jsonb,
            now() + n * interval '1 millisecond'
     FROM generate_series(1, 105) AS n`,
    [manualEntityIds.supplier, ids.manualSupplier],
  );
  const historyTotalInDb = await pool.query(
    `SELECT count(*)::int AS total
     FROM integration_change_logs
     WHERE integration = '1c' AND entity_type = 'supplier' AND entity_id = $1 AND operation = 'admin_link'`,
    [manualEntityIds.supplier],
  );
  const historyFirstPage = await fetchJson(
    `/api/admin/integrations/1c/counterparty-links/supplier/${manualEntityIds.supplier}/history?limit=100&offset=0`,
  );
  assert.equal(historyFirstPage.response.status, 200);
  assert.equal(historyFirstPage.data.history.length, 100);
  assert.equal(historyFirstPage.data.total, historyTotalInDb.rows[0].total);
  assert.equal(historyFirstPage.data.hasMore, true);
  const historySecondPage = await fetchJson(
    `/api/admin/integrations/1c/counterparty-links/supplier/${manualEntityIds.supplier}/history?limit=100&offset=100`,
  );
  assert.equal(historySecondPage.response.status, 200);
  assert.equal(historySecondPage.data.total, historyTotalInDb.rows[0].total);
  assert.equal(historySecondPage.data.hasMore, false);
  const historyPageIds = [
    ...historyFirstPage.data.history.map((entry) => entry.id),
    ...historySecondPage.data.history.map((entry) => entry.id),
  ];
  assert.equal(historyPageIds.length, historyTotalInDb.rows[0].total);
  assert.equal(new Set(historyPageIds).size, historyPageIds.length, "history pages have no repeated entries");
  const invalidHistoryPage = await fetchJson(
    `/api/admin/integrations/1c/counterparty-links/supplier/${manualEntityIds.supplier}/history?limit=101`,
  );
  assert.equal(invalidHistoryPage.response.status, 400, "history page size cannot exceed 100");

  const linkedContractId = contractFromDb.rows[0].id;
  const linkedNomenclatureId = itemFromDb.rows[0].id;
  const linkedCurrencyId = matchedCurrency.rows[0].id;
  const linkedRateId = matchedRate.rows[0].id;
  const linkedUnitId = (await pool.query("SELECT id FROM units_of_measure WHERE id_1c = $1::uuid", [ids.unit])).rows[0].id;
  const linkedTypeId = (await pool.query("SELECT id FROM nomenclature_types WHERE id_1c = $1::uuid", [ids.nomenclatureType])).rows[0].id;
  const linkedWarehouseId = supplierWarehouseRow.rows[0].id;
  const linkedEquipmentId = mobileTankEquipmentRow.rows[0].id;
  for (const [path, body] of [
    [`/api/warehouses/${linkedWarehouseId}`, { name: "Изменённое название склада 1С" }],
    [`/api/warehouses/${linkedWarehouseId}`, { warehouseType: "stationary_warehouse" }],
    [`/api/warehouses/${linkedWarehouseId}`, { responsiblePersonName: "Изменённое ФИО" }],
  ]) {
    const forbiddenEdit = await fetchJson(path, { method: "PATCH", cookie: editorCookie, body });
    assert.equal(forbiddenEdit.response.status, 403, "ordinary users cannot change 1C-managed warehouse fields");
  }
  const forbiddenWarehouseDelete = await fetchJson(`/api/warehouses/${linkedWarehouseId}`, {
    method: "DELETE",
    cookie: editorCookie,
  });
  assert.equal(forbiddenWarehouseDelete.response.status, 403, "ordinary users cannot delete a warehouse synchronized with 1C");
  const localWarehouseFieldEdit = await fetchJson(`/api/warehouses/${linkedWarehouseId}`, {
    method: "PATCH",
    cookie: editorCookie,
    body: { storageCost: "12.500000" },
  });
  assert.equal(localWarehouseFieldEdit.response.status, 200, "ordinary users can still edit local warehouse settings");
  const forbiddenEquipmentEdit = await fetchJson(`/api/warehouses-equipment/${linkedEquipmentId}`, {
    method: "PATCH",
    cookie: editorCookie,
    body: { name: "Изменённое название СЗ 1С" },
  });
  assert.equal(forbiddenEquipmentEdit.response.status, 403);
  const forbiddenEquipmentDelete = await fetchJson(`/api/warehouses-equipment/${linkedEquipmentId}`, {
    method: "DELETE",
    cookie: editorCookie,
  });
  assert.equal(forbiddenEquipmentDelete.response.status, 403);
  const forbiddenManualWarehouseId = await fetchJson("/api/warehouses", {
    method: "POST",
    cookie: editorCookie,
    body: { name: `Forbidden warehouse ${suffix}`, id1c: randomUUID() },
  });
  assert.equal(forbiddenManualWarehouseId.response.status, 403, "only administrators can manually bind warehouse IDs");
  const forbiddenManualEquipmentId = await fetchJson("/api/warehouses-equipment", {
    method: "POST",
    cookie: editorCookie,
    body: { name: `Forbidden equipment ${suffix}`, id1c: randomUUID() },
  });
  assert.equal(forbiddenManualEquipmentId.response.status, 403, "only administrators can manually bind refueling-equipment IDs");

  const manualWarehouseResponse = await fetchJson("/api/warehouses", {
    method: "POST",
    body: { name: `Manual linked warehouse ${suffix}`, warehouseType: "stationary_warehouse" },
  });
  assert.equal(manualWarehouseResponse.response.status, 201);
  const manualWarehouseBind = await fetchJson(`/api/warehouses/${manualWarehouseResponse.data.id}`, {
    method: "PATCH",
    body: { id1c: ids.manualWarehouse },
  });
  assert.equal(manualWarehouseBind.response.status, 200, "administrators can link an existing warehouse manually");
  const manualEquipmentResponse = await fetchJson("/api/warehouses-equipment", {
    method: "POST",
    body: { name: `Manual linked equipment ${suffix}` },
  });
  assert.equal(manualEquipmentResponse.response.status, 201);
  const manualEquipmentBind = await fetchJson(`/api/warehouses-equipment/${manualEquipmentResponse.data.id}`, {
    method: "PATCH",
    body: { id1c: ids.manualEquipment },
  });
  assert.equal(manualEquipmentBind.response.status, 200, "administrators can link existing refueling equipment manually");

  for (const [path, body] of [
    [`/api/contracts/${linkedContractId}`, { contractName: "Не менять договор 1С" }],
    [`/api/nomenclature/${linkedNomenclatureId}`, { name: "Не менять номенклатуру 1С" }],
    [`/api/nomenclature-types/${linkedTypeId}`, { name: "Не менять вид 1С" }],
    [`/api/units-of-measure/${linkedUnitId}`, { shortName: "Не менять единицу 1С" }],
  ]) {
    const forbiddenEdit = await fetchJson(path, { method: "PATCH", cookie: editorCookie, body });
    assert.equal(forbiddenEdit.response.status, 403, `ordinary users cannot edit linked record ${path}`);
    const forbiddenDelete = await fetchJson(path, { method: "DELETE", cookie: editorCookie });
    assert.equal(forbiddenDelete.response.status, 403, `ordinary users cannot delete linked record ${path}`);
  }
  const manualContract = await fetchJson("/api/contracts", {
    method: "POST",
    cookie: editorCookie,
    body: {
      contractName: `Manual ${suffix}`,
      contractNumber: `M-${suffix}`,
      contractDate: "2026-11-05",
      supplierId: supplier.rows[0].id,
    },
  });
  assert.equal(manualContract.response.status, 201, "ordinary users can create an unlinked contract");
  editorContractId = manualContract.data.id;
  const manualContractWithoutDetails = await fetchJson("/api/contracts", {
    method: "POST",
    cookie: editorCookie,
    body: {
      contractName: `Manual without details ${suffix}`,
      supplierId: supplier.rows[0].id,
    },
  });
  assert.equal(manualContractWithoutDetails.response.status, 400, "manual contract creation still requires a number and date");
  const manualContractClearedNumber = await fetchJson(`/api/contracts/${editorContractId}`, {
    method: "PATCH",
    cookie: editorCookie,
    body: { contractNumber: null },
  });
  assert.equal(manualContractClearedNumber.response.status, 400, "manual contract edits cannot clear a required number");
  const manualContractClearedDate = await fetchJson(`/api/contracts/${editorContractId}`, {
    method: "PATCH",
    cookie: editorCookie,
    body: { contractDate: null },
  });
  assert.equal(manualContractClearedDate.response.status, 400, "manual contract edits cannot clear a required date");
  const editorAppendix = await fetchJson("/api/contracts", {
    method: "POST",
    cookie: editorCookie,
    body: {
      contractName: `Editor appendix ${suffix}`,
      contractNumber: `EA-${suffix}`,
      contractDate: "2026-11-05",
      supplierId: supplier.rows[0].id,
      parentContractId: linkedContractId,
    },
  });
  assert.equal(editorAppendix.response.status, 201, "a user with directory-create access can append to a synced contract");
  editorAppendixId = editorAppendix.data.id;
  assert.equal(editorAppendix.data.id1c, null, "the application appendix remains a local record");
  assert.equal(editorAppendix.data.parent1cId, ids.contract, "the appendix retains its 1C parent contract ID");
  const unparentAppendix = await fetchJson(`/api/contracts/${editorAppendixId}`, {
    method: "PATCH",
    cookie: editorCookie,
    body: { parentContractId: null },
  });
  assert.equal(unparentAppendix.response.status, 400, "an application cannot be detached from its main contract");
  const exportedAppendix = await fetchJson(`${apiRoot}/contracts`, { token: firstKey, cookie: null });
  const exportedLocalAppendix = exportedAppendix.data.items.find((item) => item.contract_number === `EA-${suffix}`);
  assert.equal(exportedLocalAppendix?.id_1c, null);
  assert.equal(exportedLocalAppendix?.parent_contract_id_1c, ids.contract, "1C can resolve the main contract ID from a local appendix");
  const updateManualContract = await fetchJson(`/api/contracts/${editorContractId}`, {
    method: "PATCH",
    cookie: editorCookie,
    body: { contractName: `Manual updated ${suffix}` },
  });
  assert.equal(updateManualContract.response.status, 200, "ordinary users can update an unlinked contract");
  const deleteManualContract = await fetchJson(`/api/contracts/${editorContractId}`, { method: "DELETE", cookie: editorCookie });
  assert.equal(deleteManualContract.response.status, 200, "ordinary users can delete an unlinked contract");
  const spoofedCatalogId = await fetchJson("/api/nomenclature", {
    method: "POST",
    cookie: editorCookie,
    body: { id1c: randomUUID(), productType: "kerosene", name: "Spoofed", unitId: linkedUnitId },
  });
  assert.equal(spoofedCatalogId.response.status, 400, "1C identifiers can only be assigned by the integration API");
  const editNomenclatureDefault = await fetchJson(`/api/nomenclature/${linkedNomenclatureId}`, {
    method: "PATCH",
    cookie: editorCookie,
    body: { isDefault: false },
  });
  assert.equal(editNomenclatureDefault.response.status, 200, "ordinary users can change the local default flag on linked nomenclature");
  const setNomenclatureDefault = await fetchJson(`/api/nomenclature/${linkedNomenclatureId}`, {
    method: "PATCH",
    cookie: editorCookie,
    body: { isDefault: true },
  });
  assert.equal(setNomenclatureDefault.response.status, 200, "ordinary users can set a linked nomenclature item as default");
  const editCurrencySymbol = await fetchJson(`/api/currencies/${linkedCurrencyId}`, {
    method: "PATCH",
    cookie: editorCookie,
    body: { symbol: "¤¤¤" },
  });
  assert.equal(editCurrencySymbol.response.status, 200, "ordinary users can edit the local symbol of a linked currency");
  const editCurrencyName = await fetchJson(`/api/currencies/${linkedCurrencyId}`, {
    method: "PATCH",
    cookie: editorCookie,
    body: { name: "Нельзя менять название 1С" },
  });
  assert.equal(editCurrencyName.response.status, 403, "ordinary users cannot edit 1C-owned currency fields");
  const editLinkedRate = await fetchJson(`/api/exchange-rates/${linkedRateId}`, {
    method: "PATCH",
    cookie: editorCookie,
    body: { rate: 999 },
  });
  assert.equal(editLinkedRate.response.status, 403, "ordinary users cannot edit a linked exchange rate");
  const createCurrencyAsEditor = await fetchJson("/api/currencies", {
    method: "POST",
    cookie: editorCookie,
    body: { code: `W${suffix}`, name: "Недоступная валюта" },
  });
  assert.equal(createCurrencyAsEditor.response.status, 403, "ordinary users cannot create currencies while 1C is connected");
  const deleteCurrencyAsEditor = await fetchJson(`/api/currencies/${linkedCurrencyId}`, {
    method: "DELETE",
    cookie: editorCookie,
  });
  assert.equal(deleteCurrencyAsEditor.response.status, 403, "ordinary users cannot delete currencies while 1C is connected");
  const createRateAsEditor = await fetchJson("/api/exchange-rates", {
    method: "POST",
    cookie: editorCookie,
    body: {
      currency: currencyCodes.existing,
      targetCurrency: currencyCodes.target,
      currencyId: matchedCurrency.rows[0].id,
      targetCurrencyId: localCurrencyIds.get(currencyCodes.target),
      rate: 1,
      rateDate: "2026-11-07",
    },
  });
  assert.equal(createRateAsEditor.response.status, 403, "ordinary users cannot create rates while 1C is connected");
  const deleteRateAsEditor = await fetchJson(`/api/exchange-rates/${linkedRateId}`, {
    method: "DELETE",
    cookie: editorCookie,
  });
  assert.equal(deleteRateAsEditor.response.status, 403, "ordinary users cannot delete rates while 1C is connected");
  const editOperationalField = await fetchJson(`/api/suppliers/${supplier.rows[0].id}`, {
    method: "PATCH",
    cookie: editorCookie,
    body: { description: "Поле приложения доступно обычному пользователю" },
  });
  assert.equal(editOperationalField.response.status, 200);
  const editMasterField = await fetchJson(`/api/suppliers/${supplier.rows[0].id}`, {
    method: "PATCH",
    cookie: editorCookie,
    body: { name: "Обычный пользователь не может менять название" },
  });
  assert.equal(editMasterField.response.status, 409);
  const createAsEditor = await fetchJson("/api/suppliers", {
    method: "POST",
    cookie: editorCookie,
    body: { name: "Обычный пользователь не может создать запись" },
  });
  assert.equal(createAsEditor.response.status, 403);
  const deleteAsEditor = await fetchJson(`/api/suppliers/${supplier.rows[0].id}`, {
    method: "DELETE",
    cookie: editorCookie,
  });
  assert.equal(deleteAsEditor.response.status, 403);
  const reviewAsEditor = await fetchJson(`/api/admin/integrations/1c/entities/supplier/${supplier.rows[0].id}/review`, {
    method: "POST",
    cookie: editorCookie,
    body: { action: "approve" },
  });
  assert.equal(reviewAsEditor.response.status, 403, "only administrators may review 1C records");

  const approveOne = await fetchJson("/api/admin/integrations/1c/changes/review-bulk", {
    method: "POST",
    body: { ids: [pendingImportedItems.find((item) => item.entityType === "supplier").id], action: "approve" },
  });
  assert.equal(approveOne.response.status, 200);
  assert.equal(approveOne.data.reviewed, 1);
  const supplierAfterReview = await pool.query("SELECT integration_pending_review FROM suppliers WHERE id = $1", [supplier.rows[0].id]);
  assert.equal(supplierAfterReview.rows[0].integration_pending_review, false);

  const rejectCustomerInline = await fetchJson(`/api/admin/integrations/1c/entities/customer/${customer.rows[0].id}/review`, {
    method: "POST",
    body: { action: "reject" },
  });
  assert.equal(rejectCustomerInline.response.status, 200);
  const customerAfterReview = await pool.query("SELECT integration_pending_review, deleted_at FROM customers WHERE id = $1", [customer.rows[0].id]);
  assert.equal(customerAfterReview.rows[0].integration_pending_review, false);
  assert.ok(customerAfterReview.rows[0].deleted_at, "inline rejection softly deletes the new entity");

  const newCurrencyRow = await pool.query("SELECT id FROM currencies WHERE id_1c = $1::uuid", [ids.currencyNew]);
  const rejectCurrency = await fetchJson(`/api/admin/integrations/1c/entities/currencies/${newCurrencyRow.rows[0].id}/review`, {
    method: "POST",
    body: { action: "reject" },
  });
  assert.equal(rejectCurrency.response.status, 200, "the generic review endpoint handles currency entries");
  const rejectedCurrencyRow = await pool.query("SELECT deleted_at, is_active FROM currencies WHERE id = $1", [newCurrencyRow.rows[0].id]);
  assert.ok(rejectedCurrencyRow.rows[0].deleted_at, "rejecting a new currency softly deletes it");
  assert.equal(rejectedCurrencyRow.rows[0].is_active, false);

  const pendingBeforeApproveAll = await fetchJson("/api/admin/integrations/1c/status");
  const approveFiltered = await fetchJson("/api/admin/integrations/1c/changes/review-bulk", {
    method: "POST",
    body: { all: true, excludeIds: [], search: `carrier ${ids.carrier}`, action: "approve" },
  });
  assert.equal(approveFiltered.response.status, 200);
  assert.equal(approveFiltered.data.reviewed, 1, "filtered select-all only reviews matching pending records");
  const pendingAfterFilteredReview = await fetchJson("/api/admin/integrations/1c/status");
  assert.equal(pendingAfterFilteredReview.data.pendingReviewCount, pendingBeforeApproveAll.data.pendingReviewCount - 1);
  const approveAllRemaining = await fetchJson("/api/admin/integrations/1c/changes/review-bulk", {
    method: "POST",
    body: { all: true, excludeIds: [], action: "approve" },
  });
  assert.equal(approveAllRemaining.response.status, 200);
  assert.equal(approveAllRemaining.data.reviewed, pendingAfterFilteredReview.data.pendingReviewCount, "unfiltered select-all acts on all remaining pending entity types");
  const pendingAfterReview = await fetchJson("/api/admin/integrations/1c/status");
  assert.equal(pendingAfterReview.data.pendingReviewCount, 0);

  const update = await fetchJson(`${apiRoot}/counterparties/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      type: "supplier",
      id_1c: ids.supplier,
      inn: inns.supplier,
      name: "1С: обновлённый поставщик",
      full_name: "Обновлённое полное название поставщика",
      status: "active",
    }] },
  });
  assert.equal(update.data.results[0].outcome, "updated");
  const updatedSupplier = await pool.query("SELECT name, full_name FROM suppliers WHERE id_1c = $1", [ids.supplier]);
  assert.equal(updatedSupplier.rows[0].name, "1С: обновлённый поставщик");
  assert.equal(updatedSupplier.rows[0].full_name, "Обновлённое полное название поставщика");

  const deletion = await fetchJson(`${apiRoot}/counterparties/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      type: "customer",
      id_1c: ids.customer,
      name: "1С: новый покупатель",
      status: "deletion_marked",
    }] },
  });
  assert.equal(deletion.data.results[0].outcome, "deleted");
  const deletedCustomer = await pool.query("SELECT deleted_at FROM customers WHERE id_1c = $1", [ids.customer]);
  assert.ok(deletedCustomer.rows[0].deleted_at, "1C deletion is represented as a soft delete");

  const restore = await fetchJson(`${apiRoot}/counterparties/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      type: "customer",
      id_1c: ids.customer,
      name: "1С: восстановленный покупатель",
      status: "active",
    }] },
  });
  assert.equal(restore.data.results[0].outcome, "updated");
  const restoredCustomer = await pool.query("SELECT deleted_at FROM customers WHERE id_1c = $1", [ids.customer]);
  assert.equal(restoredCustomer.rows[0].deleted_at, null);

  await pool.query(
    `INSERT INTO suppliers (name, inn)
     VALUES ('1C test duplicate A', $1), ('1C test duplicate B', $1)`,
    [inns.ambiguous],
  );
  ambiguousSupplierCandidateIds = (await pool.query(
    "SELECT id FROM suppliers WHERE inn = $1 ORDER BY name",
    [inns.ambiguous],
  )).rows.map((row) => row.id);
  const ambiguousSupplierPrice = await pool.query(
    `INSERT INTO prices
       (product_type, counterparty_type, basis, date_from, date_to, counterparty_id,
        counterparty_role, price_values, volume, currency, basis_id, price_unit, volume_unit)
     VALUES ('kerosene', 'wholesale', $1, '2026-11-01', '2026-12-31', $2,
        'supplier', ARRAY['96000']::text[], 10, $3, $4, 'tonne', 'tonne') RETURNING id`,
    [`Ambiguous supplier base ${suffix}`, ambiguousSupplierCandidateIds[1], currencyCodes.existing, localBaseId],
  );
  ambiguousSupplierPriceId = ambiguousSupplierPrice.rows[0].id;
  await pool.query(
    `INSERT INTO customers (name, inn, module)
     VALUES ('1C test customer duplicate A', $1, 'both'), ('1C test customer duplicate B', $1, 'both')`,
    [inns.ambiguousCustomer],
  );
  ambiguousCustomerCandidateIds = (await pool.query(
    "SELECT id FROM customers WHERE inn = $1 ORDER BY name",
    [inns.ambiguousCustomer],
  )).rows.map((row) => row.id);
  await pool.query(
    `INSERT INTO logistics_carriers (name, inn)
     VALUES ('1C test carrier duplicate A', $1), ('1C test carrier duplicate B', $1)`,
    [inns.ambiguousCarrier],
  );
  ambiguousCarrierCandidateIds = (await pool.query(
    "SELECT id FROM logistics_carriers WHERE inn = $1 ORDER BY name",
    [inns.ambiguousCarrier],
  )).rows.map((row) => row.id);
  const ambiguousSupplierContract = await pool.query(
    `INSERT INTO counterparty_contracts (contract_name, contract_number, contract_date, supplier_id)
     VALUES ($1, $2, '2026-11-10', $3) RETURNING id`,
    [`Ambiguous link contract ${suffix}`, `AL-${suffix}`, ambiguousSupplierCandidateIds[1]],
  );
  ambiguousSupplierContractId = ambiguousSupplierContract.rows[0].id;

  const conflict = await fetchJson(`${apiRoot}/counterparties/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [
      { type: "supplier", id_1c: ids.ambiguous, inn: inns.ambiguous, name: "Неоднозначный поставщик", status: "active" },
      { type: "customer", id_1c: ids.ambiguous, inn: inns.ambiguousCustomer, name: "Неоднозначный покупатель", status: "active" },
      { type: "carrier", id_1c: ids.ambiguous, inn: inns.ambiguousCarrier, name: "Неоднозначный перевозчик", status: "active" },
    ] },
  });
  assert.deepEqual(conflict.data.counts, { conflict: 3 });
  assert.ok(conflict.data.results.every((result) => result.code === "ambiguous_inn"));
  assert.ok(conflict.data.results.every((result) => result.description === "По ИНН найдено несколько записей. Сопоставьте запись вручную в приложении."));

  const conflictList = await fetchJson("/api/admin/integrations/1c/conflicts");
  assert.equal(conflictList.response.status, 200);
  assert.equal(conflictList.data.conflicts.length, 3);
  const supplierConflict = conflictList.data.conflicts.find((row) => row.entityType === "supplier");
  const customerConflict = conflictList.data.conflicts.find((row) => row.entityType === "customer");
  const carrierConflict = conflictList.data.conflicts.find((row) => row.entityType === "carrier");
  assert.deepEqual(new Set(supplierConflict.candidates.map((row) => row.id)), new Set(ambiguousSupplierCandidateIds));
  assert.deepEqual(new Set(customerConflict.candidates.map((row) => row.id)), new Set(ambiguousCustomerCandidateIds));
  assert.deepEqual(new Set(carrierConflict.candidates.map((row) => row.id)), new Set(ambiguousCarrierCandidateIds));
  assert.equal(
    supplierConflict.candidates.some((row) => customerConflict.candidates.some((candidate) => candidate.id === row.id)),
    false,
    "conflict candidates are scoped to their own directory",
  );

  const unauthorizedConflictList = await fetchJson("/api/admin/integrations/1c/conflicts", { cookie: null });
  assert.equal(unauthorizedConflictList.response.status, 401);
  const wrongTypeCandidate = await fetchJson(
    `/api/admin/integrations/1c/conflicts/supplier/${ids.ambiguous}/link`,
    { method: "POST", body: { entityId: ambiguousCustomerCandidateIds[0] } },
  );
  assert.equal(wrongTypeCandidate.response.status, 409);
  assert.equal(wrongTypeCandidate.data.code, "candidate_not_available");

  const invalidSingleItemGroup = await fetchJson(
    `/api/admin/integrations/1c/conflicts/supplier/${ids.ambiguous}/link`,
    { method: "POST", body: { entityIds: [ambiguousSupplierCandidateIds[0]] } },
  );
  assert.equal(invalidSingleItemGroup.response.status, 400, "multi-link requires at least two different records");
  const duplicateGroupMembers = await fetchJson(
    `/api/admin/integrations/1c/conflicts/supplier/${ids.ambiguous}/link`,
    { method: "POST", body: { entityIds: [ambiguousSupplierCandidateIds[0], ambiguousSupplierCandidateIds[0]] } },
  );
  assert.equal(duplicateGroupMembers.response.status, 400, "multi-link rejects repeated record IDs");
  const mismatchedGroupMember = await fetchJson(
    `/api/admin/integrations/1c/conflicts/supplier/${ids.ambiguous}/link`,
    { method: "POST", body: { entityIds: [ambiguousSupplierCandidateIds[0], ambiguousCustomerCandidateIds[0]] } },
  );
  assert.equal(mismatchedGroupMember.response.status, 409, "multi-link rejects records from another directory");
  assert.equal(mismatchedGroupMember.data.code, "candidate_not_available");

  const unselectedSupplierResult = await pool.query(
    "INSERT INTO suppliers (name, inn) VALUES ($1, $2) RETURNING id",
    [`Unselected supplier ${suffix}`, inns.ambiguous],
  );
  const unselectedSupplierId = unselectedSupplierResult.rows[0].id;

  const linkTargets = [
    ["supplier", { entityIds: ambiguousSupplierCandidateIds }],
    ["customer", { entityIds: ambiguousCustomerCandidateIds }],
    ["carrier", { entityId: ambiguousCarrierCandidateIds[1] }],
  ];
  for (const [type, body] of linkTargets) {
    const linked = await fetchJson(
      `/api/admin/integrations/1c/conflicts/${type}/${ids.ambiguous}/link`,
      { method: "POST", body },
    );
    assert.equal(linked.response.status, 200, JSON.stringify(linked.data));
    assert.equal(linked.data.entity_ids.length, body.entityIds?.length ?? 1);
  }

  const [linkedSupplier, linkedCustomer, linkedCarrier, preservedContract, preservedPrice, remainingConflicts] = await Promise.all([
    pool.query("SELECT id, name, id_1c, integration_mapping_id FROM suppliers WHERE inn = $1 ORDER BY name", [inns.ambiguous]),
    pool.query("SELECT id, id_1c, integration_mapping_id FROM customers WHERE inn = $1 ORDER BY name", [inns.ambiguousCustomer]),
    pool.query("SELECT id, id_1c, integration_mapping_id FROM logistics_carriers WHERE inn = $1 ORDER BY name", [inns.ambiguousCarrier]),
    pool.query("SELECT supplier_id FROM counterparty_contracts WHERE id = $1", [ambiguousSupplierContractId]),
    pool.query("SELECT counterparty_id FROM prices WHERE id = $1", [ambiguousSupplierPriceId]),
    fetchJson("/api/admin/integrations/1c/conflicts"),
  ]);
  assert.equal(linkedSupplier.rows.length, 3, "neither supplier duplicate or unselected record was deleted");
  assert.equal(linkedCustomer.rows.length, 2, "neither customer duplicate was deleted");
  assert.equal(linkedCarrier.rows.length, 2, "neither carrier duplicate was deleted");
  const supplierGroup = linkedSupplier.rows.filter((row) => ambiguousSupplierCandidateIds.includes(row.id));
  const customerGroup = linkedCustomer.rows;
  assert.ok(supplierGroup.every((row) => row.integration_mapping_id), "each selected supplier shares the central mapping");
  assert.equal(new Set(supplierGroup.map((row) => row.integration_mapping_id)).size, 1, "selected suppliers point to one shared mapping");
  assert.equal(supplierGroup.filter((row) => row.id_1c === ids.ambiguous).length, 1, "the legacy unique Id_1c remains on one primary supplier only");
  assert.ok(customerGroup.every((row) => row.integration_mapping_id), "each selected customer shares the central mapping");
  assert.equal(new Set(customerGroup.map((row) => row.integration_mapping_id)).size, 1, "selected customers point to one shared mapping");
  assert.equal(customerGroup.filter((row) => row.id_1c === ids.ambiguous).length, 1, "the legacy unique Id_1c remains on one primary customer only");
  assert.equal(linkedCarrier.rows.find((row) => row.id === ambiguousCarrierCandidateIds[1]).id_1c, ids.ambiguous);
  const unselectedSupplier = linkedSupplier.rows.find((row) => row.id === unselectedSupplierId);
  assert.equal(unselectedSupplier.integration_mapping_id, null, "records not explicitly selected remain unlinked");
  assert.equal(unselectedSupplier.name, `Unselected supplier ${suffix}`, "incoming 1C data does not update unselected records");
  assert.equal(preservedContract.rows[0].supplier_id, ambiguousSupplierCandidateIds[1], "supplier contracts remain attached");
  assert.equal(preservedPrice.rows[0].counterparty_id, ambiguousSupplierCandidateIds[1], "supplier prices remain attached");
  assert.equal(remainingConflicts.data.conflicts.length, 0, "resolved conflicts leave the admin queue");
  const linkedSecondarySupplierId = supplierGroup.find((row) => row.id_1c === null).id;
  const protectedSharedMasterField = await fetchJson(`/api/suppliers/${linkedSecondarySupplierId}`, {
    method: "PATCH",
    cookie: editorCookie,
    body: { name: "Несанкционированное изменение общей связи" },
  });
  assert.equal(protectedSharedMasterField.response.status, 409, "ordinary users cannot edit 1C master fields through a shared mapping");

  const retryAfterLink = await fetchJson(`${apiRoot}/counterparties/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [
      {
        type: "supplier",
        id_1c: ids.ambiguous,
        inn: `${inns.ambiguous}-UPDATED`,
        name: "Поставщик после привязки",
        full_name: "Официальное полное название поставщика",
        status: "active",
      },
      {
        type: "customer",
        id_1c: ids.ambiguous,
        inn: `${inns.ambiguousCustomer}-UPDATED`,
        name: "Покупатель после привязки",
        full_name: "Официальное полное название покупателя",
        status: "active",
      },
      { type: "carrier", id_1c: ids.ambiguous, inn: inns.ambiguousCarrier, name: "Перевозчик после привязки", status: "active" },
    ] },
  });
  assert.deepEqual(retryAfterLink.data.counts, { updated: 3 });
  const [updatedGroupSuppliers, updatedGroupCustomers, updatedUnselectedSupplier] = await Promise.all([
    pool.query("SELECT id, name, full_name, inn, integration_status, deleted_at FROM suppliers WHERE id = ANY($1::uuid[])", [ambiguousSupplierCandidateIds]),
    pool.query("SELECT id, name, full_name, inn, integration_status, deleted_at FROM customers WHERE id = ANY($1::uuid[])", [ambiguousCustomerCandidateIds]),
    pool.query("SELECT name, integration_status, deleted_at FROM suppliers WHERE id = $1", [unselectedSupplierId]),
  ]);
  for (const row of updatedGroupSuppliers.rows) {
    const originalIndex = ambiguousSupplierCandidateIds.indexOf(row.id);
    assert.equal(row.name, `1C test duplicate ${originalIndex === 0 ? "A" : "B"}`, "shared sync preserves the web-entered supplier name");
    assert.equal(row.full_name, "Официальное полное название поставщика");
    assert.equal(row.inn, `${inns.ambiguous}-UPDATED`);
    assert.equal(row.integration_status, "active");
  }
  for (const row of updatedGroupCustomers.rows) {
    const originalIndex = ambiguousCustomerCandidateIds.indexOf(row.id);
    assert.equal(row.name, `1C test customer duplicate ${originalIndex === 0 ? "A" : "B"}`, "shared sync preserves the web-entered customer name");
    assert.equal(row.full_name, "Официальное полное название покупателя");
    assert.equal(row.inn, `${inns.ambiguousCustomer}-UPDATED`);
    assert.equal(row.integration_status, "active");
  }
  assert.equal(updatedUnselectedSupplier.rows[0].name, `Unselected supplier ${suffix}`);
  assert.equal(updatedUnselectedSupplier.rows[0].integration_status, null);
  const linkAudits = await pool.query(
    "SELECT entity_type, id_1c, outcome, count(*)::int AS count FROM integration_change_logs WHERE id_1c = $1 AND operation = 'admin_link' GROUP BY entity_type, id_1c, outcome",
    [ids.ambiguous],
  );
  assert.deepEqual(new Set(linkAudits.rows.map((row) => row.entity_type)), new Set(["supplier", "customer", "carrier"]));
  assert.equal(linkAudits.rows.find((row) => row.entity_type === "supplier").count, 2, "each linked supplier gets an audit entry");
  assert.equal(linkAudits.rows.find((row) => row.entity_type === "customer").count, 2, "each linked customer gets an audit entry");

  const primarySharedSupplier = supplierGroup.find((row) => row.id_1c === ids.ambiguous);
  const secondarySharedSupplier = supplierGroup.find((row) => row.id_1c === null);
  const primarySharedCustomer = customerGroup.find((row) => row.id_1c === ids.ambiguous);
  const secondarySharedCustomer = customerGroup.find((row) => row.id_1c === null);
  assert.ok(primarySharedSupplier && secondarySharedSupplier);
  assert.ok(primarySharedCustomer && secondarySharedCustomer);
  const syncSharedSupplierContract = async (name) => fetchJson(`${apiRoot}/contracts/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      id_1c: ids.sharedContract,
      contract_name: name,
      contract_number: `SG-${suffix}`,
      contract_date: "2026-11-15",
      counterparty_type: "supplier",
      counterparty_id_1c: ids.ambiguous,
      status: "active",
    }] },
  });
  const sharedSupplierContractSync = await syncSharedSupplierContract(`1C shared supplier contract ${suffix}`);
  assert.equal(sharedSupplierContractSync.response.status, 200);
  assert.equal(sharedSupplierContractSync.data.results[0].outcome, "created");
  const updatedSharedSupplierContractSync = await syncSharedSupplierContract(`Updated shared supplier contract ${suffix}`);
  assert.equal(updatedSharedSupplierContractSync.data.results[0].outcome, "updated", "re-sync updates the same shared contract");
  const sharedBuyerContractSync = await fetchJson(`${apiRoot}/contracts/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      id_1c: ids.sharedBuyerContract,
      contract_name: `1C shared buyer contract ${suffix}`,
      contract_number: `BG-${suffix}`,
      contract_date: "2026-11-16",
      counterparty_type: "customer",
      counterparty_id_1c: ids.ambiguous,
      status: "active",
    }] },
  });
  assert.equal(sharedBuyerContractSync.response.status, 200);
  assert.equal(sharedBuyerContractSync.data.results[0].outcome, "created");

  const [sharedSupplierRows, sharedBuyerRows] = await Promise.all([
    pool.query("SELECT id, id_1c, supplier_id, buyer_id FROM counterparty_contracts WHERE id_1c = $1::uuid", [ids.sharedContract]),
    pool.query("SELECT id, id_1c, supplier_id, buyer_id FROM counterparty_contracts WHERE id_1c = $1::uuid", [ids.sharedBuyerContract]),
  ]);
  assert.equal(sharedSupplierRows.rows.length, 1, "a shared supplier contract remains one database record");
  assert.equal(sharedSupplierRows.rows[0].supplier_id, primarySharedSupplier.id, "the single contract keeps its concrete primary supplier FK");
  assert.equal(sharedBuyerRows.rows.length, 1, "a shared buyer contract remains one database record");
  assert.equal(sharedBuyerRows.rows[0].buyer_id, primarySharedCustomer.id, "the single contract keeps its concrete primary buyer FK");
  const sharedSupplierContractId = sharedSupplierRows.rows[0].id;
  const [primarySupplierContracts, secondarySupplierContracts, unrelatedSupplierContracts, secondaryBuyerContracts] = await Promise.all([
    fetchJson(`/api/contracts?supplierId=${primarySharedSupplier.id}`),
    fetchJson(`/api/contracts?supplierId=${secondarySharedSupplier.id}`),
    fetchJson(`/api/contracts?supplierId=${unselectedSupplierId}`),
    fetchJson(`/api/contracts?buyerId=${secondarySharedCustomer.id}`),
  ]);
  const primaryContract = primarySupplierContracts.data.find((item) => item.id === sharedSupplierContractId);
  const secondaryContractRows = secondarySupplierContracts.data.filter((item) => item.id === sharedSupplierContractId);
  assert.ok(primaryContract, "the primary supplier can retrieve the shared contract");
  assert.equal(secondaryContractRows.length, 1, "a secondary supplier retrieves the same single contract");
  assert.equal(unrelatedSupplierContracts.data.some((item) => item.id === sharedSupplierContractId), false, "an unrelated same-INN supplier cannot retrieve the group contract");
  assert.deepEqual(
    new Set(primaryContract.counterpartyGroupNames),
    new Set(supplierGroup.map((row) => row.name)),
    "the API returns the local names of the shared supplier group",
  );
  assert.deepEqual(new Set(primaryContract.counterpartyGroupMemberIds), new Set(supplierGroup.map((row) => row.id)));
  assert.equal(secondaryBuyerContracts.data.filter((item) => item.id === sharedBuyerRows.rows[0].id).length, 1, "buyer contracts are available from every member of their group");

  const syncSharedSupplierAppendix = (name) => fetchJson(`${apiRoot}/contracts/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      id_1c: ids.sharedAppendix,
      contract_name: name,
      contract_number: `SG-A1C-${suffix}`,
      contract_date: "2026-11-17",
      counterparty_type: "supplier",
      counterparty_id_1c: ids.ambiguous,
      parent_contract_id_1c: ids.sharedContract,
      status: "active",
    }] },
  });
  const sharedAppendixSync = await syncSharedSupplierAppendix(`1C shared supplier appendix ${suffix}`);
  assert.equal(sharedAppendixSync.response.status, 200);
  assert.equal(sharedAppendixSync.data.results[0].outcome, "created");
  const updatedSharedAppendixSync = await syncSharedSupplierAppendix(`Updated shared supplier appendix ${suffix}`);
  assert.equal(updatedSharedAppendixSync.response.status, 200);
  assert.equal(updatedSharedAppendixSync.data.results[0].outcome, "updated", "re-sync updates the same appendix");

  const [sharedParentRows, sharedAppendixRows] = await Promise.all([
    pool.query("SELECT id FROM counterparty_contracts WHERE id_1c = $1::uuid", [ids.sharedContract]),
    pool.query(
      "SELECT id, parent_contract_id, parent_id_1c, contract_name FROM counterparty_contracts WHERE id_1c = $1::uuid",
      [ids.sharedAppendix],
    ),
  ]);
  assert.equal(sharedParentRows.rows.length, 1, "the imported parent remains one database record");
  assert.equal(sharedAppendixRows.rows.length, 1, "the imported appendix remains one database record after re-sync");
  assert.equal(sharedAppendixRows.rows[0].parent_contract_id, sharedParentRows.rows[0].id, "the appendix keeps its local parent FK after re-sync");
  assert.equal(sharedAppendixRows.rows[0].parent_id_1c, ids.sharedContract, "the appendix keeps its 1C parent reference after re-sync");
  assert.equal(sharedAppendixRows.rows[0].contract_name, `Updated shared supplier appendix ${suffix}`);

  const [secondarySupplierWithAppendix, unrelatedSupplierWithAppendix] = await Promise.all([
    fetchJson(`/api/contracts?supplierId=${secondarySharedSupplier.id}`),
    fetchJson(`/api/contracts?supplierId=${unselectedSupplierId}`),
  ]);
  assert.equal(
    secondarySupplierWithAppendix.data.filter((item) => item.id === sharedAppendixRows.rows[0].id).length,
    1,
    "the secondary group member can retrieve the imported appendix through the shared parent",
  );
  assert.equal(
    unrelatedSupplierWithAppendix.data.some((item) => item.id === sharedAppendixRows.rows[0].id),
    false,
    "an unrelated supplier cannot retrieve the imported group appendix",
  );

  const sharedAppendixResponse = await fetchJson("/api/contracts", {
    method: "POST",
    body: {
      contractName: `Local appendix for shared group ${suffix}`,
      contractNumber: `SG-A-${suffix}`,
      contractDate: "2026-11-17",
      supplierId: secondarySharedSupplier.id,
      buyerId: null,
      carrierId: null,
      parentContractId: sharedSupplierContractId,
    },
  });
  assert.equal(sharedAppendixResponse.response.status, 201, "an appendix may use another local member of the same 1C group");
  sharedAppendixId = sharedAppendixResponse.data.id;
  const unrelatedAppendix = await fetchJson("/api/contracts", {
    method: "POST",
    body: {
      contractName: `Invalid appendix ${suffix}`,
      contractNumber: `SG-X-${suffix}`,
      contractDate: "2026-11-17",
      supplierId: unselectedSupplierId,
      buyerId: null,
      carrierId: null,
      parentContractId: sharedSupplierContractId,
    },
  });
  assert.equal(unrelatedAppendix.response.status, 400, "an unrelated supplier cannot append to the shared group contract");

  const localSharedNomenclature = await pool.query("SELECT id FROM nomenclature WHERE id_1c = $1::uuid", [ids.nomenclature]);
  await pool.query(
    `INSERT INTO contract_nomenclature
       (contract_id, nomenclature_id, product_type, is_default)
     VALUES ($1, $2, 'kerosene', true)`,
    [sharedSupplierContractId, localSharedNomenclature.rows[0].id],
  );
  const sharedPriceResponse = await fetchJson("/api/prices", {
    method: "POST",
    body: {
      productType: "kerosene",
      counterpartyId: secondarySharedSupplier.id,
      counterpartyType: "wholesale",
      counterpartyRole: "supplier",
      basis: `Shared group price base ${suffix}`,
      basisId: localBaseId,
      currency: currencyCodes.existing,
      contractId: sharedSupplierContractId,
      nomenclatureId: localSharedNomenclature.rows[0].id,
      limitType: "volume",
      contractLimitEnabled: true,
      contractVolume: { limitUnit: "tonne", limit: 10 },
      priceRate: { unit: "tonne", values: [95000] },
      dateFrom: "2027-01-01",
      dateTo: "2027-12-31",
    },
  });
  assert.equal(sharedPriceResponse.response.status, 201, JSON.stringify(sharedPriceResponse.data));
  sharedGroupPriceId = sharedPriceResponse.data.id;
  const unrelatedGroupPrice = await fetchJson("/api/prices", {
    method: "POST",
    body: {
      productType: "kerosene",
      counterpartyId: unselectedSupplierId,
      counterpartyType: "wholesale",
      counterpartyRole: "supplier",
      basis: `Shared group price base ${suffix}`,
      basisId: localBaseId,
      currency: currencyCodes.existing,
      contractId: sharedSupplierContractId,
      nomenclatureId: localSharedNomenclature.rows[0].id,
      limitType: "volume",
      contractLimitEnabled: true,
      contractVolume: { limitUnit: "tonne", limit: 10 },
      priceRate: { unit: "tonne", values: [95000] },
      dateFrom: "2027-01-01",
      dateTo: "2027-12-31",
    },
  });
  assert.equal(unrelatedGroupPrice.response.status, 400, "a shared contract cannot be assigned to another local party");

  const deleteSharedGroup = await fetchJson(`${apiRoot}/counterparties/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      type: "supplier",
      id_1c: ids.ambiguous,
      inn: inns.ambiguous,
      name: "Поставщик из 1С",
      status: "deleted",
    }] },
  });
  assert.equal(deleteSharedGroup.data.results[0].outcome, "deleted");
  const deletedSharedSuppliers = await pool.query(
    "SELECT deleted_at FROM suppliers WHERE id = ANY($1::uuid[])",
    [ambiguousSupplierCandidateIds],
  );
  assert.ok(deletedSharedSuppliers.rows.every((row) => row.deleted_at), "1C deletion status applies to every linked supplier");
  const restoreSharedGroup = await fetchJson(`${apiRoot}/counterparties/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      type: "supplier",
      id_1c: ids.ambiguous,
      inn: inns.ambiguous,
      name: "Поставщик после восстановления",
      status: "active",
    }] },
  });
  assert.equal(restoreSharedGroup.data.results[0].outcome, "updated");
  const restoredSharedSuppliers = await pool.query(
    "SELECT id, name, deleted_at FROM suppliers WHERE id = ANY($1::uuid[])",
    [ambiguousSupplierCandidateIds],
  );
  for (const row of restoredSharedSuppliers.rows) {
    const originalIndex = ambiguousSupplierCandidateIds.indexOf(row.id);
    assert.equal(row.name, `1C test duplicate ${originalIndex === 0 ? "A" : "B"}`);
    assert.equal(row.deleted_at, null);
  }
  const restoredUnselected = await pool.query("SELECT deleted_at FROM suppliers WHERE id = $1", [unselectedSupplierId]);
  assert.equal(restoredUnselected.rows[0].deleted_at, null, "the unrelated same-INN supplier is not included in group deletion");

  const unknownDeletion = await fetchJson(`${apiRoot}/counterparties/sync`, {
    method: "POST",
    token: firstKey,
    cookie: undefined,
    body: { items: [{
      type: "carrier",
      id_1c: ids.unknownDeletion,
      name: "Неизвестное удаление",
      status: "удален",
    }] },
  });
  assert.equal(unknownDeletion.data.results[0].outcome, "skipped");
  assert.match(unknownDeletion.data.results[0].description, /Удаление пропущено/);

  const exportResponse = await fetchJson(`${apiRoot}/counterparties`, { token: firstKey, cookie: null });
  assert.equal(exportResponse.response.status, 200);
  assert.ok(exportResponse.data.items.some((row) => row.id_1c === ids.supplier && row.type === "supplier"));
  assert.ok(exportResponse.data.items.some((row) => row.id_1c === ids.carrier && row.type === "carrier"));
  const sharedSupplierExports = exportResponse.data.items.filter(
    (row) => row.type === "supplier" && row.id_1c === ids.ambiguous,
  );
  assert.equal(sharedSupplierExports.length, 1, "the 1C export returns one primary row for a shared mapping, not duplicate rows");
  assert.ok(
    ["1C test duplicate A", "1C test duplicate B"].includes(sharedSupplierExports[0].name),
    "the exported primary row retains its web-entered name",
  );

  for (const requestId of trackedRequestIds) await waitForRequestLog(requestId);
  const requestLog = await waitForRequestLog(imported.requestId);
  assert.equal(requestLog.path, `${apiRoot}/counterparties/sync`);
  assert.equal(requestLog.item_count, 4);
  assert.ok(requestLog.request_content_length > 0);
  assert.ok(requestLog.response_content_length > 0);
  assert.equal(requestLog.user_agent, "1C-integration-test");
  assert.ok(requestLog.response_summary.results.length === 4);
  assert.equal(JSON.stringify(requestLog.response_summary).includes(firstKey), false);
  const failedItemLog = await pool.query(
    "SELECT error_code FROM integration_request_logs WHERE request_id = $1",
    [conflict.requestId],
  );
  assert.equal(failedItemLog.rows[0].error_code, "item_errors");
  const methodMismatchLog = await waitForRequestLog(methodMismatch.requestId);
  assert.equal(methodMismatchLog.status_code, 405);
  assert.equal(methodMismatchLog.error_code, "method_not_allowed");
  assert.equal(methodMismatchLog.response_content_type?.includes("application/json"), true);
  const audit = await pool.query(
    "SELECT operation, outcome, incoming_data, old_data, new_data FROM integration_change_logs WHERE request_id = $1",
    [imported.requestId],
  );
  assert.equal(audit.rows.length, 4);
  assert.equal(audit.rows.find((row) => row.incoming_data?.id_1c === ids.supplier)?.incoming_data?.inn, inns.supplier);
  assert.equal(audit.rows.find((row) => row.incoming_data?.id_1c === ids.supplier)?.new_data?.name, "1С: новый поставщик");
  assert.ok(audit.rows.some((row) => row.operation === "link_and_update" && row.outcome === "updated"));

  const longInn = "9".repeat(50);
  const longInnResponse = await fetchJson(`${apiRoot}/counterparties/sync`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: { items: [{
      type: "supplier",
      id_1c: ids.longInnSupplier,
      inn: longInn,
      name: "Зарубежный контрагент с длинным ИНН",
      status: "active",
    }] },
  });
  assert.equal(longInnResponse.response.status, 200, JSON.stringify(longInnResponse.data));
  assert.equal(longInnResponse.data.results[0].outcome, "created");
  assert.match(longInnResponse.data.results[0].description, /Запись создана/);
  const persistedLongInn = await pool.query("SELECT inn FROM suppliers WHERE id_1c = $1", [ids.longInnSupplier]);
  assert.equal(persistedLongInn.rows[0].inn, longInn);

  oneCFixture = {
    deal: randomUUID(),
    supplier: randomUUID(),
    buyer: randomUUID(),
    supplierContract: randomUUID(),
    buyerContract: randomUUID(),
    nomenclatureType: randomUUID(),
    nomenclatureTypeId1c: randomUUID(),
    nomenclature: randomUUID(),
    nomenclatureId1c: randomUUID(),
    purchasePrice: randomUUID(),
    salePrice: randomUUID(),
    currency: randomUUID(),
    currencyId1c: randomUUID(),
    purchaseVat: randomUUID(),
    purchaseVatId1c: randomUUID(),
    saleVat: randomUUID(),
    saleVatId1c: randomUUID(),
    warehouseDeal: randomUUID(),
    warehouseSupplier: randomUUID(),
    warehouseId: randomUUID(),
    warehouseId1c: randomUUID(),
    rubCurrency: null,
    rubCurrencyId1c: null,
    rubCurrencyOriginalId1c: null,
    createdRubCurrency: false,
  };
  await pool.query(
    "INSERT INTO suppliers (id, id_1c, name, is_foreign) VALUES ($1, $2, $3, false)",
    [oneCFixture.supplier, randomUUID(), `1C export supplier ${suffix}`],
  );
  await pool.query(
    "INSERT INTO customers (id, id_1c, name, module, is_foreign) VALUES ($1, $2, $3, 'both', false)",
    [oneCFixture.buyer, randomUUID(), `1C export buyer ${suffix}`],
  );
  await pool.query(
    `INSERT INTO counterparty_contracts
       (id, id_1c, contract_name, contract_number, contract_date, supplier_id, buyer_id)
     VALUES ($1, $2, $3, $4, CURRENT_DATE, $5, NULL),
            ($6, $7, $8, $9, CURRENT_DATE, NULL, $10)`,
    [
      oneCFixture.supplierContract, randomUUID(), `1C export supplier ${suffix}`,
      `1C-ES-${suffix}`, oneCFixture.supplier,
      oneCFixture.buyerContract, randomUUID(), `1C export buyer ${suffix}`,
      `1C-EB-${suffix}`, oneCFixture.buyer,
    ],
  );
  await pool.query(
    "INSERT INTO nomenclature_types (id, id_1c, code, name) VALUES ($1, $2, $3, $4)",
    [oneCFixture.nomenclatureType, oneCFixture.nomenclatureTypeId1c, `ONECEXPORT-${suffix}`, `1C export type ${suffix}`],
  );
  await pool.query(
    `INSERT INTO nomenclature (id, id_1c, nomenclature_type_id, product_type, name, unit_id)
     VALUES ($1, $2, $3, 'kerosene', $4, $5)`,
    [oneCFixture.nomenclature, oneCFixture.nomenclatureId1c, oneCFixture.nomenclatureType, `1C export item ${suffix}`, localUnitId],
  );
  await pool.query(
    "INSERT INTO currencies (id, id_1c, code, name) VALUES ($1, $2, $3, $4)",
    [oneCFixture.currency, oneCFixture.currencyId1c, `X${suffix.slice(0, 8)}`, `1C export currency ${suffix}`],
  );
  await pool.query(
    `INSERT INTO vat_rates (id, id_1c, name, rate)
     VALUES ($1, $2, $3, 20), ($4, $5, $6, 20)`,
    [
      oneCFixture.purchaseVat, oneCFixture.purchaseVatId1c, `1C export purchase VAT ${suffix}`,
      oneCFixture.saleVat, oneCFixture.saleVatId1c, `1C export sale VAT ${suffix}`,
    ],
  );
  const rubCurrencyResult = await pool.query(
    "SELECT id, id_1c FROM currencies WHERE code = 'RUB' AND deleted_at IS NULL LIMIT 1",
  );
  if (rubCurrencyResult.rows[0]) {
    oneCFixture.rubCurrency = rubCurrencyResult.rows[0].id;
    oneCFixture.rubCurrencyOriginalId1c = rubCurrencyResult.rows[0].id_1c;
    oneCFixture.rubCurrencyId1c = rubCurrencyResult.rows[0].id_1c || randomUUID();
    if (!rubCurrencyResult.rows[0].id_1c) {
      await pool.query("UPDATE currencies SET id_1c = $1 WHERE id = $2", [
        oneCFixture.rubCurrencyId1c,
        oneCFixture.rubCurrency,
      ]);
    }
  } else {
    oneCFixture.rubCurrency = randomUUID();
    oneCFixture.rubCurrencyId1c = randomUUID();
    oneCFixture.createdRubCurrency = true;
    await pool.query(
      "INSERT INTO currencies (id, id_1c, code, name) VALUES ($1, $2, 'RUB', 'Russian ruble')",
      [oneCFixture.rubCurrency, oneCFixture.rubCurrencyId1c],
    );
  }
  await pool.query(
    `INSERT INTO warehouses
       (id, id_1c, name, web_name, warehouse_type, equipment_type,
        current_balance_tonnes, pvkj_balance_tonnes, vat_rate_id, vat_rate, vat_rate_assigned)
     VALUES ($1, $2, $3, $3, 'stationary_warehouse', 'lik', 100, 0, $4, 20, true)`,
    [oneCFixture.warehouseId, oneCFixture.warehouseId1c, `1C export warehouse ${suffix}`, oneCFixture.purchaseVat],
  );
  await pool.query(
    `INSERT INTO suppliers (id, name, is_foreign, is_warehouse, warehouse_id)
     VALUES ($1, $2, false, true, $3)`,
    [oneCFixture.warehouseSupplier, `1C export warehouse supplier ${suffix}`, oneCFixture.warehouseId],
  );
  await pool.query(
    `INSERT INTO prices
       (id, product_type, counterparty_id, counterparty_type, counterparty_role,
        basis, date_from, date_to, contract_id, price_values, currency, currency_id,
        price_unit, vat_rate_id, nomenclature_id)
     VALUES
       ($1, 'kerosene', $2, 'wholesale', 'supplier', '1C export', '2020-01-01', '2035-01-01',
        $3, ARRAY['100']::text[], $4, $5, 'tonne', $6, $7),
       ($8, 'kerosene', $9, 'wholesale', 'buyer', '1C export', '2020-01-01', '2035-01-01',
        $10, ARRAY['150']::text[], $11, $12, 'tonne', $13, $14)`,
    [
      oneCFixture.purchasePrice, oneCFixture.supplier, oneCFixture.supplierContract,
      `X${suffix.slice(0, 8)}`, oneCFixture.currency, oneCFixture.purchaseVat, oneCFixture.nomenclature,
      oneCFixture.salePrice, oneCFixture.buyer, oneCFixture.buyerContract,
      `X${suffix.slice(0, 8)}`, oneCFixture.currency, oneCFixture.saleVat, oneCFixture.nomenclature,
    ],
  );
  await pool.query(
    `INSERT INTO opt
       (id, supplier_id, buyer_id, deal_date, product_type, nomenclature_id,
        nomenclature_unit_code, nomenclature_quantity, quantity_tonnes,
        purchase_price_id, purchase_vat_rate_id, purchase_vat_rate, purchase_vat_amount, purchase_amount,
        sale_price_id, sale_vat_rate_id, sale_vat_rate, sale_vat_amount, sale_amount,
        is_draft, is_approx_volume, is_planned_deal)
     VALUES ($1, $2, $3, CURRENT_TIMESTAMP, 'kerosene', $4, 'TNE', 2, 2,
        $5, $6, 20, 40, 240, $7, $8, 20, 60, 360, false, false, false)`,
    [
      oneCFixture.deal, oneCFixture.supplier, oneCFixture.buyer, oneCFixture.nomenclature,
      oneCFixture.purchasePrice, oneCFixture.purchaseVat, oneCFixture.salePrice, oneCFixture.saleVat,
    ],
  );

  const readyDeals = await fetchJson(`${apiRoot}/deals?operation_key=opt&limit=500`, { token: firstKey, cookie: null });
  assert.equal(readyDeals.response.status, 200, JSON.stringify(readyDeals.data));
  assert.equal(readyDeals.data.operation_key, "opt");
  for (const operationKey of ["opt", "refueling", "lik_refueling", "abroad"]) {
    const operationDeals = await fetchJson(
      `${apiRoot}/deals?operation_key=${operationKey}&limit=1`,
      { token: firstKey, cookie: null },
    );
    assert.equal(operationDeals.response.status, 200, `the shared GET supports ${operationKey}`);
    assert.equal(operationDeals.data.operation_key, operationKey);
  }
  const missingOperationKey = await fetchJson(`${apiRoot}/deals`, { token: firstKey, cookie: null });
  assert.equal(missingOperationKey.response.status, 400);
  assert.equal(missingOperationKey.data.code, "invalid_operation_key");
  const exportedDeal = readyDeals.data.items.find((item) => item.id_web === oneCFixture.deal);
  assert.ok(exportedDeal, "a complete web deal with linked 1C references is exportable");
  assert.equal(exportedDeal.operation_type, "ОПТ");
  assert.equal(exportedDeal.operation_key, "opt");
  assert.equal(exportedDeal.nomenclature_id_1c, oneCFixture.nomenclatureId1c);
  assert.equal(exportedDeal.supplier_contract_id_1c, (await pool.query(
    "SELECT id_1c FROM counterparty_contracts WHERE id = $1", [oneCFixture.supplierContract],
  )).rows[0].id_1c);
  assert.equal(Number(exportedDeal.quantity), 2);
  assert.equal(exportedDeal.purchase_price_without_vat, 100);
  assert.equal(exportedDeal.sale_price_without_vat, 150);
  assert.match(exportedDeal.deal_url, new RegExp(`deal_id=${oneCFixture.deal}$`));
  const markedExported = await fetchJson(`${apiRoot}/deals/status`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: {
      operation_key: "opt",
      id_web: oneCFixture.deal,
      status: "exported",
      version: exportedDeal.version,
      document_1c: { number: `1C-DOC-${suffix}`, date: "2026-12-21" },
    },
  });
  assert.equal(markedExported.response.status, 200, JSON.stringify(markedExported.data));
  const exportedStatusChange = await pool.query(
    `SELECT entity_type, entity_id, id_1c, operation, outcome, incoming_data
     FROM integration_change_logs WHERE request_id = $1`,
    [markedExported.requestId],
  );
  assert.equal(exportedStatusChange.rows.length, 1, "successful deal status POST is listed as a recent change");
  assert.equal(exportedStatusChange.rows[0].entity_type, "deals");
  assert.equal(exportedStatusChange.rows[0].entity_id, oneCFixture.deal);
  assert.equal(exportedStatusChange.rows[0].id_1c, oneCFixture.deal, "deal change uses the web deal ID, not an external 1C ID");
  assert.equal(exportedStatusChange.rows[0].operation, "status_update");
  assert.equal(exportedStatusChange.rows[0].outcome, "exported");
  assert.equal(exportedStatusChange.rows[0].incoming_data.operation_key, "opt");
  assert.equal(exportedStatusChange.rows[0].incoming_data.document_1c.number, `1C-DOC-${suffix}`);
  const hiddenExportedDeal = await fetchJson(`${apiRoot}/deals?operation_key=opt`, { token: firstKey, cookie: null });
  assert.ok(!hiddenExportedDeal.data.items.some((item) => item.id_web === oneCFixture.deal));

  const editedDeal = await fetchJson(`/api/opt/${oneCFixture.deal}`, {
    method: "PATCH",
    body: { notes: "1C export integration test edit" },
  });
  assert.equal(editedDeal.response.status, 200, JSON.stringify(editedDeal.data));
  const readyAgain = await fetchJson(`${apiRoot}/deals?operation_key=opt`, { token: firstKey, cookie: null });
  const updatedExport = readyAgain.data.items.find((item) => item.id_web === oneCFixture.deal);
  assert.ok(updatedExport, "editing an exported deal makes it available for re-export");
  assert.equal(updatedExport.document_1c.number, `1C-DOC-${suffix}`, "the previous 1C document stays available for matching");
  assert.equal(updatedExport.version, exportedDeal.version + 1);

  const markedExportedAgain = await fetchJson(`${apiRoot}/deals/status`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: {
      operation_key: "opt",
      id_web: oneCFixture.deal,
      status: "exported",
      version: updatedExport.version,
      document_1c: { number: `1C-DOC-${suffix}`, date: "2026-12-21" },
    },
  });
  assert.equal(markedExportedAgain.response.status, 200, JSON.stringify(markedExportedAgain.data));
  const markedPosted = await fetchJson(`${apiRoot}/deals/status`, {
    method: "POST",
    token: firstKey,
    cookie: null,
    body: {
      operation_key: "opt",
      id_web: oneCFixture.deal,
      status: "posted",
      version: updatedExport.version,
    },
  });
  assert.equal(markedPosted.response.status, 200, JSON.stringify(markedPosted.data));
  const blockedEdit = await fetchJson(`/api/opt/${oneCFixture.deal}`, {
    method: "PATCH",
    body: { notes: "should be rejected" },
  });
  assert.equal(blockedEdit.response.status, 409, JSON.stringify(blockedEdit.data));
  const blockedDelete = await fetchJson(`/api/opt/${oneCFixture.deal}`, { method: "DELETE" });
  assert.equal(blockedDelete.response.status, 409, JSON.stringify(blockedDelete.data));

  await pool.query(
    `INSERT INTO aircraft_refueling
       (id, refueling_date, product_type, nomenclature_id, nomenclature_unit_code, nomenclature_quantity,
        supplier_id, buyer_id, warehouse_id, equipment_type, quantity_tonnes,
        purchase_price_per_tonne, purchase_vat_rate_id, purchase_vat_rate, purchase_vat_amount, purchase_amount,
        sale_price_per_tonne, sale_price_id, sale_vat_rate_id, sale_vat_rate, sale_vat_amount, sale_amount,
        is_draft, is_approx_volume, is_planned_deal)
     VALUES ($1, CURRENT_TIMESTAMP, 'kerosene', $2, 'TNE', 2, $3, $4, $5, 'lik', 2,
        100, NULL, 20, 40, 240, 150, $6, $7, 20, 60, 360, false, false, false)`,
    [
      oneCFixture.warehouseDeal,
      oneCFixture.nomenclature,
      oneCFixture.warehouseSupplier,
      oneCFixture.buyer,
      oneCFixture.warehouseId,
      oneCFixture.salePrice,
      oneCFixture.saleVat,
    ],
  );
  const warehouseDeals = await fetchJson(`${apiRoot}/deals?operation_key=lik_refueling&limit=500`, {
    token: firstKey,
    cookie: null,
  });
  assert.equal(warehouseDeals.response.status, 200, JSON.stringify(warehouseDeals.data));
  const exportedWarehouseDeal = warehouseDeals.data.items.find((item) => item.id_web === oneCFixture.warehouseDeal);
  assert.ok(exportedWarehouseDeal, "warehouse-funded refueling exports without supplier or purchase-contract IDs");
  assert.equal(exportedWarehouseDeal.supplier_id_1c, null);
  assert.equal(exportedWarehouseDeal.supplier_contract_id_1c, null);
  assert.equal(exportedWarehouseDeal.warehouse_id_1c, oneCFixture.warehouseId1c);
  assert.equal(exportedWarehouseDeal.purchase_vat_rate_id_1c, oneCFixture.purchaseVatId1c);
  assert.equal(exportedWarehouseDeal.purchase_currency_id_1c, oneCFixture.rubCurrencyId1c);

  await pool.query("DELETE FROM opt WHERE id = $1", [oneCFixture.deal]);
  await pool.query("DELETE FROM aircraft_refueling WHERE id = $1", [oneCFixture.warehouseDeal]);
  await pool.query("DELETE FROM suppliers WHERE id = $1", [oneCFixture.warehouseSupplier]);
  await pool.query("DELETE FROM warehouses WHERE id = $1", [oneCFixture.warehouseId]);
  await pool.query("DELETE FROM prices WHERE id = ANY($1::uuid[])", [[oneCFixture.purchasePrice, oneCFixture.salePrice]]);
  await pool.query("DELETE FROM counterparty_contracts WHERE id = ANY($1::uuid[])", [[oneCFixture.supplierContract, oneCFixture.buyerContract]]);
  await pool.query("DELETE FROM nomenclature WHERE id = $1", [oneCFixture.nomenclature]);
  await pool.query("DELETE FROM nomenclature_types WHERE id = $1", [oneCFixture.nomenclatureType]);
  await pool.query("DELETE FROM vat_rates WHERE id = ANY($1::uuid[])", [[oneCFixture.purchaseVat, oneCFixture.saleVat]]);
  await pool.query("DELETE FROM currencies WHERE id = $1", [oneCFixture.currency]);
  if (oneCFixture.createdRubCurrency) {
    await pool.query("DELETE FROM currencies WHERE id = $1", [oneCFixture.rubCurrency]);
  } else if (oneCFixture.rubCurrencyOriginalId1c === null && oneCFixture.rubCurrency) {
    await pool.query("UPDATE currencies SET id_1c = NULL WHERE id = $1", [oneCFixture.rubCurrency]);
  }

  const rotated = await fetchJson("/api/admin/integrations/1c/api-key", { method: "POST", body: {} });
  assert.equal(rotated.response.status, 201);
  const secondKey = rotated.data.apiKey;
  apiKeyIds.add(rotated.data.activeKey.id);
  assert.notEqual(secondKey, firstKey);
  const revokedFirstKeyHealth = await fetchJson(`${apiRoot}/health`, { token: firstKey, cookie: null });
  assert.equal(revokedFirstKeyHealth.response.status, 401);
  const rotatedKeyHealth = await fetchJson(`${apiRoot}/health`, { token: secondKey, cookie: null });
  assert.equal(rotatedKeyHealth.response.status, 200);

  const deepSearchRequestId = randomUUID();
  const deepSearchSeed = await pool.query(
    `INSERT INTO integration_request_logs
       (request_id, method, path, status_code, duration_ms, error_code, response_summary)
     VALUES ($1, 'POST', $2, 500, 41, 'search-test', $3::jsonb)
     RETURNING id`,
    [deepSearchRequestId, `/api/integrations/1c/v1/deep-search-${suffix}`, JSON.stringify({ result: `nested-result-${suffix}` })],
  );
  paginationLogIds.push(deepSearchSeed.rows[0].id);
  const paginationSeed = await pool.query(
    `INSERT INTO integration_request_logs (request_id, method, path, status_code, duration_ms)
     SELECT gen_random_uuid(), 'GET', '/api/integrations/1c/v1/pagination-test', 200, 1
     FROM generate_series(1, 55) RETURNING id`,
  );
  paginationLogIds.push(...paginationSeed.rows.map((row) => row.id));
  const firstPage = await fetchJson("/api/admin/integrations/1c/logs");
  assert.equal(firstPage.response.status, 200);
  assert.equal(firstPage.data.pageSize, 50);
  assert.equal(firstPage.data.requests.length, 50);
  assert.equal(firstPage.data.hasMoreRequests, true);
  const secondPage = await fetchJson(`/api/admin/integrations/1c/logs?beforeId=${firstPage.data.nextCursor}`);
  assert.ok(secondPage.data.requests.length > 0);
  const firstPageIds = new Set(firstPage.data.requests.map((row) => row.id));
  assert.ok(secondPage.data.requests.every((row) => !firstPageIds.has(row.id)));
  assert.deepEqual(secondPage.data.changes, []);
  const deepLogSearch = await fetchJson(
    `/api/admin/integrations/1c/logs?limit=1&search=${encodeURIComponent(`NESTED-RESULT-${suffix} ${deepSearchRequestId}`)}`,
  );
  assert.equal(deepLogSearch.response.status, 200);
  assert.equal(deepLogSearch.data.totalCount, 1, "request search includes nested response details and request ID");
  assert.equal(deepLogSearch.data.requests[0].requestId, deepSearchRequestId);

  const revoke = await fetchJson("/api/admin/integrations/1c/api-key", { method: "DELETE" });
  assert.equal(revoke.response.status, 200);
  const revokedSecondKeyHealth = await fetchJson(`${apiRoot}/health`, { token: secondKey, cookie: null });
  assert.equal(revokedSecondKeyHealth.response.status, 401);

  const storedKeys = await pool.query(
    "SELECT key_hash, revoked_at FROM integration_api_keys WHERE id = ANY($1::uuid[])",
    [[...apiKeyIds]],
  );
  assert.equal(storedKeys.rows.length, 2);
  assert.ok(storedKeys.rows.every((row) => row.revoked_at), "rotated and revoked keys are no longer active");
  const expectedHashes = new Set(
    [firstKey, secondKey].map((key) => createHash("sha256").update(key, "utf8").digest("hex")),
  );
  assert.ok(storedKeys.rows.every((row) => expectedHashes.has(row.key_hash)));
  const disabledMode = await fetchJson("/api/integrations/1c/mode");
  assert.equal(disabledMode.data.counterpartyMasterDataEnabled, false);
});
