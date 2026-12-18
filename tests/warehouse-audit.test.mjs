import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import pg from "pg";

const { Pool } = pg;
const baseUrl = process.env.E2E_BASE_URL;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
let sessionCookie = "";

after(async () => {
  await pool.end();
});

async function api(path, { method = "GET", body, status = 200 } = {}) {
  const response = await fetch(new URL(path, baseUrl), {
    method,
    headers: {
      ...(sessionCookie ? { Cookie: sessionCookie } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  assert.equal(
    response.status,
    status,
    `${method} ${path}: expected ${status}, received ${response.status}: ${text}`,
  );
  return data;
}

async function login() {
  const loginRequest = () =>
    fetch(new URL("/api/auth/login", baseUrl), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: process.env.E2E_ADMIN_EMAIL,
        password: process.env.E2E_ADMIN_PASSWORD,
      }),
    });
  let response = await loginRequest();
  if (response.status === 401) {
    const registration = await fetch(new URL("/api/auth/register", baseUrl), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: process.env.E2E_ADMIN_EMAIL,
        password: process.env.E2E_ADMIN_PASSWORD,
        confirmPassword: process.env.E2E_ADMIN_PASSWORD,
        firstName: "Warehouse",
        lastName: "Audit",
      }),
    });
    const registrationText = await registration.text();
    assert.equal(registration.status, 201, `registration failed: ${registrationText}`);
    response = await loginRequest();
  }
  assert.equal(response.status, 200);
  sessionCookie = response.headers.get("set-cookie")?.split(";", 1)[0] || "";
  assert.ok(sessionCookie);
}

async function waitForAudit(entityId, operation, count = 1, entityType = "warehouses") {
  const deadline = Date.now() + 8_000;
  while (Date.now() < deadline) {
    const result = await pool.query(
      `SELECT * FROM audit_log
       WHERE entity_type = $1 AND entity_id = $2 AND operation = $3
       ORDER BY created_at ASC`,
      [entityType, entityId, operation],
    );
    if (result.rows.length >= count) return result.rows;
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  assert.fail(`Timed out waiting for ${operation} audit row for ${entityType} ${entityId}`);
}

async function getAuditRows(warehouseId, operation) {
  const result = await pool.query(
    `SELECT * FROM audit_log
     WHERE entity_type = 'warehouses' AND entity_id = $1 AND operation = $2
     ORDER BY created_at ASC`,
    [warehouseId, operation],
  );
  return result.rows;
}

function warehouseFormPayload(
  warehouse,
  { id1c, baseIds, services, storageCost, supplierLinkMode = "existing" } = {},
) {
  const selectedBases = baseIds || warehouse.baseIds;
  return {
    name: warehouse.name,
    id1c: id1c ?? warehouse.id1c,
    warehouseType: warehouse.warehouseType,
    responsiblePersonName: warehouse.responsiblePersonName || "",
    responsiblePersonPosition: warehouse.responsiblePersonPosition || "",
    storageCost: storageCost ?? warehouse.storageCost ?? "",
    equipmentType: warehouse.equipmentType,
    isExport: warehouse.isExport,
    bases: selectedBases.map((baseId) => ({ baseId })),
    baseIds: selectedBases,
    services: (services || warehouse.services).map(
      ({ serviceName, serviceType, serviceValue }) => ({
        serviceName: serviceName || "",
        serviceType,
        serviceValue: String(serviceValue),
      }),
    ),
    supplierLinkMode,
    linkedSupplierId: warehouse.supplierId || "",
  };
}

test("warehouse history records exact form values and supplier changes", async () => {
  assert.ok(baseUrl, "E2E_BASE_URL is required");
  await login();

  const fixtureId = randomUUID();
  const id1cBefore = randomUUID();
  const id1cAfter = randomUUID();
  const baseRows = await pool.query(
    `INSERT INTO bases (name, base_type)
     VALUES ($1, 'wholesale'), ($2, 'wholesale')
     RETURNING id, name`,
    [`warehouse-audit-base-a-${fixtureId}`, `warehouse-audit-base-b-${fixtureId}`],
  );
  const baseIds = baseRows.rows.map((base) => base.id);
  const baseNames = baseRows.rows.map((base) => base.name);
  const warehouseName = `warehouse-audit-${fixtureId}`;
  let warehouseId;
  let supplierId;
  let vatRateId;

  try {
    const created = await api("/api/warehouses", {
      method: "POST",
      status: 201,
      body: {
        name: warehouseName,
        id1c: id1cBefore,
        warehouseType: "stationary_warehouse",
        responsiblePersonName: "Иванов Иван",
        responsiblePersonPosition: "Кладовщик",
        storageCost: "12.345678",
        equipmentType: "lik",
        isExport: true,
        bases: baseIds.map((baseId) => ({ baseId })),
        baseIds,
        services: [
          { serviceName: "Роялти", serviceType: "royalty_per_ton", serviceValue: "12.345678" },
          { serviceName: "Комиссия", serviceType: "percent_of_amount", serviceValue: "2.5" },
          { serviceName: "Погрузка", serviceType: "fixed", serviceValue: "100.123456" },
        ],
        supplierLinkMode: "create",
        newSupplierData: {
          name: `warehouse-audit-supplier-${fixtureId}`,
          fullName: `Поставщик для аудита ${fixtureId}`,
          inn: null,
        },
      },
    });
    warehouseId = created.id;
    assert.ok(warehouseId);

    const [createdAudit] = await waitForAudit(warehouseId, "CREATE");
    assert.ok(createdAudit.user_id);
    assert.ok(createdAudit.user_name);
    assert.ok(createdAudit.created_at);
    assert.equal(createdAudit.new_data.name, warehouseName);
    assert.equal(createdAudit.new_data.id1c, id1cBefore);
    assert.equal(createdAudit.new_data.warehouseType, "stationary_warehouse");
    assert.equal(createdAudit.new_data.responsiblePersonName, "Иванов Иван");
    assert.equal(createdAudit.new_data.responsiblePersonPosition, "Кладовщик");
    assert.equal(createdAudit.new_data.storageCost, 12.345678);
    assert.equal(createdAudit.new_data.equipmentType, "lik");
    assert.equal(createdAudit.new_data.isExport, true);
    assert.deepEqual([...createdAudit.new_data.baseIds].sort(), [...baseIds].sort());
    for (const base of baseRows.rows) {
      assert.equal(createdAudit.entity_meta[base.id], base.name);
    }
    supplierId = createdAudit.new_data.supplierId;
    assert.ok(supplierId, "create-supplier form action is reflected in the saved warehouse snapshot");
    const [supplierAudit] = await waitForAudit(supplierId, "CREATE", 1, "suppliers");
    assert.equal(supplierAudit.user_id, createdAudit.user_id);
    assert.equal(supplierAudit.user_name, createdAudit.user_name);
    assert.equal(
      createdAudit.entity_meta[supplierId],
      `warehouse-audit-supplier-${fixtureId}`,
    );
    assert.match(createdAudit.new_data.services, /Роялти: 12,345678 ₽\/т \(Роялти с тонны\)/);
    assert.match(createdAudit.new_data.services, /Комиссия: 2,5% \(Процент от суммы\)/);
    assert.match(createdAudit.new_data.services, /Погрузка: 100,123456 ₽ \(Фиксированная сумма\)/);

    const warehouse = await api(`/api/warehouses/${warehouseId}`);
    const revisedServices = warehouse.services.map((service) => ({
      ...service,
      serviceValue: service.serviceType === "fixed" ? "100.654321" : service.serviceValue,
    }));
    const updatePayload = warehouseFormPayload(warehouse, {
      id1c: id1cAfter,
      baseIds: [...warehouse.baseIds].reverse(),
      services: [...revisedServices].reverse(),
      storageCost: "12.345679",
    });
    await api(`/api/warehouses/${warehouseId}`, {
      method: "PATCH",
      body: updatePayload,
    });

    const updatesAfterEdit = await waitForAudit(warehouseId, "UPDATE", 1);
    const editAudit = updatesAfterEdit[0];
    assert.deepEqual(
      [...editAudit.changed_fields].sort(),
      ["id1c", "services", "storageCost"],
    );
    assert.equal(editAudit.old_data.id1c, id1cBefore);
    assert.equal(editAudit.new_data.id1c, id1cAfter);
    assert.equal(editAudit.old_data.storageCost, 12.345678);
    assert.equal(editAudit.new_data.storageCost, 12.345679);
    assert.match(editAudit.old_data.services, /100,123456 ₽ \(Фиксированная сумма\)/);
    assert.match(editAudit.new_data.services, /100,654321 ₽ \(Фиксированная сумма\)/);
    assert.deepEqual([...editAudit.old_data.baseIds].sort(), [...editAudit.new_data.baseIds].sort());

    await api(`/api/warehouses/${warehouseId}`, {
      method: "PATCH",
      body: { supplierLinkMode: "unlink" },
    });
    const updatesAfterUnlink = await waitForAudit(warehouseId, "UPDATE", 2);
    assert.ok(updatesAfterUnlink[1].changed_fields.includes("supplierId"));
    assert.equal(updatesAfterUnlink[1].old_data.supplierId, supplierId);
    assert.equal(updatesAfterUnlink[1].new_data.supplierId, null);

    await api(`/api/warehouses/${warehouseId}`, {
      method: "PATCH",
      body: { supplierLinkMode: "link", linkedSupplierId: supplierId },
    });
    const updatesAfterLink = await waitForAudit(warehouseId, "UPDATE", 3);
    assert.ok(updatesAfterLink[2].changed_fields.includes("supplierId"));
    assert.equal(updatesAfterLink[2].old_data.supplierId, null);
    assert.equal(updatesAfterLink[2].new_data.supplierId, supplierId);
    assert.equal(updatesAfterLink[2].entity_meta[supplierId], `warehouse-audit-supplier-${fixtureId}`);

    const linkedWarehouse = await api(`/api/warehouses/${warehouseId}`);
    await api(`/api/warehouses/${warehouseId}`, {
      method: "PATCH",
      body: warehouseFormPayload(linkedWarehouse),
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.equal((await getAuditRows(warehouseId, "UPDATE")).length, 3);

    await api(`/api/warehouses/${warehouseId}/pin`, {
      method: "PATCH",
      body: { isPinned: true },
    });
    const updatesAfterPin = await waitForAudit(warehouseId, "UPDATE", 4);
    assert.ok(updatesAfterPin[3].changed_fields.includes("isPinned"));
    assert.equal(updatesAfterPin[3].old_data.isPinned, false);
    assert.equal(updatesAfterPin[3].new_data.isPinned, true);

    await api(`/api/warehouses/${warehouseId}/set-limit`, {
      method: "POST",
      body: { limitVolumeTonnes: "5.12345", limitProductType: "pvkj" },
    });
    const updatesAfterLimit = await waitForAudit(warehouseId, "UPDATE", 5);
    assert.ok(
      ["limitVolumeTonnes", "limitProductType", "limitExpiresAt"].every((field) =>
        updatesAfterLimit[4].changed_fields.includes(field),
      ),
    );
    assert.equal(updatesAfterLimit[4].new_data.limitVolumeTonnes, 5.12345);
    assert.equal(updatesAfterLimit[4].new_data.limitProductType, "pvkj");
    assert.ok(updatesAfterLimit[4].new_data.limitExpiresAt);

    await api(`/api/warehouses/${warehouseId}/set-limit`, {
      method: "POST",
      body: { limitVolumeTonnes: null, limitProductType: null },
    });
    const updatesAfterLimitRemoval = await waitForAudit(warehouseId, "UPDATE", 6);
    assert.ok(
      ["limitVolumeTonnes", "limitProductType", "limitExpiresAt"].every((field) =>
        updatesAfterLimitRemoval[5].changed_fields.includes(field),
      ),
    );
    assert.equal(updatesAfterLimitRemoval[5].new_data.limitVolumeTonnes, null);
    assert.equal(updatesAfterLimitRemoval[5].new_data.limitProductType, null);
    assert.equal(updatesAfterLimitRemoval[5].new_data.limitExpiresAt, null);

    const vatRate = await pool.query(
      `INSERT INTO vat_rates (name, rate)
       VALUES ($1, 20)
       RETURNING id`,
      [`warehouse-audit-vat-${fixtureId}`],
    );
    vatRateId = vatRate.rows[0].id;
    await pool.query(
      `UPDATE warehouses
       SET vat_rate_assigned = true, vat_rate_id = $2, vat_rate = 20
       WHERE id = $1`,
      [warehouseId, vatRateId],
    );

    for (const body of [
      { vatRateAssigned: false },
      { vatRateId: null },
      { vatRate: 10 },
    ]) {
      await api(`/api/warehouses/${warehouseId}`, {
        method: "PATCH",
        status: 400,
        body,
      });
    }

    const lockedRateAfterRejectedEdits = await pool.query(
      `SELECT vat_rate_assigned, vat_rate_id, vat_rate
       FROM warehouses WHERE id = $1`,
      [warehouseId],
    );
    assert.deepEqual(lockedRateAfterRejectedEdits.rows[0], {
      vat_rate_assigned: true,
      vat_rate_id: vatRateId,
      vat_rate: "20.0000",
    });

    await api(`/api/warehouses/${warehouseId}`, {
      method: "PATCH",
      body: { storageCost: "12.345680" },
    });
    const warehouseAfterAllowedEdit = await api(`/api/warehouses/${warehouseId}`);
    assert.equal(
      Number(warehouseAfterAllowedEdit.storageCost),
      12.34568,
      "allowed warehouse settings remain editable while the VAT rate is locked",
    );
  } finally {
    if (warehouseId) {
      await pool.query(
        "UPDATE suppliers SET warehouse_id = NULL, is_warehouse = false WHERE warehouse_id = $1",
        [warehouseId],
      );
    }
    if (supplierId) {
      await pool.query(
        "UPDATE suppliers SET warehouse_id = NULL, is_warehouse = false WHERE id = $1",
        [supplierId],
      );
      await pool.query("DELETE FROM audit_log WHERE entity_id = $1", [supplierId]);
      await pool.query("DELETE FROM suppliers WHERE id = $1", [supplierId]);
    }
    if (warehouseId) {
      await pool.query("DELETE FROM audit_log WHERE entity_id = $1", [warehouseId]);
      await pool.query("DELETE FROM warehouses WHERE id = $1", [warehouseId]);
    }
    if (vatRateId) {
      await pool.query("DELETE FROM vat_rates WHERE id = $1", [vatRateId]);
    }
    await pool.query("DELETE FROM bases WHERE id = ANY($1::uuid[])", [baseIds]);
  }
});
