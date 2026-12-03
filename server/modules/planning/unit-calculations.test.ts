import assert from "node:assert/strict";
import test from "node:test";
import {
  calculatePlanningBalanceChainInTonnes,
  calculateWarehouseSummaryTonnes,
  normalizePlanningBalanceFields,
  normalizePlanningVolumeFields,
  planningVolumeTonnes,
  projectPlanningEntriesFromCurrentBalance,
} from "./unit-calculations";

test("planning volume normalization stores only tonnes", () => {
  assert.deepEqual(normalizePlanningVolumeFields({ volumeTonnes: "1.234567" }), {
    volumeTonnes: "1.23457",
  });
  assert.equal(normalizePlanningVolumeFields({}), undefined);
  assert.throws(
    () => normalizePlanningVolumeFields({ volumeTonnes: null }),
    /required in tonnes/,
  );
});

test("planning balance normalization accepts only tonnes", () => {
  assert.deepEqual(
    normalizePlanningBalanceFields({ balanceAfterTonnes: "2.500001" }),
    { balanceAfterTonnes: "2.50000" },
  );
  assert.deepEqual(
    normalizePlanningBalanceFields({ balanceAfterTonnes: null }),
    { balanceAfterTonnes: null },
  );
});

test("planning volume readers require the authoritative tonne field", () => {
  assert.equal(planningVolumeTonnes({ volumeTonnes: "0.125" }), 0.125);
  assert.throws(() => planningVolumeTonnes({}), /Missing planning volume/);
});

test("planning balance chain uses tonne balances and preserves precision", () => {
  const result = calculatePlanningBalanceChainInTonnes("1.50000", [
    {
      id: "income",
      type: "income",
      volumeTonnes: "0.12555",
      balanceAfterTonnes: null,
      isManualBalance: false,
    },
    {
      id: "manual",
      type: "expense",
      volumeTonnes: "0.01",
      balanceAfterTonnes: "2.25001",
      isManualBalance: true,
    },
    {
      id: "expense",
      type: "expense",
      volumeTonnes: "0.025",
      balanceAfterTonnes: null,
      isManualBalance: false,
    },
  ]);

  assert.deepEqual(result, [
    { id: "income", balanceAfterTonnes: "1.62555", shouldPersist: true },
    { id: "manual", balanceAfterTonnes: "2.25001", shouldPersist: false },
    { id: "expense", balanceAfterTonnes: "2.22501", shouldPersist: true },
  ]);
});

test("planning balance projection ignores stale stored auto-balances and honors manual anchors", () => {
  const projected = projectPlanningEntriesFromCurrentBalance("128.20600", [
    {
      id: "first-expense",
      type: "expense",
      volumeTonnes: "70",
      balanceAfterTonnes: "538.20600",
      isManualBalance: false,
    },
    {
      id: "first-income",
      type: "income",
      volumeTonnes: "66",
      balanceAfterTonnes: "604.20600",
      isManualBalance: false,
    },
    {
      id: "manual",
      type: "expense",
      volumeTonnes: "70",
      balanceAfterTonnes: "500.00000",
      isManualBalance: true,
    },
    {
      id: "after-manual",
      type: "income",
      volumeTonnes: "22",
      balanceAfterTonnes: "522.00000",
      isManualBalance: false,
    },
  ]);

  assert.deepEqual(
    projected.map(({ id, balanceAfterTonnes }) => ({ id, balanceAfterTonnes })),
    [
      { id: "first-expense", balanceAfterTonnes: "58.20600" },
      { id: "first-income", balanceAfterTonnes: "124.20600" },
      { id: "manual", balanceAfterTonnes: "500.00000" },
      { id: "after-manual", balanceAfterTonnes: "522.00000" },
    ],
  );
});

test("planning projections match the three December 2026 warehouse examples", () => {
  const penzaEntries = [
    { id: "p1", type: "expense", volumeTonnes: 70 },
    { id: "p2", type: "income", volumeTonnes: 66 },
    { id: "p3", type: "income", volumeTonnes: 22 },
    { id: "p4", type: "expense", volumeTonnes: 70 },
    { id: "p5", type: "income", volumeTonnes: 66 },
    { id: "p6", type: "expense", volumeTonnes: 70 },
    { id: "p7", type: "income", volumeTonnes: 66 },
    { id: "p8", type: "expense", volumeTonnes: 70 },
    { id: "p9", type: "income", volumeTonnes: 66 },
    { id: "p10", type: "expense", volumeTonnes: 70 },
    { id: "p11", type: "income", volumeTonnes: 66 },
    { id: "p12", type: "expense", volumeTonnes: 70 },
    { id: "p13", type: "income", volumeTonnes: 66 },
  ].map((entry) => ({
    ...entry,
    balanceAfterTonnes: "606.20600",
    isManualBalance: false,
  }));
  const vorkutaEntries = Array.from({ length: 5 }, (_, index) => ({
    id: `v${index + 1}`,
    type: "expense",
    volumeTonnes: 5,
    balanceAfterTonnes: "108.68900",
    isManualBalance: false,
  }));
  const syktyvkarEntries = [
    { id: "s1", type: "expense", volumeTonnes: 15 },
    { id: "s2", type: "expense", volumeTonnes: 15 },
    { id: "s3", type: "expense", volumeTonnes: 15 },
    { id: "s4", type: "income", volumeTonnes: 66 },
    { id: "s5", type: "expense", volumeTonnes: 11 },
    { id: "s6", type: "expense", volumeTonnes: 10 },
    { id: "s7", type: "income", volumeTonnes: 45 },
    { id: "s8", type: "expense", volumeTonnes: 10 },
  ].map((entry) => ({
    ...entry,
    balanceAfterTonnes: "133.06600",
    isManualBalance: false,
  }));

  assert.equal(
    projectPlanningEntriesFromCurrentBalance("128.20600", penzaEntries).at(-1)
      ?.balanceAfterTonnes,
    "126.20600",
  );
  assert.equal(
    projectPlanningEntriesFromCurrentBalance("61.96400", vorkutaEntries).at(-1)
      ?.balanceAfterTonnes,
    "36.96400",
  );
  assert.equal(
    projectPlanningEntriesFromCurrentBalance("98.06600", syktyvkarEntries).at(
      -1,
    )?.balanceAfterTonnes,
    "133.06600",
  );
});

test("planning warehouse summaries keep all quantities in tonnes", () => {
  assert.deepEqual(calculateWarehouseSummaryTonnes(1.2, 0.2, "1.0", "2.0"), {
    plannedIncomeTonnes: 1.2,
    plannedExpenseTonnes: 0.2,
    balancePlanTonnes: 1,
    balanceFactTonnes: 2,
  });
});
