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
const email = process.env.E2E_ADMIN_EMAIL;
const password = process.env.E2E_ADMIN_PASSWORD;
const suffix = randomUUID();
const today = new Date();
const currentMonthStart = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-01`;
const firstDealDate = `${currentMonthStart.slice(0, 8)}05`;
const secondDealDate = `${currentMonthStart.slice(0, 8)}15`;
const widgetName = `Сравнение показателей ${suffix.slice(0, 8)}`;
const tableName = `Таблица показателей ${suffix.slice(0, 8)}`;
const pieName = `Диаграмма показателей ${suffix.slice(0, 8)}`;
let pool;
let browser;
let profileDir;
let cdp;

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
  if (pool) {
    await pool.end();
    pool = undefined;
  }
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

async function waitFor(description, predicate, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    try {
      last = await cdp.evaluate(`(() => {
        const dialog = document.querySelector('[role="dialog"]');
        return {
          path: location.pathname,
          body: document.body?.innerText ?? "",
          dialog: dialog?.innerText ?? "",
          auth: !!document.querySelector('[data-testid="button-login"]'),
        };
      })()`);
      if (await predicate(last)) return last;
    } catch {
      // Navigation and React transitions can briefly replace the execution context.
    }
    await delay(150);
  }
  throw new Error(`Timed out waiting for ${description}; page state: ${JSON.stringify(last)}`);
}

async function clickButton(label, scope = "document") {
  const clicked = await cdp.evaluate(`(() => {
    const root = ${scope === "dialog" ? 'document.querySelector(\'[role="dialog"]\')' : "document"};
    const button = [...(root?.querySelectorAll("button") ?? [])]
      .find((item) => item.innerText.trim() === ${JSON.stringify(label)} && !item.disabled);
    if (!button) return false;
    button.click();
    return true;
  })()`);
  assert.equal(clicked, true, `Could not click button "${label}"`);
}

async function clickQuickStartPreset(title) {
  const clicked = await cdp.evaluate(`(() => {
    const dialog = document.querySelector('[role="dialog"]');
    const button = [...(dialog?.querySelectorAll("button") ?? [])]
      .find((item) => item.innerText.trim().startsWith(${JSON.stringify(title)}));
    button?.click();
    return Boolean(button);
  })()`);
  assert.equal(clicked, true, `Could not click quick-start preset "${title}"`);
}

async function clickWidgetChartControl(widgetId, chartLabel) {
  const clicked = await cdp.evaluate(`(() => {
    const card = document.querySelector('[data-widget-id="${widgetId}"]');
    const button = [...(card?.querySelectorAll('[role="group"][aria-label="Настройки и вид графика"] button') ?? [])]
      .find((item) => item.title === ${JSON.stringify(chartLabel)});
    if (!button || button.disabled) return false;
    button.click();
    return true;
  })()`);
  assert.equal(clicked, true, `Could not click the "${chartLabel}" chart control`);
}

async function toggleWidgetPopover(widgetTitle, ariaLabel) {
  const clicked = await cdp.evaluate(`(() => {
    const card = [...document.querySelectorAll("[data-widget-id]")]
      .find((item) => item.innerText.includes(${JSON.stringify(widgetTitle)}));
    const button = card?.querySelector('button[aria-label="${ariaLabel}"]');
    if (!button) return false;
    button.click();
    return true;
  })()`);
  assert.equal(clicked, true, `Could not toggle "${ariaLabel}" for "${widgetTitle}"`);
}

async function toggleWidgetIndicators(widgetTitle) {
  return toggleWidgetPopover(widgetTitle, "Настроить показатели");
}

async function toggleWidgetAppearance(widgetTitle) {
  return toggleWidgetPopover(widgetTitle, "Оформление графика");
}

async function pressCtrlZ() {
  await cdp.send("Input.dispatchKeyEvent", {
    type: "keyDown",
    key: "z",
    code: "KeyZ",
    modifiers: 2,
  });
  await cdp.send("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: "z",
    code: "KeyZ",
    modifiers: 2,
  });
}

async function pressCtrlShiftZ() {
  await cdp.send("Input.dispatchKeyEvent", {
    type: "keyDown",
    key: "z",
    code: "KeyZ",
    modifiers: 10,
  });
  await cdp.send("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: "z",
    code: "KeyZ",
    modifiers: 10,
  });
}

async function openSelect(selector, description) {
  const focused = await cdp.evaluate(`(() => {
    const trigger = document.querySelector(${JSON.stringify(selector)});
    if (!trigger || trigger.getAttribute("aria-disabled") === "true") return false;
    trigger.focus();
    return document.activeElement === trigger;
  })()`);
  assert.equal(focused, true, `Could not focus ${description}`);
  await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter" });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter" });
}

async function selectOption(selector, value, description, currentLabel, optionLabel = currentLabel) {
  const current = await cdp.evaluate(`document.querySelector(${JSON.stringify(selector)})?.innerText ?? ""`);
  if (currentLabel && current.includes(currentLabel)) return;
  await openSelect(selector, description);
  await waitFor(`${description} options`, async () => cdp.evaluate(`document.querySelectorAll('[role="option"]').length > 0`));
  const selected = await cdp.evaluate(`(() => {
    const option = [...document.querySelectorAll('[role="option"]')].find((item) =>
      item.getAttribute("data-value") === ${JSON.stringify(value)}
      || item.innerText.trim() === ${JSON.stringify(optionLabel)}
    );
    if (!option) return false;
    option.click();
    return true;
  })()`);
  assert.equal(selected, true, `Could not select ${description}`);
}

async function clickCheckboxByLabel(labelText) {
  const clicked = await cdp.evaluate(`(() => {
    const dialog = document.querySelector('[role="dialog"]');
    const label = [...(dialog?.querySelectorAll("label") ?? [])]
      .find((item) => item.innerText.includes(${JSON.stringify(labelText)}));
    const checkbox = label?.querySelector('[role="checkbox"]');
    if (!checkbox || checkbox.getAttribute("aria-disabled") === "true") return false;
    checkbox.click();
    return true;
  })()`);
  assert.equal(clicked, true, `Could not select measure "${labelText}"`);
}

async function setInput(selector, value) {
  const changed = await cdp.evaluate(`(() => {
    const input = document.querySelector(${JSON.stringify(selector)});
    if (!(input instanceof HTMLInputElement)) return false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ${JSON.stringify(value)});
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  })()`);
  assert.equal(changed, true, `Could not set ${selector}`);
}

async function createComparisonWidget({ name, visualization }) {
  await clickButton("Создать новый виджет");
  await waitFor("custom widget builder", (page) => page.dialog.includes("Создать свой виджет"));
  await selectOption('[data-testid="custom-widget-module"]', "opt", "wholesale data module", "ОПТ", "ОПТ");
  await selectOption(
    '[data-testid="custom-widget-metric"]',
    "builder.opt",
    "custom wholesale metric",
    "Настраиваемые данные: сделки ОПТ",
  );
  const initialSource = await cdp.evaluate(`(() => ({
    module: document.querySelector('[data-testid="custom-widget-module"]')?.innerText ?? "",
    metric: document.querySelector('[data-testid="custom-widget-metric"]')?.innerText ?? "",
  }))()`);
  assert.match(initialSource.module, /ОПТ/);
  assert.match(initialSource.metric, /Настраиваемые данные: сделки ОПТ/);
  await clickButton("Далее", "dialog");

  await waitFor("custom widget configuration", (page) => page.dialog.includes("Ось и группировка"));
  await selectOption('[data-testid="custom-widget-dimension"]', "basis", "basis grouping", "База", "База");
  await selectOption('[aria-label="Поле показателя"]', "amount", "amount measure", "Сумма, ₽", "Сумма, ₽");
  await waitFor("unit compatibility warning", (page) => page.dialog.includes("Несовместимые единицы нельзя объединять"));
  const incompatible = await cdp.evaluate(`(() => {
    const dialog = document.querySelector('[role="dialog"]');
    const label = [...(dialog?.querySelectorAll("label") ?? [])]
      .find((item) => item.innerText.includes("Объём, т"));
    const checkbox = label?.querySelector('[role="checkbox"]');
    return {
      warning: label?.innerText ?? "",
      blocked: checkbox?.getAttribute("aria-disabled") === "true" || checkbox?.hasAttribute("data-disabled"),
    };
  })()`);
  assert.match(incompatible.warning, /единицы не совпадают/);
  assert.equal(incompatible.blocked, true, "a tonne measure must be blocked next to a ruble measure");

  if (visualization !== "pie") {
    await clickCheckboxByLabel("Прибыль, ₽");
    await waitFor("compatible profit measure selection", async () => cdp.evaluate(`(() => {
      const dialog = document.querySelector('[role="dialog"]');
      const label = [...(dialog?.querySelectorAll("label") ?? [])]
        .find((item) => item.innerText.includes("Прибыль, ₽"));
      return label?.querySelector('[role="checkbox"]')?.getAttribute("aria-checked") === "true";
    })()`));
  }
  await clickButton("Далее", "dialog");

  await waitFor("widget preview", (page) => page.dialog.includes("Форма отображения"));
  await selectOption(
    '[data-testid="custom-widget-visualization"]',
    visualization,
    `${visualization} visualization`,
    visualization === "line" ? "Линейный график" : visualization === "pie" ? "Круговая диаграмма" : "Таблица",
    visualization === "line" ? "Линейный график" : visualization === "pie" ? "Круговая диаграмма" : "Таблица",
  );
  if (visualization === "line") {
    await waitFor("preview series, legend, and lines", async () => cdp.evaluate(`(() => {
      const dialog = document.querySelector('[role="dialog"]');
      const legend = dialog?.querySelector('[aria-label="Показатели графика"]');
      const lines = dialog?.querySelectorAll(".recharts-line-curve");
      const text = dialog?.innerText ?? "";
      return Boolean(legend
        && text.includes("Сумма, ₽")
        && text.includes("Прибыль, ₽")
        && (lines?.length ?? 0) >= 2);
    })()`));
  } else if (visualization === "table") {
    await waitFor("preview comparison table", async () => cdp.evaluate(`(() => {
      const dialog = document.querySelector('[role="dialog"]');
      const table = dialog?.querySelector("table");
      const text = table?.innerText ?? "";
      const rows = table?.querySelectorAll("tbody tr");
      return Boolean(
        table
        && text.includes("Сумма, ₽")
        && text.includes("Прибыль, ₽")
        && text.includes(${JSON.stringify(`comparison-basis-a-${suffix}`)})
        && text.includes(${JSON.stringify(`comparison-basis-b-${suffix}`)})
        && (rows?.length ?? 0) >= 4
      );
    })()`));
  } else {
    await waitFor("preview pie chart and separated legend", async () => cdp.evaluate(`(() => {
      const dialog = document.querySelector('[role="dialog"]');
      const legend = dialog?.querySelector('[aria-label="Показатели графика"]');
      const chart = legend?.previousElementSibling;
      const sectors = dialog?.querySelectorAll(".recharts-sector");
      return Boolean(legend
        && chart
        && legend.getBoundingClientRect().top >= chart.getBoundingClientRect().bottom - 1
        && (sectors?.length ?? 0) >= 2);
    })()`));
  }

  await clickButton("Далее", "dialog");
  await waitFor("widget naming step", (page) => page.dialog.includes("Добавить на дашборд"));
  await setInput("#custom-widget-name", name);
  await clickButton("Добавить на дашборд", "dialog");
  await waitFor(`saved widget "${name}"`, (page) => !page.dialog && page.body.includes(name), 30_000);
}

test("browser renders comparison chart and table series and blocks incompatible units", async () => {
  assert.ok(baseUrl, "E2E_BASE_URL is required");
  assert.ok(email, "E2E_ADMIN_EMAIL is required");
  assert.ok(password, "E2E_ADMIN_PASSWORD is required");
  pool = new Pool({ connectionString: process.env.DATABASE_URL });

  let login = await fetch(new URL("/api/auth/login", baseUrl), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (login.status === 401) {
    const registration = await fetch(new URL("/api/auth/register", baseUrl), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        password,
        confirmPassword: password,
        firstName: "Dashboard",
        lastName: "Browser Test",
      }),
    });
    assert.equal(registration.status, 201, "could not create the isolated dashboard test account");
    login = await fetch(new URL("/api/auth/login", baseUrl), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
  }
  assert.equal(login.status, 200, "could not log in to the isolated dashboard test account");
  const sessionCookie = login.headers.get("set-cookie")?.split(";", 1)[0];
  assert.ok(sessionCookie, "login did not return a session cookie");
  const user = await pool.query("SELECT id FROM users WHERE email = $1", [email]);
  assert.ok(user.rows[0]?.id, "isolated dashboard account was not saved");

  const role = await pool.query(
    "INSERT INTO roles (name, permissions) VALUES ($1, $2) RETURNING id",
    [`dashboard-comparison-ui-${suffix}`, ["opt.view", "refueling.view"]],
  );
  await pool.query("UPDATE users SET role_id = $1 WHERE id = $2", [role.rows[0].id, user.rows[0].id]);
  const bases = await pool.query(
    "INSERT INTO bases (name, base_type) VALUES ($1, 'wholesale'), ($2, 'wholesale') RETURNING id, name",
    [`comparison-basis-a-${suffix}`, `comparison-basis-b-${suffix}`],
  );
  const supplier = await pool.query(
    "INSERT INTO suppliers (name) VALUES ($1) RETURNING id",
    [`comparison-supplier-${suffix}`],
  );
  const buyer = await pool.query(
    "INSERT INTO customers (name, module) VALUES ($1, 'wholesale') RETURNING id",
    [`comparison-buyer-${suffix}`],
  );
  await pool.query(
    `INSERT INTO opt (supplier_id, buyer_id, deal_date, basis_id, quantity_tonnes, sale_amount, profit)
     VALUES ($1, $2, $3, $4, 1, 120, 12),
            ($1, $2, $5, $6, 2, 240, 48)`,
    [supplier.rows[0].id, buyer.rows[0].id, firstDealDate, bases.rows[0].id, secondDealDate, bases.rows[1].id],
  );
  await skipFirstRunOnboarding(baseUrl, { email, password });

  profileDir = await mkdtemp(path.join(os.tmpdir(), "dashboard-comparison-ui-"));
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
  const startupDeadline = Date.now() + 15_000;
  let port;
  while (Date.now() < startupDeadline) {
    try {
      port = Number((await readFile(portFile, "utf8")).split(/\r?\n/)[0]);
      if (port > 0) break;
    } catch {
      if (browser.exitCode !== null) throw new Error("Chromium exited before exposing DevTools.");
      await delay(100);
    }
  }
  assert.ok(port, "Chromium did not expose a DevTools port");

  let target;
  while (Date.now() < startupDeadline && !target) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      target = (await response.json()).find((item) => item.type === "page" && item.url === "about:blank");
    } catch {
      await delay(100);
    }
  }
  assert.ok(target, "Chromium did not expose an application page");

  const socket = new WebSocket(target.webSocketDebuggerUrl);
  const pending = new Map();
  let nextId = 0;
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out connecting to Chromium DevTools.")), 10_000);
    socket.once("open", () => {
      clearTimeout(timer);
      resolve();
    });
    socket.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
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
      if (result.exceptionDetails) {
        throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      }
      return result.result?.value;
    },
    close() { socket.close(); },
  };

  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Network.enable");
  const [cookieName, ...cookieValue] = sessionCookie.split("=");
  const cookieResult = await cdp.send("Network.setCookie", {
    name: cookieName,
    value: cookieValue.join("="),
    url: baseUrl,
    httpOnly: true,
    sameSite: "Lax",
  });
  assert.equal(cookieResult.success, true, "could not set the authenticated browser session");
  await cdp.send("Page.navigate", { url: new URL("/dashboard", baseUrl).toString() });
  await waitFor("authenticated dashboard", (page) =>
    page.path === "/dashboard" && !page.auth && page.body.includes("Создать новый виджет"), 45_000);

  await createComparisonWidget({ name: widgetName, visualization: "line" });
  await waitFor("automatic dashboard save", (page) => page.body.includes("Сохранено"));
  await waitFor("new custom widget actions", async () => cdp.evaluate(`(() => {
    const title = [...document.querySelectorAll("div")].find((item) =>
      item.childElementCount === 0 && item.innerText.trim() === ${JSON.stringify(widgetName)}
    );
    const card = title?.closest("[data-widget-id]");
    return Boolean(card?.querySelector('button[aria-label^="Изменить блок: custom-"]'));
  })()`));
  const openedCreatedWidget = await cdp.evaluate(`(() => {
    const title = [...document.querySelectorAll("div")].find((item) =>
      item.childElementCount === 0 && item.innerText.trim() === ${JSON.stringify(widgetName)}
    );
    const card = title?.closest("[data-widget-id]");
    const button = card?.querySelector('button[aria-label^="Изменить блок: custom-"]');
    button?.click();
    return Boolean(button);
  })()`);
  assert.equal(openedCreatedWidget, true, "a newly created custom widget should open its editor");
  await waitFor("newly created widget editor", (page) => page.dialog.includes("Редактировать виджет"));
  await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape" });
  await waitFor("widget editor close", (page) => !page.dialog);
  const hasManualDashboardSaveButtons = await cdp.evaluate(`(() => [...document.querySelectorAll("button")]
    .some((button) => ["Сохранить", "Отменить"].includes(button.innerText.trim())))()`);
  assert.equal(hasManualDashboardSaveButtons, false, "dashboard changes should save without manual save/cancel buttons");
  const savedDashboardResponse = await fetch(new URL("/api/dashboard/configuration", baseUrl), {
    headers: { Cookie: sessionCookie },
  });
  assert.equal(savedDashboardResponse.status, 200);
  const savedDashboard = await savedDashboardResponse.json();
  assert.ok(savedDashboard.widgets.some((item) => item.widgetKey.startsWith("custom-opt-") && item.config));

  const savedChartExpression = `(() => {
    const title = [...document.querySelectorAll("div")].find((item) =>
      item.childElementCount === 0 && item.innerText.trim() === ${JSON.stringify(widgetName)}
    );
    const card = title?.closest('[class*="rounded-xl"], [class*="rounded-lg"]') ?? title?.parentElement?.parentElement?.parentElement;
    const indicators = card?.querySelector('button[aria-label="Настроить показатели"]');
    const lines = card?.querySelectorAll(".recharts-line-curve");
    return {
      found: Boolean(title && indicators),
      lineCount: lines?.length ?? 0,
      svg: card?.querySelector("svg")?.outerHTML?.slice(0, 1800) ?? "",
    };
  })()`;
  await waitFor("saved comparison legend", async () => {
    const state = await cdp.evaluate(savedChartExpression);
    return state?.found;
  });
  const savedChart = await cdp.evaluate(savedChartExpression);
  assert.equal(savedChart.found, true, "saved chart must expose its indicators popover");
  assert.ok(
    savedChart.lineCount >= 2,
    `saved chart must render separate comparison lines: ${JSON.stringify(savedChart)}`,
  );
  await toggleWidgetAppearance(widgetName);
  await waitFor("chart appearance controls in popover", async () => cdp.evaluate(`(() => {
    const content = document.querySelector('[data-radix-popper-content-wrapper]');
    return Boolean(content?.innerText.includes("Сохранить оформление")
      && content.querySelectorAll('input[type="color"]').length > 0);
  })()`));
  await toggleWidgetAppearance(widgetName);
  await waitFor("chart appearance popover closed", async () => cdp.evaluate(
    `!document.querySelector('[data-radix-popper-content-wrapper]')`,
  ));
  await toggleWidgetIndicators(widgetName);
  await waitFor("comparison indicators in popover", async () => cdp.evaluate(`(() => {
    const legend = document.querySelector('[data-radix-popper-content-wrapper] [aria-label="Показатели графика"]');
    const text = legend?.innerText ?? "";
    return Boolean(text.includes("Сумма, ₽") && text.includes("Прибыль, ₽"));
  })()`));
  await toggleWidgetIndicators(widgetName);
  await waitFor("comparison indicators popover closed", async () => cdp.evaluate(
    `!document.querySelector('[data-radix-popper-content-wrapper] [aria-label="Показатели графика"]')`,
  ));

  const lineDefinitionResponse = await fetch(new URL("/api/dashboard/widgets/custom", baseUrl), {
    headers: { Cookie: sessionCookie },
  });
  assert.equal(lineDefinitionResponse.status, 200);
  const lineDefinitions = await lineDefinitionResponse.json();
  const lineDefinition = lineDefinitions.find((item) => item.name === widgetName);
  const lineWidget = savedDashboard.widgets.find((item) => item.widgetKey === lineDefinition?.widgetKey);
  assert.ok(lineWidget, "the comparison widget should be available for chart-control checks");
  assert.equal(lineWidget.config?.chartType, undefined, "the initial chart type should be absent from widget config");
  assert.equal(lineWidget.config?.chartVisible, undefined, "the initial chart visibility should be absent from widget config");

  const chartButtonsState = `(() => {
    const card = document.querySelector('[data-widget-id="${lineWidget.id}"]');
    const buttons = [...(card?.querySelectorAll('[role="group"][aria-label="Настройки и вид графика"] button') ?? [])];
    return {
      dialogOpen: Boolean(document.querySelector('[role="dialog"]')),
      linePressed: buttons.find((button) => button.title === "Линейный график")?.getAttribute("aria-pressed"),
      barPressed: buttons.find((button) => button.title === "Столбчатая диаграмма")?.getAttribute("aria-pressed"),
      piePressed: buttons.find((button) => button.title === "Круговая диаграмма")?.getAttribute("aria-pressed"),
      chartCount: card?.querySelectorAll(".recharts-wrapper").length ?? 0,
    };
  })()`;
  let chartState = await cdp.evaluate(chartButtonsState);
  assert.equal(chartState.dialogOpen, false, "chart controls must be usable without opening the widget editor");
  assert.equal(chartState.linePressed, "true", "the saved line visualization should be selected by default");
  assert.ok(chartState.chartCount > 0, "the saved line visualization should be visible");

  await clickWidgetChartControl(lineWidget.id, "Линейный график");
  await waitFor("turning off the selected line chart", async () => {
    chartState = await cdp.evaluate(chartButtonsState);
    return chartState.linePressed === "false" && chartState.chartCount === 0 && !chartState.dialogOpen;
  });
  await clickWidgetChartControl(lineWidget.id, "Столбчатая диаграмма");
  await waitFor("switching directly to a bar chart", async () => {
    chartState = await cdp.evaluate(chartButtonsState);
    return chartState.barPressed === "true" && chartState.chartCount > 0 && !chartState.dialogOpen;
  });
  await clickWidgetChartControl(lineWidget.id, "Столбчатая диаграмма");
  await waitFor("turning off the selected bar chart", async () => {
    chartState = await cdp.evaluate(chartButtonsState);
    return chartState.barPressed === "false" && chartState.chartCount === 0 && !chartState.dialogOpen;
  });
  await clickWidgetChartControl(lineWidget.id, "Круговая диаграмма");
  await waitFor("switching directly to a pie chart", async () => {
    chartState = await cdp.evaluate(chartButtonsState);
    return chartState.piePressed === "true" && chartState.chartCount > 0 && !chartState.dialogOpen;
  });
  await clickWidgetChartControl(lineWidget.id, "Круговая диаграмма");
  await waitFor("turning off the selected pie chart", async () => {
    chartState = await cdp.evaluate(chartButtonsState);
    return chartState.piePressed === "false" && chartState.chartCount === 0 && !chartState.dialogOpen;
  });
  await clickWidgetChartControl(lineWidget.id, "Линейный график");
  await waitFor("restoring the line chart", async () => {
    chartState = await cdp.evaluate(chartButtonsState);
    return chartState.linePressed === "true" && chartState.chartCount > 0 && !chartState.dialogOpen;
  });

  await createComparisonWidget({ name: tableName, visualization: "table" });
  const savedTableExpression = `(() => {
    const title = [...document.querySelectorAll("div")].find((item) =>
      item.childElementCount === 0 && item.innerText.trim() === ${JSON.stringify(tableName)}
    );
    const card = title?.closest('[class*="rounded-xl"], [class*="rounded-lg"]') ?? title?.parentElement?.parentElement?.parentElement;
    const table = card?.querySelector("table");
    const text = table?.innerText ?? "";
    return {
      found: Boolean(table && text.includes("Серия") && text.includes("Сумма, ₽") && text.includes("Прибыль, ₽")),
      text,
      rowCount: table?.querySelectorAll("tbody tr").length ?? 0,
    };
  })()`;
  await waitFor("saved comparison table rows", async () => {
    const state = await cdp.evaluate(savedTableExpression);
    return state?.found;
  });
  const savedTable = await cdp.evaluate(savedTableExpression);
  assert.equal(savedTable.found, true, `saved table must show separately labeled measure rows: ${savedTable.text}`);
  assert.ok(savedTable.text.includes(`comparison-basis-a-${suffix}`), "saved table must retain the first group");
  assert.ok(savedTable.text.includes(`comparison-basis-b-${suffix}`), "saved table must retain the second group");
  assert.ok(savedTable.rowCount >= 4, "saved table must contain each measure for both groups");

  const definitionsResponse = await fetch(new URL("/api/dashboard/widgets/custom", baseUrl), {
    headers: { Cookie: sessionCookie },
  });
  assert.equal(definitionsResponse.status, 200);
  const definitions = await definitionsResponse.json();
  const savedLineDefinition = definitions.find((item) => item.name === widgetName);
  const savedTableDefinition = definitions.find((item) => item.name === tableName);
  assert.ok(savedLineDefinition && savedTableDefinition, "created widget definitions should be available for editing");
  const currentDashboardResponse = await fetch(new URL("/api/dashboard/configuration", baseUrl), {
    headers: { Cookie: sessionCookie },
  });
  const currentDashboard = await currentDashboardResponse.json();
  const savedLineWidget = currentDashboard.widgets.find((item) => item.widgetKey === savedLineDefinition.widgetKey);
  const savedTableWidget = currentDashboard.widgets.find((item) => item.widgetKey === savedTableDefinition.widgetKey);
  assert.ok(savedLineWidget && savedTableWidget);
  const originalLineWidth = currentDashboard.layout.find((item) => item.i === savedLineWidget.id)?.w;
  assert.equal(typeof originalLineWidth, "number", "the original widget width should be available for undo checks");
  const moveWidgetDown = await cdp.evaluate(`(() => {
    const card = document.querySelector('[data-widget-id="${savedLineWidget.id}"]');
    const button = card?.querySelector('button[aria-label="Переместить блок ниже"]');
    if (!button || button.disabled) return false;
    button.click();
    return true;
  })()`);
  assert.equal(moveWidgetDown, true, "the widget should expose an in-card move control");
  await waitFor("automatically saved widget order", async () => {
    const response = await fetch(new URL("/api/dashboard/configuration", baseUrl), {
      headers: { Cookie: sessionCookie },
    });
    const configuration = await response.json();
    const lineY = configuration.layout.find((item) => item.i === savedLineWidget.id)?.y;
    const tableY = configuration.layout.find((item) => item.i === savedTableWidget.id)?.y;
    return typeof lineY === "number" && typeof tableY === "number" && lineY > tableY;
  });
  const openSizeOptions = await cdp.evaluate(`(() => {
    const card = document.querySelector('[data-widget-id="${savedLineWidget.id}"]');
    const trigger = card?.querySelector('button[aria-label="Размер блока"]');
    trigger?.click();
    return Boolean(trigger);
  })()`);
  assert.equal(openSizeOptions, true, "the widget should expose an in-card size control");
  await waitFor("widget size options", async () => cdp.evaluate(`document.querySelectorAll('[role="option"]').length > 0`));
  const selectedWideSize = await cdp.evaluate(`(() => {
    const option = [...document.querySelectorAll('[role="option"]')]
      .find((item) => item.innerText.trim() === "Широкий");
    option?.click();
    return Boolean(option);
  })()`);
  assert.equal(selectedWideSize, true, "the wide size should be selectable");
  await waitFor("automatically saved widget size", async () => {
    const response = await fetch(new URL("/api/dashboard/configuration", baseUrl), {
      headers: { Cookie: sessionCookie },
    });
    const configuration = await response.json();
    return configuration.layout.find((item) => item.i === savedLineWidget.id)?.w === 12;
  });
  const compactSizeTrigger = await cdp.evaluate(`(() => {
    const card = document.querySelector('[data-widget-id="${savedLineWidget.id}"]');
    const trigger = card?.querySelector('button[aria-label="Размер блока"]');
    trigger?.click();
    return Boolean(trigger);
  })()`);
  assert.equal(compactSizeTrigger, true);
  await waitFor("second widget size options", async () => cdp.evaluate(`document.querySelectorAll('[role="option"]').length > 0`));
  const selectedCompactSize = await cdp.evaluate(`(() => {
    const option = [...document.querySelectorAll('[role="option"]')]
      .find((item) => item.innerText.trim() === "Компактный");
    option?.click();
    return Boolean(option);
  })()`);
  assert.equal(selectedCompactSize, true);
  await waitFor("second rapid widget size change", async () => cdp.evaluate(`document.querySelector('[data-widget-id="${savedLineWidget.id}"]')?.getAttribute("data-widget-size") === "compact"`));
  await clickButton("Отменить последнее изменение");
  await waitFor("undoing the most recent size change", async () => {
    const response = await fetch(new URL("/api/dashboard/configuration", baseUrl), {
      headers: { Cookie: sessionCookie },
    });
    const configuration = await response.json();
    return configuration.layout.find((item) => item.i === savedLineWidget.id)?.w === 12;
  });
  await clickButton("Отменить последнее изменение");
  await waitFor("undoing the earlier size change", async () => {
    const response = await fetch(new URL("/api/dashboard/configuration", baseUrl), {
      headers: { Cookie: sessionCookie },
    });
    const configuration = await response.json();
    const lineY = configuration.layout.find((item) => item.i === savedLineWidget.id)?.y;
    const tableY = configuration.layout.find((item) => item.i === savedTableWidget.id)?.y;
    return configuration.layout.find((item) => item.i === savedLineWidget.id)?.w === originalLineWidth
      && typeof lineY === "number"
      && typeof tableY === "number"
      && lineY > tableY;
  });
  assert.equal(
    await cdp.evaluate(`!document.querySelector('[data-testid="dashboard-redo"]')?.disabled`),
    true,
    "undoing dashboard changes should enable redo",
  );
  await clickButton("Повторить отменённое изменение");
  await waitFor("redoing the earlier size change", async () => {
    const response = await fetch(new URL("/api/dashboard/configuration", baseUrl), {
      headers: { Cookie: sessionCookie },
    });
    const configuration = await response.json();
    return configuration.layout.find((item) => item.i === savedLineWidget.id)?.w === 12;
  });
  await clickButton("Отменить последнее изменение");
  await waitFor("undo before checking redo history reset", async () => {
    const response = await fetch(new URL("/api/dashboard/configuration", baseUrl), {
      headers: { Cookie: sessionCookie },
    });
    const configuration = await response.json();
    return configuration.layout.find((item) => item.i === savedLineWidget.id)?.w === originalLineWidth;
  });

  const moveWidgetUp = await cdp.evaluate(`(() => {
    const card = document.querySelector('[data-widget-id="${savedLineWidget.id}"]');
    const button = card?.querySelector('button[aria-label="Переместить блок выше"]');
    if (!button || button.disabled) return false;
    button.click();
    return true;
  })()`);
  assert.equal(moveWidgetUp, true, "the widget should expose an in-card move-up control");
  await waitFor("automatically saved widget move before keyboard undo", async () => {
    const response = await fetch(new URL("/api/dashboard/configuration", baseUrl), {
      headers: { Cookie: sessionCookie },
    });
    const configuration = await response.json();
    const lineY = configuration.layout.find((item) => item.i === savedLineWidget.id)?.y;
    const tableY = configuration.layout.find((item) => item.i === savedTableWidget.id)?.y;
    return typeof lineY === "number" && typeof tableY === "number" && lineY < tableY;
  });
  assert.equal(
    await cdp.evaluate(`document.querySelector('[data-testid="dashboard-redo"]')?.disabled === true`),
    true,
    "a new layout edit should clear the redo history",
  );
  await pressCtrlZ();
  await waitFor("keyboard undo restoring the prior widget order", async () => {
    const response = await fetch(new URL("/api/dashboard/configuration", baseUrl), {
      headers: { Cookie: sessionCookie },
    });
    const configuration = await response.json();
    const lineY = configuration.layout.find((item) => item.i === savedLineWidget.id)?.y;
    const tableY = configuration.layout.find((item) => item.i === savedTableWidget.id)?.y;
    return typeof lineY === "number" && typeof tableY === "number" && lineY > tableY;
  });

  const moveWidgetUpAgain = await cdp.evaluate(`(() => {
    const card = document.querySelector('[data-widget-id="${savedLineWidget.id}"]');
    const button = card?.querySelector('button[aria-label="Переместить блок выше"]');
    if (!button || button.disabled) return false;
    button.click();
    return true;
  })()`);
  assert.equal(moveWidgetUpAgain, true, "the widget should be movable again for shortcut boundary checks");
  await waitFor("second widget move before shortcut boundary checks", async () => {
    const response = await fetch(new URL("/api/dashboard/configuration", baseUrl), {
      headers: { Cookie: sessionCookie },
    });
    const configuration = await response.json();
    const lineY = configuration.layout.find((item) => item.i === savedLineWidget.id)?.y;
    const tableY = configuration.layout.find((item) => item.i === savedTableWidget.id)?.y;
    return typeof lineY === "number" && typeof tableY === "number" && lineY < tableY;
  });

  await clickButton("Сохранить шаблон");
  await waitFor("template name field", async () => cdp.evaluate(`Boolean(document.querySelector("#template-name"))`));
  await cdp.evaluate(`document.querySelector("#template-name")?.focus()`);
  await cdp.send("Input.insertText", { text: "Undo typing boundary" });
  await pressCtrlZ();
  const typingBoundaryState = await cdp.evaluate(`({
    value: document.querySelector("#template-name")?.value,
    undoEnabled: !document.querySelector('[data-testid="dashboard-undo"]')?.disabled,
  })`);
  assert.ok(
    typingBoundaryState.value === "" || typingBoundaryState.value === "Undo typing boundary",
    "Ctrl+Z should leave the focused text field under the browser's control",
  );
  assert.equal(typingBoundaryState.undoEnabled, true, "typing Ctrl+Z should leave the dashboard undo history intact");
  const unchangedAfterTypingShortcut = await fetch(new URL("/api/dashboard/configuration", baseUrl), {
    headers: { Cookie: sessionCookie },
  });
  const typedDashboard = await unchangedAfterTypingShortcut.json();
  assert.ok(
    typedDashboard.layout.find((item) => item.i === savedLineWidget.id)?.y
      < typedDashboard.layout.find((item) => item.i === savedTableWidget.id)?.y,
    "Ctrl+Z in a text field should not change the saved dashboard",
  );
  await clickButton("Отмена", "dialog");

  const templatesTabFocused = await cdp.evaluate(`(() => {
    const tab = [...document.querySelectorAll('[role="tab"]')]
      .find((item) => item.innerText.trim() === "Шаблоны");
    tab?.focus();
    return document.activeElement === tab;
  })()`);
  assert.equal(templatesTabFocused, true, "the shared templates tab should be focusable");
  await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter" });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter" });
  await waitFor("shared templates tab", async () =>
    cdp.evaluate(`document.querySelector('[role="tab"][data-state="active"]')?.innerText.trim() === "Шаблоны"`));
  await pressCtrlZ();
  const unchangedOnTemplates = await fetch(new URL("/api/dashboard/configuration", baseUrl), {
    headers: { Cookie: sessionCookie },
  });
  const templatesDashboard = await unchangedOnTemplates.json();
  assert.ok(
    templatesDashboard.layout.find((item) => item.i === savedLineWidget.id)?.y
      < templatesDashboard.layout.find((item) => item.i === savedTableWidget.id)?.y,
    "Ctrl+Z on the shared templates tab should not change the personal dashboard",
  );
  assert.equal(
    await cdp.evaluate(`!document.querySelector('[data-testid="dashboard-undo"]')?.disabled`),
    true,
    "Ctrl+Z on the shared templates tab should leave the personal undo history intact",
  );

  const mainTabFocused = await cdp.evaluate(`(() => {
    const tab = [...document.querySelectorAll('[role="tab"]')]
      .find((item) => item.innerText.trim() === "Мой дашборд");
    tab?.focus();
    return document.activeElement === tab;
  })()`);
  assert.equal(mainTabFocused, true, "the personal dashboard tab should be focusable");
  await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter" });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter" });
  await waitFor("personal dashboard tab after shortcut boundary check", async () =>
    cdp.evaluate(`document.querySelector('[role="tab"][data-state="active"]')?.innerText.trim() === "Мой дашборд"`));
  await pressCtrlZ();
  await waitFor("keyboard undo after returning to personal dashboard", async () => {
    const response = await fetch(new URL("/api/dashboard/configuration", baseUrl), {
      headers: { Cookie: sessionCookie },
    });
    const configuration = await response.json();
    const lineY = configuration.layout.find((item) => item.i === savedLineWidget.id)?.y;
    const tableY = configuration.layout.find((item) => item.i === savedTableWidget.id)?.y;
    return typeof lineY === "number" && typeof tableY === "number" && lineY > tableY;
  });

  await createComparisonWidget({ name: pieName, visualization: "pie" });
  const savedPieExpression = `(() => {
    const title = [...document.querySelectorAll("div")].find((item) =>
      item.childElementCount === 0 && item.innerText.trim() === ${JSON.stringify(pieName)}
    );
    const card = title?.closest('[class*="rounded-xl"], [class*="rounded-lg"]')
      ?? title?.parentElement?.parentElement?.parentElement;
    const indicators = card?.querySelector('button[aria-label="Настроить показатели"]');
    const sectors = card?.querySelectorAll(".recharts-sector");
    return Boolean(indicators && (sectors?.length ?? 0) >= 2);
  })()`;
  await waitFor("saved pie chart with indicators control", async () => cdp.evaluate(savedPieExpression));
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await toggleWidgetIndicators(pieName);
  await waitFor("mobile pie chart legend layout", async () => cdp.evaluate(`(() => {
    const legend = document.querySelector('[data-radix-popper-content-wrapper] [aria-label="Показатели графика"]');
    const popover = legend?.closest('[role="dialog"]');
    const bounds = popover?.getBoundingClientRect();
    return Boolean(legend
      && legend.innerText.includes(${JSON.stringify(`comparison-basis-a-${suffix}`)})
      && legend.innerText.includes(${JSON.stringify(`comparison-basis-b-${suffix}`)})
      && bounds
      && bounds.width <= 390
      && bounds.left >= 0
      && bounds.right <= 391);
  })()`));
  await toggleWidgetIndicators(pieName);
  await waitFor("mobile indicators popover closed", async () => cdp.evaluate(
    `!document.querySelector('[data-radix-popper-content-wrapper] [aria-label="Показатели графика"]')`,
  ));
  await cdp.send("Emulation.clearDeviceMetricsOverride");
  const savedPieWidgetResponse = await fetch(new URL("/api/dashboard/configuration", baseUrl), {
    headers: { Cookie: sessionCookie },
  });
  const dashboardWithPie = await savedPieWidgetResponse.json();
  const pieDefinitionsResponse = await fetch(new URL("/api/dashboard/widgets/custom", baseUrl), {
    headers: { Cookie: sessionCookie },
  });
  assert.equal(pieDefinitionsResponse.status, 200);
  const pieDefinitions = await pieDefinitionsResponse.json();
  const pieDefinition = pieDefinitions.find((definition) => definition.name === pieName);
  const savedPieWidget = dashboardWithPie.widgets.find((item) => item.widgetKey === pieDefinition?.widgetKey);
  assert.ok(savedPieWidget, "the pie widget should be present before testing removal undo");
  const removePieWidget = await cdp.evaluate(`(() => {
    const card = document.querySelector('[data-widget-id="${savedPieWidget.id}"]');
    const button = card?.querySelector('button[aria-label^="Удалить блок"]');
    button?.click();
    return Boolean(button);
  })()`);
  assert.equal(removePieWidget, true, "the widget should expose an in-card remove control");
  await waitFor("removed widget saved automatically", async () => {
    const response = await fetch(new URL("/api/dashboard/configuration", baseUrl), {
      headers: { Cookie: sessionCookie },
    });
    const configuration = await response.json();
    return !configuration.widgets.some((item) => item.id === savedPieWidget.id);
  });
  await clickButton("Отменить последнее изменение");
  await waitFor("removed widget restored and saved", async () => {
    const response = await fetch(new URL("/api/dashboard/configuration", baseUrl), {
      headers: { Cookie: sessionCookie },
    });
    const configuration = await response.json();
    return configuration.widgets.some((item) => item.id === savedPieWidget.id);
  });
  await pressCtrlShiftZ();
  await waitFor("keyboard redo saving the widget removal", async () => {
    const response = await fetch(new URL("/api/dashboard/configuration", baseUrl), {
      headers: { Cookie: sessionCookie },
    });
    const configuration = await response.json();
    return !configuration.widgets.some((item) => item.id === savedPieWidget.id);
  });
  await clickButton("Отменить последнее изменение");
  await waitFor("restored widget saved after keyboard redo", async () => {
    const response = await fetch(new URL("/api/dashboard/configuration", baseUrl), {
      headers: { Cookie: sessionCookie },
    });
    const configuration = await response.json();
    return configuration.widgets.some((item) => item.id === savedPieWidget.id);
  });
  await cdp.send("Page.reload", { ignoreCache: true });
  await waitFor("restored dashboard after page refresh", (page) =>
    page.path === "/dashboard" && page.body.includes(pieName), 45_000);
  const undoHistoryResetAfterRefresh = await cdp.evaluate(
    `document.querySelector('[data-testid="dashboard-undo"]')?.disabled === true`,
  );
  assert.equal(undoHistoryResetAfterRefresh, true, "a page refresh should start a new undo history");
  const refreshedDashboardResponse = await fetch(new URL("/api/dashboard/configuration", baseUrl), {
    headers: { Cookie: sessionCookie },
  });
  const refreshedDashboard = await refreshedDashboardResponse.json();
  assert.ok(
    refreshedDashboard.widgets.some((item) => item.id === savedPieWidget.id),
    "the undone widget removal should remain saved after refreshing the page",
  );

  await clickButton("Создать новый виджет");
  await waitFor("quick-start widget builder", (page) => page.dialog.includes("Быстрый старт из шаблона"));
  await clickQuickStartPreset("Последние сделки");
  await waitFor("quick-start recent deals fields", async () => cdp.evaluate(`(() => {
    const dialog = document.querySelector('[role="dialog"]');
    return dialog?.innerText.includes("Таблица сделок")
      && dialog?.innerText.includes("Поставщик")
      && dialog?.innerText.includes("Покупатель");
  })()`));
  const wholesaleRecordFields = await cdp.evaluate(`(() => {
    const dialog = document.querySelector('[role="dialog"]');
    return {
      source: dialog?.querySelector('[data-testid="custom-widget-record-source"]')?.innerText ?? "",
      text: dialog?.innerText ?? "",
    };
  })()`);
  assert.match(wholesaleRecordFields.source, /ОПТ/);
  assert.match(wholesaleRecordFields.text, /Поставщик/);
  assert.doesNotMatch(wholesaleRecordFields.text, /Борт/);

  await selectOption(
    '[data-testid="custom-widget-record-source"]',
    "records.refueling",
    "recent refueling table",
    "Заправки",
    "Заправки",
  );
  await waitFor("refueling-specific record fields", async () => cdp.evaluate(`(() => {
    const dialog = document.querySelector('[role="dialog"]');
    return dialog?.querySelector('[data-testid="custom-widget-record-source"]')?.innerText.includes("Заправки")
      && dialog?.innerText.includes("Борт")
      && !dialog?.innerText.includes("Поставщик");
  })()`));

  await selectOption(
    '[data-testid="custom-widget-record-source"]',
    "records.opt",
    "recent wholesale table",
    "ОПТ",
    "ОПТ",
  );
  await waitFor("wholesale-specific record fields after switching back", async () => cdp.evaluate(`(() => {
    const dialog = document.querySelector('[role="dialog"]');
    return dialog?.querySelector('[data-testid="custom-widget-record-source"]')?.innerText.includes("ОПТ")
      && dialog?.innerText.includes("Поставщик")
      && !dialog?.innerText.includes("Борт");
  })()`));
  await clickButton("Далее", "dialog");
  await waitFor("recent deals preview", (page) => page.dialog.includes("Предпросмотр"));
  await clickButton("Далее", "dialog");
  await waitFor("recent deals naming step", (page) => page.dialog.includes("Добавить на дашборд"));
  const recentDealsName = `Быстрый старт сделок ${suffix.slice(0, 8)}`;
  await setInput("#custom-widget-name", recentDealsName);
  await clickButton("Добавить на дашборд", "dialog");
  await waitFor(`saved quick-start widget "${recentDealsName}"`, (page) =>
    !page.dialog && page.body.includes(recentDealsName), 30_000);
  const recentDealsDefinitionsResponse = await fetch(new URL("/api/dashboard/widgets/custom", baseUrl), {
    headers: { Cookie: sessionCookie },
  });
  assert.equal(recentDealsDefinitionsResponse.status, 200);
  const recentDealsDefinitions = await recentDealsDefinitionsResponse.json();
  const recentDealsDefinition = recentDealsDefinitions.find((item) => item.name === recentDealsName);
  assert.ok(recentDealsDefinition, "the quick-start widget should be saved");
  assert.equal(recentDealsDefinition.metricKey, "records.opt");
  assert.equal(recentDealsDefinition.defaultConfig?.recordMetricKey, undefined);
  assert.equal(recentDealsDefinition.defaultConfig?.chartType, undefined);
  assert.equal(recentDealsDefinition.defaultConfig?.chartVisible, undefined);
  await waitFor("quick-start widget uses its source without a recordMetricKey", async () => cdp.evaluate(`(() => {
    const title = [...document.querySelectorAll("div")].find((item) =>
      item.childElementCount === 0 && item.innerText.trim() === ${JSON.stringify(recentDealsName)}
    );
    const card = title?.closest('[data-widget-id]');
    return Boolean(card?.querySelector("table")?.innerText.includes("Поставщик"));
  })()`));
});
