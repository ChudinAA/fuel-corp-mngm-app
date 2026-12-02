import { db } from "../../../db";
import { auditLog, InsertAuditLog, AuditOperation, EntityType, AUDIT_OPERATIONS } from "../entities/audit";
import { eq, and, desc, or, sql, inArray } from "drizzle-orm";
import { getChangedFields } from "../utils/audit-utils";
import { resolveAuditAuthor } from "./audit-author";
import { storage } from "../../../storage/index";
import {
  bases,
  counterpartyContracts,
  nomenclature,
  nomenclatureTypes,
  unitsOfMeasure,
  planningScenarios,
  planEntries,
  freeVolumeAllocations,
} from "@shared/schema";
import { formatPricePerTonne } from "@shared/units";

// Audit payloads may preserve old rates for historical comparison only.
const historicalPricePerKilogramToPerTonne = (rate: number) => rate * 1_000;

export interface AuditContext {
  userId?: string;
  userName?: string;
  userEmail?: string;
  ipAddress?: string;
  userAgent?: string;
}

export interface AuditOptions {
  entityType: EntityType;
  entityId: string;
  operation: AuditOperation;
  oldData?: any;
  newData?: any;
  context?: AuditContext | null;
  /** Extra metadata to merge into entityMeta (e.g. { __dealLabel: "01.01.2026, KGCN" }) */
  extraMeta?: Record<string, string>;
}

export class AuditService {
  /**
   * Resolve human-readable names for FK fields in the data objects.
   * Returns an entityMeta object keyed by UUID, e.g.:
   *   { "3fa85f64-...": "ООО Газпром", "7c9b1a2d-...": "Нафта" }
   * Storing by UUID ensures both old and new values of a changed FK are resolved.
   */
  private static async resolveFkNames(
    oldData: any,
    newData: any
  ): Promise<Record<string, string>> {
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const isUUID = (v: any) => typeof v === "string" && UUID_RE.test(v);

    // FK field → resolver function
    const resolvers: Record<string, (id: string) => Promise<string | null>> = {
      buyerId: async (id) => {
        try { const e = await storage.customers.getCustomer(id); return e?.name || null; } catch { return null; }
      },
      supplierId: async (id) => {
        try { const e = await storage.suppliers.getSupplier(id); return e?.name || null; } catch { return null; }
      },
      // Биржа: продавец и покупатель/поставщик — всегда поставщик
      sellerId: async (id) => {
        try { const e = await storage.suppliers.getSupplier(id); return e?.name || null; } catch { return null; }
      },
      buyerSupplierId: async (id) => {
        try { const e = await storage.suppliers.getSupplier(id); return e?.name || null; } catch { return null; }
      },
      // Цены: контрагент может быть покупателем или поставщиком
      counterpartyId: async (id) => {
        try {
          const customer = await storage.customers.getCustomer(id);
          if (customer?.name) return customer.name;
        } catch {}
        try { const e = await storage.suppliers.getSupplier(id); return e?.name || null; } catch { return null; }
      },
      contractId: async (id) => {
        try {
          const [row] = await db.select({ number: counterpartyContracts.contractNumber, name: counterpartyContracts.contractName })
            .from(counterpartyContracts).where(eq(counterpartyContracts.id, id)).limit(1);
          return row ? `${row.number || "Без номера"} · ${row.name}` : null;
        } catch { return null; }
      },
      parentContractId: async (id) => {
        try {
          const [row] = await db.select({ number: counterpartyContracts.contractNumber, name: counterpartyContracts.contractName })
            .from(counterpartyContracts).where(eq(counterpartyContracts.id, id)).limit(1);
          return row ? `${row.number || "Без номера"} · ${row.name}` : null;
        } catch { return null; }
      },
      nomenclatureId: async (id) => {
        try {
          const [row] = await db.select({ name: nomenclature.name }).from(nomenclature).where(eq(nomenclature.id, id)).limit(1);
          return row?.name || null;
        } catch { return null; }
      },
      referenceNomenclatureId: async (id) => {
        try {
          const [row] = await db.select({ name: nomenclature.name }).from(nomenclature).where(eq(nomenclature.id, id)).limit(1);
          return row?.name || null;
        } catch { return null; }
      },
      nomenclatureTypeId: async (id) => {
        try {
          const [row] = await db.select({ name: nomenclatureTypes.name }).from(nomenclatureTypes).where(eq(nomenclatureTypes.id, id)).limit(1);
          return row?.name || null;
        } catch { return null; }
      },
      unitId: async (id) => {
        try {
          const [row] = await db.select({ name: unitsOfMeasure.shortName }).from(unitsOfMeasure).where(eq(unitsOfMeasure.id, id)).limit(1);
          return row?.name || null;
        } catch { return null; }
      },
      referenceUnitId: async (id) => {
        try {
          const [row] = await db.select({ name: unitsOfMeasure.shortName }).from(unitsOfMeasure).where(eq(unitsOfMeasure.id, id)).limit(1);
          return row?.name || null;
        } catch { return null; }
      },
      carrierId: async (id) => {
        try { const e = await storage.logistics.getLogisticsCarrier(id); return e?.name || null; } catch { return null; }
      },
      warehouseId: async (id) => {
        try { const e = await storage.warehouses.getWarehouse(id); return e?.name || null; } catch { return null; }
      },
      fromWarehouseId: async (id) => {
        try { const e = await storage.warehouses.getWarehouse(id); return e?.name || null; } catch { return null; }
      },
      toWarehouseId: async (id) => {
        try { const e = await storage.warehouses.getWarehouse(id); return e?.name || null; } catch { return null; }
      },
      deliveryLocationId: async (id) => {
        try { const e = await storage.logistics.getLogisticsDeliveryLocation(id); return e?.name || null; } catch { return null; }
      },
      // Базис склада (для массива baseIds — обрабатывается отдельно ниже).
      // Используем прямой запрос без фильтра deletedAt, чтобы резолвить
      // ссылки на базисы даже если они были мягко удалены после привязки.
      baseId: async (id) => {
        try {
          const [row] = await db.select({ name: bases.name }).from(bases).where(eq(bases.id, id)).limit(1);
          return row?.name || null;
        } catch { return null; }
      },
      driverId: async (id) => {
        try {
          const e = await storage.logistics.getLogisticsDriver(id);
          return e?.fullName || null;
        } catch { return null; }
      },
      vehicleId: async (id) => {
        try { const e = await storage.logistics.getLogisticsVehicle(id); return e?.regNumber || null; } catch { return null; }
      },
      trailerId: async (id) => {
        try { const e = await storage.logistics.getLogisticsTrailer(id); return e?.regNumber || null; } catch { return null; }
      },
      scenarioId: async (id) => {
        try {
          const [scenario] = await db
            .select({ name: planningScenarios.name })
            .from(planningScenarios)
            .where(eq(planningScenarios.id, id))
            .limit(1);
          return scenario?.name || null;
        } catch { return null; }
      },
      transportUnitId: async (id) => {
        try {
          const unit = await storage.logisticsPlan.getTransportUnit(id);
          if (!unit) return null;
          const [vehicle, driver, carrier] = await Promise.all([
            unit.vehicleId ? storage.logistics.getLogisticsVehicle(unit.vehicleId) : null,
            unit.driverId ? storage.logistics.getLogisticsDriver(unit.driverId) : null,
            unit.carrierId ? storage.logistics.getLogisticsCarrier(unit.carrierId) : null,
          ]);
          return [vehicle?.regNumber, driver?.fullName, carrier?.name]
            .filter(Boolean)
            .join(" · ") || null;
        } catch { return null; }
      },
      deliveryCostId: async (id) => {
        try {
          const cost = await storage.delivery.getDeliveryCost(id);
          return cost ? `${cost.fromLocation} → ${cost.toLocation}` : null;
        } catch { return null; }
      },
      // Перемещения ОП: оборудование
      fromEquipmentId: async (id) => {
        try { const e = await storage.equipment.getEquipment(id); return e?.name || null; } catch { return null; }
      },
      toEquipmentId: async (id) => {
        try { const e = await storage.equipment.getEquipment(id); return e?.name || null; } catch { return null; }
      },
      // Перевозки: базис погрузки (alias на baseId-resolver, тоже без фильтра deletedAt)
      basisId: async (id) => {
        try {
          const [row] = await db.select({ name: bases.name }).from(bases).where(eq(bases.id, id)).limit(1);
          return row?.name || null;
        } catch { return null; }
      },
    };

    // Collect unique (field, uuid) pairs from both old and new data
    // Map by UUID to avoid resolving the same entity twice
    const toResolve = new Map<string, { field: string; id: string }>();
    for (const data of [oldData, newData]) {
      if (!data || typeof data !== "object") continue;
      for (const [key, value] of Object.entries(data)) {
        // Scalar FK
        if (resolvers[key] && isUUID(value)) {
          const uuid = value as string;
          if (!toResolve.has(uuid)) {
            toResolve.set(uuid, { field: key, id: uuid });
          }
        }
        // Array FK (baseIds: string[] — массив UUID базисов склада)
        if (key === "baseIds" && Array.isArray(value)) {
          for (const uuid of value) {
            if (isUUID(uuid) && !toResolve.has(uuid)) {
              toResolve.set(uuid, { field: "baseId", id: uuid });
            }
          }
        }
      }
    }

    // Resolve all names in parallel; store keyed by UUID so client can look up either old or new
    const meta: Record<string, string> = {};
    await Promise.all(
      Array.from(toResolve.values()).map(async ({ field, id }) => {
        const resolver = resolvers[field];
        const name = await resolver(id);
        if (name) {
          meta[id] = name; // keyed by UUID
        }
      })
    );

    return meta;
  }

  /**
   * Format basisPrices array (array of supplier basis price objects) into a human-readable string.
   * Resolves basis names from DB so they appear in the audit record.
   */
  private static async formatBasisPrices(basisPrices: any[]): Promise<string | null> {
    if (!Array.isArray(basisPrices) || basisPrices.length === 0) return null;
    const parts: string[] = [];
    for (const bp of basisPrices) {
      if (!bp || typeof bp !== 'object') continue;
      // Try to resolve basis name
      let basisName = bp.basisId || '?';
      if (bp.basisId) {
        try {
          const [row] = await db.select({ name: bases.name }).from(bases).where(eq(bases.id, bp.basisId)).limit(1);
          if (row?.name) basisName = row.name;
        } catch { /* ignore */ }
      }
      const prices: string[] = [];
      const serviceRate = bp.servicePricePerTonne;
      const pvkjRate = bp.pvkjPricePerTonne;
      const agentRate = bp.agentFeePerTonne;
      if (serviceRate != null && serviceRate !== 0 && serviceRate !== '0')
        prices.push(`сервис: ${formatPricePerTonne(Number(serviceRate))} ₽/т`);
      if (pvkjRate != null && pvkjRate !== 0 && pvkjRate !== '0')
        prices.push(`ПВКЖ: ${formatPricePerTonne(Number(pvkjRate))} ₽/т`);
      if (agentRate != null && agentRate !== 0 && agentRate !== '0')
        prices.push(`агент: ${formatPricePerTonne(Number(agentRate))} ₽/т`);
      if (bp.otherServiceValue != null && bp.otherServiceValue !== 0 && bp.otherServiceValue !== '0') {
        const label = bp.otherServiceName || 'прочее';
        const serviceType = String(bp.otherServiceType || "");
        const amount = Number(bp.otherServiceValue);
        const value = Number.isFinite(amount)
          ? formatPricePerTonne(
              serviceType === "per_kg"
                ? historicalPricePerKilogramToPerTonne(amount)
                : amount,
            )
          : String(bp.otherServiceValue);
        const unit = serviceType === "per_kg" || serviceType === "per_ton" || serviceType === "royalty_per_ton"
          ? " ₽/т"
          : serviceType === "per_liter"
            ? " ₽/л"
            : serviceType === "percent_of_amount"
              ? "%"
              : " ₽";
        prices.push(`${label}: ${value}${unit}`);
      }
      if (prices.length > 0 || basisName !== '?') {
        parts.push(`${basisName}${prices.length ? ': ' + prices.join(', ') : ''}`);
      }
    }
    return parts.length > 0 ? parts.join('; ') : null;
  }

  /**
   * Log an audit entry
   */
  static async log(
    options: AuditOptions,
    executor: any = db,
    throwOnError = false,
  ): Promise<void> {
    const {
      entityType,
      entityId,
      operation,
    } = options;
    const context = await resolveAuditAuthor(
      options.context,
      (userId) => storage.users.getUser(userId),
    );
    let { oldData, newData } = options;

    try {
      // Pre-format basisPrices (supplier basis prices) to a human-readable string with resolved basis names.
      // This must happen before normalization because normalizeDataForAudit skips object arrays.
      if (oldData?.basisPrices && Array.isArray(oldData.basisPrices) && oldData.basisPrices.length > 0) {
        const formatted = await this.formatBasisPrices(oldData.basisPrices);
        oldData = { ...oldData, basisPrices: formatted ?? undefined };
      }
      if (newData?.basisPrices && Array.isArray(newData.basisPrices) && newData.basisPrices.length > 0) {
        const formatted = await this.formatBasisPrices(newData.basisPrices);
        newData = { ...newData, basisPrices: formatted ?? undefined };
      }

      // Normalize data to ensure consistent formatting
      const normalizedOldData = oldData
        ? this.normalizeDataForAudit(oldData, entityType)
        : null;
      const normalizedNewData = newData
        ? this.normalizeDataForAudit(newData, entityType)
        : null;

      // Calculate changed fields for UPDATE operations
      let changedFields: string[] | null = null;
      if (operation === AUDIT_OPERATIONS.UPDATE && normalizedOldData && normalizedNewData) {
        changedFields = getChangedFields(normalizedOldData, normalizedNewData);
        // Skip UPDATE records where nothing actually changed — avoids junk records when
        // a PATCH is triggered by adding a chain entity (intermediary / bank / rate)
        // but the main deal scalar fields are identical.
        if (changedFields.length === 0) return;
      }

      // Resolve human-readable names for FK fields (buyerId, supplierId, etc.)
      const resolvedMeta = await this.resolveFkNames(oldData, newData);
      if (["plan_entries", "free_volume_allocations", "supplier_allocated_volumes",
        "planning_top_level_volumes", "planning_comments", "planning_scenarios", "warehouse_supply_tags"].includes(entityType)) {
        const snapshot = operation === "DELETE" ? oldData : { ...oldData, ...newData };
        const scenarioId = entityType === "planning_scenarios" ? entityId : snapshot?.scenarioId;
        let scenario;
        if (scenarioId) {
          [scenario] = await db.select().from(planningScenarios).where(eq(planningScenarios.id, scenarioId));
        }
        resolvedMeta.__planningScenario = scenario?.name || (scenarioId ? "Сценарий удалён" : "Основной");
        let parentDate: string | undefined;
        if (entityType === "planning_comments" && ["plan_entry", "free_volume_allocation"].includes(snapshot?.entityType)) {
          const table = snapshot.entityType === "plan_entry" ? planEntries : freeVolumeAllocations;
          const [parent] = await db.select({ date: table.date }).from(table).where(eq(table.id, snapshot.entityId));
          parentDate = parent?.date;
        }
        const month = (snapshot?.date || snapshot?.periodFrom || parentDate || scenario?.periodFrom)?.slice(0, 7);
        if (month) resolvedMeta.__planningMonth = month;
      }
      // Merge extra metadata (e.g. __dealLabel) if provided
      const entityMeta = options.extraMeta
        ? { ...resolvedMeta, ...options.extraMeta }
        : resolvedMeta;

      await executor.insert(auditLog).values({
        entityType,
        entityId,
        operation,
        // Храним нормализованные данные для корректного отображения:
        // services → строка, priceValues → строка, baseIds → массив UUID,
        // даты → исходный формат (для правильного отображения в браузере).
        // FK-резолвинг (entityMeta) выполняется из исходных сырых данных выше.
        oldData: normalizedOldData || null,
        newData: normalizedNewData || null,
        changedFields: changedFields && changedFields.length > 0 ? changedFields : null,
        entityMeta: Object.keys(entityMeta).length > 0 ? entityMeta : null,
        userId: context.userId || null,
        userName: context.userName || null,
        userEmail: context.userEmail || null,
        ipAddress: context.ipAddress || null,
        userAgent: context.userAgent || null,
      });

      // If this is a DELETE operation, mark all previous audit entries for this entity
      if (operation === AUDIT_OPERATIONS.DELETE) {
        await executor.update(auditLog)
          .set({ entityDeleted: new Date().toISOString() })
          .where(
            and(
              eq(auditLog.entityType, entityType),
              eq(auditLog.entityId, entityId),
              sql`${auditLog.operation} IN ('CREATE', 'UPDATE')`
            )
          );
      }

      // If this is a RESTORE operation, clear entityDeleted from previous entries
      if (operation === AUDIT_OPERATIONS.RESTORE) {
        await executor.update(auditLog)
          .set({ entityDeleted: null })
          .where(
            and(
              eq(auditLog.entityType, entityType),
              eq(auditLog.entityId, entityId),
              sql`${auditLog.operation} IN ('CREATE', 'UPDATE')`
            )
          );
      }
    } catch (error) {
      console.error('Error logging audit entry:', error);
      // Audit logging is best-effort by default; transactional callers can require propagation.
      if (throwOnError) throw error;
    }
  }

  /**
   * Normalize data for consistent audit logging
   * Converts numeric strings to consistent format and handles objects/arrays
   */
  private static normalizeDataForAudit(data: any, entityType?: EntityType): any {
    if (data === null || data === undefined) {
      return data;
    }

    // Handle top-level arrays — skip (this function processes object data)
    if (Array.isArray(data)) {
      return undefined;
    }

    if (typeof data !== 'object') {
      return data;
    }

    const normalized: any = {};
    for (const [key, value] of Object.entries(data)) {
      // Arrays — специальная обработка
      if (Array.isArray(value)) {
        // Услуги склада (services): форматируем как читаемую строку
        if (key === 'services') {
          const typeLabels: Record<string, string> = {
            fixed: 'Фиксированная сумма',
            per_kg: 'За тонну',
            per_liter: 'За литр',
            per_ton: 'За тонну',
            royalty_per_ton: 'Роялти с тонны',
            percent_of_amount: 'Процент от суммы',
          };
          const formatted = (value as any[])
            .filter((s) => s?.serviceType && s?.serviceValue != null)
            .sort((a, b) => {
              const keyOf = (service: any) =>
                [
                  service.serviceName || "",
                  service.serviceType,
                  String(Number(service.serviceValue)),
                ].join("\u0000");
              return keyOf(a).localeCompare(keyOf(b), "ru");
            })
            .map((s) => {
              const name = s.serviceName ? `${s.serviceName}: ` : '';
              const type = typeLabels[s.serviceType] || s.serviceType;
              const rawRate = Number(s.serviceValue);
              const rate = s.serviceType === "per_kg"
                ? historicalPricePerKilogramToPerTonne(rawRate)
                : rawRate;
              const displayedValue = Number.isFinite(rate)
                ? new Intl.NumberFormat("ru-RU", {
                    maximumFractionDigits: 6,
                  }).format(rate)
                : String(s.serviceValue);
              const unit = s.serviceType === "fixed"
                ? " ₽"
                : s.serviceType === "percent_of_amount"
                  ? "%"
                  : s.serviceType === "per_liter"
                    ? " ₽/л"
                    : s.serviceType === "per_kg" ||
                        s.serviceType === "per_ton" ||
                        s.serviceType === "royalty_per_ton"
                      ? " ₽/т"
                      : "";
              return `${name}${displayedValue}${unit} (${type})`;
            }).join('; ');
          if (formatted) normalized[key] = formatted;
        }
        // Цены (priceValues): форматируем как перечень цен.
        // DB хранит как text[] (JSON-строки), тело запроса — как объекты [{price}].
        else if (key === 'priceValues') {
          const parsed = (value as any[]).map((pv) => {
            if (typeof pv === 'string') {
              try { return JSON.parse(pv); } catch { return null; }
            }
            return pv;
          });
          const formatted = parsed
            .map((pv) => pv?.price != null ? String(pv.price) : null)
            .filter(Boolean).join(', ');
          if (formatted) normalized[key] = formatted;
        }
        // Массивы примитивов (baseIds и др.): оставляем как есть для резолвинга UUID на клиенте
        else if (value.every((v: any) => v === null || typeof v === 'string' || typeof v === 'number')) {
          normalized[key] = key === "baseIds"
            ? [...value].sort((a, b) => String(a).localeCompare(String(b)))
            : value;
        }
        // Прочие массивы объектов: пропускаем
        continue;
      }
      // Вложенные объекты (кроме Date): пропускаем
      if (value && typeof value === 'object' && !(value as any).toISOString) {
        continue;
      }

      // Keep null/undefined as is
      if (value === null || value === undefined) {
        normalized[key] = value;
        continue;
      }

      // Normalize numeric values; warehouse storage cost retains the form's sixth decimal.
      if (typeof value === 'number') {
        const precision = entityType === "warehouses" && key === "storageCost" ? 6 : 5;
        normalized[key] = parseFloat(value.toFixed(precision));
      } else if (typeof value === 'string' && /^-?\d+\.?\d*$/.test(value)) {
        const num = parseFloat(value);
        const precision = entityType === "warehouses" && key === "storageCost" ? 6 : 5;
        normalized[key] = isNaN(num) ? value : parseFloat(num.toFixed(precision));
      } else {
        normalized[key] = value;
      }
    }
    return normalized;
  }

  /**
   * Get audit history for a specific entity
   */
  static async getEntityHistory(entityType: EntityType, entityId: string, limit = 50, offset = 0) {
    const where = and(
      eq(auditLog.entityType, entityType),
      eq(auditLog.entityId, entityId)
    );

    const [data, totalResult] = await Promise.all([
      db.query.auditLog.findMany({
        where,
        orderBy: [desc(auditLog.createdAt)],
        limit,
        offset,
        with: {
          user: {
            columns: {
              id: true,
              firstName: true,
              lastName: true,
              email: true,
            }
          }
        }
      }),
      db.select({ count: sql<number>`count(*)::int` })
        .from(auditLog)
        .where(where)
    ]);

    return {
      data,
      total: totalResult[0]?.count || 0
    };
  }

  /**
   * Get recent audit entries for an entity type
   */
  static async getRecentAuditEntries(
    entityType: EntityType,
    limit = 100,
    offset = 0,
    scope?: { periodFrom?: string; periodTo?: string; scenarioId?: string | null },
  ) {
    const conditions: any[] = [entityType === "planning"
      ? inArray(auditLog.entityType, ["plan_entries", "free_volume_allocations", "supplier_allocated_volumes",
          "planning_top_level_volumes", "planning_comments", "planning_scenarios", "warehouse_supply_tags"])
      : eq(auditLog.entityType, entityType)];
    if (entityType === "logistics_plan_routes") {
      const matchesPeriod = (data: any) =>
        sql`(
          ${data} IS NOT NULL
          AND COALESCE(NULLIF(${data}->>'periodFrom', ''), NULLIF(${data}->>'dateStart', '')) IS NOT NULL
          AND (${data}->>'periodFrom') IS DISTINCT FROM ''
          AND COALESCE(NULLIF(${data}->>'periodFrom', ''), NULLIF(${data}->>'dateStart', ''))::timestamp >= ${scope?.periodFrom}::timestamp
          AND COALESCE(NULLIF(${data}->>'periodFrom', ''), NULLIF(${data}->>'dateStart', ''))::timestamp < (${scope?.periodTo}::date + INTERVAL '1 day')
        )`;
      if (scope?.periodFrom && scope.periodTo) {
        conditions.push(or(matchesPeriod(auditLog.oldData), matchesPeriod(auditLog.newData))!);
      }
      if (scope?.scenarioId !== undefined) {
        const matchesScenario = (data: any) =>
          scope.scenarioId === null
            ? sql`(${data} IS NOT NULL AND (${data}->>'scenarioId') IS NULL)`
            : sql`(${data} IS NOT NULL AND ${data}->>'scenarioId' = ${scope.scenarioId})`;
        conditions.push(or(matchesScenario(auditLog.oldData), matchesScenario(auditLog.newData))!);
      }
    }
    const where = and(...conditions);

    const [data, totalResult] = await Promise.all([
      db.query.auditLog.findMany({
        where,
        orderBy: [desc(auditLog.createdAt)],
        limit,
        offset,
        with: {
          user: {
            columns: {
              id: true,
              firstName: true,
              lastName: true,
              email: true,
            }
          }
        }
      }),
      db.select({ count: sql<number>`count(*)::int` })
        .from(auditLog)
        .where(where)
    ]);

    return {
      data,
      total: totalResult[0]?.count || 0
    };
  }

  /**
   * Get audit entries by user
   */
  static async getUserAuditHistory(userId: string, limit = 100, offset = 0) {
    const where = eq(auditLog.userId, userId);

    const [data, totalResult] = await Promise.all([
      db.query.auditLog.findMany({
        where,
        orderBy: [desc(auditLog.createdAt)],
        limit,
        offset,
      }),
      db.select({ count: sql<number>`count(*)::int` })
        .from(auditLog)
        .where(where)
    ]);

    return {
      data,
      total: totalResult[0]?.count || 0
    };
  }



  /**
   * Enrich the most recent CREATE audit record for an entity with additional
   * child-entity data (e.g. intermediaries, bankCommissions, chainExchangeRates).
   * Called when child entities are set for the first time, so the CREATE record
   * reflects the full initial state of the deal.
   */
  static async enrichCreateRecord(
    entityType: EntityType,
    entityId: string,
    extraData: Record<string, string>,
  ): Promise<void> {
    try {
      const [createRecord] = await db
        .select()
        .from(auditLog)
        .where(
          and(
            eq(auditLog.entityType, entityType),
            eq(auditLog.entityId, entityId),
            sql`${auditLog.operation} = 'CREATE'`,
          ),
        )
        .orderBy(desc(auditLog.createdAt))
        .limit(1);

      if (!createRecord) return;

      const existingNewData: Record<string, any> =
        (createRecord.newData as Record<string, any>) || {};
      // Only add fields that are not already present in the CREATE record
      const missing: Record<string, string> = {};
      for (const [k, v] of Object.entries(extraData)) {
        if (!(k in existingNewData)) {
          missing[k] = v;
        }
      }
      if (Object.keys(missing).length === 0) return;

      await db
        .update(auditLog)
        .set({ newData: { ...existingNewData, ...missing } })
        .where(eq(auditLog.id, createRecord.id));
    } catch (err) {
      console.error("Error enriching CREATE audit record:", err);
    }
  }

  /**
   * Backfill entityMeta for existing audit entries that have no FK name resolution.
   * Resolves buyerId, supplierId, carrierId, etc. for old records.
   * Run once as an admin migration. Safe to run multiple times.
   */
  static async backfillEntityMeta(): Promise<{ processed: number; updated: number; errors: number }> {
    let processed = 0, updated = 0, errors = 0;
    const batchSize = 100;
    const maxEntries = 10000;

    // Note: we always query with offset=0 because after updating entries they
    // are removed from the WHERE clause (entity_meta IS NULL → not null anymore).
    // Using a fixed offset would skip entries as the result set shifts.
    while (processed < maxEntries) {
      const batch = await db.select()
        .from(auditLog)
        .where(sql`${auditLog.entityMeta} IS NULL AND (${auditLog.oldData} IS NOT NULL OR ${auditLog.newData} IS NOT NULL)`)
        .orderBy(desc(auditLog.createdAt))
        .limit(batchSize);

      if (batch.length === 0) break;

      for (const entry of batch) {
        processed++;
        try {
          const meta = await this.resolveFkNames(entry.oldData, entry.newData);
          // Always update (even with empty meta) to mark as processed and
          // remove from the WHERE clause so next batch doesn't re-read it.
          await db.update(auditLog)
            .set({ entityMeta: Object.keys(meta).length > 0 ? meta : {} })
            .where(eq(auditLog.id, entry.id));
          if (Object.keys(meta).length > 0) updated++;
        } catch {
          errors++;
          // On error, still mark as processed with empty meta to avoid infinite loops
          try {
            await db.update(auditLog)
              .set({ entityMeta: {} })
              .where(eq(auditLog.id, entry.id));
          } catch { /* ignore secondary error */ }
        }
      }
    }

    return { processed, updated, errors };
  }

  /**
   * Get audit statistics for an entity type
   */
  static async getAuditStats(entityType: EntityType, days = 30) {
    const since = new Date();
    since.setDate(since.getDate() - days);

    const stats = await db
      .select({
        operation: auditLog.operation,
        count: sql<number>`count(*)::int`,
      })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.entityType, entityType),
          sql`${auditLog.createdAt} >= ${since.toISOString()}`
        )
      )
      .groupBy(auditLog.operation);

    return stats;
  }
}
