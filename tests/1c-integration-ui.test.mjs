import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { constants } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import pg from "pg";
import WebSocket from "ws";
import { skipFirstRunOnboarding } from "./helpers/skip-first-run-onboarding.mjs";

const { Pool } = pg;
const baseUrl = process.env.E2E_BASE_URL;
const suffix = randomUUID().replaceAll("-", "").slice(0, 10);
const id1c = randomUUID();
const contractId1c = randomUUID();
const orphanContractId1c = randomUUID();
const numberMissingContractId1c = randomUUID();
const dateMissingContractId1c = randomUUID();
const orphanCounterpartyId1c = randomUUID();
const warehouseId1c = randomUUID();
const warehouseConflictId1c = randomUUID();
const equipmentId1c = randomUUID();
const nomenclatureId1c = randomUUID();
const internationalUnitShortName = `UI unit ${suffix}`;
const linkHistoryId1c = randomUUID();
const linkHistoryEntityId = randomUUID();
const linkHistoryInn = `1C-UI-HISTORY-${suffix}`;
const types = [
  { type: "supplier", table: "suppliers", inn: `1C-UI-${suffix}-S`, incomingName: `Входящий поставщик ${suffix}` },
  { type: "customer", table: "customers", inn: `1C-UI-${suffix}-C`, incomingName: `Входящий покупатель ${suffix}` },
  { type: "carrier", table: "logistics_carriers", inn: `1C-UI-${suffix}-T`, incomingName: `Входящий перевозчик ${suffix}` },
];
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const candidateIds = new Map();
let browser;
let profileDir;

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

after(async () => {
  await stopBrowser();
  try {
    await pool.query("DELETE FROM counterparty_contracts WHERE id_1c = $1::uuid", [contractId1c]);
    await pool.query("DELETE FROM counterparty_contracts WHERE id_1c = $1::uuid", [orphanContractId1c]);
    await pool.query("DELETE FROM counterparty_contracts WHERE id_1c = $1::uuid", [numberMissingContractId1c]);
    await pool.query("DELETE FROM counterparty_contracts WHERE id_1c = $1::uuid", [dateMissingContractId1c]);
    await pool.query("DELETE FROM counterparty_contracts WHERE contract_number = $1", [`UI-LOCAL-${suffix}`]);
    await pool.query(
      `DELETE FROM audit_log
       WHERE entity_type = 'warehouses'
         AND entity_id IN (SELECT id FROM warehouses WHERE id_1c = $1::uuid)`,
      [warehouseConflictId1c],
    );
    await pool.query("DELETE FROM warehouses WHERE id_1c = $1::uuid", [warehouseId1c]);
    await pool.query("DELETE FROM warehouses WHERE id_1c = $1::uuid", [warehouseConflictId1c]);
  await pool.query("DELETE FROM equipments WHERE id_1c = $1::uuid", [equipmentId1c]);
    await pool.query("DELETE FROM nomenclature WHERE id_1c = $1::uuid", [nomenclatureId1c]);
    await pool.query(
      `DELETE FROM audit_log
       WHERE entity_type = 'units_of_measure'
         AND entity_id IN (SELECT id FROM units_of_measure WHERE short_name = $1)`,
      [internationalUnitShortName],
    );
    await pool.query("DELETE FROM units_of_measure WHERE short_name = $1", [internationalUnitShortName]);
    await pool.query("DELETE FROM integration_change_logs WHERE id_1c = $1", [id1c]);
    await pool.query("DELETE FROM integration_change_logs WHERE entity_id = $1", [linkHistoryEntityId]);
    await pool.query("DELETE FROM counterparty_contracts WHERE contract_name LIKE $1", [`UI paged fixture ${suffix}%`]);
    await pool.query("DELETE FROM suppliers WHERE id = $1", [linkHistoryEntityId]);
    for (const { table, inn } of types) {
      await pool.query(`DELETE FROM ${table} WHERE inn = $1`, [inn]);
    }
    await pool.query("DELETE FROM counterparty_1c_mappings WHERE id_1c = $1", [id1c]);
  } finally {
    await pool.end();
  }
});

async function seedConflicts() {
  for (const entry of types) {
    const moduleValue = entry.type === "customer" ? ", module" : "";
    const modulePlaceholder = entry.type === "customer" ? ", 'both'" : "";
    const seeded = await pool.query(
      `INSERT INTO ${entry.table} (name, inn${moduleValue})
       VALUES ($1, $3${modulePlaceholder}), ($2, $3${modulePlaceholder})
       RETURNING id, name`,
      [
        `Кандидат A ${entry.type} ${suffix}`,
        `Кандидат B ${entry.type} ${suffix}`,
        entry.inn,
      ],
    );
    const ordered = await pool.query(
      `SELECT id FROM ${entry.table} WHERE inn = $1 ORDER BY name`,
      [entry.inn],
    );
    candidateIds.set(entry.type, ordered.rows.map((row) => row.id));
    assert.equal(seeded.rows.length, 2);
    await pool.query(
      `INSERT INTO integration_change_logs
         (request_id, entity_type, id_1c, operation, outcome, incoming_data, error_code, error_message)
       VALUES ($1, $2, $3, 'match', 'conflict', $4::jsonb, 'ambiguous_inn', 'По ИНН найдено несколько записей')`,
      [
        randomUUID(),
        entry.type,
        id1c,
        JSON.stringify({
          type: entry.type,
          id_1c: id1c,
          inn: entry.inn,
          name: entry.incomingName,
          full_name: null,
          status: "active",
        }),
      ],
    );
  }
}

async function findChromium() {
  const candidates = [
    process.env.CHROMIUM_PATH,
    "/repl/tools/bin/chromium",
    ...process.env.PATH.split(path.delimiter).map((directory) => path.join(directory, "chromium")),
  ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      await access(candidate, constants.X_OK);
      return candidate;
    } catch {
      // Try the next installed browser location.
    }
  }
  throw new Error("Chromium is required for the 1C integration UI test.");
}

async function startBrowser() {
  profileDir = await mkdtemp(path.join(os.tmpdir(), "replit-1c-ui-"));
  const executable = await findChromium();
  browser = spawn(executable, [
    "--headless=new",
    "--no-sandbox",
    "--disable-setuid-sandbox",
    "--disable-dev-shm-usage",
    "--disable-gpu",
    "--no-proxy-server",
    "--remote-debugging-address=127.0.0.1",
    "--remote-debugging-port=0",
    `--user-data-dir=${profileDir}`,
    "about:blank",
  ], { stdio: ["ignore", "ignore", "ignore"] });

  const portFile = path.join(profileDir, "DevToolsActivePort");
  let port;
  const portDeadline = Date.now() + 15_000;
  while (Date.now() < portDeadline && !port) {
    if (browser.exitCode !== null) throw new Error("Chromium exited before exposing its debugging port.");
    try {
      port = Number((await readFile(portFile, "utf8")).split(/\r?\n/)[0]);
    } catch {
      await delay(100);
    }
  }
  assert.ok(port, "Chromium debugging port was created");

  const targetDeadline = Date.now() + 15_000;
  while (Date.now() < targetDeadline) {
    const response = await fetch(`http://127.0.0.1:${port}/json/list`).catch(() => null);
    const targets = response?.ok ? await response.json() : [];
    const page = targets.find((target) => target.type === "page" && target.url === "about:blank");
    if (page) return page;
    await delay(100);
  }
  throw new Error("Chromium did not expose a page target.");
}

async function connectPage(target) {
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  const pending = new Map();
  const subscribers = new Set();
  let nextId = 0;
  await new Promise((resolve, reject) => {
    socket.once("open", resolve);
    socket.once("error", reject);
  });
  socket.on("message", (raw) => {
    const message = JSON.parse(raw.toString());
    if (message.id && pending.has(message.id)) {
      const request = pending.get(message.id);
      pending.delete(message.id);
      message.error ? request.reject(new Error(message.error.message)) : request.resolve(message.result);
    } else if (message.method) {
      for (const subscriber of subscribers) subscriber(message.method, message.params);
    }
  });
  return {
    send(method, params = {}) {
      const id = ++nextId;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        socket.send(JSON.stringify({ id, method, params }));
      });
    },
    evaluate(expression) {
      return this.send("Runtime.evaluate", {
        expression,
        awaitPromise: true,
        returnByValue: true,
      }).then((result) => {
        if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
        return result.result?.value;
      });
    },
    subscribe(callback) {
      subscribers.add(callback);
      return () => subscribers.delete(callback);
    },
    close() {
      socket.close();
    },
  };
}

async function waitFor(cdp, expression, label, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    last = await cdp.evaluate(expression).catch(() => null);
    if (last) return last;
    await delay(150);
  }
  throw new Error(`Timed out waiting for ${label}; last state: ${JSON.stringify(last)}`);
}

async function selectContractOption(cdp, testId, label) {
  await cdp.evaluate(`document.querySelector('[data-testid="${testId}"]')?.click()`);
  const labelJson = JSON.stringify(label);
  await waitFor(
    cdp,
    `Array.from(document.querySelectorAll('[role="option"]'))
      .some((option) => option.innerText.trim() === ${labelJson})`,
    `contract filter option ${label}`,
  );
  const selected = await cdp.evaluate(`(() => {
    const option = Array.from(document.querySelectorAll('[role="option"]'))
      .find((item) => item.innerText.trim() === ${labelJson});
    if (!option) return false;
    option.click();
    return true;
  })()`);
  assert.equal(selected, true, `Expected contract filter option "${label}"`);
  await waitFor(
    cdp,
    `document.querySelector('[data-testid="${testId}"]')?.innerText.includes(${labelJson})`,
    `contract filter ${testId} to show ${label}`,
  );
}

async function openSupplierEditDialog(cdp, supplierId) {
  await cdp.evaluate(`(() => {
    window.history.pushState({}, "", "/counterparties?tab=suppliers");
    window.dispatchEvent(new PopStateEvent("popstate"));
  })()`);
  const rowSelector = `[data-testid="row-supplier-${supplierId}"]`;
  await waitFor(cdp, `Boolean(document.querySelector(${JSON.stringify(rowSelector)}))`, "history test supplier row");
  const point = await cdp.evaluate(`(() => {
    const row = document.querySelector(${JSON.stringify(rowSelector)});
    row.scrollIntoView({ block: "center" });
    const trigger = row.querySelector('button[aria-haspopup="menu"]');
    if (!trigger) return null;
    const rect = trigger.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  })()`);
  assert.ok(point, "supplier row exposes its actions menu");
  await cdp.send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x: point.x,
    y: point.y,
    button: "left",
    clickCount: 1,
  });
  await cdp.send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: point.x,
    y: point.y,
    button: "left",
    clickCount: 1,
  });
  await waitFor(
    cdp,
    `Array.from(document.querySelectorAll('[role="menuitem"]')).some((item) => item.innerText.includes("Редактировать"))`,
    "supplier edit menu action",
  );
  await cdp.evaluate(`Array.from(document.querySelectorAll('[role="menuitem"]'))
    .find((item) => item.innerText.includes("Редактировать"))?.click()`);
  await waitFor(cdp, `Boolean(document.querySelector('[data-testid="input-supplier-id-1c"]'))`, "supplier ID form field");
}

async function stopBrowser() {
  if (browser && browser.exitCode === null) {
    browser.kill("SIGTERM");
    await new Promise((resolve) => {
      const timeout = setTimeout(() => {
        if (browser?.exitCode === null) browser.kill("SIGKILL");
        resolve();
      }, 3_000);
      browser.once("exit", () => {
        clearTimeout(timeout);
        resolve();
      });
    });
  }
  browser = undefined;
  if (profileDir) {
    await rm(profileDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 });
    profileDir = undefined;
  }
}

test("admin resolves supplier, customer and carrier conflicts from the 1C page", async () => {
  assert.ok(baseUrl, "E2E_BASE_URL is required");
  assert.ok(process.env.E2E_ADMIN_EMAIL && process.env.E2E_ADMIN_PASSWORD, "isolated admin credentials are available");
  await skipFirstRunOnboarding(baseUrl, {
    email: process.env.E2E_ADMIN_EMAIL,
    password: process.env.E2E_ADMIN_PASSWORD,
  });
  await seedConflicts();
  await pool.query(
    "INSERT INTO suppliers (id, name, inn, is_active) VALUES ($1, $2, $3, true)",
    [linkHistoryEntityId, `History supplier ${suffix}`, linkHistoryInn],
  );
    await pool.query(
      `INSERT INTO warehouses
         (id_1c, name, warehouse_type, supplier_1c_conflict_id,
          current_balance_tonnes, pvkj_balance_tonnes, equipment_type, is_active)
       VALUES ($1, $2, 'supplier_warehouse', $3, '0', '0', 'common', true)`,
      [warehouseConflictId1c, `UI conflict warehouse ${suffix}`, randomUUID()],
    );
  const unitlessNomenclature = await pool.query(
    `INSERT INTO nomenclature (id_1c, name, product_type, unit_id)
     VALUES ($1, $2, NULL, NULL) RETURNING id`,
    [nomenclatureId1c, `UI unitless nomenclature ${suffix}`],
  );
  const unitlessNomenclatureId = unitlessNomenclature.rows[0].id;
  const target = await startBrowser();
  const cdp = await connectPage(target);
  const failures = [];
  const stopListening = cdp.subscribe((method, params) => {
    if (method !== "Network.responseReceived" || !params.response?.url) return;
    const url = new URL(params.response.url);
    if ((url.pathname.startsWith("/api/admin/integrations/1c/conflicts") ||
      url.pathname.startsWith("/api/admin/integrations/1c/counterparty-links") ||
      url.pathname.startsWith("/api/admin/integrations/1c/warehouse-conflicts")) && params.response.status >= 400) {
      failures.push(`${params.response.status} ${url.pathname}`);
    }
  });

  try {
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Network.enable");
    await cdp.send("Network.setBlockedURLs", {
      urls: ["https://fonts.googleapis.com/*", "https://fonts.gstatic.com/*"],
    });
    await cdp.send("Page.navigate", { url: new URL("/auth", baseUrl).toString() });
    await waitFor(cdp, `Boolean(document.querySelector('[data-testid="button-login"]'))`, "login form", 60_000);
    await cdp.evaluate(`(() => {
      const email = document.querySelector('[data-testid="input-email"]');
      const password = document.querySelector('[data-testid="input-password"]');
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      setValue.call(email, ${JSON.stringify(process.env.E2E_ADMIN_EMAIL)});
      email.dispatchEvent(new Event("input", { bubbles: true }));
      setValue.call(password, ${JSON.stringify(process.env.E2E_ADMIN_PASSWORD)});
      password.dispatchEvent(new Event("input", { bubbles: true }));
      document.querySelector('[data-testid="button-login"]').click();
    })()`);
    await waitFor(
      cdp,
      `Boolean(document.querySelector("main")) && !document.querySelector('[data-testid="button-login"]')`,
      "authenticated app shell",
    );
    await cdp.evaluate(`(() => {
      window.history.pushState({}, "", "/directories?tab=nomenclature");
      window.dispatchEvent(new PopStateEvent("popstate"));
    })()`);
    await waitFor(
      cdp,
      `Boolean(document.querySelector('[data-testid="nomenclature-row-${unitlessNomenclatureId}"]')) &&
       Boolean(document.querySelector('[data-testid="select-nomenclature-product-type-${unitlessNomenclatureId}"]'))`,
      "unitless 1C nomenclature row and administrator product-type control",
    );
    const productTypeSave = await cdp.evaluate(`(() => {
      const row = document.querySelector('[data-testid="nomenclature-row-${unitlessNomenclatureId}"]');
      const select = row.querySelector('[data-testid="select-nomenclature-product-type-${unitlessNomenclatureId}"]');
      const setValue = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set;
      setValue.call(select, "kerosene");
      select.dispatchEvent(new Event("change", { bubbles: true }));
      const button = Array.from(row.querySelectorAll("button")).find((item) => item.innerText.includes("Сохранить"));
      button?.click();
      return Boolean(button);
    })()`);
    assert.equal(productTypeSave, true, "the admin can submit a product type from the directory row");
    await waitFor(
      cdp,
      `document.querySelector('[data-testid="select-nomenclature-product-type-${unitlessNomenclatureId}"]')?.value === "kerosene" &&
       Array.from(document.querySelectorAll('[data-testid="nomenclature-row-${unitlessNomenclatureId}"] button'))
         .some((button) => button.innerText.includes("Сохранить") && button.disabled)`,
      "saved product type to be reflected in the row",
    );
    const savedProductType = await pool.query(
      "SELECT product_type FROM nomenclature WHERE id = $1",
      [unitlessNomenclatureId],
    );
    assert.equal(savedProductType.rows[0].product_type, "kerosene");

    await cdp.evaluate(`document.querySelector('[data-testid="button-add-unit"]')?.click()`);
    await waitFor(
      cdp,
      `Boolean(document.querySelector("#unit-short-name")) &&
       Boolean(document.querySelector('[data-testid="input-unit-international-code"]'))`,
      "new unit form with the international code field",
    );
    await cdp.evaluate(`(() => {
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      const shortName = document.querySelector("#unit-short-name");
      const fullName = document.querySelector("#unit-full-name");
      const internationalCode = document.querySelector("#unit-international-code");
      setValue.call(shortName, ${JSON.stringify(internationalUnitShortName)});
      shortName.dispatchEvent(new Event("input", { bubbles: true }));
      setValue.call(fullName, "UI international unit");
      fullName.dispatchEvent(new Event("input", { bubbles: true }));
      setValue.call(internationalCode, "tne");
      internationalCode.dispatchEvent(new Event("input", { bubbles: true }));
      document.querySelector('[data-testid="button-save-unit"]')?.click();
    })()`);
    await waitFor(
      cdp,
      `document.body.innerText.includes(${JSON.stringify(`Международное сокращение: TNE`)})`,
      "created unit's normalized international code in the catalog",
    );
    const createdUiUnit = await pool.query(
      "SELECT id FROM units_of_measure WHERE short_name = $1",
      [internationalUnitShortName],
    );
    assert.equal(createdUiUnit.rows.length, 1);
    const openUnitActions = await cdp.evaluate(`(() => {
      const row = document.querySelector('[data-testid="unit-row-${createdUiUnit.rows[0].id}"]');
      const trigger = row?.querySelector('button[aria-haspopup="menu"]');
      if (!trigger) return false;
      trigger.dispatchEvent(new PointerEvent("pointerdown", {
        bubbles: true, button: 0, pointerType: "mouse", isPrimary: true,
      }));
      trigger.dispatchEvent(new PointerEvent("pointerup", {
        bubbles: true, button: 0, pointerType: "mouse", isPrimary: true,
      }));
      trigger.click();
      return true;
    })()`);
    assert.equal(openUnitActions, true, "the unit row exposes an actions menu");
    await waitFor(
      cdp,
      `Array.from(document.querySelectorAll('[role="menuitem"]')).some((item) => item.innerText.trim() === "Изменить")`,
      "unit edit action",
    );
    await cdp.evaluate(`Array.from(document.querySelectorAll('[role="menuitem"]'))
      .find((item) => item.innerText.trim() === "Изменить")?.click()`);
    await waitFor(
      cdp,
      `document.querySelector('[data-testid="input-unit-international-code"]')?.value === "TNE"`,
      "edit form to load the saved international code",
    );
    await cdp.evaluate(`(() => {
      const input = document.querySelector('[data-testid="input-unit-international-code"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "KGM");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      document.querySelector('[data-testid="button-save-unit"]')?.click();
    })()`);
    await waitFor(
      cdp,
      `document.querySelector('[data-testid="unit-international-code-${createdUiUnit.rows[0].id}"]')
        ?.innerText.includes("KGM")`,
      "edited international code in the catalog",
    );
    const editedUiUnit = await pool.query(
      "SELECT international_code FROM units_of_measure WHERE id = $1",
      [createdUiUnit.rows[0].id],
    );
    assert.equal(editedUiUnit.rows[0].international_code, "KGM");

    await cdp.evaluate(`(() => {
      window.history.pushState({}, "", "/admin/integrations-1c");
      window.dispatchEvent(new PopStateEvent("popstate"));
    })()`);
    await waitFor(
      cdp,
      `Boolean(document.querySelector('[data-testid="button-open-warehouse-conflicts-dialog"]')) &&
       Boolean(document.querySelector('[data-testid="button-open-ambiguous-conflicts-dialog"]'))`,
      "compact conflict summaries",
    );
    await cdp.evaluate(`document.querySelector('[data-testid="button-open-warehouse-conflicts-dialog"]')?.click()`);
    await waitFor(
      cdp,
      `document.body.innerText.includes(${JSON.stringify(`UI conflict warehouse ${suffix}`)})`,
      "warehouse conflict details",
    );
    const warehouseConflictClearButton = await cdp.evaluate(`(() => {
      const button = document.querySelector('[aria-label=${JSON.stringify(`Очистить ошибочный ID для склада UI conflict warehouse ${suffix}`)}]');
      window.confirm = () => true;
      button?.click();
      return Boolean(button);
    })()`);
    assert.equal(warehouseConflictClearButton, true, "warehouse conflict detail exposes an explicit clear action");
    await waitFor(
      cdp,
      `!document.body.innerText.includes(${JSON.stringify(`UI conflict warehouse ${suffix}`)})`,
      "warehouse conflict to disappear after clearing",
    );
    await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
    await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape" });
    await waitFor(
      cdp,
      `Boolean(document.querySelector('[data-testid="button-open-ambiguous-conflicts-dialog"]'))`,
      "integration page after closing warehouse detail",
    );
    await cdp.evaluate(`document.querySelector('[data-testid="button-open-ambiguous-conflicts-dialog"]')?.click()`);
    await waitFor(
      cdp,
      `${JSON.stringify(types.map((entry) => entry.incomingName))}.every((name) => document.body.innerText.includes(name))`,
      "all three ambiguous-ИНН records in their detail dialog",
    );

    for (const entry of types) {
      const targetId = candidateIds.get(entry.type)[1];
      const candidateName = `Кандидат B ${entry.type} ${suffix}`;
      const multiSelect = entry.type === "supplier";
      const rowState = await cdp.evaluate(`(() => {
        const row = Array.from(document.querySelectorAll("article"))
          .find((item) => item.innerText.includes(${JSON.stringify(entry.incomingName)}));
        const select = row?.querySelector("select");
        const button = Array.from(row?.querySelectorAll("button") ?? [])
          .find((item) => item.innerText.includes("Связать"));
        const multiToggle = row?.querySelector('[role="checkbox"][aria-label^="Связать несколько"]');
        return {
          options: Array.from(select?.options ?? []).map((option) => option.textContent.trim()),
          disabledBeforeSelection: button?.disabled,
          multiToggleUnchecked: multiToggle?.getAttribute("aria-checked") === "false",
        };
      })()`);
      if (multiSelect) {
        assert.equal(rowState.multiToggleUnchecked, true, "multi-link is off by default");
      } else {
        assert.ok(rowState.options.some((option) => option.includes(candidateName)), `${entry.type} candidates appear in the UI`);
        assert.equal(rowState.options.length, 3, `${entry.type} UI shows only its matching-ИНН candidates and placeholder`);
      }
      assert.equal(rowState.disabledBeforeSelection, true, "linking requires an explicit candidate selection");

      if (multiSelect) {
        await cdp.evaluate(`(() => {
          const row = Array.from(document.querySelectorAll("article"))
            .find((item) => item.innerText.includes(${JSON.stringify(entry.incomingName)}));
          row.querySelector('[role="checkbox"][aria-label^="Связать несколько"]').click();
        })()`);
        await waitFor(
          cdp,
          `Array.from(document.querySelectorAll("article"))
            .find((item) => item.innerText.includes(${JSON.stringify(entry.incomingName)}))
            ?.querySelectorAll('[role="checkbox"][aria-label^="Выбрать запись"]').length === 2`,
          `${entry.type} multi-select appears after enabling the option`,
        );
        await cdp.evaluate(`(() => {
          const row = Array.from(document.querySelectorAll("article"))
            .find((item) => item.innerText.includes(${JSON.stringify(entry.incomingName)}));
          const boxes = row.querySelectorAll('[role="checkbox"][aria-label^="Выбрать запись"]');
          boxes[0].click();
        })()`);
        await waitFor(
          cdp,
          `(() => {
            const row = Array.from(document.querySelectorAll("article"))
              .find((item) => item.innerText.includes(${JSON.stringify(entry.incomingName)}));
            return Array.from(row?.querySelectorAll("button") ?? [])
              .find((button) => button.innerText.includes("Связать"))?.disabled === true;
          })()`,
          `${entry.type} multi-link remains disabled with one selected record`,
        );
        await cdp.evaluate(`(() => {
          const row = Array.from(document.querySelectorAll("article"))
            .find((item) => item.innerText.includes(${JSON.stringify(entry.incomingName)}));
          row.querySelectorAll('[role="checkbox"][aria-label^="Выбрать запись"]')[1].click();
        })()`);
      } else {
        await cdp.evaluate(`(() => {
          const row = Array.from(document.querySelectorAll("article"))
            .find((item) => item.innerText.includes(${JSON.stringify(entry.incomingName)}));
          const select = row.querySelector("select");
          Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, ${JSON.stringify(targetId)});
          select.dispatchEvent(new Event("change", { bubbles: true }));
        })()`);
      }
      await waitFor(
        cdp,
        `(() => {
          const row = Array.from(document.querySelectorAll("article"))
            .find((item) => item.innerText.includes(${JSON.stringify(entry.incomingName)}));
          return Array.from(row?.querySelectorAll("button") ?? [])
            .find((button) => button.innerText.includes("Связать"))?.disabled === false;
        })()`,
        `${entry.type} link button enabled after choosing a candidate`,
      );
      await cdp.evaluate(`(() => {
        const row = Array.from(document.querySelectorAll("article"))
          .find((item) => item.innerText.includes(${JSON.stringify(entry.incomingName)}));
        Array.from(row.querySelectorAll("button")).find((button) => button.innerText.includes("Связать")).click();
      })()`);
      await waitFor(
        cdp,
        `!Array.from(document.querySelectorAll("article"))
          .some((item) => item.innerText.includes(${JSON.stringify(entry.incomingName)}))`,
        `${entry.type} conflict removed after linking`,
      );
    }

    await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
    await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape" });
    const linkedEntities = await Promise.all(types.map(async ({ table, inn }) => {
      const result = await pool.query(`SELECT id, id_1c, integration_mapping_id FROM ${table} WHERE inn = $1 ORDER BY name`, [inn]);
      return result.rows;
    }));
    for (let index = 0; index < types.length; index += 1) {
      assert.equal(linkedEntities[index].length, 2, "linking preserves both local duplicate records");
      if (types[index].type === "supplier") {
        assert.ok(linkedEntities[index].every((row) => row.integration_mapping_id), "multi-linked supplier rows reference the shared mapping");
        assert.equal(new Set(linkedEntities[index].map((row) => row.integration_mapping_id)).size, 1);
        assert.equal(linkedEntities[index].filter((row) => row.id_1c === id1c).length, 1, "only one supplier retains the unique direct Id_1c");
      } else {
        assert.equal(linkedEntities[index][1].id, candidateIds.get(types[index].type)[1]);
        assert.equal(linkedEntities[index][1].id_1c, id1c);
        assert.equal(linkedEntities[index][0].id_1c, null);
      }
    }
    await waitFor(
      cdp,
      `document.body.innerText.includes("Общие связи контрагентов")`,
      "the shared-link summary",
    );
    const sharedLinkPageState = await cdp.evaluate(`fetch("/api/admin/integrations/1c/counterparty-links")
      .then(async (response) => ({ status: response.status, groups: (await response.json()).groups ?? [] }))`);
    assert.equal(sharedLinkPageState.status, 200, "the shared-link manager API is available in the admin UI");
    const expectedSupplierMemberNames = [
      `Кандидат A supplier ${suffix}`,
      `Кандидат B supplier ${suffix}`,
    ];
    assert.ok(sharedLinkPageState.groups.some((group) =>
      group.type === "supplier" && group.id1c === id1c &&
      expectedSupplierMemberNames.every((name) => group.members.some((member) => member.name === name)),
    ), "the admin API lists the selected shared supplier group");
    await cdp.evaluate(`document.querySelector('[data-testid="button-open-counterparty-links-dialog"]')?.click()`);
    await waitFor(
      cdp,
      `Boolean(document.querySelector('[aria-label=${JSON.stringify(`ID 1С группы ${id1c}`)}]')) &&
       document.body.innerText.includes(${JSON.stringify(`Кандидат A supplier ${suffix}`)}) &&
       document.body.innerText.includes(${JSON.stringify(`Кандидат B supplier ${suffix}`)})`,
      "the shared-link manager to show the linked group",
    );
    const primarySupplier = linkedEntities[0].find((row) => row.id_1c === id1c);
    assert.ok(primarySupplier, "one local supplier is the concrete owner of the 1C group");
    const supplierNames = await pool.query(
      "SELECT id, name FROM suppliers WHERE integration_mapping_id = (SELECT integration_mapping_id FROM suppliers WHERE id = $1) ORDER BY name",
      [primarySupplier.id],
    );
    const insertedContract = await pool.query(
      `INSERT INTO counterparty_contracts
         (id_1c, counterparty_id_1c, counterparty_type, integration_status,
          contract_name, contract_number, contract_date, supplier_id)
       VALUES ($1, $2, 'supplier', 'active', $3, $4, '2026-11-19', $5)
       RETURNING id`,
      [contractId1c, id1c, `UI shared contract ${suffix}`, `UI-SG-${suffix}`, primarySupplier.id],
    );
    await pool.query(
      `INSERT INTO counterparty_contracts (contract_name, contract_number, contract_date, supplier_id)
       VALUES ($1, $2, '2026-11-19', $3)`,
      [`Unrelated local contract ${suffix}`, `UI-LOCAL-${suffix}`, primarySupplier.id],
    );
    const orphanContract = await pool.query(
      `INSERT INTO counterparty_contracts
         (id_1c, counterparty_id_1c, counterparty_type, integration_status,
          contract_name, contract_number, contract_date)
        VALUES ($1, $2, 'supplier', 'active', $3, NULL, NULL)
       RETURNING id`,
      [orphanContractId1c, orphanCounterpartyId1c, `UI contract with missing party ${suffix}`],
    );
    const sharedContractId = insertedContract.rows[0].id;
    const contractResponse = await cdp.evaluate(
      `fetch("/api/contracts").then(async (response) => ({ status: response.status, data: await response.json() }))`,
    );
    assert.equal(contractResponse.status, 200);
    const contractRecords = contractResponse.data.filter((item) => item.id === sharedContractId);
    assert.equal(contractRecords.length, 1, "one 1C contract is returned once for the whole local group");
    assert.deepEqual(
      new Set(contractRecords[0].counterpartyGroupNames),
      new Set(supplierNames.rows.map((row) => row.name)),
      "the contract response contains every local group name",
    );
    await cdp.evaluate(`(() => {
      window.history.pushState({}, "", "/directories?tab=contracts");
      window.dispatchEvent(new PopStateEvent("popstate"));
    })()`);
    await waitFor(cdp, `Boolean(document.querySelector('[data-testid="contract-row-${sharedContractId}"]'))`, "shared contract row in the directory");
    await waitFor(cdp, `Boolean(document.querySelector('[data-testid="contract-row-${orphanContract.rows[0].id}"]'))`, "contract row with a missing 1C counterparty");
    const visibleContract = await cdp.evaluate(`(() => {
      const rows = document.querySelectorAll('[data-testid="contract-row-${sharedContractId}"]');
      return { count: rows.length, rowText: rows[0]?.innerText ?? "", groupText: rows[0]?.parentElement?.innerText ?? "" };
    })()`);
    assert.equal(visibleContract.count, 1, "the contract directory renders one row for the shared contract");
    assert.ok(visibleContract.groupText.includes("Общая группа 1С"));
    for (const row of supplierNames.rows) assert.ok(visibleContract.groupText.includes(row.name), `group name ${row.name} appears in the counterparty group`);
    const visibleOrphanContract = await cdp.evaluate(`(() => {
      const row = document.querySelector('[data-testid="contract-row-${orphanContract.rows[0].id}"]');
      return row?.parentElement?.innerText ?? "";
    })()`);
    assert.ok(visibleOrphanContract.includes("Не найден в приложении"));
    assert.ok(visibleOrphanContract.includes(`Id_1c: ${orphanCounterpartyId1c}`));
    assert.ok(visibleOrphanContract.includes("№ не указан"), "the directory identifies a missing contract number");
    assert.ok(visibleOrphanContract.includes("—"), "the directory shows a placeholder for the missing date");
    const secondGroupName = supplierNames.rows.find((row) => row.id !== primarySupplier.id).name;
    await cdp.evaluate(`(() => {
      const input = document.querySelector('[aria-label="Поиск договоров"]');
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      setValue.call(input, ${JSON.stringify(secondGroupName)});
      input.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await waitFor(
      cdp,
      `document.querySelectorAll('[data-testid^="contract-row-"]').length === 1`,
      "search to filter out unrelated contracts by a secondary local group name",
    );
    const searchedRows = await cdp.evaluate(
      `Array.from(document.querySelectorAll('[data-testid^="contract-row-"]')).map((row) => row.dataset.testid)`,
    );
    assert.deepEqual(searchedRows, [`contract-row-${sharedContractId}`], "search by any local group name finds the single shared contract row");
    const numberMissingContract = await pool.query(
      `INSERT INTO counterparty_contracts
         (id_1c, counterparty_id_1c, counterparty_type, integration_status,
          contract_name, contract_number, contract_date, supplier_id)
        VALUES ($1, $2, 'supplier', 'active', $3, NULL, '2026-11-20', $4)
       RETURNING id`,
      [numberMissingContractId1c, id1c, `UI missing-number contract ${suffix}`, primarySupplier.id],
    );
    const dateMissingContract = await pool.query(
      `INSERT INTO counterparty_contracts
         (id_1c, counterparty_id_1c, counterparty_type, integration_status,
          contract_name, contract_number, contract_date, supplier_id)
        VALUES ($1, $2, 'supplier', 'active', $3, $4, NULL, $5)
       RETURNING id`,
      [dateMissingContractId1c, id1c, `UI missing-date contract ${suffix}`, `UI-DATE-${suffix}`, primarySupplier.id],
    );
    await cdp.send("Page.reload");
    await waitFor(
      cdp,
      `Boolean(document.querySelector('[data-testid="contract-row-${numberMissingContract.rows[0].id}"]')) &&
       Boolean(document.querySelector('[data-testid="contract-row-${dateMissingContract.rows[0].id}"]'))`,
      "new contracts to load in the directory",
    );
    await cdp.evaluate(`(() => {
      const input = document.querySelector('[aria-label="Поиск договоров"]');
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      setValue.call(input, "");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await selectContractOption(cdp, "select-contract-details-filter", "Без номера");
    await waitFor(
      cdp,
      `document.querySelector('[data-testid="contract-count"]')?.innerText.toLocaleLowerCase().includes("из 2")`,
      "the missing-number filter results",
    );
    let filteredContractRows = await cdp.evaluate(
      `Array.from(document.querySelectorAll('[data-testid^="contract-row-"]')).map((row) => row.dataset.testid).sort()`,
    );
    assert.deepEqual(filteredContractRows, [
      `contract-row-${numberMissingContract.rows[0].id}`,
      `contract-row-${orphanContract.rows[0].id}`,
    ].sort(), "the missing-number filter includes records with a numberless contract");
    await selectContractOption(cdp, "select-contract-details-filter", "Без даты");
    await waitFor(
      cdp,
      `document.querySelector('[data-testid="contract-count"]')?.innerText.toLocaleLowerCase().includes("из 2") &&
       Boolean(document.querySelector('[data-testid="contract-row-${dateMissingContract.rows[0].id}"]'))`,
      "the missing-date filter results",
    );
    filteredContractRows = await cdp.evaluate(
      `Array.from(document.querySelectorAll('[data-testid^="contract-row-"]')).map((row) => row.dataset.testid).sort()`,
    );
    assert.deepEqual(filteredContractRows, [
      `contract-row-${dateMissingContract.rows[0].id}`,
      `contract-row-${orphanContract.rows[0].id}`,
    ].sort(), "the missing-date filter includes records with a dateless contract");
    await selectContractOption(cdp, "select-contract-details-filter", "Без номера и даты");
    await waitFor(
      cdp,
      `document.querySelector('[data-testid="contract-count"]')?.innerText.toLocaleLowerCase().includes("из 1") &&
       Boolean(document.querySelector('[data-testid="contract-row-${orphanContract.rows[0].id}"]'))`,
      "the both-details-missing result",
    );
    filteredContractRows = await cdp.evaluate(
      `Array.from(document.querySelectorAll('[data-testid^="contract-row-"]')).map((row) => row.dataset.testid)`,
    );
    assert.deepEqual(filteredContractRows, [`contract-row-${orphanContract.rows[0].id}`], "the both-missing filter requires both contract details to be absent");
    await selectContractOption(cdp, "select-contract-details-filter", "Без номера или даты");
    await cdp.evaluate(`(() => {
      const input = document.querySelector('[aria-label="Поиск договоров"]');
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      setValue.call(input, ${JSON.stringify(`UI contract with missing party ${suffix}`)});
      input.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await selectContractOption(cdp, "select-contract-record-type", "Основные договоры");
    await selectContractOption(cdp, "select-contract-party-type", "Поставщики");
    await waitFor(
      cdp,
      `document.querySelector('[data-testid="contract-row-${orphanContract.rows[0].id}"]') &&
       document.querySelectorAll('[data-testid^="contract-row-"]').length === 1`,
      "the missing-details filter to work with search, record type, and counterparty type",
    );
    filteredContractRows = await cdp.evaluate(
      `Array.from(document.querySelectorAll('[data-testid^="contract-row-"]')).map((row) => row.dataset.testid)`,
    );
    assert.deepEqual(filteredContractRows, [`contract-row-${orphanContract.rows[0].id}`], "all contract filters apply together");

    const pagedContractPrefix = `UI paged fixture ${suffix}`;
    await pool.query(
      `INSERT INTO counterparty_contracts
         (contract_name, contract_number, contract_date, supplier_id)
       SELECT $2 || ' ' || lpad(number::text, 3, '0'),
              lpad(number::text, 3, '0'), '1900-01-01', $1
       FROM generate_series(1, 99) AS number`,
      [primarySupplier.id, pagedContractPrefix],
    );
    const pagedParent = await pool.query(
      `INSERT INTO counterparty_contracts
         (contract_name, contract_number, contract_date, supplier_id)
       VALUES ($1, '100', '1900-01-01', $2)
       RETURNING id`,
      [`${pagedContractPrefix} 100 parent`, primarySupplier.id],
    );
    const pagedAppendix = await pool.query(
      `INSERT INTO counterparty_contracts
         (contract_name, contract_number, contract_date, supplier_id, parent_contract_id)
       VALUES ($1, '101', '1900-01-01', $2, $3)
       RETURNING id`,
      [`${pagedContractPrefix} 101 appendix`, primarySupplier.id, pagedParent.rows[0].id],
    );
    await pool.query(
      `INSERT INTO counterparty_contracts
         (contract_name, contract_number, contract_date, supplier_id)
       SELECT $2 || ' ' || lpad(number::text, 3, '0'),
              lpad(number::text, 3, '0'), '1900-01-01', $1
       FROM generate_series(102, 205) AS number`,
      [primarySupplier.id, pagedContractPrefix],
    );
    await cdp.evaluate(`(() => {
      const input = document.querySelector('[aria-label="Поиск договоров"]');
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      setValue.call(input, ${JSON.stringify(pagedContractPrefix)});
      input.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await selectContractOption(cdp, "select-contract-details-filter", "Все реквизиты");
    await selectContractOption(cdp, "select-contract-record-type", "Договоры и приложения");
    await selectContractOption(cdp, "select-contract-party-type", "Все контрагенты");
    await waitFor(
      cdp,
      `document.querySelector('[data-testid="contract-count"]')?.innerText.toLocaleLowerCase().includes("100 из 205") &&
       document.querySelectorAll('[data-testid^="contract-row-"]').length === 100`,
      "the first 100 matching contracts and total count",
    );
    assert.ok(
      await cdp.evaluate(`Boolean(document.querySelector('[data-testid="contract-row-${pagedParent.rows[0].id}"]'))`),
      "the parent at the end of the first page appears",
    );
    assert.equal(
      await cdp.evaluate(`Boolean(document.querySelector('[data-testid="contract-row-${pagedAppendix.rows[0].id}"]'))`),
      false,
      "the appendix starts on the next page",
    );
    const parentAppendixLabel = await cdp.evaluate(
      `document.querySelector('[data-testid="contract-row-${pagedParent.rows[0].id}"]')?.innerText`,
    );
    assert.ok(parentAppendixLabel.includes("1 прил."), "the parent shows its appendix count across page boundaries");
    await cdp.evaluate(`document.querySelector('[data-testid="button-load-more-contracts"]')?.click()`);
    await waitFor(
      cdp,
      `document.querySelector('[data-testid="contract-count"]')?.innerText.toLocaleLowerCase().includes("200 из 205") &&
       document.querySelectorAll('[data-testid^="contract-row-"]').length === 200`,
      "the second page without repeating the parent row",
    );
    const pageBoundaryRows = await cdp.evaluate(`(() => {
      const rows = Array.from(document.querySelectorAll('[data-testid^="contract-row-"]'));
      return {
        parentCount: rows.filter((row) => row.dataset.testid === ${JSON.stringify(`contract-row-${pagedParent.rows[0].id}`)}).length,
        appendixIndex: rows.findIndex((row) => row.dataset.testid === ${JSON.stringify(`contract-row-${pagedAppendix.rows[0].id}`)}),
        parentIndex: rows.findIndex((row) => row.dataset.testid === ${JSON.stringify(`contract-row-${pagedParent.rows[0].id}`)}),
      };
    })()`);
    assert.equal(pageBoundaryRows.parentCount, 1, "context rows do not duplicate a parent already loaded");
    assert.ok(pageBoundaryRows.parentIndex < pageBoundaryRows.appendixIndex, "the parent remains above its appendix");
    await cdp.evaluate(`document.querySelector('[data-testid="button-load-more-contracts"]')?.click()`);
    await waitFor(
      cdp,
      `document.querySelector('[data-testid="contract-count"]')?.innerText.toLocaleLowerCase().includes("205 из 205") &&
       document.querySelectorAll('[data-testid^="contract-row-"]').length === 205 &&
       !document.querySelector('[data-testid="button-load-more-contracts"]')`,
      "the final page with all 205 unique contracts",
    );
    await cdp.evaluate(`(() => {
      const input = document.querySelector('[aria-label="Поиск договоров"]');
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      setValue.call(input, ${JSON.stringify(`${pagedContractPrefix} 205`)});
      input.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await waitFor(
      cdp,
      `document.querySelectorAll('[data-testid^="contract-row-"]').length === 1`,
      "searching a contract beyond the first 100 results",
    );
    const lastPagedContract = await cdp.evaluate(
      `Array.from(document.querySelectorAll('[data-testid^="contract-row-"]')).map((row) => row.innerText)`,
    );
    assert.ok(lastPagedContract[0]?.includes(`${pagedContractPrefix} 205`));

    const linkedWarehouseName = `UI warehouse ${suffix}`;
    const linkedEquipmentName = `UI mobile tank ${suffix}`;
    const warehouseCreate = await cdp.evaluate(`fetch("/api/warehouses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: ${JSON.stringify(JSON.stringify({
        name: linkedWarehouseName,
        id1c: warehouseId1c,
        warehouseType: "stationary_warehouse",
        responsiblePersonName: "UI Test",
        responsiblePersonPosition: "Operator",
        bases: [],
      }))},
    }).then(async (response) => ({ status: response.status, data: await response.json() }))`);
    assert.equal(warehouseCreate.status, 201, JSON.stringify(warehouseCreate.data));
    const equipmentCreate = await cdp.evaluate(`fetch("/api/warehouses-equipment", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: ${JSON.stringify(JSON.stringify({ name: linkedEquipmentName, id1c: equipmentId1c }))},
    }).then(async (response) => ({ status: response.status, data: await response.json() }))`);
    assert.equal(equipmentCreate.status, 201, JSON.stringify(equipmentCreate.data));

    await cdp.evaluate(`(() => {
      window.history.pushState({}, "", "/warehouses");
      window.dispatchEvent(new PopStateEvent("popstate"));
    })()`);
    await waitFor(
      cdp,
      `document.body.innerText.includes(${JSON.stringify(linkedWarehouseName)}) &&
       document.body.innerText.includes("Стационарный склад")`,
      "synced warehouse card with its type",
    );
    const warehouseBadgeLabel = await cdp.evaluate(
      `document.querySelector('[aria-label=${JSON.stringify(`Синхронизировано с 1С. ID: ${warehouseId1c}`)}]')?.getAttribute("aria-label")`,
    );
    assert.equal(warehouseBadgeLabel, `Синхронизировано с 1С. ID: ${warehouseId1c}`);

    await cdp.evaluate(`(() => {
      window.history.pushState({}, "", "/lik/equipment");
      window.dispatchEvent(new PopStateEvent("popstate"));
    })()`);
    await waitFor(
      cdp,
      `document.body.innerText.includes(${JSON.stringify(linkedEquipmentName)}) &&
       Boolean(document.querySelector('[aria-label="Синхронизировано с 1С"]')) &&
       !document.querySelector('[aria-label^="Синхронизировано с 1С. ID:"]')`,
      "refueling equipment card without exposing its 1C ID",
    );

    await openSupplierEditDialog(cdp, linkHistoryEntityId);
    await waitFor(
      cdp,
      `document.body.innerText.includes("Нет истории связей.")`,
      "an explicit empty-history state",
    );
    const historyWrites = await cdp.evaluate(`(async () => {
      const url = ${JSON.stringify(`/api/admin/integrations/1c/counterparty-links/supplier/${linkHistoryEntityId}`)};
      const statuses = [];
      for (const id1c of [${JSON.stringify(linkHistoryId1c)}, null, ${JSON.stringify(linkHistoryId1c)}]) {
        const response = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ id1c }),
        });
        statuses.push(response.status);
      }
      return statuses;
    })()`);
    assert.deepEqual(historyWrites, [200, 200, 200], "the UI session can assign, remove, and restore the same 1C ID");
    await pool.query(
      `INSERT INTO integration_change_logs
         (request_id, entity_type, entity_id, id_1c, operation, outcome, old_data, new_data, created_at)
       SELECT gen_random_uuid(), 'supplier', $1, $2, 'admin_link', 'updated',
              jsonb_build_object('id_1c', $2::text, 'integration_mapping_id', null),
              jsonb_build_object('id_1c', $2::text, 'integration_mapping_id', null),
              now() + n * interval '1 millisecond'
       FROM generate_series(1, 102) AS n`,
      [linkHistoryEntityId, linkHistoryId1c],
    );
    await cdp.send("Page.reload");
    await waitFor(cdp, `Boolean(document.querySelector("main"))`, "counterparty list after ID changes");
    await openSupplierEditDialog(cdp, linkHistoryEntityId);
    await waitFor(
      cdp,
      `document.querySelectorAll('[aria-label="История связей с 1С"] li').length === 1 &&
       Boolean(document.querySelector('[data-testid="button-show-full-link-history"]'))`,
      "latest event and compact full-history control",
    );
    const linkHistoryText = await cdp.evaluate(
      `document.querySelector('[aria-label="История связей с 1С"]')?.innerText`,
    );
    assert.ok(linkHistoryText.includes(linkHistoryId1c), "history shows the reassigned ID");
    assert.equal(linkHistoryText.includes("Нет связи"), false, "older events are hidden from the compact preview");
    assert.equal(linkHistoryText.includes("временно недоступна"), false, "valid history is not shown as a load error");
    await cdp.evaluate(`document.querySelector('[data-testid="button-show-full-link-history"]')?.click()`);
    await waitFor(
      cdp,
      `document.querySelectorAll('[data-testid="full-link-history-list"] [data-testid="counterparty-link-history-entry"]').length === 100`,
      "the first page of full history",
    );
    await cdp.evaluate(`document.querySelector('[data-testid="button-load-more-link-history"]')?.click()`);
    await waitFor(
      cdp,
      `document.querySelectorAll('[data-testid="full-link-history-list"] [data-testid="counterparty-link-history-entry"]').length === 105`,
      "all history entries after loading the next page",
    );
    const fullHistoryText = await cdp.evaluate(
      `Array.from(document.querySelectorAll('[role="dialog"]'))
        .find((dialog) => dialog.innerText.includes("Полная история связей с 1С"))?.innerText`,
    );
    assert.ok(fullHistoryText.includes("Нет связи"), "the full history includes the deleted ID transition");
    assert.ok(fullHistoryText.includes("Показано 105 из 105 событий"), "the dialog reports loaded and total history");

    assert.deepEqual(failures, []);
  } finally {
    stopListening();
    cdp.close();
    await stopBrowser();
  }
});
