import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const projectRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const runnerPath = join(projectRoot, "scripts/apply-post-merge-migrations.sh");

function createHarness(t, migrations) {
  const directory = mkdtempSync(join(tmpdir(), "post-merge-migrations-test-"));
  const migrationsDirectory = join(directory, "migrations");
  const binDirectory = join(directory, "bin");
  const logPath = join(directory, "psql.log");
  mkdirSync(migrationsDirectory, { recursive: true });
  mkdirSync(binDirectory);
  t.after(() => rmSync(directory, { recursive: true, force: true }));

  for (const filename of migrations) {
    const path = join(migrationsDirectory, filename);
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, "-- test migration\n");
  }

  const psqlPath = join(binDirectory, "psql");
  writeFileSync(
    psqlPath,
    `#!/usr/bin/env bash
set -e
filename="\${@: -1}"
basename "\${filename}" >> "$POST_MERGE_TEST_LOG"
if [[ "\${POST_MERGE_TEST_FAIL_ON:-}" == "$(basename "\${filename}")" ]]; then
  exit 17
fi
`,
  );
  chmodSync(psqlPath, 0o755);

  return {
    run(environment = {}) {
      writeFileSync(logPath, "");
      const result = spawnSync("bash", [runnerPath], {
        cwd: projectRoot,
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: `${binDirectory}:${process.env.PATH ?? ""}`,
          DATABASE_URL: "postgresql://unused@example.invalid/test",
          POST_MERGE_MIGRATIONS_DIR: migrationsDirectory,
          POST_MERGE_TEST_LOG: logPath,
          ...environment,
        },
      });
      return {
        ...result,
        applied: readFileSync(logPath, "utf8").trim().split("\n").filter(Boolean),
      };
    },
  };
}

test("automatically applies migrations newer than the baseline in order", (t) => {
  const harness = createHarness(t, [
    "0140_later_change.sql",
    "0137_existing_baseline.sql",
    "0138_new_change.sql",
    "0129_legacy_change.sql",
    "manual/manual_seed.sql",
  ]);
  const result = harness.run();

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.applied, [
    "0138_new_change.sql",
    "0140_later_change.sql",
  ]);
});

test("stops immediately when an automatically discovered migration fails", (t) => {
  const harness = createHarness(t, [
    "0138_first_change.sql",
    "0139_second_change.sql",
  ]);
  const result = harness.run({ POST_MERGE_TEST_FAIL_ON: "0138_first_change.sql" });

  assert.equal(result.status, 17);
  assert.deepEqual(result.applied, ["0138_first_change.sql"]);
});

test("rejects duplicate versions among automatically discovered migrations", (t) => {
  const harness = createHarness(t, [
    "0138_first_change.sql",
    "0138_second_change.sql",
  ]);
  const result = harness.run();

  assert.equal(result.status, 1);
  assert.match(result.stderr, /Duplicate post-merge migration version 0138/);
  assert.deepEqual(result.applied, []);
});
