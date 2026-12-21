/**
 * Logistics Plan Auto-Assignment Engine
 *
 * Triggered after a monthly plan sync to automatically generate
 * logistics routes from plan_entries and assign them to transport units.
 *
 * Logic:
 * 1. Map each plan_entry → {from, to} entity pair
 *    - income: from = supplier basis (entry.basisId), to = warehouse's basis
 *    - expense: from = warehouse's basis, to = counterparty basis (entry.basisId)
 * 2. Find matching delivery_cost record (same cascade as OPT deals)
 * 3. Calculate dates: delivery deadline = entry.date − 2 days, dateStart = deadline − transitDays
 * 4. Assign the nearest free transport unit, АС-carrier first
 * 5. If unit is at wrong location, prepend a deadhead trip
 * 6. Set isDeadline / isLate / isOptimal flags and create notifications
 */

import { db } from "server/db";
import { and, isNull, gte, lte, eq, sql, or } from "drizzle-orm";
import {
  planEntries,
  warehouseBases,
  deliveryCost,
  logisticsCarriers,
  logisticsTransportUnits,
  logisticsVehicles,
  logisticsTrailers,
  logisticsDriverSchedule,
  logisticsVehicleAvailability,
  logisticsPlanRoutes,
  logisticsPlanNotifications,
  logisticsUnitExtraDrivers,
  bases,
  warehouses,
} from "@shared/schema";
import { DELIVERY_ENTITY_TYPE } from "@shared/constants";
import { capacityTonnesFromM3 } from "./capacity-calculations";

// ─── date helpers ─────────────────────────────────────────────────────────────

function isoDate(d: Date): string {
  return d.toISOString();
}

function addDays(isoStr: string, days: number): string {
  const d = new Date(isoStr);
  d.setUTCDate(d.getUTCDate() + days);
  return isoDate(d);
}

function subtractDays(isoStr: string, days: number): string {
  return addDays(isoStr, -days);
}

/** true if [a1,a2] and [b1,b2] overlap (inclusive) */
function overlaps(a1: string, a2: string, b1: string, b2: string): boolean {
  return a1 <= b2 && a2 >= b1;
}

// ─── types ────────────────────────────────────────────────────────────────────

interface RouteRequirement {
  planEntryId: string;
  volumeTonnes: number;
  fromEntityType: string;
  fromEntityId: string;
  fromEntityName: string;
  toEntityType: string;
  toEntityId: string;
  toEntityName: string;
  /** Delivery must arrive by this date */
  deliveryDeadline: string;
  /** All matching delivery costs, АС-carrier first then by priority ASC */
  matchingCosts: DeliveryCostRow[];
}

interface DeliveryCostRow {
  id: string;
  carrierId: string;
  transitDays: number | null;
  priority: number | null;
  isAsCarrier: boolean; // true if carrier name matches АС pattern
}

interface UnitLocation {
  entityType: string | null;
  entityId: string | null;
  name: string | null;
}

interface BusyPeriod {
  dateStart: string;
  dateEnd: string;
}

// ─── helpers ──────────────────────────────────────────────────────────────────

function isAsCarrierName(name: string): boolean {
  return /авиасерв|авиа\s*сервис/i.test(name);
}

// ─── main export ─────────────────────────────────────────────────────────────

export async function runAutoAssignment(opts: {
  syncId: string;
  periodFrom: string;
  periodTo: string;
  scenarioId?: string | null;
  userId?: string;
  averageDensity: number;
}): Promise<{
  created: number;
  deadheads: number;
  unassigned: number;
  createdRoutes: (typeof logisticsPlanRoutes.$inferSelect)[];
}> {
  const { syncId, periodFrom, periodTo, scenarioId, userId, averageDensity } = opts;

  // ── 1. Load all reference data in parallel ──────────────────────────────────
  const periodConditions = (dateCol: any) =>
    and(lte(dateCol, periodTo), gte(dateCol, periodFrom));

  const [
    entries,
    allDeliveryCosts,
    allUnits,
    allDriverSchedules,
    allVehicleUnavail,
    wbRows,
    allBases,
    allWarehouses,
    allCarriers,
    existingManualRoutes,
    allExtraDrivers,
  ] = await Promise.all([
    db
      .select()
      .from(planEntries)
      .where(
        and(
          isNull(planEntries.deletedAt),
          gte(planEntries.date, periodFrom),
          sql`${planEntries.date} < ${periodTo}::date + interval '1 day'`,
          scenarioId ? eq(planEntries.scenarioId, scenarioId) : isNull(planEntries.scenarioId),
        ),
      ),

    db
      .select()
      .from(deliveryCost)
      .where(and(isNull(deliveryCost.deletedAt), eq(deliveryCost.isActive, true))),

    db
      .select()
      .from(logisticsTransportUnits)
      .where(and(isNull(logisticsTransportUnits.deletedAt), eq(logisticsTransportUnits.isActive, true))),

    // driver schedules overlapping the period
    db
      .select()
      .from(logisticsDriverSchedule)
      .where(
        and(
          isNull(logisticsDriverSchedule.deletedAt),
          lte(logisticsDriverSchedule.dateFrom, periodTo),
          gte(logisticsDriverSchedule.dateTo, periodFrom),
        ),
      ),

    // vehicle unavailability overlapping the period
    db
      .select()
      .from(logisticsVehicleAvailability)
      .where(
        and(
          isNull(logisticsVehicleAvailability.deletedAt),
          lte(logisticsVehicleAvailability.dateFrom, periodTo),
          gte(logisticsVehicleAvailability.dateTo, periodFrom),
        ),
      ),

    db.select().from(warehouseBases),

    db.select().from(bases).where(isNull(bases.deletedAt)),

    db.select().from(warehouses).where(isNull(warehouses.deletedAt)),

    db.select().from(logisticsCarriers).where(isNull(logisticsCarriers.deletedAt)),

    // pre-existing manually assigned routes (must not be overwritten)
    db
      .select()
      .from(logisticsPlanRoutes)
      .where(
        and(
          isNull(logisticsPlanRoutes.deletedAt),
          eq(logisticsPlanRoutes.status, "manual"),
          lte(logisticsPlanRoutes.dateStart, periodTo),
          gte(logisticsPlanRoutes.dateEnd, periodFrom),
          scenarioId ? eq(logisticsPlanRoutes.scenarioId, scenarioId) : isNull(logisticsPlanRoutes.scenarioId),
          sql`${logisticsPlanRoutes.periodFrom}::date = ${periodFrom}::date`,
          sql`${logisticsPlanRoutes.periodTo}::date = ${periodTo}::date`,
          or(eq(logisticsPlanRoutes.syncId, syncId), isNull(logisticsPlanRoutes.syncId)),
        ),
      ),

    // extra drivers for all units
    db
      .select()
      .from(logisticsUnitExtraDrivers)
      .where(isNull(logisticsUnitExtraDrivers.deletedAt)),
  ]);
  const [vehicleCapacityRows, trailerCapacityRows] = await Promise.all([
    db.select({ id: logisticsVehicles.id, capacityM3: logisticsVehicles.capacityM3 }).from(logisticsVehicles),
    db.select({ id: logisticsTrailers.id, capacityM3: logisticsTrailers.capacityM3 }).from(logisticsTrailers),
  ]);
  const vehicleCapacityById = new Map(vehicleCapacityRows.map((row) => [row.id, row.capacityM3]));
  const trailerCapacityById = new Map(trailerCapacityRows.map((row) => [row.id, row.capacityM3]));

  // ── 2. Build lookup maps ────────────────────────────────────────────────────
  const basesMap = new Map(allBases.map((b) => [b.id, b.name]));
  const warehousesMap = new Map(allWarehouses.map((w) => [w.id, w]));
  const carriersMap = new Map(allCarriers.map((c) => [c.id, c]));

  // warehouseId → first basisId (primary basis of the warehouse)
  const warehousePrimaryBasis = new Map<string, string>();
  for (const wb of wbRows) {
    if (!warehousePrimaryBasis.has(wb.warehouseId)) {
      warehousePrimaryBasis.set(wb.warehouseId, wb.baseId);
    }
  }

  // carrierId → isАС
  const carrierIsAs = new Map<string, boolean>(
    allCarriers.map((c) => [c.id, isAsCarrierName(c.name)]),
  );

  // ── 3. Build route requirements from plan_entries ───────────────────────────
  const requirements: RouteRequirement[] = [];
  const problemNotifications: Array<{ type: string; message: string }> = [];

  /** Helper: human-readable name for any entity */
  function entityName(type: string, id: string): string {
    if (type === DELIVERY_ENTITY_TYPE.BASE) return basesMap.get(id) ?? `базис(${id.slice(0, 6)})`;
    if (type === DELIVERY_ENTITY_TYPE.WAREHOUSE) {
      const warehouse = warehousesMap.get(id);
      return warehouse?.webName || warehouse?.name || `склад(${id.slice(0, 6)})`;
    }
    return `точка(${id.slice(0, 6)})`;
  }

  for (const entry of entries) {
    // Keep these records in the sync snapshot so adding a counterparty can
    // trigger a later auto-resync, but do not create logistics routes yet.
    if ((entry.type === "income" || entry.type === "expense") && !entry.counterpartyId) {
      continue;
    }

    const assignedWarehouse = warehousesMap.get(entry.warehouseId);
    const warehouseName = assignedWarehouse?.webName || assignedWarehouse?.name || "Склад";
    const warehouseBasisId = warehousePrimaryBasis.get(entry.warehouseId);
    const B = DELIVERY_ENTITY_TYPE.BASE;
    const W = DELIVERY_ENTITY_TYPE.WAREHOUSE;
    const DL = DELIVERY_ENTITY_TYPE.DELIVERY_LOCATION;

    // Build ordered candidate (from, to) pairs — tried in cascade until one has matching tariffs
    // Each candidate: [fromType, fromId, toType, toId]
    type Quad = [string, string, string, string];
    let candidates: Quad[] = [];

    if (entry.type === "income") {
      // Goods arrive TO warehouse FROM supplier
      // "from" side = supplier's basis (entry.basisId), "to" side = warehouse's basis or direct warehouse
      // Same cascade as OPT deals: basis→basis, basis→warehouse
      if (entry.basisId) {
        // Skip: supplier basis === warehouse basis means same location — no transport needed
        if (entry.basisId === warehouseBasisId) {
          continue;
        }
        if (warehouseBasisId) candidates.push([B, entry.basisId, B, warehouseBasisId]);
        candidates.push([B, entry.basisId, W, entry.warehouseId]);
      }
    } else if (entry.type === "expense") {
      // Goods leave FROM warehouse TO counterparty
      // "from" side = warehouse's basis or direct warehouse, "to" side = counterparty's basis (entry.basisId)
      // Same cascade as OPT deals: basis→basis, warehouse→basis
      if (entry.basisId) {
        // Skip: warehouse basis === counterparty basis means same location — no transport needed
        if (warehouseBasisId && warehouseBasisId === entry.basisId) {
          continue;
        }
        if (warehouseBasisId) candidates.push([B, warehouseBasisId, B, entry.basisId]);
        candidates.push([W, entry.warehouseId, B, entry.basisId]);
      }
    } else {
      // unknown type — skip silently
      continue;
    }

    // Try each candidate in cascade, take first non-empty match
    let matchingRaw: typeof allDeliveryCosts = [];
    let matchedFrom: Quad[0] = B;
    let matchedFromId: Quad[1] = entry.basisId ?? entry.warehouseId;
    let matchedTo: Quad[2] = B;
    let matchedToId: Quad[3] = entry.warehouseId;

    for (const [ft, fi, tt, ti] of candidates) {
      const found = allDeliveryCosts.filter(
        (dc) => dc.fromEntityType === ft && dc.fromEntityId === fi &&
                dc.toEntityType === tt && dc.toEntityId === ti,
      );
      if (found.length > 0) {
        matchingRaw = found;
        [matchedFrom, matchedFromId, matchedTo, matchedToId] = [ft, fi, tt, ti];
        break;
      }
    }

    const fromEntityType = matchedFrom;
    const fromEntityId = matchedFromId;
    const fromEntityName = entityName(matchedFrom, matchedFromId);
    const toEntityType = matchedTo;
    const toEntityId = matchedToId;
    const toEntityName = entityName(matchedTo, matchedToId);

    const candidateLabel = candidates.length > 0
      ? `${entityName(candidates[0][0], candidates[0][1])} → ${entityName(candidates[0][2], candidates[0][3])}`
      : "?";

    if (matchingRaw.length === 0) {
      problemNotifications.push({
        type: "unassigned",
        message: `Тариф доставки не найден: ${candidateLabel}. Нет подходящего тарифа ни для одной из ${candidates.length} комбинаций маршрута. Задайте вручную.`,
      });
      continue;
    }

    // Sort: АС carrier first, then by priority ASC (null = lowest)
    const matchingCosts: DeliveryCostRow[] = matchingRaw
      .map((dc) => ({
        id: dc.id,
        carrierId: dc.carrierId ?? "",
        transitDays: dc.transitDays,
        priority: dc.priority,
        isAsCarrier: carrierIsAs.get(dc.carrierId ?? "") ?? false,
      }))
      .sort((a, b) => {
        // АС first
        if (a.isAsCarrier !== b.isAsCarrier) return a.isAsCarrier ? -1 : 1;
        // then by priority (lower number = higher importance; null last)
        const pa = a.priority ?? 999;
        const pb = b.priority ?? 999;
        return pa - pb;
      });

    // delivery deadline = entry.date − 2 days (last pentad day minus 2)
    const deliveryDeadline = subtractDays(entry.date, 2);

    requirements.push({
      planEntryId: entry.id,
      volumeTonnes: Number(entry.volumeTonnes),
      fromEntityType,
      fromEntityId,
      fromEntityName,
      toEntityType,
      toEntityId,
      toEntityName,
      deliveryDeadline,
      matchingCosts,
    });
  }

  // Sort requirements: earliest deadline first, then by highest priority (lowest number)
  requirements.sort((a, b) => {
    const d = a.deliveryDeadline.localeCompare(b.deliveryDeadline);
    if (d !== 0) return d;
    const pa = a.matchingCosts[0]?.priority ?? 999;
    const pb = b.matchingCosts[0]?.priority ?? 999;
    return pa - pb;
  });

  // ── 4. Set up per-unit tracking ─────────────────────────────────────────────

  // current location per unit (mutable during assignment)
  const unitLocation = new Map<string, UnitLocation>(
    allUnits.map((u) => [
      u.id,
      {
        entityType: u.currentLocationEntityType,
        entityId: u.currentLocationEntityId,
        name: u.currentLocationName,
      },
    ]),
  );

  // busy periods per unit (start with manual routes)
  const unitBusy = new Map<string, BusyPeriod[]>(allUnits.map((u) => [u.id, []]));
  for (const r of existingManualRoutes) {
    if (r.transportUnitId && r.dateStart && r.dateEnd) {
      unitBusy.get(r.transportUnitId)?.push({ dateStart: r.dateStart, dateEnd: r.dateEnd });
    }
  }

  // Build extra drivers map: unitId → extra driver records
  const unitExtraDrivers = new Map<string, typeof allExtraDrivers>();
  for (const ed of allExtraDrivers) {
    const list = unitExtraDrivers.get(ed.transportUnitId) ?? [];
    list.push(ed);
    unitExtraDrivers.set(ed.transportUnitId, list);
  }

  /** Returns true if a driver is available in the given range (no blocking schedule) */
  function isDriverFree(driverId: string, ds: string, de: string): boolean {
    return !allDriverSchedules.some(
      (s) =>
        s.driverId === driverId &&
        s.type !== "available" &&
        overlaps(s.dateFrom, s.dateTo, ds, de),
    );
  }

  /** Check availability of a unit for a date range.
   *  When the primary driver is unavailable, tries extra drivers for the unit. */
  function isAvailable(unitId: string, vehicleId: string | null, driverId: string | null, ds: string, de: string): boolean {
    // vehicle maintenance/repair
    if (vehicleId) {
      const blocked = allVehicleUnavail.some(
        (va) => va.vehicleId === vehicleId && overlaps(va.dateFrom, va.dateTo, ds, de),
      );
      if (blocked) return false;
    }
    // existing route conflicts
    const busy = unitBusy.get(unitId) ?? [];
    if (busy.some((p) => overlaps(p.dateStart, p.dateEnd, ds, de))) return false;

    // Check primary driver availability
    const primaryDriverOk = !driverId || isDriverFree(driverId, ds, de);
    if (primaryDriverOk) return true;

    // Primary driver is blocked — check extra drivers for this unit as fallback
    const extras = unitExtraDrivers.get(unitId) ?? [];
    const hasAvailableExtra = extras.some((ed) => {
      // Skip drivers marked as unavailable/vacation/sick
      if (ed.scheduleType && !["available", null].includes(ed.scheduleType)) return false;
      // If the extra driver has a specific availability window, must overlap the route
      if (ed.dateFrom && ed.dateTo && !overlaps(ed.dateFrom, ed.dateTo, ds, de)) return false;
      // Check that this extra driver also has no conflicting schedule
      return isDriverFree(ed.driverId, ds, de);
    });
    return hasAvailableExtra;
  }

  /** Mark a period as busy for a unit */
  function markBusy(unitId: string, ds: string, de: string) {
    unitBusy.get(unitId)?.push({ dateStart: ds, dateEnd: de });
  }

  // ── 5. Assign ────────────────────────────────────────────────────────────────
  const routesToInsert: any[] = [];
  const notificationsToInsert: Array<{ type: string; message: string }> = [
    ...problemNotifications,
  ];
  let unassignedCount = 0;

  for (const req of requirements) {
    let assigned = false;
    let hasCapacityData = false;

    outer: for (const dc of req.matchingCosts) {
      const transitDays = dc.transitDays ?? 1;
      const dateEnd = req.deliveryDeadline;
      const dateStart = subtractDays(dateEnd, transitDays);

      // A plan entry may need multiple units; the confirmed density converts
      // the unit's cubic-meter capacity into carrying tonnes.
      const carrierUnits = allUnits.filter((u) => u.carrierId === dc.carrierId);
      const selectedUnits: Array<{
        unit: typeof allUnits[number];
        needsDeadhead: boolean;
        location: UnitLocation | undefined;
        cargoTonnes: number;
        dateStart: string;
        dateEnd: string;
        isDeadline: boolean;
      }> = [];
      let remainingTonnes = req.volumeTonnes;
      for (const unit of carrierUnits) {
        if (remainingTonnes <= 0) break;
        const capacityM3 = Number(
          unit.trailerCapacityM3 ??
          (unit.trailerId ? trailerCapacityById.get(unit.trailerId) : null) ??
          (unit.vehicleId ? vehicleCapacityById.get(unit.vehicleId) : null),
        );
        const capacityTonnes = capacityTonnesFromM3(capacityM3, averageDensity);
        if (!Number.isFinite(capacityTonnes) || capacityTonnes <= 0) continue;
        hasCapacityData = true;
        const loc = unitLocation.get(unit.id);
        const needsDeadhead =
          !!loc?.entityId && loc.entityId !== req.fromEntityId;

        // When deadhead is needed, add 1 day before the main route
        const dh_de = dateStart; // deadhead arrives at route start
        const dh_ds = subtractDays(dateStart, 1); // 1-day relocation

        const checkStart = needsDeadhead ? dh_ds : dateStart;
        const checkEnd = dateEnd;

        let unitDateStart = dateStart;
        let unitDateEnd = dateEnd;
        let isDeadline = false;
        let available = isAvailable(unit.id, unit.vehicleId, unit.driverId, checkStart, checkEnd);
        if (!available && dc.isAsCarrier) {
          const busy = unitBusy.get(unit.id) ?? [];
          const lastRoute = [...busy].sort((a, b) => b.dateEnd.localeCompare(a.dateEnd))[0];
          if (lastRoute) {
            const deadlineStart = lastRoute.dateEnd;
            const deadlineEnd = addDays(deadlineStart, transitDays);
            if (
              deadlineEnd <= dateEnd &&
              isAvailable(unit.id, unit.vehicleId, unit.driverId, deadlineStart, deadlineEnd)
            ) {
              unitDateStart = deadlineStart;
              unitDateEnd = deadlineEnd;
              isDeadline = true;
              available = true;
            }
          }
        }
        if (!available) continue;
        const cargoTonnes = Math.min(capacityTonnes, remainingTonnes);
        selectedUnits.push({
          unit,
          needsDeadhead: isDeadline ? false : needsDeadhead,
          location: loc,
          cargoTonnes,
          dateStart: unitDateStart,
          dateEnd: unitDateEnd,
          isDeadline,
        });
        remainingTonnes -= cargoTonnes;
      }

      if (remainingTonnes <= 0) {
        const isOptimal = dc.isAsCarrier || !req.matchingCosts.some((c) => c.isAsCarrier);
        if (!isOptimal) {
          notificationsToInsert.push({
            type: "unassigned",
            message: `Маршрут «${req.fromEntityName} → ${req.toEntityName}» назначен не оптимально (нет свободных машин АС)`,
          });
        }
        for (const selected of selectedUnits) {
          const { unit, needsDeadhead, location, cargoTonnes, dateStart: unitDateStart, dateEnd: unitDateEnd, isDeadline } = selected;
          const dhEnd = unitDateStart;
          const dhStart = subtractDays(unitDateStart, 1);
          if (needsDeadhead && location?.entityId) {
            routesToInsert.push({
              transportUnitId: unit.id,
              scenarioId,
              syncId,
              planEntryId: null,
              deliveryCostId: null,
              type: "deadhead",
              status: "auto",
              fromEntityType: location.entityType,
              fromEntityId: location.entityId,
              fromEntityName: location.name,
              toEntityType: req.fromEntityType,
              toEntityId: req.fromEntityId,
              toEntityName: req.fromEntityName,
              dateStart: dhStart,
              dateEnd: dhEnd,
              priority: null,
              isDeadline: false,
              isUnplanned: false,
              isOptimal: true,
              isLate: false,
              periodFrom,
              periodTo,
              createdById: userId ?? null,
            });
            markBusy(unit.id, dhStart, dhEnd);
          }
          routesToInsert.push(makeRoute(unit.id, req, dc, unitDateStart, unitDateEnd, isDeadline, !isOptimal, syncId, periodFrom, periodTo, scenarioId, userId, cargoTonnes));
          markBusy(unit.id, unitDateStart, unitDateEnd);
          unitLocation.set(unit.id, { entityType: req.toEntityType, entityId: req.toEntityId, name: req.toEntityName });
          if (isDeadline) {
            notificationsToInsert.push({
              type: "deadline",
              message: `Маршрут «${req.fromEntityName} → ${req.toEntityName}» назначен впритык к дедлайну (ТС ${unit.id.slice(0, 8)})`,
            });
          }
        }
        assigned = true;
        break outer;
      }
    }

    if (!assigned) {
      unassignedCount++;
      notificationsToInsert.push({
        type: "unassigned",
        message: hasCapacityData
          ? `Не хватает грузоподъёмности транспорта для ${req.volumeTonnes.toFixed(3)} т по маршруту «${req.fromEntityName} → ${req.toEntityName}» к ${req.deliveryDeadline.slice(0, 10)}`
          : `Не указана вместимость транспорта в м³ для маршрута «${req.fromEntityName} → ${req.toEntityName}» (плотность ${averageDensity.toFixed(3)} т/м³)`,
      });
    }
  }

  // ── 6. Write to DB ────────────────────────────────────────────────────────────

  const createdRoutes = await db.transaction(async (tx) => {
    const insertedRoutes = routesToInsert.length > 0
      ? await tx.insert(logisticsPlanRoutes).values(routesToInsert).returning()
      : [];

    for (const n of notificationsToInsert) {
      await tx.insert(logisticsPlanNotifications).values({
        syncId,
        type: n.type as any,
        message: n.message,
        periodFrom,
        periodTo,
      });
    }

    // Keep generated routes, notifications and transport positions consistent.
    for (const unit of allUnits) {
      const newLoc = unitLocation.get(unit.id);
      if (
        newLoc &&
        (newLoc.entityId !== unit.currentLocationEntityId ||
          newLoc.entityType !== unit.currentLocationEntityType)
      ) {
        await tx
          .update(logisticsTransportUnits)
          .set({
            currentLocationEntityType: newLoc.entityType,
            currentLocationEntityId: newLoc.entityId,
            currentLocationName: newLoc.name,
            updatedAt: sql`NOW()`,
          })
          .where(eq(logisticsTransportUnits.id, unit.id));
      }
    }
    return insertedRoutes;
  });

  const created = routesToInsert.filter((r) => r.type === "route").length;
  const deadheads = routesToInsert.filter((r) => r.type === "deadhead").length;
  return { created, deadheads, unassigned: unassignedCount, createdRoutes };
}

// ─── factory helper ───────────────────────────────────────────────────────────

function makeRoute(
  transportUnitId: string,
  req: RouteRequirement,
  dc: DeliveryCostRow,
  dateStart: string,
  dateEnd: string,
  isDeadline: boolean,
  isNotOptimal: boolean,
  syncId: string,
  periodFrom: string,
  periodTo: string,
  scenarioId: string | null | undefined,
  userId: string | undefined,
  cargoTonnes: number,
) {
  return {
    transportUnitId,
    scenarioId,
    syncId,
    planEntryId: req.planEntryId,
    cargoVolumeTonnes: cargoTonnes.toFixed(5),
    deliveryCostId: dc.id,
    type: "route",
    status: "auto",
    fromEntityType: req.fromEntityType,
    fromEntityId: req.fromEntityId,
    fromEntityName: req.fromEntityName,
    toEntityType: req.toEntityType,
    toEntityId: req.toEntityId,
    toEntityName: req.toEntityName,
    dateStart,
    dateEnd,
    priority: dc.priority,
    isDeadline,
    isUnplanned: false,
    isOptimal: !isNotOptimal,
    isLate: dateEnd > req.deliveryDeadline,
    periodFrom,
    periodTo,
    createdById: userId ?? null,
  };
}
