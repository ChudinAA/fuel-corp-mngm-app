import assert from "node:assert/strict";
import test from "node:test";

const baseUrl = process.env.E2E_BASE_URL;
const email = process.env.E2E_ADMIN_EMAIL;
const password = process.env.E2E_ADMIN_PASSWORD;
let sessionCookie = "";

async function api(path, init = {}) {
  const headers = new Headers(init.headers);
  if (sessionCookie) headers.set("Cookie", sessionCookie);
  if (init.body) headers.set("Content-Type", "application/json");
  const response = await fetch(new URL(path, baseUrl), { ...init, headers });
  const body = await response.json().catch(() => null);
  return { response, body };
}

test("dashboard configurations and templates remain personal and permission-filtered", async () => {
  const anonymous = await fetch(new URL("/api/dashboard/configuration", baseUrl));
  assert.equal(anonymous.status, 401);

  const registration = await fetch(new URL("/api/auth/register", baseUrl), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email,
      password,
      firstName: "Dashboard",
      lastName: "Test",
    }),
  });
  assert.equal(registration.status, 201);
  sessionCookie = registration.headers.get("set-cookie")?.split(";", 1)[0] ?? "";
  assert.ok(sessionCookie);

  const available = await api("/api/dashboard/widgets/available");
  assert.equal(available.response.status, 200);
  assert.ok(available.body.some((widget) => widget.widgetKey === "opt_summary"));
  assert.ok(available.body.some((widget) => widget.widgetKey === "refueling_summary"));

  const initial = await api("/api/dashboard/configuration");
  assert.equal(initial.response.status, 200);
  assert.equal(initial.body, null);

  const widget = {
    id: "opt-main",
    widgetKey: "opt_summary",
    x: 0,
    y: 0,
    w: 6,
    h: 3,
    config: { range: "month" },
  };
  const layout = [{ i: widget.id, x: 0, y: 0, w: 6, h: 3 }];
  const saved = await api("/api/dashboard/configuration", {
    method: "POST",
    body: JSON.stringify({ layout, widgets: [widget] }),
  });
  assert.equal(saved.response.status, 200);
  assert.equal(saved.body.widgets[0].config.range, "month");
  assert.equal(saved.body.configVersion, 1);

  const readBack = await api("/api/dashboard/configuration");
  assert.equal(readBack.response.status, 200);
  assert.equal(readBack.body.widgets[0].widgetKey, "opt_summary");

  const invalidLayout = await api("/api/dashboard/configuration", {
    method: "POST",
    body: JSON.stringify({ layout: [], widgets: [widget] }),
  });
  assert.equal(invalidLayout.response.status, 400);

  const unauthorizedWidget = await api("/api/dashboard/configuration", {
    method: "POST",
    body: JSON.stringify({
      layout: [{ i: "private", x: 0, y: 0, w: 4, h: 2 }],
      widgets: [{ id: "private", widgetKey: "unregistered_private_widget", x: 0, y: 0, w: 4, h: 2 }],
    }),
  });
  assert.equal(unauthorizedWidget.response.status, 403);

  const template = await api("/api/dashboard/templates", {
    method: "POST",
    body: JSON.stringify({ name: "Личный шаблон", layout, widgets: [widget] }),
  });
  assert.equal(template.response.status, 200);
  const templates = await api("/api/dashboard/templates");
  assert.equal(templates.response.status, 200);
  assert.equal(templates.body.find((item) => item.id === template.body.id)?.canDelete, true);

  const applied = await api(`/api/dashboard/templates/${template.body.id}/apply`, { method: "POST" });
  assert.equal(applied.response.status, 200);
  assert.equal(applied.body.widgets[0].widgetKey, "opt_summary");

  const removed = await api(`/api/dashboard/templates/${template.body.id}`, { method: "DELETE" });
  assert.equal(removed.response.status, 200);
});
