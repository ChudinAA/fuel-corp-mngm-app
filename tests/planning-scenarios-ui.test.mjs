import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import pg from "pg";
import WebSocket from "ws";
import { skipFirstRunOnboarding } from "./helpers/skip-first-run-onboarding.mjs";

const { Pool } = pg;
const baseUrl = process.env.E2E_BASE_URL;
let pool;
let browser;
let profileDir;
let cdp;
let permissionTestUserId = null;
let permissionTestOriginalRoleId = null;
let permissionTestRoleId = null;

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

after(async () => {
  cdp?.close();
  if (browser && browser.exitCode === null && browser.signalCode === null) {
    try {
      process.kill(-browser.pid, "SIGTERM");
    } catch {
      browser.kill("SIGTERM");
    }
    await Promise.race([
      new Promise((resolve) => browser.once("exit", resolve)),
      delay(3_000).then(() => {
        try {
          process.kill(-browser.pid, "SIGKILL");
        } catch {
          browser?.kill("SIGKILL");
        }
      }),
    ]);
  }
  if (pool && permissionTestUserId && permissionTestOriginalRoleId) {
    await pool.query("UPDATE users SET role_id = $1 WHERE id = $2", [
      permissionTestOriginalRoleId,
      permissionTestUserId,
    ]);
  }
  if (pool && permissionTestRoleId) {
    await pool.query("DELETE FROM roles WHERE id = $1", [permissionTestRoleId]);
  }
  if (pool) await pool.end();
  if (profileDir) {
    for (let attempt = 0; attempt < 6; attempt += 1) {
      try {
        await rm(profileDir, { recursive: true, force: true });
        break;
      } catch (error) {
        if (!["ENOTEMPTY", "EBUSY", "EPERM"].includes(error.code) || attempt === 5) {
          throw error;
        }
        await delay(250);
      }
    }
  }
});

async function waitFor(predicate, description, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    try {
      last = await cdp.evaluate(`(() => {
        const main = document.querySelector("main");
        return {
          path: location.pathname,
          text: document.body.innerText || main?.innerText || "",
          auth: !!document.querySelector('[data-testid="button-login"]')
        };
      })()`);
      if (await predicate(last)) return last;
    } catch {
      // A route change can temporarily replace the execution context.
    }
    await delay(150);
  }
  throw new Error(`Timed out waiting for ${description}; page state: ${JSON.stringify(last)}`);
}

async function waitForElement(selector, description, absent = false) {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const found = await cdp.evaluate(
      `!!document.querySelector(${JSON.stringify(selector)})`,
    );
    if (found === !absent) return;
    await delay(150);
  }
  throw new Error(`Timed out waiting for ${description}`);
}

async function click(selector, description = selector) {
  const clicked = await cdp.evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    if (!element) return false;
    element.click();
    return true;
  })()`);
  assert.equal(clicked, true, `Could not click ${description}`);
}

async function openScenarioSelector() {
  const focused = await cdp.evaluate(`(() => {
    const trigger = document.querySelector('[data-testid="button-scenario-selector"]');
    if (!trigger) return false;
    trigger.focus();
    return document.activeElement === trigger;
  })()`);
  assert.equal(focused, true, "Could not focus the scenario selector");
  await cdp.send("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    x: 1,
    y: 1,
  });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter" });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter" });
  await waitForElement('[data-testid="scenario-option-default"]', "open scenario selector");
}

async function openSelect(selector, description) {
  const focused = await cdp.evaluate(`(() => {
    const trigger = document.querySelector(${JSON.stringify(selector)});
    if (!trigger) return false;
    trigger.focus();
    return document.activeElement === trigger;
  })()`);
  assert.equal(focused, true, `Could not focus ${description}`);
  await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter" });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter" });
}

async function selectScenario(scenarioId, scenarioName) {
  await openScenarioSelector();
  const option = `[data-testid="scenario-option-${scenarioId}"]`;
  try {
    await waitForElement(option, `scenario option ${scenarioName}`);
  } catch (error) {
    const availableOptions = await cdp.evaluate(`[
      ...document.querySelectorAll('[data-testid^="scenario-option-"]')
    ].map((item) => ({ id: item.getAttribute("data-testid"), name: item.innerText }))`);
    throw new Error(`${error.message}; visible scenario options: ${JSON.stringify(availableOptions)}`);
  }
  const selection = await cdp.evaluate(`(() => {
    const item = document.querySelector(${JSON.stringify(option)});
    const label = item?.querySelector("span");
    if (!label) return { clicked: false, item: item?.outerHTML || null };
    label.click();
    return { clicked: true };
  })()`);
  assert.equal(
    selection.clicked,
    true,
    `Could not select scenario ${scenarioName}: ${JSON.stringify(selection)}`,
  );
  await waitFor(
    async () => await cdp.evaluate(
      `document.querySelector('[data-testid="button-scenario-selector"]')?.innerText.includes(${JSON.stringify(scenarioName)}) || false`,
    ),
    `selected scenario ${scenarioName}`,
  );
}

async function setInput(selector, value) {
  const result = await cdp.evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    if (!element) return false;
    const prototype = element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value").set.call(element, ${JSON.stringify(value)});
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  })()`);
  assert.equal(result, true, `Could not fill ${selector}`);
}

function monthTitle(periodFrom) {
  const [year, month] = periodFrom.split("-").map(Number);
  const names = [
    "январь", "февраль", "март", "апрель", "май", "июнь",
    "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь",
  ];
  return `${names[month - 1]} ${year}`;
}

async function selectCustomMonth(prefix, yearMonth) {
  await click(`[data-testid="button-${prefix}-custom-month"]`, `open ${prefix} custom month picker`);
  const [year, month] = yearMonth.split("-");
  const popover = `[data-testid="popover-${prefix}-custom-month"]`;
  await waitForElement(popover, `${prefix} month and year picker`);
  await setInput(`[data-testid="input-${prefix}-custom-year"]`, String(Number(year)));
  await openSelect(`[data-testid="select-${prefix}-custom-month"]`, `${prefix} month selector`);
  await waitForElement(`[data-testid="option-${prefix}-month-${Number(month)}"]`, "Russian month choice");
  await click(`[data-testid="option-${prefix}-month-${Number(month)}"]`, "select Russian month");
  const pickerText = await cdp.evaluate(
    `document.querySelector(${JSON.stringify(popover)})?.innerText || ""`,
  );
  assert.doesNotMatch(pickerText, /\b(Month|Year)\b/i, "the picker should not show English labels");
  assert.equal(
    await cdp.evaluate(`!!document.querySelector('[data-testid="calendar-${prefix}-custom-month"]')`),
    false,
    "the month picker should not contain day selection",
  );
  await click(`[data-testid="button-${prefix}-apply-custom-month"]`, "apply custom month");
  await waitFor(
    (page) => page.text.includes(`Выбран: ${monthTitle(`${yearMonth}-01`)}`),
    `${prefix} custom month selection`,
  );
}

async function navigate(pathname) {
  await cdp.evaluate(`(() => {
    history.pushState({}, "", ${JSON.stringify(pathname)});
    dispatchEvent(new PopStateEvent("popstate"));
  })()`);
  await waitFor((page) => page.path === pathname && page.text.length > 20, pathname);
}

async function createScenario(name, periodFrom, periodTo) {
  await click('[data-testid="button-add-scenario"]', "add scenario");
  await setInput('[data-testid="input-scenario-name"]', name);
  await click('[data-testid="button-confirm-create-scenario"]', "confirm scenario creation");
  await waitFor(
    (page) => page.text.includes(name),
    `scenario ${name}`,
  );
  const scenarios = await cdp.evaluate(`fetch(
    "/api/planning/scenarios?periodFrom=${periodFrom}&periodTo=${periodTo}"
  ).then((response) => response.json())`);
  const scenario = scenarios.find((item) => item.name === name);
  assert.ok(scenario, `Scenario ${name} was not returned for its month`);
  return scenario.id;
}

async function setAllocatedVolumeAndComment(
  supplierId,
  amount,
  comment,
  periodFrom,
  periodTo,
  scenarioId,
) {
  const volumeButton = `[data-testid="button-edit-allocated-${supplierId}"]`;
  await waitFor(
    async () => await cdp.evaluate(`!!document.querySelector(${JSON.stringify(volumeButton)})`),
    "allocated volume control",
  );
  await click(volumeButton, "edit allocated volume");
  await waitForElement('[data-testid="dialog-allocated-volume"]', "allocated volume dialog");
  const allocatedRequest = `/api/planning/allocated-volumes/by-supplier/${supplierId}?scenarioId=${scenarioId}`;
  await cdp.evaluate(`fetch(${JSON.stringify(allocatedRequest)}).then((response) => response.json())`);
  await delay(300);
  await setInput('[data-testid="input-allocated-volume"]', amount);
  assert.equal(
    await cdp.evaluate(`document.querySelector('[data-testid="input-allocated-volume"]')?.value`),
    amount,
    "allocated volume input did not keep the entered value",
  );
  await click('[data-testid="button-save-allocated-volume"]', "save allocated volume");
  await waitFor(
    (page) => page.text.includes("Выделенный объём сохранён"),
    "allocated volume confirmation",
  );

  const commentButton = `[data-testid="button-comment-${supplierId}-allocatedVolume"]`;
  await click(commentButton, "open scenario comment");
  await waitForElement(
    `[data-testid="textarea-comment-${supplierId}-allocatedVolume"]`,
    "scenario comment field",
  );
  await setInput(`[data-testid="textarea-comment-${supplierId}-allocatedVolume"]`, comment);
  await click(`[data-testid="button-send-comment-${supplierId}-allocatedVolume"]`, "send scenario comment");
  const commentsUrl =
    `/api/planning/comments?entityType=planning_resource&entityId=${supplierId}` +
    `&fieldKey=allocatedVolume&periodFrom=${periodFrom}&periodTo=${periodTo}&scenarioId=${scenarioId}`;
  const commentDeadline = Date.now() + 5_000;
  let comments = [];
  while (Date.now() < commentDeadline) {
    comments = await cdp.evaluate(
      `fetch(${JSON.stringify(commentsUrl)}).then((response) => response.json())`,
    );
    if (comments.some((item) => item.text === comment)) break;
    await delay(100);
  }
  if (!comments.some((item) => item.text === comment)) {
    const rows = await pool.query(
      "SELECT text, period_from::text, period_to::text, scenario_id FROM planning_comments WHERE entity_id = $1 ORDER BY created_at",
      [supplierId],
    );
    assert.fail(`Scenario comment was not persisted in its requested scope: ${JSON.stringify(rows.rows)}`);
  }
  const commentIsVisible = await cdp.evaluate(
    `document.querySelector("main")?.innerText.includes(${JSON.stringify(comment)}) || false`,
  );
  if (!commentIsVisible) {
    await click(`[data-testid="button-comment-${supplierId}-allocatedVolume"]`, "reopen saved comment");
  }
  await waitFor(
    (page) => page.text.includes(comment),
    "saved scenario comment",
  );
}

async function assertVolumeAndComment(supplierId, amount, comment) {
  const volume = await cdp.evaluate(`document.querySelector(
    '[data-testid="text-allocated-volume-${supplierId}"]'
  )?.innerText.trim() || ""`);
  assert.equal(
    Number.parseFloat(volume.replace(",", ".")),
    Number(amount),
    "allocated volume leaked between months or scenarios",
  );

  await click(`[data-testid="button-comment-${supplierId}-allocatedVolume"]`, "open saved comment");
  await waitFor(
    (page) => page.text.includes(comment),
    `comment ${comment}`,
  );
  await click(`[data-testid="button-comment-${supplierId}-allocatedVolume"]`, "close saved comment");
}

async function assertOnlyScenarioComment(supplierId, expectedComment, otherScenarioComment) {
  const popover = `[data-testid="textarea-comment-${supplierId}-allocatedVolume"]`;
  await click(`[data-testid="button-comment-${supplierId}-allocatedVolume"]`, "open scenario comment");
  await waitFor(
    async () => await cdp.evaluate(`(() => {
      const textarea = document.querySelector(${JSON.stringify(popover)});
      const content = textarea?.closest("[data-radix-popper-content-wrapper]")?.innerText || "";
      return content.includes(${JSON.stringify(expectedComment)}) &&
        !content.includes(${JSON.stringify(otherScenarioComment)});
    })()`),
    `only ${expectedComment} in the selected scenario comment`,
  );
  const content = await cdp.evaluate(`document.querySelector(
    ${JSON.stringify(popover)}
  )?.closest("[data-radix-popper-content-wrapper]")?.innerText || ""`);
  assert.ok(content.includes(expectedComment), `selected scenario comment was missing: ${content}`);
  assert.ok(!content.includes(otherScenarioComment), `another scenario's comment leaked: ${content}`);
  await click(`[data-testid="button-comment-${supplierId}-allocatedVolume"]`, "close scenario comment");
}

async function runSelectedScenario(periodFrom) {
  await selectCustomMonth("planning", periodFrom.slice(0, 7));
  await click('[data-testid="button-sync-logistics"]', "start logistics sync");
  await waitFor(
    (page) => page.path === "/logistics-plan" || page.text.includes("Запустить план без записей с контрагентами?"),
    "logistics launch or missing-counterparty warning",
  );
  const warningVisible = await cdp.evaluate(
    `document.querySelector('[role="alertdialog"]')?.innerText.includes("Запустить план без записей с контрагентами?") || false`,
  );
  if (warningVisible) {
    const confirmedMissingCounterparties = await cdp.evaluate(`(() => {
      const action = [...document.querySelectorAll('[role="alertdialog"] button')]
        .find((button) => button.innerText.includes("Запустить без них"));
      action?.click();
      return !!action;
    })()`);
    assert.equal(confirmedMissingCounterparties, true, "the launch warning confirmation button was missing");
    await waitForElement('[role="alertdialog"]', "launch warning close", true);
  }
  await waitFor((page) => page.path === "/logistics-plan", "logistics page after launch", 45_000);
  await waitFor(
    (page) => page.text.includes(`Выбран: ${monthTitle(periodFrom)}`),
    `logistics opened for ${monthTitle(periodFrom)}`,
  );
  await waitForElement('[data-testid="panel-density-confirmation"]', "pending logistics density");
  const inputEnabled = await cdp.evaluate(
    `document.querySelector('[data-testid="input-logistics-average-density"]')?.disabled === false`,
  );
  assert.equal(inputEnabled, true, "an administrator must be able to confirm density by default");
  await click('[data-testid="button-confirm-logistics-density"]', "confirm logistics density");
  await waitForElement('[data-testid="panel-density-confirmation"]', "confirmed density panel to close", true);
}

async function verifyPlanEntryForms(warehouseId, scenarioId, otherScenarioId, month, suffix, legacyDeleteAuditId) {
  await openSelect('[data-testid="tab-warehouses"]', "warehouse plan and actuals");
  await waitForElement(`[data-testid="tab-warehouse-${warehouseId}"]`, "isolated warehouse tab");
  await openSelect(`[data-testid="tab-warehouse-${warehouseId}"]`, "isolated warehouse");
  await waitForElement('[data-testid="button-add-plan-entry"]', "ordinary entry form control");
  for (const type of ["income", "expense"]) {
    await click('[data-testid="button-add-plan-entry"]');
    await waitForElement('[data-testid="dialog-plan-entry"]', "ordinary entry form");
    await click(`[data-testid="radio-type-${type}"]`);
    await setInput('[data-testid="input-plan-entry-volume"]', type === "income" ? "3.25" : "1.5");
    await setInput('[data-testid="input-notes"]', `ordinary-${type}-${suffix}`);
    await click('[data-testid="button-save-plan-entry"]');
    await waitForElement('[data-testid="dialog-plan-entry"]', "saved ordinary entry form", true);
    await click(`[data-testid^="button-quick-add-${type}-"]`, "quick entry form control");
    await waitForElement('[data-testid="dialog-quick-plan"]', "quick entry form");
    await setInput('[data-testid="input-volume-0"]', type === "income" ? "2.75" : "0.5");
    await setInput('[data-testid="textarea-notes-0"]', `quick-${type}-${suffix}`);
    await click('[data-testid="button-save-quick-plan"]');
    await waitForElement('[data-testid="dialog-quick-plan"]', "saved quick entry form", true);
  }
  const rows = (await pool.query(
    "SELECT * FROM plan_entries WHERE warehouse_id = $1 AND deleted_at IS NULL ORDER BY created_at",
    [warehouseId],
  )).rows;
  assert.equal(rows.length, 4, "both forms must persist both income and expense");
  assert.ok(rows.every((row) => row.scenario_id === scenarioId));
  assert.ok(rows.every((row) => new Date(row.date).toISOString().startsWith(month.from.slice(0, 7))));
  assert.equal(rows.filter((row) => row.type === "income").length, 2);
  const scenarios = [null, otherScenarioId];
  for (const scenario of scenarios) {
    const url = `/api/planning/entries?warehouseId=${warehouseId}&dateFrom=${month.from}&dateTo=${month.to}` +
      (scenario ? `&scenarioId=${scenario}` : "");
    const otherRows = await cdp.evaluate(`fetch(${JSON.stringify(url)}).then(r => r.json())`);
    assert.deepEqual(otherRows, [], "form writes must not appear in another scenario");
  }
  await click('[data-testid="button-audit-history"]', "planning history");
  await waitFor(
    async () => await cdp.evaluate(`!!document.querySelector('[data-testid="audit-planning-context"]')`),
    "scenario and month in history",
  );
  const contexts = await cdp.evaluate(`[...document.querySelectorAll('[data-testid="audit-planning-context"]')].map(e => e.innerText)`);
  assert.ok(contexts.some((text) => text.includes(month.from.slice(0, 7).split("-").reverse().join("."))));
  await waitForElement(
    `[data-testid="audit-entry-${legacyDeleteAuditId}"]`,
    "legacy deletion in planning history",
  );
  const restoreAction = await cdp.evaluate(`document.querySelector(
    '[data-testid="audit-entry-${legacyDeleteAuditId}"] button'
  )?.innerText || ""`);
  assert.ok(restoreAction.includes("Восстановить"), "planning history should offer safe restoration");
  await click(
    `[data-testid="button-audit-rollback-${legacyDeleteAuditId}"]`,
    "open legacy restoration confirmation",
  );
  await waitForElement('[role="alertdialog"]', "legacy restoration confirmation");
  const restoreWarning = await cdp.evaluate(
    `document.querySelector('[role="alertdialog"]')?.innerText || ""`,
  );
  assert.ok(restoreWarning.includes("восстановлена"), "restore confirmation should describe the action");
  await click('[data-testid="button-confirm-audit-rollback"]', "confirm legacy restoration");
  await waitFor((page) => page.text.includes("Удаление отменено"), "legacy scenario restoration");
  await waitFor(
    async () => await cdp.evaluate(`document.querySelector(
      '[data-testid="audit-entry-${legacyDeleteAuditId}"]'
    )?.innerText.includes("Откат выполнен") || false`),
    "restored deletion history marker",
  );
  const closedHistory = await cdp.evaluate(`(() => {
    const closeLabel = [...document.querySelectorAll("button span")]
      .find((element) => element.innerText === "Close");
    closeLabel?.parentElement?.click();
    return !!closeLabel;
  })()`);
  assert.equal(closedHistory, true, "history close control was missing");
  await waitForElement('[data-testid="audit-planning-context"]', "history closed", true);
  await openSelect('[data-testid="tab-volumes"]', "volumes");
}

test("browser keeps monthly scenarios and comments separate and cancels the active plan", async () => {
  assert.ok(baseUrl, "E2E_BASE_URL is required");
  assert.ok(process.env.E2E_ADMIN_EMAIL, "E2E_ADMIN_EMAIL is required");
  assert.ok(process.env.E2E_ADMIN_PASSWORD, "E2E_ADMIN_PASSWORD is required");

  let login = await fetch(new URL("/api/auth/login", baseUrl), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: process.env.E2E_ADMIN_EMAIL,
      password: process.env.E2E_ADMIN_PASSWORD,
    }),
  });
  if (login.status !== 200) {
    const registration = await fetch(new URL("/api/auth/register", baseUrl), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: process.env.E2E_ADMIN_EMAIL,
        password: process.env.E2E_ADMIN_PASSWORD,
        confirmPassword: process.env.E2E_ADMIN_PASSWORD,
        firstName: "Scenario",
        lastName: "UI",
      }),
    });
    assert.equal(registration.status, 201, "could not create the generated isolated test account");
    login = await fetch(new URL("/api/auth/login", baseUrl), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: process.env.E2E_ADMIN_EMAIL,
        password: process.env.E2E_ADMIN_PASSWORD,
      }),
    });
  }
  assert.equal(login.status, 200, "generated isolated test account could not log in");
  await skipFirstRunOnboarding(baseUrl, {
    email: process.env.E2E_ADMIN_EMAIL,
    password: process.env.E2E_ADMIN_PASSWORD,
  });

  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const suffix = randomUUID();
  const supplierName = `scenario-ui-${suffix}`;
  const supplierId = (
    await pool.query(
      "INSERT INTO suppliers (name) VALUES ($1) RETURNING id",
      [supplierName],
    )
  ).rows[0].id;
  await pool.query("INSERT INTO planning_resources (supplier_id) VALUES ($1)", [supplierId]);
  const warehouseId = (await pool.query(
    "INSERT INTO warehouses (name, current_balance_tonnes, average_cost_per_tonne, pvkj_balance_tonnes, pvkj_average_cost_per_tonne) VALUES ($1, 0, 0, 0, 0) RETURNING id",
    [`scenario-ui-warehouse-${suffix}`],
  )).rows[0].id;
  const carrierId = (await pool.query(
    "INSERT INTO logistics_carriers (name) VALUES ($1) RETURNING id",
    [`scenario-ui-carrier-${suffix}`],
  )).rows[0].id;
  const transportUnitId = (await pool.query(
    "INSERT INTO logistics_transport_units (carrier_id, is_active) VALUES ($1, true) RETURNING id",
    [carrierId],
  )).rows[0].id;

  profileDir = await mkdtemp(path.join(os.tmpdir(), "planning-scenario-ui-"));
  const chromium = process.env.CHROMIUM_PATH || "/repl/tools/bin/chromium";
  browser = spawn(chromium, [
    "--headless=new",
    "--no-sandbox",
    "--disable-setuid-sandbox",
    "--disable-dev-shm-usage",
    "--disable-gpu",
    "--remote-debugging-address=127.0.0.1",
    "--remote-debugging-port=0",
    `--user-data-dir=${profileDir}`,
    "about:blank",
  ], { stdio: "ignore", detached: true });

  const portFile = path.join(profileDir, "DevToolsActivePort");
  const deadline = Date.now() + 15_000;
  let port;
  while (Date.now() < deadline) {
    try {
      port = Number((await readFile(portFile, "utf8")).split(/\r?\n/)[0]);
      if (port > 0) break;
    } catch {
      if (browser.exitCode !== null) throw new Error("Chromium exited before DevTools became available.");
      await delay(100);
    }
  }
  assert.ok(port, "Chromium did not expose its DevTools port");

  let target;
  while (Date.now() < deadline && !target) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      target = (await response.json()).find((item) => item.type === "page" && item.url === "about:blank");
    } catch {
      await delay(100);
    }
  }
  assert.ok(target, "Chromium did not expose an app page");

  const socket = new WebSocket(target.webSocketDebuggerUrl);
  const pending = new Map();
  let nextId = 0;
  await new Promise((resolve, reject) => {
    socket.once("open", resolve);
    socket.once("error", reject);
    setTimeout(() => reject(new Error("Timed out connecting to Chromium.")), 10_000);
  });
  socket.on("message", (raw) => {
    const message = JSON.parse(raw.toString());
    const request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id);
    message.error ? request.reject(new Error(message.error.message)) : request.resolve(message.result);
  });
  cdp = {
    send(method, params = {}) {
      const id = ++nextId;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        socket.send(JSON.stringify({ id, method, params }));
      });
    },
    async evaluate(expression) {
      const result = await this.send("Runtime.evaluate", {
        expression,
        awaitPromise: true,
        returnByValue: true,
      });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      return result.result?.value;
    },
    close() { socket.close(); },
  };

  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Page.navigate", { url: new URL("/auth", baseUrl).toString() });
  await waitFor((page) => page.auth, "test login form", 45_000);
  await cdp.evaluate(`(() => {
    const email = document.querySelector('[data-testid="input-email"]');
    const password = document.querySelector('[data-testid="input-password"]');
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    set.call(email, ${JSON.stringify(process.env.E2E_ADMIN_EMAIL)});
    email.dispatchEvent(new Event("input", { bubbles: true }));
    set.call(password, ${JSON.stringify(process.env.E2E_ADMIN_PASSWORD)});
    password.dispatchEvent(new Event("input", { bubbles: true }));
    document.querySelector('[data-testid="button-login"]').click();
  })()`);
  await waitFor((page) => !page.auth && page.text.length > 20, "test login", 30_000);
  await cdp.send("Page.navigate", { url: new URL("/planning", baseUrl).toString() });
  await waitFor((page) => page.path === "/planning" && page.text.includes("Планирование"), "planning page");

  const monthData = (offset) => {
    const date = new Date();
    date.setDate(1);
    date.setMonth(date.getMonth() + offset);
    const year = date.getFullYear();
    const month = date.getMonth();
    const from = `${year}-${String(month + 1).padStart(2, "0")}-01`;
    const to = `${year}-${String(month + 1).padStart(2, "0")}-${String(new Date(year, month + 1, 0).getDate()).padStart(2, "0")}`;
    return { from, to };
  };
  const monthA = monthData(-2);
  const monthB = monthData(-1);
  const scenarioAName = `Scenario A ${suffix.slice(0, 8)}`;
  const scenarioA2Name = `Scenario A2 ${suffix.slice(0, 8)}`;
  const scenarioBName = `Scenario B ${suffix.slice(0, 8)}`;
  const commentA = `Comment A ${suffix.slice(0, 8)}`;
  const commentA2 = `Comment A2 ${suffix.slice(0, 8)}`;
  const commentB = `Comment B ${suffix.slice(0, 8)}`;
  const account = await pool.query(
    "SELECT id, role_id FROM users WHERE lower(email) = lower($1)",
    [process.env.E2E_ADMIN_EMAIL],
  );
  assert.equal(account.rowCount, 1, "could not find the isolated administrator");
  const legacyToDelete = (await pool.query(
    "INSERT INTO planning_scenarios (name, created_by_id) VALUES ($1, $2) RETURNING id",
    [`Legacy delete ${suffix.slice(0, 8)}`, account.rows[0].id],
  )).rows[0];
  const legacyProtected = (await pool.query(
    "INSERT INTO planning_scenarios (name, created_by_id) VALUES ($1, $2) RETURNING id",
    [`Legacy protected ${suffix.slice(0, 8)}`, account.rows[0].id],
  )).rows[0];

  await selectCustomMonth("planning", monthA.from.slice(0, 7));
  await openScenarioSelector();
  await waitForElement(
    `[data-testid="scenario-option-${legacyToDelete.id}"]`,
    "legacy scenario in the month list",
  );
  await waitForElement(
    `[data-testid="button-delete-scenario-${legacyToDelete.id}"]`,
    "administrator legacy delete action",
  );
  await click(
    `[data-testid="button-delete-scenario-${legacyToDelete.id}"]`,
    "delete legacy scenario",
  );
  await waitForElement('[role="alertdialog"]', "legacy deletion confirmation");
  const legacyWarning = await cdp.evaluate(
    `document.querySelector('[role="alertdialog"]')?.innerText || ""`,
  );
  assert.ok(legacyWarning.includes("всех месяцев"), "legacy confirmation must warn it affects every month");
  assert.ok(legacyWarning.includes("сохранятся"), "legacy confirmation must say its records are retained");
  await click('[data-testid="button-confirm-delete-scenario"]', "confirm legacy deletion");
  await waitFor((page) => page.text.includes("Сценарий удалён"), "legacy deletion confirmation message");
  for (const [from, to] of [
    [monthA.from, monthA.to],
    [monthB.from, monthB.to],
    ["2032-01-01", "2032-01-31"],
  ]) {
    const rows = await cdp.evaluate(`fetch(
      "/api/planning/scenarios?periodFrom=${from}&periodTo=${to}"
    ).then((response) => response.json())`);
    assert.ok(!rows.some((row) => row.id === legacyToDelete.id), `deleted legacy scenario returned for ${from}`);
  }
  const planningAudit = await cdp.evaluate(
    `fetch("/api/audit/planning?limit=100").then((response) => response.json())`,
  );
  const legacyDeleteAudit = planningAudit.data.find(
    (row) => row.entityType === "planning_scenarios" &&
      row.entityId === legacyToDelete.id &&
      row.operation === "DELETE",
  );
  assert.ok(legacyDeleteAudit, "legacy deletion should appear in planning history");

  const scenarioA = await createScenario(scenarioAName, monthA.from, monthA.to);
  await setAllocatedVolumeAndComment(
    supplierId,
    "11.25",
    commentA,
    monthA.from,
    monthA.to,
    scenarioA,
  );
  await assertVolumeAndComment(supplierId, "11.25", commentA);

  const scenarioA2 = await createScenario(scenarioA2Name, monthA.from, monthA.to);
  await setAllocatedVolumeAndComment(
    supplierId,
    "22.5",
    commentA2,
    monthA.from,
    monthA.to,
    scenarioA2,
  );
  await assertOnlyScenarioComment(supplierId, commentA2, commentA);
  await selectScenario(scenarioA, scenarioAName);
  await assertOnlyScenarioComment(supplierId, commentA, commentA2);
  await selectScenario(scenarioA2, scenarioA2Name);
  await assertOnlyScenarioComment(supplierId, commentA2, commentA);
  await verifyPlanEntryForms(
    warehouseId,
    scenarioA2,
    scenarioA,
    monthA,
    suffix,
    legacyDeleteAudit.id,
  );

  await runSelectedScenario(monthA.from);
  const monthASync = await cdp.evaluate(`fetch(
    "/api/logistics-plan/sync?periodFrom=${monthA.from}&periodTo=${monthA.to}"
  ).then((response) => response.json())`);
  const routeDate = `${monthA.from}T00:00:00.000Z`;
  const longRouteFrom = `Северо-восточный нефтеперерабатывающий комплекс с резервуарным парком ${suffix.slice(0, 8)}`;
  const longRouteTo = `Межрегиональный распределительный терминал для хранения и отгрузки светлых нефтепродуктов ${suffix.slice(0, 8)}`;
  const secondRouteFrom = `ТочкаОтправленияСОченьДлиннымНазваниеБезПробелов${suffix}`;
  const secondRouteTo = `Межрегиональная точка приёма второго маршрута ${suffix.slice(0, 8)}`;
  const createCalendarRoute = (fromEntityName, toEntityName) =>
    cdp.evaluate(`fetch("/api/logistics-plan/routes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: ${JSON.stringify(JSON.stringify({
      transportUnitId,
      scenarioId: scenarioA2,
      syncId: monthASync.latest.id,
      type: "route",
      status: "manual",
      fromEntityName,
      toEntityName,
      dateStart: routeDate,
      dateEnd: routeDate,
      periodFrom: monthA.from,
      periodTo: monthA.to,
      }))}
    }).then(async (response) => ({ status: response.status, route: await response.json() }))`);
  const routeCreation = await createCalendarRoute(longRouteFrom, longRouteTo);
  assert.equal(routeCreation.status, 201, `could not create the calendar route fixture: ${JSON.stringify(routeCreation)}`);
  const secondRouteCreation = await createCalendarRoute(secondRouteFrom, secondRouteTo);
  assert.equal(secondRouteCreation.status, 201, `could not create the second calendar route fixture: ${JSON.stringify(secondRouteCreation)}`);
  await navigate("/planning");
  await navigate("/logistics-plan");
  const routeCell = `[data-testid="calendar-cell-${transportUnitId}-${monthA.from}"]`;
  const routePill = `[data-testid="route-pill-${routeCreation.route.id}"]`;
  await waitForElement(routePill, "full route label in the weekly calendar");
  const renderedRoute = await cdp.evaluate(
    `document.querySelector(${JSON.stringify(routePill)})?.innerText || ""`,
  );
  assert.ok(
    renderedRoute.includes(`${longRouteFrom} → ${longRouteTo}`),
    `the weekly calendar truncated the route label: ${renderedRoute}`,
  );
  await click(routeCell, "open route dialog from a transport-unit row");
  await waitForElement('[data-testid="select-route-transport-unit"]', "route transport selector");
  await waitFor(
    async () => await cdp.evaluate(
      `document.querySelector('[data-testid="select-route-transport-unit"]')?.getAttribute("data-selected-id") === ${JSON.stringify(transportUnitId)}`,
    ),
    "transport unit preselected from the weekly calendar row",
  );
  const selectedDay = await cdp.evaluate(
    `document.querySelector('[data-testid="input-route-date-start"]')?.value || ""`,
  );
  assert.equal(selectedDay, monthA.from, "the selected day was not retained in the route form");
  await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape" });
  await waitForElement('[role="dialog"]', "weekly route dialog close", true);

  await click('[data-testid="button-view-month"]', "switch to month view");
  const monthCell = `[data-testid="calendar-month-cell-${monthA.from}"]`;
  await waitForElement(monthCell, "month calendar day");
  const monthRoutePills = [
    routeCreation.route.id,
    secondRouteCreation.route.id,
  ].map((id) => `[data-testid="route-pill-${id}"]`);
  for (const pill of monthRoutePills) {
    await waitForElement(pill, "separate route in the month calendar");
  }
  const monthRouteLayout = await cdp.evaluate(`(() => {
    const cell = document.querySelector(${JSON.stringify(monthCell)});
    const week = cell?.parentElement;
    const cells = [...(week?.querySelectorAll(':scope > [data-testid^="calendar-month-cell-"]') || [])];
    const pills = ${JSON.stringify(monthRoutePills)}.map((selector) => {
      const element = cell?.querySelector(selector);
      return {
        text: element?.innerText || "",
        width: element?.clientWidth || 0,
        scrollWidth: element?.scrollWidth || 0,
      };
    });
    return {
      cellWidth: cell?.clientWidth || 0,
      cellScrollWidth: cell?.scrollWidth || 0,
      weekWidth: week?.clientWidth || 0,
      weekScrollWidth: week?.scrollWidth || 0,
      widths: cells.map((item) => item.clientWidth),
      pills,
    };
  })()`);
  assert.ok(
    monthRouteLayout.pills[0].text.includes(`${longRouteFrom} → ${longRouteTo}`),
    `the month calendar truncated the first long route: ${monthRouteLayout.pills[0].text}`,
  );
  assert.ok(
    monthRouteLayout.pills[1].text.includes(`${secondRouteFrom} → ${secondRouteTo}`),
    `the month calendar truncated the second long route: ${monthRouteLayout.pills[1].text}`,
  );
  assert.ok(
    monthRouteLayout.pills.every((pill) => pill.width > 0 && pill.scrollWidth <= pill.width + 1),
    `a long route overflowed its pill: ${JSON.stringify(monthRouteLayout.pills)}`,
  );
  assert.ok(
    monthRouteLayout.cellScrollWidth <= monthRouteLayout.cellWidth + 1,
    `the route content expanded its calendar cell: ${JSON.stringify(monthRouteLayout)}`,
  );
  assert.ok(
    monthRouteLayout.weekScrollWidth <= monthRouteLayout.weekWidth + 1,
    `the route content expanded the calendar grid: ${JSON.stringify(monthRouteLayout)}`,
  );
  assert.ok(
    Math.max(...monthRouteLayout.widths) - Math.min(...monthRouteLayout.widths) <= 2,
    `the calendar columns no longer have equal widths: ${JSON.stringify(monthRouteLayout.widths)}`,
  );
  await click(monthCell, "open route dialog from month view");
  await waitForElement('[data-testid="select-route-transport-unit"]', "month route transport selector");
  const monthSelectedUnit = await cdp.evaluate(
    `document.querySelector('[data-testid="select-route-transport-unit"]')?.getAttribute("data-selected-id") || ""`,
  );
  assert.equal(monthSelectedUnit, "", "month view should keep the prior unassigned transport behavior");
  await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape" });
  await waitForElement('[role="dialog"]', "month route dialog close", true);

  await selectCustomMonth("logistics", "2037-05");

  await navigate("/planning");
  await selectCustomMonth("planning", monthB.from.slice(0, 7));
  await waitFor((page) => page.text.includes("Планирование"), "next month planning data");
  const scenarioB = await createScenario(scenarioBName, monthB.from, monthB.to);
  await setAllocatedVolumeAndComment(
    supplierId,
    "22.5",
    commentB,
    monthB.from,
    monthB.to,
    scenarioB,
  );
  await assertVolumeAndComment(supplierId, "22.5", commentB);
  const scenarioAListing = await cdp.evaluate(`fetch(
    "/api/planning/scenarios?periodFrom=${monthA.from}&periodTo=${monthA.to}"
  ).then((response) => response.json().then((rows) => rows.map((row) => row.name)))`);
  assert.ok(scenarioAListing.includes(scenarioAName));
  assert.ok(scenarioAListing.includes(scenarioA2Name));
  assert.ok(!scenarioAListing.includes(scenarioBName), "the next month's scenario appeared in this month");

  const scenarioBListing = await cdp.evaluate(`fetch(
    "/api/planning/scenarios?periodFrom=${monthB.from}&periodTo=${monthB.to}"
  ).then((response) => response.json().then((rows) => rows.map((row) => row.name)))`);
  assert.ok(scenarioBListing.includes(scenarioBName));
  assert.ok(!scenarioBListing.includes(scenarioAName), "the previous month's scenario appeared in this month");

  const allocationA = await cdp.evaluate(`fetch(
    "/api/planning/allocated-volumes/by-supplier/${supplierId}?scenarioId=${scenarioA}"
  ).then((response) => response.json())`);
  const allocationB = await cdp.evaluate(`fetch(
    "/api/planning/allocated-volumes/by-supplier/${supplierId}?scenarioId=${scenarioB}"
  ).then((response) => response.json())`);
  assert.ok(allocationA.some((item) => item.periodFrom.slice(0, 10) === monthA.from && Number(item.volumeTonnes) === 11.25));
  assert.ok(!allocationA.some((item) => item.periodFrom.slice(0, 10) === monthB.from));
  assert.ok(allocationB.some((item) => item.periodFrom.slice(0, 10) === monthB.from && Number(item.volumeTonnes) === 22.5));
  assert.ok(!allocationB.some((item) => item.periodFrom.slice(0, 10) === monthA.from));

  await runSelectedScenario(monthB.from);
  const activeLogistics = await cdp.evaluate(`fetch(
    "/api/logistics-plan/sync?periodFrom=${monthB.from}&periodTo=${monthB.to}"
  ).then((response) => response.json())`);
  assert.equal(
    activeLogistics.latest?.scenarioId,
    scenarioB,
    `the latest month sync did not activate scenario B: ${JSON.stringify(activeLogistics)}`,
  );
  const priorMonthStatus = await cdp.evaluate(`fetch(
    "/api/logistics-plan/sync/status?periodFrom=${monthA.from}&periodTo=${monthA.to}"
  ).then((response) => response.json())`);
  assert.equal(
    priorMonthStatus.sync?.scenarioId,
    scenarioA2,
    `launching scenario B retired the prior month's active scenario: ${JSON.stringify(priorMonthStatus)}`,
  );
  await selectCustomMonth("logistics", monthB.from.slice(0, 7));
  await waitFor(
    (page) => page.text.includes(`В логистике актуален сценарий «${scenarioBName}»`),
    "the latest scenario in logistics",
  );
  assert.ok(
    !(await cdp.evaluate("document.querySelector('main')?.innerText || ''")).includes(scenarioAName),
    "the superseded scenario remained visible in the logistics plan",
  );

  await navigate("/planning");
  await selectCustomMonth("planning", monthA.from.slice(0, 7));
  await waitFor(
    async () => await cdp.evaluate(
      `document.querySelector('[data-testid="button-scenario-selector"]')?.innerText.includes(${JSON.stringify(scenarioA2Name)}) || false`,
    ),
    "the active prior-month scenario restored in planning",
  );
  await selectScenario(scenarioA, scenarioAName);
  await openSelect('[data-testid="tab-warehouses"]', "warehouse plan and actuals");
  await waitForElement(`[data-testid="tab-warehouse-${warehouseId}"]`, "warehouse tab");
  await openSelect(`[data-testid="tab-warehouse-${warehouseId}"]`, "select warehouse");
  await click('[data-testid="button-toggle-all-rows"]', "expand all planning pentads");
  const firstPentadKey = `${monthA.from}_${monthA.from.slice(0, 7)}-05`;
  await waitFor(
    async () =>
      await cdp.evaluate(
        `!!document.querySelector('[data-testid="button-quick-add-income-${firstPentadKey}"]')`,
      ),
    "expanded planning pentad",
  );

  await navigate("/reports/budget");
  await navigate("/planning");
  await waitFor(
    (page) => page.text.includes(`Выбран: ${monthTitle(monthA.from)}`),
    "planning month restored after visiting another page",
  );
  await waitFor(
    async () =>
      await cdp.evaluate(
        `document.querySelector('[data-testid="button-scenario-selector"]')?.innerText.includes(${JSON.stringify(scenarioAName)}) || false`,
      ),
    "the user's alternative scenario restored over the last synced scenario",
  );
  const restoredPlanningState = await cdp.evaluate(`({
    activePageTab: document.querySelector('[data-testid="tab-warehouses"]')?.getAttribute("data-state"),
    activeWarehouse: document.querySelector('[data-testid="tab-warehouse-${warehouseId}"]')?.getAttribute("data-state"),
    expandedPentad: !!document.querySelector('[data-testid="button-quick-add-income-${firstPentadKey}"]')
  })`);
  assert.deepEqual(
    restoredPlanningState,
    { activePageTab: "active", activeWarehouse: "active", expandedPentad: true },
    "planning should restore the selected tab, warehouse, and pentad",
  );
  await openSelect('[data-testid="tab-volumes"]', "return to volumes");

  await selectCustomMonth("planning", monthB.from.slice(0, 7));
  await waitFor(
    (page) => page.text.includes(scenarioBName),
    "the launched scenario selected again for its month",
  );
  await waitForElement(
    '[data-testid="button-cancel-logistics-plan"]',
    "cancel active logistics plan",
  );
  await click('[data-testid="button-cancel-logistics-plan"]', "open cancellation confirmation");
  await waitForElement('[role="alertdialog"]', "cancellation confirmation");
  const confirmCancel = await cdp.evaluate(`(() => {
    const buttons = [...document.querySelectorAll('[role="alertdialog"] button')];
    const action = buttons.find((button) => button.innerText.includes("Отменить сценарий"));
    if (!action) return false;
    action.click();
    return true;
  })()`);
  assert.equal(confirmCancel, true, "cancellation confirmation button is missing");
  await waitFor(
    (page) => page.text.includes("Сценарий отменён"),
    "cancellation confirmation message",
  );
  await navigate("/logistics-plan");
  await selectCustomMonth("logistics", monthB.from.slice(0, 7));
  await waitFor(
    (page) => page.text.includes("План логистики отменён"),
    "cancelled plan message in logistics",
  );
  assert.ok(
    (await cdp.evaluate("document.querySelector('main')?.innerText || ''")).includes("Ежемесячный план ещё не запущен"),
    "the logistics plan was not empty after cancellation",
  );
  const priorMonthAfterCancel = await cdp.evaluate(`fetch(
    "/api/logistics-plan/sync/status?periodFrom=${monthA.from}&periodTo=${monthA.to}"
  ).then((response) => response.json())`);
  assert.equal(
    priorMonthAfterCancel.sync?.scenarioId,
    scenarioA2,
    `cancelling scenario B affected the prior month's active scenario: ${JSON.stringify(priorMonthAfterCancel)}`,
  );

  permissionTestUserId = account.rows[0].id;
  permissionTestOriginalRoleId = account.rows[0].role_id;
  const pageRole = await pool.query(
    "INSERT INTO roles (name, permissions) VALUES ($1, $2) RETURNING id",
    [`planning-page-access-${suffix}`, ["planning-monthly.view", "planning.allocate"]],
  );
  permissionTestRoleId = pageRole.rows[0].id;
  await pool.query("UPDATE users SET role_id = $1 WHERE id = $2", [
    permissionTestRoleId,
    permissionTestUserId,
  ]);
  await skipFirstRunOnboarding(baseUrl, {
    email: process.env.E2E_ADMIN_EMAIL,
    password: process.env.E2E_ADMIN_PASSWORD,
  });

  await cdp.send("Page.navigate", { url: new URL("/planning", baseUrl).toString() });
  await waitFor((page) => page.path === "/planning" && page.text.includes("Планирование"), "monthly page for limited role");
  await selectCustomMonth("planning", monthA.from.slice(0, 7));
  await openScenarioSelector();
  await waitForElement(
    `[data-testid="scenario-option-${legacyProtected.id}"]`,
    "legacy scenario for limited role",
  );
  const deleteControls = await cdp.evaluate(`({
    monthly: !!document.querySelector('[data-testid="button-delete-scenario-${scenarioA}"]'),
    legacy: !!document.querySelector('[data-testid="button-delete-scenario-${legacyProtected.id}"]')
  })`);
  assert.deepEqual(
    deleteControls,
    { monthly: true, legacy: false },
    "a non-admin may retain monthly scenario management but cannot delete a legacy scenario",
  );
  const legacyDeleteStatus = await cdp.evaluate(`fetch(
    "/api/planning/scenarios/${legacyProtected.id}",
    { method: "DELETE" }
  ).then((response) => response.status)`);
  assert.equal(legacyDeleteStatus, 403, "direct requests must not let a non-admin delete legacy scenarios");

  const menuAccess = await cdp.evaluate(`(() => ({
    monthly: !!document.querySelector('[data-testid="nav-planning"]'),
    budget: !!document.querySelector('[data-testid="nav-reports-budget"]'),
    logistics: !!document.querySelector('[data-testid="nav-logistics-plan"]')
  }))()`);
  assert.deepEqual(menuAccess, { monthly: true, budget: false, logistics: false });

  await cdp.send("Page.navigate", { url: new URL("/reports/budget", baseUrl).toString() });
  await waitFor(
    (page) => page.path === "/reports/budget" && page.text.includes("Нет доступа к странице"),
    "direct URL denial for BDR",
  );
  await cdp.send("Page.navigate", { url: new URL("/logistics-plan", baseUrl).toString() });
  await waitFor(
    (page) => page.path === "/logistics-plan" && page.text.includes("Нет доступа к странице"),
    "direct URL denial for logistics planning",
  );
});
