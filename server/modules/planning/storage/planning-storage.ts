import { eq, and, gte, lte, lt, isNull, isNotNull, asc, or, sql, inArray } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { db } from "server/db";
import {
  planEntries,
  freeVolumeAllocations,
  supplierAllocatedVolumes,
  planningResources,
  planningSettings,
  planningComments,
  planningScenarios,
  planningTopLevelVolumes,
  warehouseSupplyTags,
  warehouseBases,
  warehouses,
  warehouseTransactions,
  suppliers,
  customers,
  users,
  bases,
  supplierBases,
  opt,
  aircraftRefueling,
  movement,
} from "@shared/schema";
import { SOURCE_TYPE } from "@shared/constants";
import { planningMonth, preservePlanningScope, validatePlanningScope } from "../scope";
import type {
  IPlanningStorage,
  PlanEntry,
  InsertPlanEntry,
  FreeVolumeAllocation,
  FreeVolumeAllocationWithNames,
  InsertFreeVolumeAllocation,
  SupplierAllocatedVolume,
  InsertSupplierAllocatedVolume,
  PlanningResource,
  PlanningResourceWithSupplier,
  InsertPlanningResource,
  PlanningComment,
  PlanningCommentWithUser,
  InsertPlanningComment,
  PlanEntryWithMeta,
  ActualsByDate,
  ActualDetailItem,
  ResourceSummaryRow,
  WarehouseSummaryRow,
  CustomerSummaryRow,
  PlanningScenario,
  InsertPlanningScenario,
  PlanningTopLevelVolume,
  InsertPlanningTopLevelVolume,
  PlanningTopLevelVolumeWithNames,
  TopLevelWarehouseSummary,
  WarehouseSupplyTag,
  InsertWarehouseSupplyTag,
  WarehouseSupplyTagWithSupplier,
} from "./types";
import {
  calculatePlanningBalanceChainInTonnes,
  calculateWarehouseSummaryTonnes,
  normalizePlanningBalanceFields,
  normalizePlanningVolumeFields,
  planningVolumeTonnes,
  projectPlanningEntriesFromCurrentBalance,
} from "../unit-calculations";

function startOfDay(dateStr: string): Date {
  const d = new Date(dateStr);
  d.setHours(0, 0, 0, 0);
  return d;
}

function isMonthInPast(dateStr: string): boolean {
  const now = new Date();
  const entry = new Date(dateStr);
  const nowMonthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const entryMonthStart = new Date(entry.getFullYear(), entry.getMonth(), 1);
  return entryMonthStart.getTime() < nowMonthStart.getTime();
}

function isEntryLockedByDate(date: string): boolean {
  const today = startOfDay(new Date().toISOString());
  const entryDate = startOfDay(date);
  return entryDate.getTime() <= today.getTime();
}

function buildScenarioFilter(col: any, scenarioId?: string | null) {
  if (scenarioId) {
    return eq(col, scenarioId);
  }
  return isNull(col);
}

export class PlanningStorage implements IPlanningStorage {
  private async recalculateWarehouseChain(warehouseId: string, date: string, scenarioId?: string | null): Promise<void> {
    const { periodFrom, periodTo } = planningMonth(date);
    const warehouse = await db.query.warehouses.findFirst({
      where: eq(warehouses.id, warehouseId),
    });
    const entries = await db
      .select()
      .from(planEntries)
      .where(
        and(eq(planEntries.warehouseId, warehouseId), isNull(planEntries.deletedAt),
          buildScenarioFilter(planEntries.scenarioId, scenarioId),
          gte(planEntries.date, periodFrom),
          sql`${planEntries.date} < ${periodTo}::date + interval '1 day'`),
      )
      .orderBy(asc(planEntries.date), asc(planEntries.createdAt));

    const recalculated = calculatePlanningBalanceChainInTonnes(
      warehouse?.currentBalanceTonnes ?? 0,
      entries,
    );
    const entryById = new Map(entries.map((entry) => [entry.id, entry]));

    for (const result of recalculated) {
      if (!result.shouldPersist) continue;
      const entry = entryById.get(result.id);
      const existingBalanceTonnes =
        entry?.balanceAfterTonnes === null || entry?.balanceAfterTonnes === undefined
          ? Number.NaN
          : Number(entry.balanceAfterTonnes);
      if (
        entry &&
        existingBalanceTonnes !== Number(result.balanceAfterTonnes)
      ) {
        await db
          .update(planEntries)
          .set({
            balanceAfterTonnes: result.balanceAfterTonnes,
          })
          .where(eq(planEntries.id, result.id));
      }
    }
  }

  async getPlanEntries(
    warehouseId: string,
    dateFrom: string,
    dateTo: string,
    scenarioId?: string | null,
  ): Promise<PlanEntryWithMeta[]> {
    const rows = await db
      .select()
      .from(planEntries)
      .where(
        and(
          eq(planEntries.warehouseId, warehouseId),
          isNull(planEntries.deletedAt),
          gte(planEntries.date, dateFrom),
          sql`${planEntries.date} < ${dateTo}::date + interval '1 day'`,
          buildScenarioFilter(planEntries.scenarioId, scenarioId),
        ),
      )
      .orderBy(asc(planEntries.date), asc(planEntries.createdAt));
    const warehouse = await db.query.warehouses.findFirst({
      where: eq(warehouses.id, warehouseId),
    });
    const projectedRows = projectPlanningEntriesFromCurrentBalance(
      warehouse?.currentBalanceTonnes ?? 0,
      rows,
    );

    const counterpartyIds = Array.from(
      new Set(projectedRows.map((r) => r.counterpartyId).filter(Boolean) as string[]),
    );

    const basisIds = Array.from(
      new Set(projectedRows.map((r) => (r as any).basisId).filter(Boolean) as string[]),
    );

    const [supplierRows, customerRows, basisRows] = await Promise.all([
      counterpartyIds.length
        ? db
            .select({ id: suppliers.id, name: suppliers.name })
            .from(suppliers)
            .where(inArray(suppliers.id, counterpartyIds))
        : Promise.resolve([]),
      counterpartyIds.length
        ? db
            .select({ id: customers.id, name: customers.name })
            .from(customers)
            .where(inArray(customers.id, counterpartyIds))
        : Promise.resolve([]),
      basisIds.length
        ? db
            .select({ id: bases.id, name: bases.name })
            .from(bases)
            .where(inArray(bases.id, basisIds))
        : Promise.resolve([]),
    ]);

    const nameMap = new Map<string, string>();
    supplierRows.forEach((s) => nameMap.set(s.id, s.name));
    customerRows.forEach((c) => nameMap.set(c.id, c.name));
    const basisNameMap = new Map(basisRows.map((b) => [b.id, b.name]));

    return projectedRows.map((r) => ({
      ...r,
      isLocked: isEntryLockedByDate(r.date),
      counterpartyName: r.counterpartyId ? nameMap.get(r.counterpartyId) || null : null,
      basisName: (r as any).basisId ? basisNameMap.get((r as any).basisId) || null : null,
    }));
  }

  async getPlanEntry(id: string): Promise<PlanEntry | undefined> {
    return db.query.planEntries.findFirst({
      where: and(eq(planEntries.id, id), isNull(planEntries.deletedAt)),
    });
  }

  async createPlanEntry(data: InsertPlanEntry): Promise<PlanEntry> {
    await validatePlanningScope(data);
    const [created] = await db
      .insert(planEntries)
      .values({
        ...data,
        productType: "kerosene",
        ...normalizePlanningVolumeFields(data),
        ...normalizePlanningBalanceFields(data),
      })
      .returning();
    await this.recalculateWarehouseChain(created.warehouseId, created.date, created.scenarioId);
    const refreshed = await this.getPlanEntry(created.id);
    return refreshed!;
  }

  async updatePlanEntry(
    id: string,
    data: Partial<InsertPlanEntry>,
    userId?: string,
  ): Promise<PlanEntry | undefined> {
    const existing = await this.getPlanEntry(id);
    if (!existing) return undefined;
    if (data.productType !== undefined && data.productType !== "kerosene") {
      throw new Error("В планировании можно указывать только керосин");
    }
    preservePlanningScope(existing, data);
    await validatePlanningScope({ ...existing, ...data });

    const [updated] = await db
      .update(planEntries)
      .set({
        ...data,
        ...normalizePlanningVolumeFields(data),
        ...normalizePlanningBalanceFields(data),
        updatedAt: sql`NOW()`,
        updatedById: userId,
      })
      .where(eq(planEntries.id, id))
      .returning();

    await this.recalculateWarehouseChain(updated.warehouseId, updated.date, updated.scenarioId);
    if (existing.warehouseId !== updated.warehouseId) {
      await this.recalculateWarehouseChain(existing.warehouseId, existing.date, existing.scenarioId);
    }
    return this.getPlanEntry(id);
  }

  async deletePlanEntry(id: string, userId?: string): Promise<boolean> {
    const existing = await this.getPlanEntry(id);
    if (!existing) return false;

    await db
      .update(planEntries)
      .set({ deletedAt: sql`NOW()`, deletedById: userId })
      .where(eq(planEntries.id, id));

    await this.recalculateWarehouseChain(existing.warehouseId, existing.date, existing.scenarioId);
    return true;
  }

  async getFreeVolumeAllocations(
    warehouseId: string,
    dateFrom: string,
    dateTo: string,
    scenarioId?: string | null,
  ): Promise<FreeVolumeAllocationWithNames[]> {
    const whereClause = warehouseId
      ? and(
          eq(freeVolumeAllocations.warehouseId, warehouseId),
          isNull(freeVolumeAllocations.deletedAt),
          gte(freeVolumeAllocations.date, dateFrom),
          sql`${freeVolumeAllocations.date} < ${dateTo}::date + interval '1 day'`,
          buildScenarioFilter(freeVolumeAllocations.scenarioId, scenarioId),
        )
      : isNull(freeVolumeAllocations.deletedAt);

    const rows = await db
      .select()
      .from(freeVolumeAllocations)
      .where(whereClause)
      .orderBy(asc(freeVolumeAllocations.date));

    if (rows.length === 0) return [];

    const allIds = [
      ...new Set([
        ...rows.map((r) => r.fromCounterpartyId),
        ...rows.map((r) => r.toCounterpartyId),
      ].filter(Boolean)),
    ] as string[];

    const [supplierRows, customerRows] = await Promise.all([
      allIds.length > 0
        ? db.select({ id: suppliers.id, name: suppliers.name }).from(suppliers).where(inArray(suppliers.id, allIds))
        : Promise.resolve([]),
      allIds.length > 0
        ? db.select({ id: customers.id, name: customers.name }).from(customers).where(inArray(customers.id, allIds))
        : Promise.resolve([]),
    ]);

    const supplierMap = new Map(supplierRows.map((s) => [s.id, s.name]));
    const customerMap = new Map(customerRows.map((c) => [c.id, c.name]));

    return rows.map((r) => ({
      ...r,
      fromName: r.fromCounterpartyId
        ? (supplierMap.get(r.fromCounterpartyId) ?? customerMap.get(r.fromCounterpartyId) ?? null)
        : null,
      toName: r.toCounterpartyId
        ? (customerMap.get(r.toCounterpartyId) ?? supplierMap.get(r.toCounterpartyId) ?? null)
        : null,
    }));
  }

  async createFreeVolumeAllocation(
    data: InsertFreeVolumeAllocation,
  ): Promise<FreeVolumeAllocation> {
    await validatePlanningScope(data);
    const [created] = await db
      .insert(freeVolumeAllocations)
      .values({ ...data, ...normalizePlanningVolumeFields(data) })
      .returning();
    return created;
  }

  async updateFreeVolumeAllocation(
    id: string,
    data: Partial<InsertFreeVolumeAllocation>,
    userId?: string,
  ): Promise<FreeVolumeAllocation | undefined> {
    const existing = await db.query.freeVolumeAllocations.findFirst({
      where: and(eq(freeVolumeAllocations.id, id), isNull(freeVolumeAllocations.deletedAt)),
    });
    if (!existing) return undefined;
    preservePlanningScope(existing, data);
    await validatePlanningScope({ ...existing, ...data });
    const [updated] = await db
      .update(freeVolumeAllocations)
      .set({
        ...data,
        ...normalizePlanningVolumeFields(data),
        updatedAt: sql`NOW()`,
        updatedById: userId,
      })
      .where(eq(freeVolumeAllocations.id, id))
      .returning();
    return updated;
  }

  async deleteFreeVolumeAllocation(id: string, userId?: string): Promise<boolean> {
    await db
      .update(freeVolumeAllocations)
      .set({ deletedAt: sql`NOW()`, deletedById: userId })
      .where(eq(freeVolumeAllocations.id, id));
    return true;
  }

  async getSupplierAllocatedVolumes(
    periodFrom: string,
    periodTo: string,
    scenarioId?: string | null,
  ): Promise<SupplierAllocatedVolume[]> {
    return db
      .select()
      .from(supplierAllocatedVolumes)
      .where(
        and(
          isNull(supplierAllocatedVolumes.deletedAt),
          eq(supplierAllocatedVolumes.periodFrom, periodFrom),
          eq(supplierAllocatedVolumes.periodTo, periodTo),
          buildScenarioFilter(supplierAllocatedVolumes.scenarioId, scenarioId),
        ),
      );
  }

  async getSupplierAllocatedVolumesBySupplier(
    supplierId: string,
    scenarioId?: string | null,
  ): Promise<SupplierAllocatedVolume[]> {
    return db
      .select()
      .from(supplierAllocatedVolumes)
      .where(
        and(
          isNull(supplierAllocatedVolumes.deletedAt),
          eq(supplierAllocatedVolumes.supplierId, supplierId),
          buildScenarioFilter(supplierAllocatedVolumes.scenarioId, scenarioId),
        ),
      )
      .orderBy(asc(supplierAllocatedVolumes.periodFrom));
  }

  async upsertSupplierAllocatedVolume(
    data: InsertSupplierAllocatedVolume,
  ): Promise<SupplierAllocatedVolume> {
    await validatePlanningScope(data);
    const existing = await db.query.supplierAllocatedVolumes.findFirst({
      where: and(
        eq(supplierAllocatedVolumes.supplierId, data.supplierId),
        eq(supplierAllocatedVolumes.periodFrom, data.periodFrom),
        eq(supplierAllocatedVolumes.periodTo, data.periodTo),
        buildScenarioFilter(supplierAllocatedVolumes.scenarioId, data.scenarioId),
        isNull(supplierAllocatedVolumes.deletedAt),
      ),
    });

    if (existing) {
      const [updated] = await db
        .update(supplierAllocatedVolumes)
        .set({
          ...data,
          ...normalizePlanningVolumeFields(data),
          updatedAt: sql`NOW()`,
          updatedById: data.createdById,
        })
        .where(eq(supplierAllocatedVolumes.id, existing.id))
        .returning();
      return updated;
    }

    const [created] = await db
      .insert(supplierAllocatedVolumes)
      .values({ ...data, ...normalizePlanningVolumeFields(data) })
      .returning();
    return created;
  }

  // ============ PLANNING RESOURCES ============

  async getPlanningResources(): Promise<PlanningResourceWithSupplier[]> {
    const rows = await db
      .select()
      .from(planningResources)
      .where(isNull(planningResources.deletedAt))
      .orderBy(asc(planningResources.createdAt));

    if (rows.length === 0) return [];

    const supplierIds = rows.map((r) => r.supplierId);
    const basisIds = Array.from(
      new Set(rows.map((r) => (r as any).basisId).filter(Boolean) as string[]),
    );
    const [supplierRows, basisRows] = await Promise.all([
      db
        .select({ id: suppliers.id, name: suppliers.name })
        .from(suppliers)
        .where(inArray(suppliers.id, supplierIds)),
      basisIds.length
        ? db
            .select({ id: bases.id, name: bases.name })
            .from(bases)
            .where(inArray(bases.id, basisIds))
        : Promise.resolve([]),
    ]);

    const nameMap = new Map(supplierRows.map((s) => [s.id, s.name]));
    const basisNameMap = new Map(basisRows.map((b) => [b.id, b.name]));

    return rows.map((r) => ({
      ...r,
      supplierName: nameMap.get(r.supplierId) || "—",
      basisName: (r as any).basisId ? basisNameMap.get((r as any).basisId) || null : null,
    }));
  }

  async createPlanningResource(data: InsertPlanningResource): Promise<PlanningResource> {
    const [created] = await db.insert(planningResources).values(data).returning();
    return created;
  }

  async updatePlanningResource(
    id: string,
    data: Partial<InsertPlanningResource>,
    userId?: string,
  ): Promise<PlanningResource | undefined> {
    const [updated] = await db
      .update(planningResources)
      .set({ ...data, updatedAt: sql`NOW()`, updatedById: userId })
      .where(eq(planningResources.id, id))
      .returning();
    return updated;
  }

  async deletePlanningResource(id: string, userId?: string): Promise<boolean> {
    await db
      .update(planningResources)
      .set({ deletedAt: sql`NOW()`, deletedById: userId })
      .where(eq(planningResources.id, id));
    return true;
  }

  // ============ PLANNING SETTINGS ============

  async getPlanningSettings(): Promise<Record<string, string>> {
    const rows = await db.select().from(planningSettings);
    const result: Record<string, string> = {};
    for (const row of rows) {
      result[row.key] = row.value;
    }
    return result;
  }

  async upsertPlanningSetting(key: string, value: string, userId?: string): Promise<void> {
    await db
      .insert(planningSettings)
      .values({ key, value, updatedById: userId })
      .onConflictDoUpdate({
        target: planningSettings.key,
        set: { value, updatedAt: sql`NOW()`, updatedById: userId },
      });
  }

  // ============ PLANNING COMMENTS ============

  async getPlanningComments(
    entityType: string,
    entityId: string,
    fieldKey: string,
    periodFrom?: string,
    periodTo?: string,
    scenarioId?: string | null,
  ): Promise<PlanningCommentWithUser[]> {
    // Individual row IDs already identify the scope; old comments may have no scenario.
    const rowComment = entityType === "plan_entry" || entityType === "free_volume_allocation";
    const rows = await db
      .select()
      .from(planningComments)
      .where(
        and(
          eq(planningComments.entityType, entityType),
          eq(planningComments.entityId, entityId),
          eq(planningComments.fieldKey, fieldKey),
          periodFrom ? eq(planningComments.periodFrom, periodFrom) : isNull(planningComments.periodFrom),
          periodTo ? eq(planningComments.periodTo, periodTo) : isNull(planningComments.periodTo),
          rowComment ? undefined : buildScenarioFilter(planningComments.scenarioId, scenarioId),
        ),
      )
      .orderBy(asc(planningComments.createdAt));

    if (rows.length === 0) return [];

    const userIds = [...new Set(rows.map((r) => r.userId))];
    const userRows = await db
      .select({ id: users.id, firstName: users.firstName, lastName: users.lastName, email: users.email })
      .from(users)
      .where(inArray(users.id, userIds));

    const userMap = new Map(
      userRows.map((u) => [
        u.id,
        `${u.firstName || ""} ${u.lastName || ""}`.trim() || u.email || "—",
      ]),
    );

    return rows.map((r) => ({
      ...r,
      userName: userMap.get(r.userId) || "—",
    }));
  }

  async createPlanningComment(data: InsertPlanningComment): Promise<PlanningComment> {
    await validatePlanningScope(data);
    // Comments on individual rows inherit that row's context, including legacy comments.
    const table = data.entityType === "plan_entry" ? planEntries
      : data.entityType === "free_volume_allocation" ? freeVolumeAllocations : null;
    if (table) {
      const [parent] = await db.select().from(table).where(and(eq(table.id, data.entityId), isNull(table.deletedAt)));
      if (!parent) throw new Error("Запись комментария не найдена");
      data = { ...data, scenarioId: parent.scenarioId, periodFrom: null, periodTo: null };
    }
    const [created] = await db.insert(planningComments).values(data).returning();
    return created;
  }

  async updatePlanningComment(
    id: string,
    userId: string,
    data: { text?: string; isHighPriority?: boolean },
  ): Promise<PlanningComment | null> {
    const [existing] = await db
      .select()
      .from(planningComments)
      .where(eq(planningComments.id, id));
    if (!existing || existing.userId !== userId) return null;

    const [updated] = await db
      .update(planningComments)
      .set(data)
      .where(eq(planningComments.id, id))
      .returning();
    return updated ?? null;
  }

  async deletePlanningComment(id: string, userId: string): Promise<boolean> {
    const [existing] = await db
      .select()
      .from(planningComments)
      .where(eq(planningComments.id, id));
    if (!existing || existing.userId !== userId) return false;

    await db.delete(planningComments).where(eq(planningComments.id, id));
    return true;
  }

  // ============ ACTUALS ============

  async getActuals(
    warehouseId: string,
    dateFrom: string,
    dateTo: string,
  ): Promise<ActualsByDate[]> {
    const transactions = await db
      .select()
      .from(warehouseTransactions)
      .where(
        and(
          eq(warehouseTransactions.warehouseId, warehouseId),
          isNull(warehouseTransactions.deletedAt),
          sql`DATE(COALESCE(${warehouseTransactions.transactionDate}, ${warehouseTransactions.createdAt})) >= ${dateFrom}::date`,
          sql`DATE(COALESCE(${warehouseTransactions.transactionDate}, ${warehouseTransactions.createdAt})) <= ${dateTo}::date`,
        ),
      )
      .orderBy(
        sql`DATE(COALESCE(${warehouseTransactions.transactionDate}, ${warehouseTransactions.createdAt}))`,
        sql`COALESCE(${warehouseTransactions.transactionDate}, ${warehouseTransactions.createdAt})`,
      );

    const optSourceIds = transactions
      .filter((t) => t.sourceType === SOURCE_TYPE.OPT && t.sourceId)
      .map((t) => t.sourceId!);
    const refuelSourceIds = transactions
      .filter((t) => t.sourceType === SOURCE_TYPE.REFUELING && t.sourceId)
      .map((t) => t.sourceId!);

    const movementSourceIds = transactions
      .filter((t) => t.sourceType === SOURCE_TYPE.MOVEMENT && t.sourceId)
      .map((t) => t.sourceId!);

    const [optRows, refuelRows, movementRows] = await Promise.all([
      optSourceIds.length > 0
        ? db
            .select({ id: opt.id, buyerId: opt.buyerId })
            .from(opt)
            .where(inArray(opt.id, optSourceIds))
        : Promise.resolve([]),
      refuelSourceIds.length > 0
        ? db
            .select({ id: aircraftRefueling.id, buyerId: aircraftRefueling.buyerId })
            .from(aircraftRefueling)
            .where(inArray(aircraftRefueling.id, refuelSourceIds))
        : Promise.resolve([]),
      movementSourceIds.length > 0
        ? db
            .select({
              id: movement.id,
              fromWarehouseId: movement.fromWarehouseId,
              toWarehouseId: movement.toWarehouseId,
            })
            .from(movement)
            .where(inArray(movement.id, movementSourceIds))
        : Promise.resolve([]),
    ]);

    const movWarehouseIdSet = new Set(
      movementRows
        .flatMap((r) => [r.fromWarehouseId, r.toWarehouseId])
        .filter(Boolean) as string[],
    );
    const movWarehouseRows =
      movWarehouseIdSet.size > 0
        ? await db
            .select({ id: warehouses.id, name: warehouses.name })
            .from(warehouses)
            .where(inArray(warehouses.id, [...movWarehouseIdSet]))
        : [];
    const movWarehouseNameMap = new Map(movWarehouseRows.map((r) => [r.id, r.name]));
    const movementInfoMap = new Map(movementRows.map((r) => [r.id, r]));

    const sourceToBuyer = new Map<string, string | null>();
    optRows.forEach((r) => sourceToBuyer.set(r.id, r.buyerId));
    refuelRows.forEach((r) => sourceToBuyer.set(r.id, r.buyerId));

    const allBuyerIds = [
      ...new Set(
        [...optRows, ...refuelRows]
          .map((r) => r.buyerId)
          .filter(Boolean) as string[],
      ),
    ];
    const buyerRows =
      allBuyerIds.length > 0
        ? await db
            .select({ id: customers.id, name: customers.name })
            .from(customers)
            .where(inArray(customers.id, allBuyerIds))
        : [];
    const buyerNameMap = new Map(buyerRows.map((r) => [r.id, r.name]));

    const byDate = new Map<
      string,
      { row: ActualsByDate; incomeTonnes: number; expenseTonnes: number }
    >();

    for (const t of transactions) {
      const rawDate = (t.transactionDate || t.createdAt || "").slice(0, 10);
      const dateKey = rawDate;
      if (!byDate.has(dateKey)) {
        byDate.set(dateKey, {
          row: {
            date: dateKey,
            incomeActualTonnes: "0.00000",
            expenseActualTonnes: "0.00000",
            factBalanceAfterTonnes: t.balanceAfterTonnes || null,
            details: [],
          },
          incomeTonnes: 0,
          expenseTonnes: 0,
        });
      }
      const daily = byDate.get(dateKey)!;
      const entry = daily.row;
      const balanceAfterTonnes = t.balanceAfterTonnes ?? null;
      if (balanceAfterTonnes !== null) {
        entry.factBalanceAfterTonnes = balanceAfterTonnes;
      }

      if (t.quantityTonnes == null) {
        throw new Error(
          `Warehouse transaction ${t.id} has no saved quantityTonnes`,
        );
      }
      const rawQty = Number.parseFloat(t.quantityTonnes);
      if (!Number.isFinite(rawQty)) {
        throw new Error(
          `Warehouse transaction ${t.id} has invalid quantityTonnes`,
        );
      }
      const absQty = Math.abs(rawQty);
      const quantityTonnes = absQty;
      let isExpense: boolean;

      if (t.transactionType === "inventory") {
        isExpense = rawQty < 0;
      } else if (
        t.transactionType === "receipt" ||
        t.transactionType === "transfer_in"
      ) {
        isExpense = false;
      } else {
        isExpense = true;
      }

      if (isExpense) {
        daily.expenseTonnes += quantityTonnes;
      } else {
        daily.incomeTonnes += quantityTonnes;
      }

      let counterpartyName: string | null = null;
      if (t.sourceId && sourceToBuyer.has(t.sourceId)) {
        const buyerId = sourceToBuyer.get(t.sourceId);
        if (buyerId) counterpartyName = buyerNameMap.get(buyerId) || null;
      } else if (t.sourceType === SOURCE_TYPE.MOVEMENT && t.sourceId && movementInfoMap.has(t.sourceId)) {
        const mov = movementInfoMap.get(t.sourceId)!;
        if (!isExpense && mov.fromWarehouseId) {
          const name = movWarehouseNameMap.get(mov.fromWarehouseId);
          if (name) counterpartyName = `от: ${name}`;
        } else if (isExpense && mov.toWarehouseId) {
          const name = movWarehouseNameMap.get(mov.toWarehouseId);
          if (name) counterpartyName = `на: ${name}`;
        }
      }

      let label: string;
      if (t.transactionType === "inventory") {
        label = `Инвентаризация (${isExpense ? "расход" : "приход"})`;
      } else if (t.sourceType === SOURCE_TYPE.OPT) {
        label = "ОПТ";
      } else if (t.sourceType === SOURCE_TYPE.REFUELING) {
        label = "Заправка ВС";
      } else if (t.sourceType === SOURCE_TYPE.REFUELING_ABROAD) {
        label = "Заправка ВС (Зарубеж)";
      } else if (t.sourceType === SOURCE_TYPE.MOVEMENT) {
        label = "Перемещение/Биржа";
      } else {
        label = t.sourceType || "Операция";
      }

      entry.details.push({
        sourceType: t.sourceType || "",
        sourceId: t.sourceId || "",
        label,
        quantityTonnes: quantityTonnes.toFixed(5),
        date: dateKey,
        isExpense,
        balanceAfterTonnes,
        counterpartyName,
        productType: t.productType || null,
      });
    }

    return Array.from(byDate.values()).map(
      ({ row, incomeTonnes, expenseTonnes }) => ({
        ...row,
        incomeActualTonnes: incomeTonnes.toFixed(5),
        expenseActualTonnes: expenseTonnes.toFixed(5),
      }),
    );
  }

  async getExpenseExecutionByBases(
    basisIds: string[],
    dateFrom: string,
    dateTo: string,
    accessibleWarehouseIds: string[],
  ) {
    if (!basisIds.length || !accessibleWarehouseIds.length) return [];
    const endExclusive = new Date(Date.parse(`${dateTo}T00:00:00.000Z`) + 86_400_000)
      .toISOString()
      .slice(0, 10);
    const activeWarehouseConditions = [
      inArray(warehouses.id, accessibleWarehouseIds),
      eq(warehouses.isActive, true),
      isNull(warehouses.deletedAt),
    ];
    const uniqueWarehouseBases = db.selectDistinct({
      warehouseId: warehouseBases.warehouseId,
      baseId: warehouseBases.baseId,
    }).from(warehouseBases).as("unique_warehouse_bases");
    const [basisRows, plannedRows, actualRows] = await Promise.all([
      db.select({ id: bases.id, name: bases.name })
        .from(bases)
        .innerJoin(warehouseBases, eq(warehouseBases.baseId, bases.id))
        .innerJoin(warehouses, eq(warehouses.id, warehouseBases.warehouseId))
        .where(and(
          inArray(bases.id, basisIds),
          eq(bases.isActive, true),
          isNull(bases.deletedAt),
          ...activeWarehouseConditions,
        ))
        .groupBy(bases.id, bases.name)
        .orderBy(asc(bases.name)),
      db.select({
        basisId: planEntries.basisId,
        productType: planEntries.productType,
        tonnes: sql<string>`COALESCE(SUM(ABS(CAST(${planEntries.volumeTonnes} AS NUMERIC))), 0)::text`,
      })
        .from(planEntries)
        .innerJoin(warehouses, eq(planEntries.warehouseId, warehouses.id))
        .where(and(
          eq(planEntries.type, "expense"),
          isNull(planEntries.deletedAt),
          isNull(planEntries.scenarioId),
          inArray(planEntries.basisId, basisIds),
          gte(planEntries.date, dateFrom),
          lt(planEntries.date, endExclusive),
          ...activeWarehouseConditions,
        ))
        .groupBy(planEntries.basisId, planEntries.productType),
      db.select({
        basisId: warehouseBases.baseId,
        productType: warehouseTransactions.productType,
        tonnes: sql<string>`COALESCE(SUM(CASE
          WHEN ${warehouseTransactions.transactionType} = 'inventory'
            THEN CASE WHEN CAST(${warehouseTransactions.quantityTonnes} AS NUMERIC) < 0
              THEN ABS(CAST(${warehouseTransactions.quantityTonnes} AS NUMERIC)) ELSE 0 END
          WHEN ${warehouseTransactions.transactionType} IN ('receipt', 'transfer_in') THEN 0
          ELSE ABS(CAST(${warehouseTransactions.quantityTonnes} AS NUMERIC))
        END), 0)::text`,
      })
        .from(warehouseTransactions)
        .innerJoin(warehouses, eq(warehouseTransactions.warehouseId, warehouses.id))
        .innerJoin(uniqueWarehouseBases, eq(uniqueWarehouseBases.warehouseId, warehouses.id))
        .where(and(
          isNull(warehouseTransactions.deletedAt),
          inArray(uniqueWarehouseBases.baseId, basisIds),
          sql`DATE(COALESCE(${warehouseTransactions.transactionDate}, ${warehouseTransactions.createdAt})) >= ${dateFrom}::date`,
          sql`DATE(COALESCE(${warehouseTransactions.transactionDate}, ${warehouseTransactions.createdAt})) <= ${dateTo}::date`,
          or(
            inArray(warehouseTransactions.productType, ["kerosene", "pvkj"]),
            isNull(warehouseTransactions.productType),
          ),
          ...activeWarehouseConditions,
        ))
        .groupBy(uniqueWarehouseBases.baseId, warehouseTransactions.productType),
    ]);
    const plannedByBasisProduct = new Map<string, string>(
      plannedRows.map((row) => [`${row.basisId}:${row.productType ?? "__unclassified"}`, row.tonnes]),
    );
    const actualByBasisProduct = new Map<string, string>(
      actualRows.map((row) => [`${row.basisId}:${row.productType ?? "__unclassified"}`, row.tonnes]),
    );
    const hasUnclassified = actualRows.some((row) => row.productType === null);
    const productTypes: Array<string | null> = ["kerosene", "pvkj", ...(hasUnclassified ? [null] : [])];
    return basisRows.flatMap((basis) => productTypes.map((productType) => {
      const productKey = productType ?? "__unclassified";
      return {
        basisId: basis.id,
        basisName: basis.name,
        productType,
        plannedExpenseTonnes: plannedByBasisProduct.get(`${basis.id}:${productKey}`) ?? "0",
        actualExpenseTonnes: actualByBasisProduct.get(`${basis.id}:${productKey}`) ?? "0",
      };
    }));
  }

  async getMonthlyWarehouseEconomics(
    dateFrom: string,
    dateTo: string,
    accessibleWarehouseIds: string[],
    selectedProductTypes: readonly ("kerosene" | "pvkj")[] = ["kerosene", "pvkj"],
  ): Promise<Array<{
    month: string;
    allocatedVolumeTonnes: string;
    productTotals: Array<{
      productType: string | null;
      plannedIncomeTonnes: string;
      plannedExpenseTonnes: string;
      actualIncomeTonnes: string;
      actualExpenseTonnes: string;
    }>;
  }>> {
    if (!accessibleWarehouseIds.length) return [];
    const endExclusive = new Date(Date.parse(`${dateTo}T00:00:00.000Z`) + 86_400_000)
      .toISOString()
      .slice(0, 10);
    const warehouseFilter = [
      inArray(warehouses.id, accessibleWarehouseIds),
      eq(warehouses.isActive, true),
      isNull(warehouses.deletedAt),
    ];
    const monthLabel = (column: typeof planEntries.date) =>
      sql<string>`to_char(date_trunc('month', ${column}::timestamp), 'YYYY-MM')`;
    const [plans, actuals, allocations] = await Promise.all([
      db.select({
        month: monthLabel(planEntries.date),
        type: planEntries.type,
        productType: planEntries.productType,
        tonnes: sql<string>`COALESCE(SUM(ABS(CAST(${planEntries.volumeTonnes} AS NUMERIC))), 0)::text`,
      })
        .from(planEntries)
        .innerJoin(warehouses, eq(planEntries.warehouseId, warehouses.id))
        .where(and(
          isNull(planEntries.deletedAt),
          isNull(planEntries.scenarioId),
          gte(planEntries.date, dateFrom),
          lt(planEntries.date, endExclusive),
          ...warehouseFilter,
        ))
        .groupBy(monthLabel(planEntries.date), planEntries.type, planEntries.productType),
      db.select({
        month: sql<string>`to_char(date_trunc('month', COALESCE(${warehouseTransactions.transactionDate}, ${warehouseTransactions.createdAt})::timestamp), 'YYYY-MM')`,
        productType: warehouseTransactions.productType,
        incomeTonnes: sql<string>`COALESCE(SUM(CASE
          WHEN ${warehouseTransactions.transactionType} = 'inventory'
            THEN CASE WHEN CAST(${warehouseTransactions.quantityTonnes} AS NUMERIC) > 0
              THEN ABS(CAST(${warehouseTransactions.quantityTonnes} AS NUMERIC)) ELSE 0 END
          WHEN ${warehouseTransactions.transactionType} IN ('receipt', 'transfer_in')
            THEN ABS(CAST(${warehouseTransactions.quantityTonnes} AS NUMERIC))
          ELSE 0
        END), 0)::text`,
        expenseTonnes: sql<string>`COALESCE(SUM(CASE
          WHEN ${warehouseTransactions.transactionType} = 'inventory'
            THEN CASE WHEN CAST(${warehouseTransactions.quantityTonnes} AS NUMERIC) < 0
              THEN ABS(CAST(${warehouseTransactions.quantityTonnes} AS NUMERIC)) ELSE 0 END
          WHEN ${warehouseTransactions.transactionType} IN ('receipt', 'transfer_in') THEN 0
          ELSE ABS(CAST(${warehouseTransactions.quantityTonnes} AS NUMERIC))
        END), 0)::text`,
      })
        .from(warehouseTransactions)
        .innerJoin(warehouses, eq(warehouseTransactions.warehouseId, warehouses.id))
        .where(and(
          isNull(warehouseTransactions.deletedAt),
          sql`COALESCE(${warehouseTransactions.transactionDate}, ${warehouseTransactions.createdAt}) >= ${dateFrom}::date`,
          sql`COALESCE(${warehouseTransactions.transactionDate}, ${warehouseTransactions.createdAt}) < ${endExclusive}::date`,
          or(
            inArray(warehouseTransactions.productType, ["kerosene", "pvkj"]),
            isNull(warehouseTransactions.productType),
          ),
          ...warehouseFilter,
        ))
        .groupBy(
          sql`date_trunc('month', COALESCE(${warehouseTransactions.transactionDate}, ${warehouseTransactions.createdAt})::timestamp)`,
          warehouseTransactions.productType,
        ),
      db.select({
        month: sql<string>`to_char(date_trunc('month', ${freeVolumeAllocations.date}::timestamp), 'YYYY-MM')`,
        tonnes: sql<string>`COALESCE(SUM(ABS(CAST(${freeVolumeAllocations.volumeTonnes} AS NUMERIC))), 0)::text`,
      })
        .from(freeVolumeAllocations)
        .innerJoin(warehouses, eq(freeVolumeAllocations.warehouseId, warehouses.id))
        .where(and(
          isNull(freeVolumeAllocations.deletedAt),
          isNull(freeVolumeAllocations.scenarioId),
          gte(freeVolumeAllocations.date, dateFrom),
          lt(freeVolumeAllocations.date, endExclusive),
          ...warehouseFilter,
        ))
        .groupBy(sql`date_trunc('month', ${freeVolumeAllocations.date}::timestamp)`),
    ]);

    const byMonth = new Map<string, {
      allocatedVolumeTonnes: number;
      productTotals: Map<string, {
        productType: string | null;
        plannedIncomeTonnes: number;
        plannedExpenseTonnes: number;
        actualIncomeTonnes: number;
        actualExpenseTonnes: number;
      }>;
    }>();
    const getMonth = (month: string) => {
      let row = byMonth.get(month);
      if (!row) {
        row = {
          allocatedVolumeTonnes: 0,
          productTotals: new Map(),
        };
        byMonth.set(month, row);
      }
      return row;
    };
    const getProduct = (month: string, productType: string | null) => {
      const products = getMonth(month).productTotals;
      const key = productType ?? "__unclassified";
      let product = products.get(key);
      if (!product) {
        product = {
          productType,
          plannedIncomeTonnes: 0,
          plannedExpenseTonnes: 0,
          actualIncomeTonnes: 0,
          actualExpenseTonnes: 0,
        };
        products.set(key, product);
      }
      return product;
    };
    for (const plan of plans) {
      const product = getProduct(plan.month, plan.productType);
      if (plan.type === "income") product.plannedIncomeTonnes += Number(plan.tonnes);
      else if (plan.type === "expense") product.plannedExpenseTonnes += Number(plan.tonnes);
    }
    for (const actual of actuals) {
      const product = getProduct(actual.month, actual.productType);
      product.actualIncomeTonnes += Number(actual.incomeTonnes);
      product.actualExpenseTonnes += Number(actual.expenseTonnes);
    }
    for (const allocation of allocations) {
      getMonth(allocation.month).allocatedVolumeTonnes += Number(allocation.tonnes);
    }
    return Array.from(byMonth, ([month, values]) => {
      const productTotals = new Map(values.productTotals);
      for (const productType of selectedProductTypes) {
        const key = productType;
        if (!productTotals.has(key)) {
          productTotals.set(key, {
            productType,
            plannedIncomeTonnes: 0,
            plannedExpenseTonnes: 0,
            actualIncomeTonnes: 0,
            actualExpenseTonnes: 0,
          });
        }
      }
      const productOrder = [
        ...(["kerosene", "pvkj"] as const).filter((productType) =>
          selectedProductTypes.includes(productType),
        ),
        ...(productTotals.has("__unclassified") ? [null] : []),
      ];
      return {
        month,
        allocatedVolumeTonnes: values.allocatedVolumeTonnes.toFixed(5),
        productTotals: productOrder
          .map((productType) => productTotals.get(productType ?? "__unclassified")!)
          .map((product) => ({
            productType: product.productType,
            plannedIncomeTonnes: product.plannedIncomeTonnes.toFixed(5),
            plannedExpenseTonnes: product.plannedExpenseTonnes.toFixed(5),
            actualIncomeTonnes: product.actualIncomeTonnes.toFixed(5),
            actualExpenseTonnes: product.actualExpenseTonnes.toFixed(5),
          })),
      };
    });
  }

  // ============ SUMMARIES ============

  async getResourcesSummary(
    periodFrom: string,
    periodTo: string,
    scenarioId?: string | null,
  ): Promise<ResourceSummaryRow[]> {
    const resources = await this.getPlanningResources();
    if (resources.length === 0) return [];

    const resourceSupplierIds = resources.map((r) => r.supplierId);

    const incomeEntries = await db
      .select()
      .from(planEntries)
      .where(
        and(
          isNull(planEntries.deletedAt),
          eq(planEntries.type, "income"),
          gte(planEntries.date, periodFrom),
          sql`${planEntries.date} < ${periodTo}::date + interval '1 day'`,
          buildScenarioFilter(planEntries.scenarioId, scenarioId),
        ),
      );

    const allAllocations = await db
      .select()
      .from(freeVolumeAllocations)
      .where(
        and(
          isNull(freeVolumeAllocations.deletedAt),
          gte(freeVolumeAllocations.date, periodFrom),
          sql`${freeVolumeAllocations.date} < ${periodTo}::date + interval '1 day'`,
          buildScenarioFilter(freeVolumeAllocations.scenarioId, scenarioId),
        ),
      );

    const allAllocatedVolumes = await db
      .select()
      .from(supplierAllocatedVolumes)
      .where(
        and(
          isNull(supplierAllocatedVolumes.deletedAt),
          inArray(supplierAllocatedVolumes.supplierId, resourceSupplierIds),
          buildScenarioFilter(supplierAllocatedVolumes.scenarioId, scenarioId),
        ),
      );

    const demandBySupplier = new Map<string, number>();
    let unassignedDemand = 0;
    for (const e of incomeEntries) {
      if (!e.counterpartyId) {
        unassignedDemand += planningVolumeTonnes(e, "plan volume");
        continue;
      }
      demandBySupplier.set(
        e.counterpartyId,
        (demandBySupplier.get(e.counterpartyId) || 0) +
          planningVolumeTonnes(e, "plan volume"),
      );
    }

    for (const a of allAllocations) {
      if (a.fromCounterpartyId) {
        demandBySupplier.set(
          a.fromCounterpartyId,
          (demandBySupplier.get(a.fromCounterpartyId) || 0) +
            planningVolumeTonnes(a, "allocation volume"),
        );
      }
    }

    const pFrom = new Date(periodFrom);
    const pTo = new Date(periodTo);

    const allocatedBySupplier = new Map<string, number>();
    for (const av of allAllocatedVolumes) {
      const avFrom = new Date(av.periodFrom);
      const avTo = new Date(av.periodTo);
      if (avFrom <= pTo && avTo >= pFrom) {
        const cur = allocatedBySupplier.get(av.supplierId) || 0;
        allocatedBySupplier.set(
          av.supplierId,
          cur + planningVolumeTonnes(av, "allocated volume"),
        );
      }
    }

    // Get top-level volumes per supplier for the period
    const topLevelRows = await db
      .select()
      .from(planningTopLevelVolumes)
      .where(
        and(
          isNull(planningTopLevelVolumes.deletedAt),
          inArray(planningTopLevelVolumes.supplierId, resourceSupplierIds),
          lte(planningTopLevelVolumes.periodFrom, periodTo),
          gte(planningTopLevelVolumes.periodTo, periodFrom),
          buildScenarioFilter(planningTopLevelVolumes.scenarioId, scenarioId),
        ),
      );

    const topLevelIncomeBySupplier = new Map<string, number>();
    const topLevelExpenseBySupplier = new Map<string, number>();
    for (const tlv of topLevelRows) {
      if (tlv.type === "income") {
        const cur = topLevelIncomeBySupplier.get(tlv.supplierId) || 0;
        topLevelIncomeBySupplier.set(
          tlv.supplierId,
          cur + planningVolumeTonnes(tlv, "top-level volume"),
        );
      } else {
        const cur = topLevelExpenseBySupplier.get(tlv.supplierId) || 0;
        topLevelExpenseBySupplier.set(
          tlv.supplierId,
          cur + planningVolumeTonnes(tlv, "top-level volume"),
        );
      }
    }

    const rows = resources.map((res) => {
      const allocatedVolumeTonnes =
        allocatedBySupplier.get(res.supplierId) || 0;
      const demandTonnes = demandBySupplier.get(res.supplierId) || 0;
      const topLevelIncomeTonnes =
        topLevelIncomeBySupplier.get(res.supplierId) || 0;
      const topLevelExpenseTonnes =
        topLevelExpenseBySupplier.get(res.supplierId) || 0;
      return {
        supplierId: res.supplierId,
        supplierName: res.supplierName,
        allocatedVolumeTonnes: allocatedVolumeTonnes.toFixed(5),
        demandTonnes: demandTonnes.toFixed(5),
        balanceTonnes: (allocatedVolumeTonnes - demandTonnes).toFixed(5),
        topLevelVolumeTonnes: (
          topLevelIncomeTonnes + topLevelExpenseTonnes
        ).toFixed(5),
        topLevelIncomeTonnes: topLevelIncomeTonnes.toFixed(5),
        topLevelExpenseTonnes: topLevelExpenseTonnes.toFixed(5),
      };
    });

    if (unassignedDemand > 0) {
      rows.push({
        supplierId: null as any,
        supplierName: "Не указан поставщик",
        allocatedVolumeTonnes: "0.00000",
        demandTonnes: unassignedDemand.toFixed(5),
        balanceTonnes: (-unassignedDemand).toFixed(5),
        topLevelVolumeTonnes: "0.00000",
        topLevelIncomeTonnes: "0.00000",
        topLevelExpenseTonnes: "0.00000",
        isUnassigned: true,
      } as any);
    }

    return rows;
  }

  async getWarehousesSummary(
    periodFrom: string,
    periodTo: string,
    scenarioId?: string | null,
  ): Promise<WarehouseSummaryRow[]> {
    const activeWarehouses = await db
      .select()
      .from(warehouses)
      .where(isNull(warehouses.deletedAt));

    const entries = await db
      .select()
      .from(planEntries)
      .where(
        and(
          isNull(planEntries.deletedAt),
          gte(planEntries.date, periodFrom),
          sql`${planEntries.date} < ${periodTo}::date + interval '1 day'`,
          buildScenarioFilter(planEntries.scenarioId, scenarioId),
        ),
      )
      .orderBy(asc(planEntries.date), asc(planEntries.createdAt));

    const result: WarehouseSummaryRow[] = [];

    for (const wh of activeWarehouses) {
      const whEntries = entries.filter((e) => e.warehouseId === wh.id);
      const plannedIncome = whEntries
        .filter((e) => e.type === "income")
        .reduce(
          (sum, e) =>
            sum + planningVolumeTonnes(e, "plan volume"),
          0,
        );
      const plannedExpense = whEntries
        .filter((e) => e.type === "expense")
        .reduce(
          (sum, e) =>
            sum + planningVolumeTonnes(e, "plan volume"),
          0,
        );
      const projectedEntries = projectPlanningEntriesFromCurrentBalance(
        wh.currentBalanceTonnes ?? 0,
        whEntries,
      );
      const lastEntry = projectedEntries[projectedEntries.length - 1];
      const balancePlanTonnes = lastEntry?.balanceAfterTonnes ?? "0";
      const balanceFactTonnes = wh.currentBalanceTonnes ?? "0";
      const tonneValues = calculateWarehouseSummaryTonnes(
        plannedIncome,
        plannedExpense,
        balancePlanTonnes,
        balanceFactTonnes,
      );

      result.push({
        warehouseId: wh.id,
        warehouseName: wh.name,
        plannedIncomeTonnes: tonneValues.plannedIncomeTonnes.toFixed(5),
        plannedExpenseTonnes: tonneValues.plannedExpenseTonnes.toFixed(5),
        balancePlanTonnes: tonneValues.balancePlanTonnes.toFixed(5),
        balanceFactTonnes: tonneValues.balanceFactTonnes.toFixed(5),
      });
    }

    return result;
  }

  async getCustomersSummary(
    periodFrom: string,
    periodTo: string,
    scenarioId?: string | null,
  ): Promise<CustomerSummaryRow[]> {
    const expenseEntries = await db
      .select()
      .from(planEntries)
      .where(
        and(
          isNull(planEntries.deletedAt),
          eq(planEntries.type, "expense"),
          gte(planEntries.date, periodFrom),
          sql`${planEntries.date} < ${periodTo}::date + interval '1 day'`,
          buildScenarioFilter(planEntries.scenarioId, scenarioId),
        ),
      );

    const volumeByCustomer = new Map<string, number>();
    // warehouseId → volume for each customer
    const warehouseVolumeByCustomer = new Map<string, Map<string, number>>();

    for (const e of expenseEntries) {
      if (!e.counterpartyId) continue;
      volumeByCustomer.set(
        e.counterpartyId,
        (volumeByCustomer.get(e.counterpartyId) || 0) +
          planningVolumeTonnes(e, "plan volume"),
      );
      if (!warehouseVolumeByCustomer.has(e.counterpartyId)) {
        warehouseVolumeByCustomer.set(e.counterpartyId, new Map());
      }
      const whMap = warehouseVolumeByCustomer.get(e.counterpartyId)!;
      whMap.set(
        e.warehouseId,
        (whMap.get(e.warehouseId) || 0) +
          planningVolumeTonnes(e, "plan volume"),
      );
    }

    if (volumeByCustomer.size === 0) return [];

    const customerIds = Array.from(volumeByCustomer.keys());
    const warehouseIds = Array.from(
      new Set(expenseEntries.map((e) => e.warehouseId))
    );

    const [customerRows, warehouseRows] = await Promise.all([
      db
        .select({ id: customers.id, name: customers.name })
        .from(customers)
        .where(inArray(customers.id, customerIds)),
      warehouseIds.length > 0
        ? db
            .select({ id: warehouses.id, name: warehouses.name })
            .from(warehouses)
            .where(inArray(warehouses.id, warehouseIds))
        : Promise.resolve([]),
    ]);

    const nameMap = new Map(customerRows.map((c) => [c.id, c.name]));
    const warehouseNameMap = new Map(warehouseRows.map((w) => [w.id, w.name]));

    return Array.from(volumeByCustomer.entries()).map(([customerId, volume]) => {
      const whMap = warehouseVolumeByCustomer.get(customerId) || new Map();
      const whVolumes = Array.from(whMap.entries()).map(([wid, vol]) => ({
        warehouseId: wid,
        warehouseName: warehouseNameMap.get(wid) || "—",
        volumeTonnes: vol.toFixed(5),
      }));
      return {
        customerId,
        customerName: nameMap.get(customerId) || "—",
        volumeTonnes: volume.toFixed(5),
        warehouses: whVolumes,
      };
    });
  }

  // ============ PLANNING SCENARIOS ============

  async getPlanningScenario(id: string): Promise<PlanningScenario | undefined> {
    return db.query.planningScenarios.findFirst({
      where: and(eq(planningScenarios.id, id), isNull(planningScenarios.deletedAt)),
    });
  }

  async getPlanningScenarios(periodFrom?: string, periodTo?: string): Promise<PlanningScenario[]> {
    const conditions: any[] = [isNull(planningScenarios.deletedAt)];
    if (periodFrom && periodTo) {
      conditions.push(or(
        and(eq(planningScenarios.periodFrom, periodFrom), eq(planningScenarios.periodTo, periodTo)),
        isNull(planningScenarios.periodFrom),
      ));
    }
    return db
      .select()
      .from(planningScenarios)
      .where(and(...conditions))
      .orderBy(asc(planningScenarios.createdAt));
  }

  async createPlanningScenario(data: InsertPlanningScenario): Promise<PlanningScenario> {
    const [created] = await db.insert(planningScenarios).values(data).returning();
    return created;
  }

  async updatePlanningScenario(
    id: string,
    data: Partial<InsertPlanningScenario>,
    userId?: string,
  ): Promise<PlanningScenario | undefined> {
    // A scenario's month is its identity; renaming must not move all of its data.
    const { name, description, isActive } = data;
    const [updated] = await db
      .update(planningScenarios)
      .set({ name, description, isActive, updatedAt: sql`NOW()`, updatedById: userId })
      .where(eq(planningScenarios.id, id))
      .returning();
    return updated;
  }

  async deletePlanningScenario(id: string, userId?: string): Promise<boolean> {
    const [deleted] = await db
      .update(planningScenarios)
      .set({ deletedAt: sql`NOW()`, deletedById: userId })
      .where(and(eq(planningScenarios.id, id), isNull(planningScenarios.deletedAt)))
      .returning({ id: planningScenarios.id });
    return !!deleted;
  }

  async restorePlanningScenario(
    id: string,
    userId?: string,
    executor: any = db,
  ): Promise<PlanningScenario> {
    const [restored] = await executor
      .update(planningScenarios)
      .set({
        deletedAt: null,
        deletedById: null,
        updatedAt: sql`NOW()`,
        updatedById: userId,
      })
      .where(and(eq(planningScenarios.id, id), isNotNull(planningScenarios.deletedAt)))
      .returning();
    if (!restored) throw new Error("Сценарий не найден или уже восстановлен");
    return restored;
  }

  async clonePlanningScenario(
    sourceScenarioId: string | null,
    newScenarioData: InsertPlanningScenario,
  ): Promise<PlanningScenario> {
    await validatePlanningScope({ ...newScenarioData, scenarioId: sourceScenarioId });
    return db.transaction(async (tx) => {
    const [created] = await tx.insert(planningScenarios).values(newScenarioData).returning();
    const newId = created.id;
    const monthFrom = newScenarioData.periodFrom;
    const monthTo = newScenarioData.periodTo;

    const scenarioFilter = sourceScenarioId ? eq(planEntries.scenarioId, sourceScenarioId) : isNull(planEntries.scenarioId);
    const allocFilter = sourceScenarioId
      ? eq(supplierAllocatedVolumes.scenarioId, sourceScenarioId)
      : isNull(supplierAllocatedVolumes.scenarioId);
    const freeAllocFilter = sourceScenarioId
      ? eq(freeVolumeAllocations.scenarioId, sourceScenarioId)
      : isNull(freeVolumeAllocations.scenarioId);
    const topLevelFilter = sourceScenarioId
      ? eq(planningTopLevelVolumes.scenarioId, sourceScenarioId)
      : isNull(planningTopLevelVolumes.scenarioId);

    const monthConditions = monthFrom && monthTo;
    const [sourcePlanEntries, sourceAllocatedVols, sourceFreeAllocs, sourceTopLevel] = await Promise.all([
      tx.select().from(planEntries).where(and(isNull(planEntries.deletedAt), scenarioFilter, ...(monthConditions ? [gte(planEntries.date, monthFrom), sql`${planEntries.date} < ${monthTo}::date + interval '1 day'`] : []))),
      tx.select().from(supplierAllocatedVolumes).where(and(isNull(supplierAllocatedVolumes.deletedAt), allocFilter, ...(monthConditions ? [eq(supplierAllocatedVolumes.periodFrom, monthFrom), eq(supplierAllocatedVolumes.periodTo, monthTo)] : []))),
      tx.select().from(freeVolumeAllocations).where(and(isNull(freeVolumeAllocations.deletedAt), freeAllocFilter, ...(monthConditions ? [gte(freeVolumeAllocations.date, monthFrom), sql`${freeVolumeAllocations.date} < ${monthTo}::date + interval '1 day'`] : []))),
      tx.select().from(planningTopLevelVolumes).where(and(isNull(planningTopLevelVolumes.deletedAt), topLevelFilter, ...(monthConditions ? [lte(planningTopLevelVolumes.periodFrom, monthTo), gte(planningTopLevelVolumes.periodTo, monthFrom)] : []))),
    ]);
    const copiedIds = new Map([...sourcePlanEntries, ...sourceFreeAllocs].map((row) => [row.id, randomUUID()]));

    if (sourcePlanEntries.length > 0) {
      await tx.insert(planEntries).values(
        sourcePlanEntries.map(({ id, createdAt, updatedAt, deletedAt, deletedById, ...rest }) => ({
          ...rest,
          id: copiedIds.get(id),
          scenarioId: newId,
          createdById: newScenarioData.createdById,
        })),
      );
    }

    if (sourceAllocatedVols.length > 0) {
      await tx.insert(supplierAllocatedVolumes).values(
        sourceAllocatedVols.map(({ id, createdAt, updatedAt, deletedAt, deletedById, ...rest }) => ({
          ...rest,
          scenarioId: newId,
          createdById: newScenarioData.createdById,
        })),
      );
    }

    if (sourceFreeAllocs.length > 0) {
      await tx.insert(freeVolumeAllocations).values(
        sourceFreeAllocs.map(({ id, createdAt, updatedAt, deletedAt, deletedById, ...rest }) => ({
          ...rest,
          id: copiedIds.get(id),
          scenarioId: newId,
          createdById: newScenarioData.createdById,
        })),
      );
    }

    if (sourceTopLevel.length > 0) {
      await tx.insert(planningTopLevelVolumes).values(
        sourceTopLevel.map(({ id, createdAt, updatedAt, deletedAt, deletedById, ...rest }) => ({
          ...rest,
          ...(monthConditions ? { periodFrom: monthFrom, periodTo: monthTo } : {}),
          scenarioId: newId,
          createdById: newScenarioData.createdById,
        })),
      );
    }

    const tags = await tx.select().from(warehouseSupplyTags).where(and(
      isNull(warehouseSupplyTags.deletedAt), buildScenarioFilter(warehouseSupplyTags.scenarioId, sourceScenarioId),
    ));
    if (tags.length) await tx.insert(warehouseSupplyTags).values(tags.map(({ id, createdAt, deletedAt, deletedById, ...row }) => ({
      ...row, scenarioId: newId, createdById: newScenarioData.createdById,
    })));
    const parentIds = [...copiedIds.keys()];
    const comments = await tx.select().from(planningComments).where(or(
      and(
        buildScenarioFilter(planningComments.scenarioId, sourceScenarioId),
        monthFrom ? eq(planningComments.periodFrom, monthFrom) : undefined,
        monthTo ? eq(planningComments.periodTo, monthTo) : undefined,
      ),
      parentIds.length ? and(
        inArray(planningComments.entityType, ["plan_entry", "free_volume_allocation"]),
        inArray(planningComments.entityId, parentIds),
      ) : undefined,
    ));
    if (comments.length) await tx.insert(planningComments).values(comments.map(({ id, createdAt, ...row }) => ({
      ...row, entityId: copiedIds.get(row.entityId) || row.entityId, scenarioId: newId,
      userId: newScenarioData.createdById || row.userId,
    })));
    return created;
    });
  }

  // ============ TOP-LEVEL VOLUMES ============

  async getTopLevelVolumes(
    supplierId: string,
    periodFrom: string,
    periodTo: string,
    scenarioId?: string | null,
  ): Promise<PlanningTopLevelVolumeWithNames[]> {
    const rows = await db
      .select()
      .from(planningTopLevelVolumes)
      .where(
        and(
          isNull(planningTopLevelVolumes.deletedAt),
          eq(planningTopLevelVolumes.supplierId, supplierId),
          lte(planningTopLevelVolumes.periodFrom, periodTo),
          gte(planningTopLevelVolumes.periodTo, periodFrom),
          buildScenarioFilter(planningTopLevelVolumes.scenarioId, scenarioId),
        ),
      )
      .orderBy(asc(planningTopLevelVolumes.createdAt));

    if (rows.length === 0) return [];

    const warehouseIds = [...new Set(rows.map((r) => r.warehouseId))];
    const counterpartyIds = [...new Set(rows.map((r) => r.counterpartyId).filter(Boolean) as string[])];

    const [warehouseRows, supplierCps, customerCps] = await Promise.all([
      db.select({ id: warehouses.id, name: warehouses.name }).from(warehouses).where(inArray(warehouses.id, warehouseIds)),
      counterpartyIds.length > 0
        ? db.select({ id: suppliers.id, name: suppliers.name }).from(suppliers).where(inArray(suppliers.id, counterpartyIds))
        : Promise.resolve([]),
      counterpartyIds.length > 0
        ? db.select({ id: customers.id, name: customers.name }).from(customers).where(inArray(customers.id, counterpartyIds))
        : Promise.resolve([]),
    ]);

    const warehouseNameMap = new Map(warehouseRows.map((w) => [w.id, w.name]));
    const cpNameMap = new Map<string, string>();
    supplierCps.forEach((s) => cpNameMap.set(s.id, s.name));
    customerCps.forEach((c) => cpNameMap.set(c.id, c.name));

    return rows.map((r) => ({
      ...r,
      warehouseName: warehouseNameMap.get(r.warehouseId) || "—",
      counterpartyName: r.counterpartyId ? cpNameMap.get(r.counterpartyId) || null : null,
    }));
  }

  async createTopLevelVolume(data: InsertPlanningTopLevelVolume): Promise<PlanningTopLevelVolume> {
    await validatePlanningScope(data);
    const [created] = await db
      .insert(planningTopLevelVolumes)
      .values({ ...data, ...normalizePlanningVolumeFields(data) })
      .returning();
    return created;
  }

  async updateTopLevelVolume(
    id: string,
    data: Partial<InsertPlanningTopLevelVolume>,
    userId?: string,
  ): Promise<PlanningTopLevelVolume | undefined> {
    const existing = await db.query.planningTopLevelVolumes.findFirst({
      where: and(eq(planningTopLevelVolumes.id, id), isNull(planningTopLevelVolumes.deletedAt)),
    });
    if (!existing) return undefined;
    preservePlanningScope(existing, data);
    await validatePlanningScope({ ...existing, ...data });
    const [updated] = await db
      .update(planningTopLevelVolumes)
      .set({
        ...data,
        ...normalizePlanningVolumeFields(data),
        updatedAt: sql`NOW()`,
        updatedById: userId,
      })
      .where(eq(planningTopLevelVolumes.id, id))
      .returning();
    return updated;
  }

  async deleteTopLevelVolume(id: string, userId?: string): Promise<boolean> {
    await db
      .update(planningTopLevelVolumes)
      .set({ deletedAt: sql`NOW()`, deletedById: userId })
      .where(eq(planningTopLevelVolumes.id, id));
    return true;
  }

  async getTopLevelWarehouseSummary(
    warehouseId: string,
    periodFrom: string,
    periodTo: string,
    scenarioId?: string | null,
  ): Promise<TopLevelWarehouseSummary> {
    const wh = await db.query.warehouses.findFirst({ where: eq(warehouses.id, warehouseId) });
    const rows = await db
      .select()
      .from(planningTopLevelVolumes)
      .where(
        and(
          isNull(planningTopLevelVolumes.deletedAt),
          eq(planningTopLevelVolumes.warehouseId, warehouseId),
          lte(planningTopLevelVolumes.periodFrom, periodTo),
          gte(planningTopLevelVolumes.periodTo, periodFrom),
          buildScenarioFilter(planningTopLevelVolumes.scenarioId, scenarioId),
        ),
      );

    const topLevelIncome = rows
      .filter((r) => r.type === "income")
      .reduce(
        (sum, row) =>
          sum + planningVolumeTonnes(row, "top-level volume"),
        0,
      );
    const topLevelExpense = rows
      .filter((r) => r.type === "expense")
      .reduce(
        (sum, row) =>
          sum + planningVolumeTonnes(row, "top-level volume"),
        0,
      );

    return {
      warehouseId,
      warehouseName: wh?.name || "—",
      topLevelIncomeTonnes: topLevelIncome.toFixed(5),
      topLevelExpenseTonnes: topLevelExpense.toFixed(5),
    };
  }

  // ============ WAREHOUSE SUPPLY TAGS ============

  async getWarehouseSupplyTags(warehouseId: string, scenarioId?: string | null): Promise<WarehouseSupplyTagWithSupplier[]> {
    const rows = await db
      .select()
      .from(warehouseSupplyTags)
      .where(
        and(
          eq(warehouseSupplyTags.warehouseId, warehouseId),
          isNull(warehouseSupplyTags.deletedAt),
          buildScenarioFilter(warehouseSupplyTags.scenarioId, scenarioId),
        ),
      )
      .orderBy(asc(warehouseSupplyTags.createdAt));

    if (rows.length === 0) return [];

    const supplierIds = [...new Set(rows.map((r) => r.supplierId).filter(Boolean) as string[])];
    const supplierRows = supplierIds.length > 0
      ? await db.select({ id: suppliers.id, name: suppliers.name }).from(suppliers).where(inArray(suppliers.id, supplierIds))
      : [];
    const supplierNameMap = new Map(supplierRows.map((s) => [s.id, s.name]));

    return rows.map((r) => ({
      ...r,
      supplierName: r.supplierId ? supplierNameMap.get(r.supplierId) || null : null,
    }));
  }

  async createWarehouseSupplyTag(data: InsertWarehouseSupplyTag): Promise<WarehouseSupplyTag> {
    await validatePlanningScope(data);
    const [created] = await db.insert(warehouseSupplyTags).values(data).returning();
    return created;
  }

  async deleteWarehouseSupplyTag(id: string, userId?: string): Promise<boolean> {
    await db
      .update(warehouseSupplyTags)
      .set({ deletedAt: sql`NOW()`, deletedById: userId })
      .where(eq(warehouseSupplyTags.id, id));
    return true;
  }
}
