import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { freePort, withTemporaryPostgres } from "./lib/temporary-postgres.mjs";
import { startAssistantMockOllama } from "./lib/assistant-mock-ollama.mjs";
import { runStockRestorationSuite } from "./lib/stock-restoration-suite.mjs";

const { Pool } = pg;
const projectRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
let appProcess;
let assistantMock;

function startApp(env) {
  const child = spawn(
    process.execPath,
    ["--import", "tsx", "server/index.ts"],
    { cwd: projectRoot, env, stdio: "inherit" },
  );
  appProcess = child;
  return child;
}

async function verifyWarehouseVatLockCleanup(pool, projectRoot) {
  await pool.query(
    `ALTER TABLE public.warehouses
     ADD COLUMN IF NOT EXISTS vat_rate_lock_version INTEGER NOT NULL DEFAULT 0`,
  );

  const suffix = randomUUID();
  const inserted = await pool.query(
    `INSERT INTO public.warehouses
       (name, current_balance_tonnes, pvkj_balance_tonnes,
        vat_rate_assigned, vat_rate, vat_rate_lock_version)
     VALUES
       ($1, 0, 0, TRUE, 17, 0),
       ($2, 0, 0, TRUE, 22, 1)
     RETURNING id, name`,
    [`legacy-vat-lock-${suffix}`, `current-vat-lock-${suffix}`],
  );
  const legacyId = inserted.rows.find((row) => row.name.startsWith("legacy-vat-lock-")).id;
  const currentId = inserted.rows.find((row) => row.name.startsWith("current-vat-lock-")).id;

  try {
    const migration = await readFile(
      resolve(projectRoot, "migrations/0135_cleanup_legacy_warehouse_vat_locks.sql"),
      "utf8",
    );
    await pool.query(migration);

    const result = await pool.query(
      `SELECT id, vat_rate_assigned, vat_rate_id, vat_rate
       FROM public.warehouses
       WHERE id = ANY($1::uuid[])
       ORDER BY id`,
      [[legacyId, currentId]],
    );
    const legacy = result.rows.find((row) => row.id === legacyId);
    const current = result.rows.find((row) => row.id === currentId);
    assert.deepEqual(
      { assigned: legacy.vat_rate_assigned, rateId: legacy.vat_rate_id, rate: legacy.vat_rate },
      { assigned: false, rateId: null, rate: null },
      "legacy inferred VAT assignments are cleared",
    );
    assert.deepEqual(
      { assigned: current.vat_rate_assigned, rateId: current.vat_rate_id, rate: current.vat_rate },
      { assigned: true, rateId: null, rate: "22.0000" },
      "current VAT assignments survive cleanup",
    );

    const column = await pool.query(
      `SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name = 'warehouses'
         AND column_name = 'vat_rate_lock_version'`,
    );
    assert.equal(column.rowCount, 0, "the temporary VAT lock version column is removed");
    await pool.query(migration);
  } finally {
    await pool.query(
      `DELETE FROM public.warehouses WHERE id = ANY($1::uuid[])`,
      [[legacyId, currentId]],
    );
  }
}

async function waitForApp(child, baseUrl) {
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Test application exited early with code ${child.exitCode}.`);
    }
    try {
      const response = await fetch(`${baseUrl}/api/auth/user`, {
        signal: AbortSignal.timeout(2_000),
      });
      if (response.status === 401) return;
    } catch {
      // The server is still starting.
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 250));
  }
  throw new Error("Timed out waiting for the isolated test application.");
}

async function stopApp() {
  const child = appProcess;
  appProcess = undefined;
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  child.kill("SIGTERM");
  await Promise.race([
    new Promise((resolvePromise) => child.once("exit", resolvePromise)),
    new Promise((resolvePromise) =>
      setTimeout(() => {
        if (child.exitCode === null) child.kill("SIGKILL");
        resolvePromise();
      }, 5_000),
    ),
  ]);
}

async function main({ createDatabase, run }) {
  const only1c = process.argv.includes("--only-1c");
  const databaseEnvironment = await createDatabase("critical_flows");
  const appPort = await freePort();
  const baseUrl = `http://127.0.0.1:${appPort}`;
  const testEmail = `flow-${randomUUID()}@example.test`;
  const testPassword = randomBytes(24).toString("base64url");
  const appEnv = {
    ...databaseEnvironment,
    NODE_ENV: "development",
    PORT: String(appPort),
    SESSION_SECRET: randomBytes(32).toString("hex"),
    E2E_BASE_URL: baseUrl,
    E2E_ADMIN_EMAIL: testEmail,
    E2E_ADMIN_PASSWORD: testPassword,
  };

  try {
    if (process.argv.includes("--only-assistant") || process.argv.length === 2) {
      assistantMock = await startAssistantMockOllama();
      appEnv.OLLAMA_BASE_URL = assistantMock.baseUrl;
      appEnv.OLLAMA_MODEL = "assistant-test-model";
    }
    console.log("Applying the current schema to the isolated app database...");
    await run("npx", ["drizzle-kit", "push", "--force"], appEnv);
    const migrationPool = new Pool({ connectionString: appEnv.DATABASE_URL });
    try {
      for (const migrationFile of [
        "migrations/0123_role_onboarding_scenarios_and_access_revision.sql",
        "migrations/0124_dashboard_configuration_schema_version.sql",
        "migrations/0125_dashboard_period_summary_widgets.sql",
        "migrations/0126_user_activity_intervals.sql",
        "migrations/0127_dashboard_summary_filters_and_config_v2.sql",
        "migrations/0128_activity_interval_retention_index.sql",
        "migrations/0129_dashboard_role_sharing.sql",
        "migrations/0130_unit_international_code.sql",
        "migrations/0139_1c_deal_export_status.sql",
      ]) {
        await migrationPool.query(await readFile(resolve(projectRoot, migrationFile), "utf8"));
      }
    } finally {
      await migrationPool.end();
    }
    const vatMigrationPool = new Pool({ connectionString: appEnv.DATABASE_URL });
    try {
      await verifyWarehouseVatLockCleanup(vatMigrationPool, projectRoot);
    } finally {
      await vatMigrationPool.end();
    }
    const appPool = new Pool({ connectionString: appEnv.DATABASE_URL });
    try {
      await appPool.query(
        `INSERT INTO roles (name, description, permissions, is_default, is_system)
         VALUES ('Админ', 'Temporary critical-flow test role', ARRAY[]::text[], true, true)`,
      );
    } finally {
      await appPool.end();
    }

    console.log("Starting the app with a generated, isolated test account...");
    const child = startApp(appEnv);
    await waitForApp(child, baseUrl);
    if (process.argv.includes("--only-onboarding")) {
      await run(
        process.execPath,
        ["--test", "tests/onboarding-api.test.mjs"],
        appEnv,
      );
      await stopApp();
      console.log("Role onboarding API test passed.");
      return;
    }
    if (process.argv.includes("--only-assistant")) {
      await run(
        process.execPath,
        ["--test", "tests/assistant-analytics.test.mjs"],
        appEnv,
      );
      await stopApp();
      console.log("Assistant analytics integration test passed.");
      return;
    }
    if (process.argv.includes("--only-activity")) {
      await run(
        process.execPath,
        ["--import", "tsx", "--test", "tests/activity-api.test.mjs"],
        appEnv,
      );
      await stopApp();
      console.log("Activity API test passed.");
      return;
    }
    if (process.argv.includes("--only-dashboard")) {
      await run(
        process.execPath,
        ["--test", "tests/dashboard-api.test.mjs"],
        appEnv,
      );
      await stopApp();
      console.log("Dashboard API test passed.");
      return;
    }
    if (process.argv.includes("--only-dashboard-ui")) {
      await run(
        process.execPath,
        ["--test", "tests/dashboard-comparison-ui.test.mjs"],
        appEnv,
      );
      await stopApp();
      console.log("Dashboard comparison browser test passed.");
      return;
    }
    if (process.argv.includes("--only-planning-ui") || process.argv.includes("--only-planning")) {
      await run(
        process.execPath,
        ["--test", "tests/planning-scenarios-ui.test.mjs"],
        appEnv,
      );
      if (process.argv.includes("--only-planning")) {
        await run(process.execPath, ["--test", "tests/planning-logistics-flow.test.mjs"], appEnv);
      }
      await stopApp();
      console.log("Planning scenario UI test passed.");
      return;
    }
    if (process.argv.includes("--only-planning-logistics")) {
      await run(
        process.execPath,
        ["--test", "tests/planning-logistics-flow.test.mjs"],
        appEnv,
      );
      await stopApp();
      console.log("Planning and logistics history test passed.");
      return;
    }
    if (process.argv.includes("--only-warehouse-audit")) {
      await run(
        process.execPath,
        ["--test", "tests/warehouse-audit.test.mjs"],
        appEnv,
      );
      await stopApp();
      console.log("Warehouse audit integration test passed.");
      return;
    }
    if (process.argv.includes("--only-vat-movement")) {
      await run(
        process.execPath,
        [
          "--test",
          "--test-name-pattern=authenticated refueling and OPT flows reconcile inventory",
          "tests/critical-user-flows.test.mjs",
        ],
        appEnv,
      );
      await stopApp();
      console.log("Warehouse VAT movement integration test passed.");
      return;
    }
    if (process.argv.includes("--only-ui-core")) {
      await run(
        process.execPath,
        ["--test", "tests/ui-core-pages.test.mjs"],
        appEnv,
      );
      await stopApp();
      console.log("Core pages UI test passed.");
      return;
    }
    if (only1c) {
      await run(
        process.execPath,
        ["--test", "tests/1c-integration-api.test.mjs"],
        appEnv,
      );
      await run(
        process.execPath,
        ["--test", "tests/1c-integration-ui.test.mjs"],
        appEnv,
      );
      await stopApp();
      console.log("1C integration API tests passed.");
      return;
    }
    await run(
      process.execPath,
      ["--test", "tests/critical-user-flows.test.mjs"],
      appEnv,
    );
    await run(
      process.execPath,
      ["--test", "tests/warehouse-audit.test.mjs"],
      appEnv,
    );
    await run(
      process.execPath,
      ["--test", "tests/sse-recalculation.test.mjs"],
      appEnv,
    );
    await run(
      process.execPath,
      ["--test", "tests/planning-logistics-flow.test.mjs"],
      appEnv,
    );
    await run(
      process.execPath,
      ["--test", "tests/planning-scenarios-ui.test.mjs"],
      appEnv,
    );
    await run(
      process.execPath,
      ["--test", "tests/1c-integration-api.test.mjs"],
      appEnv,
    );
    await run(
      process.execPath,
      ["--test", "tests/1c-integration-ui.test.mjs"],
      appEnv,
    );
    await run(
      process.execPath,
      ["--test", "tests/ui-core-pages.test.mjs"],
      appEnv,
    );
    await run(
      process.execPath,
      ["--test", "tests/assistant-analytics.test.mjs"],
      appEnv,
    );
    await stopApp();

    console.log("Running the existing stock restoration suite in a second disposable database...");
    const stockEnvironment = await createDatabase("stock_restore");
    await runStockRestorationSuite(run, stockEnvironment);
    console.log("Critical user-flow and stock-restoration tests passed.");
  } finally {
    await stopApp();
    await assistantMock?.close();
  }
}

withTemporaryPostgres(main).catch((error) => {
  console.error(error);
  process.exitCode = error.exitCode ?? 1;
});
