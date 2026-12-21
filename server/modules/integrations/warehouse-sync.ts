import { and, eq, isNull, or, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { db } from "../../db";
import {
  counterparty1cMappings,
  equipments,
  integrationChangeLogs,
  suppliers,
  warehouses,
} from "@shared/schema";
import { getCatalogStatusKind } from "./catalog-sync-contract";
import { WAREHOUSE_1C_TYPE } from "@shared/constants";
import {
  canSyncMobileTankOverLegacyEquipmentLink,
  getMobileTankLinkConflict,
  getWarehouseSyncTarget,
} from "./warehouse-sync-policy";

const EMPTY_1C_UUID = "00000000-0000-0000-0000-000000000000";

type WarehouseSyncItem = {
  id_1c: string;
  warehouse_type: string;
  name: string;
  counterparty_id_1c?: string | null;
  responsible_person_name?: string | null;
  responsible_person_position?: string | null;
  status?: string | null;
};

type SyncResult = {
  id_1c: string;
  type: "warehouses";
  outcome: string;
  code?: string;
  entity_id?: string | null;
};

type RelatedSupplierResult =
  | { kind: "linked"; supplierId: string; supplierCreated?: boolean }
  | { kind: "conflict"; code: string; message: string };

async function recordChange(tx: any, data: {
  requestId: string;
  type: "warehouses";
  entityId?: string | null;
  externalId: string;
  operation: string;
  outcome: string;
  incoming: WarehouseSyncItem;
  oldData?: unknown;
  newData?: unknown;
  code?: string;
  message?: string;
}) {
  await tx.insert(integrationChangeLogs).values({
    requestId: data.requestId,
    entityType: data.type,
    entityId: data.entityId ?? null,
    external1cId: data.externalId,
    operation: data.operation,
    outcome: data.outcome,
    incomingData: data.incoming,
    oldData: data.oldData ?? null,
    newData: data.newData ?? null,
    errorCode: data.code ?? null,
    errorMessage: data.message ?? null,
  });
}

async function findSuppliersFor1cId(tx: any, externalId: string) {
  const [direct] = await tx.select().from(suppliers)
    .where(eq(suppliers.external1cId, externalId)).limit(1);
  if (direct) return [direct];

  const [mapping] = await tx.select().from(counterparty1cMappings).where(and(
    eq(counterparty1cMappings.entityType, "supplier"),
    eq(counterparty1cMappings.external1cId, externalId),
  )).limit(1);
  if (!mapping) return [];
  return tx.select().from(suppliers)
    .where(eq(suppliers.integrationMappingId, mapping.id));
}

async function resolveWarehouseSupplier(
  tx: any,
  warehouse: any,
  item: WarehouseSyncItem,
): Promise<RelatedSupplierResult | null> {
  const externalId = item.counterparty_id_1c;
  if (!externalId || ![
    WAREHOUSE_1C_TYPE.SUPPLIER,
    WAREHOUSE_1C_TYPE.CUSTODIAN,
  ].includes(item.warehouse_type as any)) return null;

  const candidates = await findSuppliersFor1cId(tx, externalId);
  if (warehouse.supplierId) {
    const [linked] = await tx.select().from(suppliers)
      .where(eq(suppliers.id, warehouse.supplierId)).limit(1);
    if (linked && candidates.some((candidate: any) => candidate.id === linked.id)) {
      if (linked.deletedAt) {
        return {
          kind: "conflict",
          code: "warehouse_counterparty_deleted",
          message: "Связанный с ID 1С поставщик помечен удалённым",
        };
      }
      if (linked.warehouseId && linked.warehouseId !== warehouse.id) {
        return {
          kind: "conflict",
          code: "warehouse_counterparty_in_use",
          message: "Поставщик уже связан с другим складом",
        };
      }
      await tx.update(suppliers).set({
        isWarehouse: true,
        warehouseId: warehouse.id,
      }).where(eq(suppliers.id, linked.id));
      return { kind: "linked", supplierId: linked.id };
    }
    return {
      kind: "conflict",
      code: "warehouse_counterparty_mismatch",
      message: "В приложении уже связан другой поставщик; текущая связь сохранена",
    };
  }

  if (candidates.length > 1) {
    return {
      kind: "conflict",
      code: "warehouse_counterparty_ambiguous",
      message: "ID 1С связан с несколькими поставщиками; автоматическая привязка пропущена",
    };
  }

  let supplier = candidates[0];
  let supplierCreated = false;
  if (supplier?.deletedAt) {
    return {
      kind: "conflict",
      code: "warehouse_counterparty_deleted",
      message: "Поставщик с указанным ID 1С помечен удалённым",
    };
  }
  if (!supplier) {
    const [created] = await tx.insert(suppliers).values({
      name: item.name,
      external1cId: externalId,
      isWarehouse: true,
      warehouseId: warehouse.id,
      isActive: true,
      integrationPendingReview: false,
    }).returning();
    supplier = created;
    supplierCreated = true;
  } else {
    if (supplier.warehouseId && supplier.warehouseId !== warehouse.id) {
      return {
        kind: "conflict",
        code: "warehouse_counterparty_in_use",
        message: "Поставщик уже связан с другим складом",
      };
    }
    await tx.update(suppliers).set({
      isWarehouse: true,
      warehouseId: warehouse.id,
    }).where(eq(suppliers.id, supplier.id));
  }

  await tx.update(warehouses).set({
    supplierId: supplier.id,
    supplier1cConflictId: null,
    updatedAt: sql`NOW()`,
  }).where(eq(warehouses.id, warehouse.id));
  return { kind: "linked", supplierId: supplier.id, supplierCreated };
}

function getRecordType(item: WarehouseSyncItem): "warehouses" {
  return getWarehouseSyncTarget(item.warehouse_type);
}

async function syncOne(item: WarehouseSyncItem, requestId: string): Promise<SyncResult> {
  const type = getRecordType(item);
  const statusKind = getCatalogStatusKind(item.status);
  const table: any = warehouses;
  const otherTable: any = equipments;

  try {
    const result = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('1c_warehouse_object'), hashtext(${item.id_1c}))`);
      const [current] = await tx.select().from(table).where(eq(table.id1c, item.id_1c)).limit(1);
      const [sameIdOtherType] = await tx.select({ id: otherTable.id }).from(otherTable)
        .where(eq(otherTable.id1c, item.id_1c)).limit(1);

      if (statusKind === "unknown") {
        await recordChange(tx, {
          requestId, type, entityId: current?.id, externalId: item.id_1c,
          operation: "sync", outcome: "error", incoming: item,
          code: "unsupported_status", message: "Неподдерживаемое значение status",
        });
        return { outcome: "error", code: "unsupported_status", entityId: current?.id ?? null };
      }
      const mobileTankConflict = getMobileTankLinkConflict(item.warehouse_type, current);
      if (mobileTankConflict) {
        await recordChange(tx, {
          requestId,
          type,
          entityId: current?.id,
          externalId: item.id_1c,
          operation: "match",
          outcome: "conflict",
          incoming: item,
          code: mobileTankConflict.code,
          message: mobileTankConflict.message,
        });
        return { outcome: "conflict", code: mobileTankConflict.code, entityId: current?.id ?? null };
      }
      if (
        sameIdOtherType &&
        !canSyncMobileTankOverLegacyEquipmentLink(item.warehouse_type, current)
      ) {
        await recordChange(tx, {
          requestId, type, entityId: current?.id, externalId: item.id_1c,
          operation: "match", outcome: "conflict", incoming: item,
          code: "warehouse_id_used_by_other_type",
          message: "Этот ID 1С уже используется объектом другого типа",
        });
        return { outcome: "conflict", code: "warehouse_id_used_by_other_type", entityId: current?.id ?? null };
      }
      if (!current && statusKind === "deleted") {
        await recordChange(tx, {
          requestId, type, externalId: item.id_1c, operation: "delete",
          outcome: "skipped", incoming: item, code: "delete_for_unknown_entity",
          message: "Удаление неизвестной записи пропущено",
        });
        return { outcome: "skipped", code: "delete_for_unknown_entity", entityId: null };
      }
      const oldData = current ? { ...current } : null;
      if (statusKind === "deleted") {
        const [deleted] = await tx.update(table).set({
          deletedAt: current.deletedAt ?? sql`NOW()`,
          integrationStatus: item.status || current.integrationStatus || null,
          updatedAt: sql`NOW()`,
        }).where(eq(table.id, current.id)).returning();
        await recordChange(tx, {
          requestId, type, entityId: deleted.id, externalId: item.id_1c,
          operation: "delete", outcome: "deleted", incoming: item,
          oldData, newData: deleted,
        });
        return { outcome: "deleted", entityId: deleted.id };
      }

      const isStationary = item.warehouse_type === WAREHOUSE_1C_TYPE.STATIONARY;
      const values: Record<string, unknown> = {
        name: item.name,
        webName: current?.webName || item.name,
        id1c: item.id_1c,
        integrationStatus: item.status || current?.integrationStatus || null,
        deletedAt: statusKind === "active" ? null : current?.deletedAt ?? null,
        deletedById: statusKind === "active" ? null : current?.deletedById ?? null,
        updatedAt: sql`NOW()`,
      };
      if (type === "warehouses") {
        values.warehouseType = item.warehouse_type;
        values.responsiblePersonName = isStationary ? item.responsible_person_name ?? null : null;
        values.responsiblePersonPosition = isStationary ? item.responsible_person_position ?? null : null;
        if (![WAREHOUSE_1C_TYPE.SUPPLIER, WAREHOUSE_1C_TYPE.CUSTODIAN].includes(item.warehouse_type as any)) {
          values.supplier1cConflictId = null;
        }
      }

      let entity: any;
      if (current) {
        [entity] = await tx.update(table).set(values).where(eq(table.id, current.id)).returning();
      } else {
        const [sameName] = await tx.select({ id: table.id }).from(table)
          .where(and(or(eq(table.name, item.name), eq(table.webName, item.name)), isNull(table.deletedAt))).limit(1);
        if (sameName) {
          await recordChange(tx, {
            requestId, type, entityId: sameName.id, externalId: item.id_1c,
            operation: "match", outcome: "conflict", incoming: item,
            code: "warehouse_name_requires_manual_link",
            message: "В приложении уже есть запись с таким названием; вручную привяжите её к ID 1С",
          });
          return { outcome: "conflict", code: "warehouse_name_requires_manual_link", entityId: sameName.id };
        }

        const newValues = {
          ...values,
          currentBalanceTonnes: "0",
          pvkjBalanceTonnes: "0",
          equipmentType: "common",
          isActive: true,
        };
        const insertedRows: any = await tx.insert(table).values(newValues).returning();
        entity = insertedRows[0] ?? insertedRows.rows?.[0];
      }

      let outcome: string = current ? "updated" : "created";
      let code = current ? "id_1c" : undefined;
      let message: string | undefined;
      const counterpartyId = item.counterparty_id_1c?.toLowerCase() ?? null;
      if (type === "warehouses" && counterpartyId === EMPTY_1C_UUID) {
        // 1C sometimes sends the nil UUID instead of a supplier reference.
        // Treat it as absent and preserve any valid local supplier assignment.
        if (entity.supplier1cConflictId?.toLowerCase() === EMPTY_1C_UUID) {
          [entity] = await tx.update(warehouses).set({
            supplier1cConflictId: null,
            updatedAt: sql`NOW()`,
          }).where(eq(warehouses.id, entity.id)).returning();
        }
      } else if (type === "warehouses" && counterpartyId) {
        const supplierResult = await resolveWarehouseSupplier(tx, entity, item);
        if (supplierResult?.kind === "conflict") {
          await tx.update(warehouses).set({
            supplier1cConflictId: item.counterparty_id_1c,
            updatedAt: sql`NOW()`,
          }).where(eq(warehouses.id, entity.id));
          outcome = "conflict";
          code = supplierResult.code;
          message = supplierResult.message;
        } else if (supplierResult?.kind === "linked") {
          await tx.update(warehouses).set({
            supplier1cConflictId: null,
            updatedAt: sql`NOW()`,
          }).where(eq(warehouses.id, entity.id));
          if (supplierResult.supplierCreated) {
            message = "Поставщик создан и связан со складом по ID 1С";
          }
        }
        [entity] = await tx.select().from(warehouses).where(eq(warehouses.id, entity.id)).limit(1);
      }

      await recordChange(tx, {
        requestId, type, entityId: entity.id, externalId: item.id_1c,
        operation: current ? "update" : "create", outcome, incoming: item,
        oldData, newData: entity, code, message,
      });
      return { outcome, code, entityId: entity.id };
    });
    const { entityId, ...publicResult } = result;
    return {
      id_1c: item.id_1c,
      type,
      ...publicResult,
      entity_id: entityId ?? null,
    } as SyncResult;
  } catch (error: any) {
    const code = error?.code === "23505" ? "duplicate_id_1c" : "database_error";
    await db.insert(integrationChangeLogs).values({
      requestId,
      entityType: type,
      external1cId: item.id_1c,
      operation: "sync",
      outcome: "error",
      incomingData: item,
      errorCode: code,
      errorMessage: error?.code === "23505"
        ? "ID 1С уже связан с другой записью"
        : "Не удалось сохранить запись",
    }).catch((logError) => console.error("[1C integration] Failed to write warehouse change log:", logError?.message));
    return { id_1c: item.id_1c, type, outcome: "error", code };
  }
}

export async function syncWarehouseBatch(items: WarehouseSyncItem[], requestId: string) {
  const results: SyncResult[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.id_1c)) {
      await db.insert(integrationChangeLogs).values({
        requestId,
        entityType: getRecordType(item),
        external1cId: item.id_1c,
        operation: "sync",
        outcome: "error",
        incomingData: item,
        errorCode: "duplicate_item_in_batch",
        errorMessage: "Id_1c повторяется в одном пакете",
      }).catch((error) => console.error("[1C integration] Failed to write duplicate warehouse item log:", error?.message));
      results.push({
        id_1c: item.id_1c,
        type: getRecordType(item),
        outcome: "error",
        code: "duplicate_item_in_batch",
      });
      continue;
    }
    seen.add(item.id_1c);
    results.push(await syncOne(item, requestId));
  }
  const counts = results.reduce<Record<string, number>>((acc, item) => {
    acc[item.outcome] = (acc[item.outcome] ?? 0) + 1;
    return acc;
  }, {});
  return { request_id: requestId, count: results.length, counts, results };
}
