import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { Express, Request, Response, NextFunction } from "express";
import { and, asc, desc, eq, inArray, isNull, lt, notInArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../../db";
import { requireAdministrator, requireAuth } from "../../../middleware/middleware";
import { users } from "../../users/entities/users";
import { roles } from "../../users/entities/roles";
import {
  allowedCounterpartyTypes,
  counterpartySyncBatchSchema,
  counterpartySyncItemSchema,
  getCounterpartyStatusKind,
  type CounterpartyType,
} from "../counterparty-sync-contract";
import {
  contractSyncBatchSchema,
  currencySyncBatchSchema,
  exchangeRateSyncBatchSchema,
  nomenclatureSyncBatchSchema,
  nomenclatureTypeSyncBatchSchema,
  unitSyncBatchSchema,
  warehouseSyncBatchSchema,
} from "../catalog-sync-contract";
import { syncCatalogBatch } from "../catalog-sync";
import { syncWarehouseBatch } from "../warehouse-sync";
import { describeIntegrationError, describeSyncResult } from "../response-descriptions";
import { openApiSpec } from "../openapi";
import swaggerUi from "swagger-ui-express";
import {
  counterpartyContracts,
  counterparty1cMappings,
  customers,
  currencies,
  exchangeRates,
  bases,
  deliveryCost,
  integrationApiKeys,
  integrationChangeLogs,
  integrationRequestLogs,
  integrationSettings,
  logisticsCarriers,
  nomenclature,
  nomenclatureTypes,
  prices,
  suppliers,
  unitsOfMeasure,
  warehouses,
} from "@shared/schema";
import { SSEService } from "../../../services/sse-service";

const allowedEntities = allowedCounterpartyTypes;
const reviewableEntityTypes = [
  ...allowedCounterpartyTypes,
  "counterparty_contracts",
  "nomenclature",
  "nomenclature_types",
  "units_of_measure",
  "currencies",
  "exchange_rates",
] as const;

const tableByType = {
  supplier: suppliers,
  customer: customers,
  carrier: logisticsCarriers,
} as const;

const reviewTableByType: Record<string, any> = {
  ...tableByType,
  counterparty_contracts: counterpartyContracts,
  nomenclature,
  nomenclature_types: nomenclatureTypes,
  units_of_measure: unitsOfMeasure,
  currencies,
  exchange_rates: exchangeRates,
};

function parseIntegrationSearch(value: unknown): string[] | null {
  if (value === undefined) return [];
  if (typeof value !== "string" || value.length > 200) return null;
  return value.trim().toLocaleLowerCase("ru").split(/\s+/).filter(Boolean).slice(0, 12);
}

function buildTextSearchConditions(terms: string[], fields: any[]) {
  return terms.map((term) => {
    const pattern = `%${term}%`;
    return or(...fields.map((field) =>
      sql`COALESCE((${field})::text, '') ILIKE ${pattern}`,
    ))!;
  });
}

const changeSearchFields = [
  sql`${integrationChangeLogs.id}`,
  sql`${integrationChangeLogs.entityType}`,
  sql`${integrationChangeLogs.entityId}`,
  sql`${integrationChangeLogs.external1cId}`,
  sql`${integrationChangeLogs.requestId}`,
  sql`${integrationChangeLogs.operation}`,
  sql`${integrationChangeLogs.outcome}`,
  sql`${integrationChangeLogs.errorCode}`,
  sql`${integrationChangeLogs.errorMessage}`,
  sql`${integrationChangeLogs.incomingData}::text`,
  sql`${integrationChangeLogs.oldData}::text`,
  sql`${integrationChangeLogs.newData}::text`,
  sql`${integrationChangeLogs.createdAt}`,
];

const pendingSearchFields = [
  sql`${integrationChangeLogs.id}`,
  sql`${integrationChangeLogs.entityType}`,
  sql`${integrationChangeLogs.entityId}`,
  sql`${integrationChangeLogs.external1cId}`,
  sql`${integrationChangeLogs.requestId}`,
  sql`${integrationChangeLogs.operation}`,
  sql`${integrationChangeLogs.errorCode}`,
  sql`${integrationChangeLogs.errorMessage}`,
  sql`${integrationChangeLogs.incomingData}::text`,
  sql`${integrationChangeLogs.oldData}::text`,
  sql`${integrationChangeLogs.newData}::text`,
  sql`${integrationChangeLogs.createdAt}`,
];

const requestSearchFields = [
  sql`${integrationRequestLogs.id}`,
  sql`${integrationRequestLogs.requestId}`,
  sql`${integrationRequestLogs.apiKeyId}`,
  sql`${integrationRequestLogs.method}`,
  sql`${integrationRequestLogs.path}`,
  sql`${integrationRequestLogs.statusCode}`,
  sql`${integrationRequestLogs.durationMs}`,
  sql`${integrationRequestLogs.itemCount}`,
  sql`${integrationRequestLogs.errorCode}`,
  sql`${integrationRequestLogs.errorMessage}`,
  sql`${integrationRequestLogs.clientIp}`,
  sql`${integrationRequestLogs.userAgent}`,
  sql`${integrationRequestLogs.requestContentType}`,
  sql`${integrationRequestLogs.requestContentLength}`,
  sql`${integrationRequestLogs.responseContentType}`,
  sql`${integrationRequestLogs.responseContentLength}`,
  sql`${integrationRequestLogs.responseSummary}::text`,
  sql`${integrationRequestLogs.createdAt}`,
];

function asyncRoute(handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) {
  return (req: Request, res: Response, next: NextFunction) => {
    void handler(req, res, next).catch((error) => {
      console.error("[1C integration] Request failed:", error?.message ?? error);
      if (res.headersSent) return next(error);
      res.status(500).json({
        code: "integration_internal_error",
        message: "Не удалось выполнить операцию интеграции",
        description: describeIntegrationError("integration_internal_error"),
      });
    });
  };
}

function hashKey(key: string) {
  return createHash("sha256").update(key, "utf8").digest("hex");
}

async function authenticateIntegration(req: Request, res: Response, next: NextFunction) {
  const match = /^Bearer\s+(.+)$/i.exec(req.header("authorization") ?? "");
  if (!match) {
    return res.status(401).json({
      code: "missing_bearer_token",
      message: "Требуется API-ключ в заголовке Authorization: Bearer",
      description: describeIntegrationError("missing_bearer_token"),
    });
  }

  const suppliedHash = Buffer.from(hashKey(match[1]), "hex");
  try {
    const activeKeys = await db.select().from(integrationApiKeys).where(
      and(eq(integrationApiKeys.integration, "1c"), isNull(integrationApiKeys.revokedAt)),
    );
    const validKey = activeKeys.find((key) => {
      const storedHash = Buffer.from(key.keyHash, "hex");
      return storedHash.length === suppliedHash.length && timingSafeEqual(storedHash, suppliedHash);
    });
    if (!validKey) {
      return res.status(401).json({
        code: "invalid_bearer_token",
        message: "Неверный или отозванный API-ключ",
        description: describeIntegrationError("invalid_bearer_token"),
      });
    }
    req.integrationApiKeyId = validKey.id;
    next();
  } catch (error) {
    console.error("[1C integration] API key verification failed:", (error as Error)?.message);
    return res.status(503).json({
      code: "authentication_unavailable",
      message: "Временная ошибка проверки API-ключа",
      description: describeIntegrationError("authentication_unavailable"),
    });
  }
}

function sanitizeIncoming(item: z.infer<typeof counterpartySyncItemSchema>) {
  return {
    type: item.type,
    id_1c: item.id_1c,
    inn: item.inn ?? null,
    name: item.name,
    full_name: item.full_name ?? null,
    status: item.status ?? null,
  };
}

async function logChange(data: {
  requestId: string;
  type: CounterpartyType;
  entityId?: string | null;
  external1cId: string;
  operation: string;
  outcome: string;
  incomingData: ReturnType<typeof sanitizeIncoming>;
  oldData?: Record<string, unknown> | null;
  newData?: Record<string, unknown> | null;
  errorCode?: string | null;
  errorMessage?: string | null;
}) {
  await db.insert(integrationChangeLogs).values({
    requestId: data.requestId,
    entityType: data.type,
    entityId: data.entityId ?? null,
    external1cId: data.external1cId,
    operation: data.operation,
    outcome: data.outcome,
    incomingData: data.incomingData,
    oldData: data.oldData ?? null,
    newData: data.newData ?? null,
    errorCode: data.errorCode ?? null,
    errorMessage: data.errorMessage ?? null,
  });
}

async function insertChangeLog(executor: any, data: Parameters<typeof logChange>[0]) {
  await executor.insert(integrationChangeLogs).values({
    requestId: data.requestId,
    entityType: data.type,
    entityId: data.entityId ?? null,
    external1cId: data.external1cId,
    operation: data.operation,
    outcome: data.outcome,
    incomingData: data.incomingData,
    oldData: data.oldData ?? null,
    newData: data.newData ?? null,
    errorCode: data.errorCode ?? null,
    errorMessage: data.errorMessage ?? null,
  });
}

async function linkPendingContracts(
  tx: any,
  type: CounterpartyType,
  external1cId: string,
  entityId: string,
) {
  const partyFields = type === "supplier"
    ? { supplierId: entityId, buyerId: null, carrierId: null }
    : type === "customer"
      ? { supplierId: null, buyerId: entityId, carrierId: null }
      : { supplierId: null, buyerId: null, carrierId: entityId };
  const pending = await tx.select().from(counterpartyContracts).where(and(
    eq(counterpartyContracts.counterparty1cId, external1cId),
    eq(counterpartyContracts.counterpartyType, type),
    isNull(counterpartyContracts.supplierId),
    isNull(counterpartyContracts.buyerId),
    isNull(counterpartyContracts.carrierId),
    isNull(counterpartyContracts.deletedAt),
  )).for("update");
  pending.sort((left: any, right: any) => Number(!!left.parent1cId) - Number(!!right.parent1cId));

  let linkedCount = 0;
  for (const contract of pending) {
    let parentContractId: string | null = contract.parentContractId ?? null;
    if (contract.parent1cId) {
      const [parent] = await tx.select().from(counterpartyContracts).where(and(
        eq(counterpartyContracts.id1c, contract.parent1cId),
        isNull(counterpartyContracts.deletedAt),
      )).limit(1);
      if (parent && !parent.parentContractId && (
        parent.supplierId === entityId || parent.buyerId === entityId || parent.carrierId === entityId
      )) {
        parentContractId = parent.id;
      }
    }
    await tx.update(counterpartyContracts)
      .set({ ...partyFields, parentContractId, updatedAt: sql`NOW()` })
      .where(eq(counterpartyContracts.id, contract.id));
    linkedCount++;
  }
  return linkedCount;
}

async function syncItem(item: z.infer<typeof counterpartySyncItemSchema>, requestId: string) {
  const incoming = sanitizeIncoming(item);
  const statusKind = getCounterpartyStatusKind(item.status);
  if (statusKind === "unknown") {
    await logChange({
      requestId, type: item.type, external1cId: item.id_1c, operation: "sync",
      outcome: "error", incomingData: incoming, errorCode: "unsupported_status",
      errorMessage: "Неподдерживаемое значение status",
    });
    return describeSyncResult({ id_1c: item.id_1c, type: item.type, outcome: "error", code: "unsupported_status" });
  }

  const table: any = tableByType[item.type];
  try {
    const result = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${item.type}), hashtext(${item.id_1c}))`);
      const [mapping] = await tx.select().from(counterparty1cMappings).where(and(
        eq(counterparty1cMappings.entityType, item.type),
        eq(counterparty1cMappings.external1cId, item.id_1c),
      )).limit(1);
      let [entity] = await tx.select().from(table).where(eq(table.external1cId, item.id_1c)).limit(1);
      let linkedEntities: any[] = [];
      let matchedBy = mapping ? "shared_id_1c" : "id_1c";
      if (mapping) {
        linkedEntities = await tx.select().from(table)
          .where(eq(table.integrationMappingId, mapping.id))
          .orderBy(asc(table.id))
          .for("update");
        if (linkedEntities.length === 0) {
          const failure = { outcome: "error", code: "counterparty_mapping_empty", entity: null, entities: [], operation: "sync" };
          await insertChangeLog(tx, {
            requestId, type: item.type, external1cId: item.id_1c, operation: failure.operation,
            outcome: failure.outcome, incomingData: incoming, errorCode: failure.code,
            errorMessage: "Для общей связи с 1С не найдены локальные записи",
          });
          return failure;
        }
        entity = linkedEntities.find((candidate) => candidate.external1cId === item.id_1c) ?? linkedEntities[0];
      }

      if (!entity && item.inn) {
        const matches = await tx.select().from(table).where(eq(table.inn, item.inn)).limit(2);
        if (matches.length > 1) {
          const failure = { outcome: "conflict", code: "ambiguous_inn", entity: null, entities: [], oldData: null, newData: null, operation: "match" };
          await insertChangeLog(tx, {
            requestId, type: item.type, external1cId: item.id_1c, operation: failure.operation,
            outcome: failure.outcome, incomingData: incoming, errorCode: failure.code,
            errorMessage: "По ИНН найдено несколько записей",
          });
          return failure;
        }
        if (matches.length === 1) {
          entity = matches[0];
          matchedBy = "inn";
          linkedEntities = [entity];
          if (entity.external1cId && entity.external1cId !== item.id_1c) {
            const failure = { outcome: "conflict", code: "inn_linked_to_other_id_1c", entity, entities: [], oldData: null, newData: null, operation: "match" };
            await insertChangeLog(tx, {
              requestId, type: item.type, entityId: entity.id, external1cId: item.id_1c,
              operation: failure.operation, outcome: failure.outcome, incomingData: incoming,
              errorCode: failure.code, errorMessage: "ИНН уже связан с другим Id_1c",
            });
            return failure;
          }
        }
      }

      if (!entity && statusKind === "deleted") {
        const failure = { outcome: "skipped", code: "delete_for_unknown_entity", entity: null, entities: [], oldData: null, newData: null, operation: "delete" };
        await insertChangeLog(tx, {
          requestId, type: item.type, external1cId: item.id_1c, operation: failure.operation,
          outcome: failure.outcome, incomingData: incoming, errorCode: failure.code,
          errorMessage: "Удаление неизвестной записи пропущено",
        });
        return failure;
      }
      if (!entity && !item.inn) {
        const failure = { outcome: "error", code: "inn_required_for_create", entity: null, entities: [], oldData: null, newData: null, operation: "create" };
        await insertChangeLog(tx, {
          requestId, type: item.type, external1cId: item.id_1c, operation: failure.operation,
          outcome: failure.outcome, incomingData: incoming, errorCode: failure.code,
          errorMessage: "Для создания записи требуется ИНН",
        });
        return failure;
      }

      const nowDeleted = statusKind === "deleted" || (statusKind === "unchanged" && Boolean(entity?.deletedAt));
      const isActiveFromStatus = statusKind === "active";

      let operation: string;
      let updatedEntity: any;
      const updatedEntities: any[] = [];
      if (!entity) {
        operation = "create";
        const createFields: Record<string, unknown> = {
          external1cId: item.id_1c,
          inn: item.inn ?? null,
          name: item.name,
          fullName: item.full_name ?? null,
          integrationStatus: item.status ?? null,
          integrationPendingReview: true,
        };
        if (item.type === "customer") createFields.module = "both";
        const inserted: any = await tx.insert(table).values(createFields).returning();
        updatedEntity = inserted[0] ?? inserted.rows?.[0];
        updatedEntities.push(updatedEntity);
      } else {
        operation = nowDeleted ? "delete" : matchedBy === "inn" ? "link_and_update" : "update";
        const targets = mapping ? linkedEntities : [entity];
        for (const target of targets) {
          const oldData = {
            id_1c: target.external1cId ?? null,
            inn: target.inn ?? null,
            name: target.name,
            full_name: target.fullName ?? null,
            status: target.integrationStatus ?? null,
            deleted_at: target.deletedAt ?? null,
          };
          const nextFields: Record<string, unknown> = {
            external1cId: mapping
              ? target.external1cId === item.id_1c ? item.id_1c : null
              : item.id_1c,
            inn: item.inn !== undefined ? item.inn : target.inn ?? null,
            name: mapping ? target.name : item.name,
            fullName: item.full_name !== undefined ? item.full_name : target.fullName ?? null,
            integrationStatus: item.status ? item.status : target.integrationStatus ?? null,
            deletedAt: nowDeleted ? target.deletedAt ?? sql`NOW()` : isActiveFromStatus ? null : target.deletedAt ?? null,
            deletedById: isActiveFromStatus ? null : target.deletedById ?? null,
            updatedAt: sql`NOW()`,
          };
          const [updated] = await tx.update(table)
            .set(nextFields)
            .where(eq(table.id, target.id))
            .returning();
          updatedEntities.push(updated);
          const newData = {
            id_1c: updated.external1cId ?? null,
            inn: updated.inn ?? null,
            name: updated.name,
            full_name: updated.fullName ?? null,
            status: updated.integrationStatus ?? null,
            deleted_at: updated.deletedAt ?? null,
          };
          await insertChangeLog(tx, {
            requestId, type: item.type, entityId: updated.id, external1cId: item.id_1c,
            operation, outcome: nowDeleted ? "deleted" : "updated", incomingData: incoming, oldData, newData,
          });
        }
        updatedEntity = mapping
          ? updatedEntities.find((candidate) => candidate.external1cId === item.id_1c) ?? updatedEntities[0]
          : updatedEntities[0];
      }

      const newData = {
        id_1c: updatedEntity.external1cId ?? null,
        inn: updatedEntity.inn ?? null,
        name: updatedEntity.name,
        full_name: updatedEntity.fullName ?? null,
        status: updatedEntity.integrationStatus ?? null,
        deleted_at: updatedEntity.deletedAt ?? null,
      };
      const outcome = operation === "create" ? "created" : nowDeleted ? "deleted" : "updated";
      if (operation === "create") {
        await insertChangeLog(tx, {
          requestId, type: item.type, entityId: updatedEntity.id, external1cId: item.id_1c,
          operation, outcome, incomingData: incoming, oldData: null, newData,
        });
      }
      return {
        outcome,
        code: matchedBy,
        entity: updatedEntity,
        entities: updatedEntities,
        newData,
        operation,
        linkedContractsCount: updatedEntity.deletedAt
          ? 0
          : await linkPendingContracts(tx, item.type, item.id_1c, updatedEntity.id),
      };
    });

    if (result.entities?.length && ["created", "updated", "deleted"].includes(result.outcome)) {
      const topic = item.type === "supplier" ? "suppliers" : item.type === "customer" ? "customers" : "logistics-directories";
      SSEService.notifyEntityChanged(topic);
    }
    if ("linkedContractsCount" in result && result.linkedContractsCount > 0) {
      SSEService.notifyEntityChanged("directories");
      SSEService.notifyEntityChanged("prices");
    }
    return describeSyncResult({
      id_1c: item.id_1c,
      type: item.type,
      outcome: result.outcome,
      code: result.code,
      entity_id: result.entity?.id ?? null,
    });
  } catch (error: any) {
    const uniqueConflict = error?.code === "23505";
    await logChange({
      requestId, type: item.type, external1cId: item.id_1c, operation: "sync", outcome: "error",
      incomingData: incoming,
      errorCode: uniqueConflict ? "duplicate_id_1c" : "database_error",
      errorMessage: uniqueConflict ? "Id_1c уже привязан к другой записи" : "Не удалось сохранить изменение",
    }).catch((logError) => console.error("[1C integration] Failed to write change log:", logError?.message));
    return describeSyncResult({
      id_1c: item.id_1c,
      type: item.type,
      outcome: "error",
      code: uniqueConflict ? "duplicate_id_1c" : "database_error",
    });
  }
}

async function getMasterDataMode() {
  const [activeKey] = await db.select({ id: integrationApiKeys.id })
    .from(integrationApiKeys)
    .where(and(eq(integrationApiKeys.integration, "1c"), isNull(integrationApiKeys.revokedAt)))
    .limit(1);
  return Boolean(activeKey);
}

async function isAdministrator(userId?: string) {
  if (!userId) return false;
  const [user] = await db.select({ roleId: users.roleId })
    .from(users)
    .where(eq(users.id, userId)).limit(1);
  if (!user?.roleId) return false;
  const [role] = await db.select({ name: roles.name }).from(roles).where(eq(roles.id, user.roleId)).limit(1);
  return role?.name === "Админ" || role?.name === "Ген.дир";
}

async function reviewPendingChanges(options: {
  ids?: number[];
  all?: boolean;
  excludeIds?: number[];
  searchTerms?: string[];
  action: "approve" | "reject";
  userId: string;
}) {
  const reviewed = await db.transaction(async (tx) => {
    const conditions = [
      eq(integrationChangeLogs.outcome, "created"),
      isNull(integrationChangeLogs.reviewedAt),
      inArray(integrationChangeLogs.entityType, [...reviewableEntityTypes]),
    ];
    if (options.ids) conditions.push(inArray(integrationChangeLogs.id, options.ids));
    if (options.all && options.excludeIds?.length) {
      conditions.push(notInArray(integrationChangeLogs.id, options.excludeIds));
    }
    if (options.all && options.searchTerms?.length) {
      conditions.push(...buildTextSearchConditions(options.searchTerms, pendingSearchFields));
    }
    const changes = await tx.select().from(integrationChangeLogs)
      .where(and(...conditions))
      .orderBy(integrationChangeLogs.id)
      .for("update");
    if (!changes.length) return { count: 0, entityTypes: [] as CounterpartyType[] };

    const changesByType = new Map<string, { entityIds: string[]; changeIds: number[] }>();
    for (const change of changes) {
      const type = change.entityType;
      if (!reviewTableByType[type]) continue;
      const group = changesByType.get(type) ?? { entityIds: [], changeIds: [] };
      if (change.entityId) group.entityIds.push(change.entityId);
      group.changeIds.push(change.id);
      changesByType.set(type, group);
    }

    for (const [type, group] of changesByType) {
      const table = reviewTableByType[type];
      if (group.entityIds.length) {
        const entityPatch: Record<string, unknown> = options.action === "reject"
          ? { deletedAt: sql`NOW()`, deletedById: options.userId }
          : { updatedAt: sql`NOW()` };
        if (["supplier", "customer", "carrier"].includes(type)) entityPatch.integrationPendingReview = false;
        if (options.action === "reject" && ["currencies", "exchange_rates"].includes(type)) entityPatch.isActive = false;
        await tx.update(table).set(entityPatch).where(inArray(table.id, group.entityIds));
      }
      await tx.update(integrationChangeLogs)
        .set({ reviewedAt: sql`NOW()`, reviewedById: options.userId })
        .where(inArray(integrationChangeLogs.id, group.changeIds));
    }
    return { count: changes.length, entityTypes: [...changesByType.keys()] };
  });

  for (const type of reviewed.entityTypes) {
    const topic = type === "supplier" ? "suppliers"
      : type === "customer" ? "customers"
        : type === "carrier" ? "logistics-directories"
          : type === "exchange_rates" ? "exchange-rates"
            : ["currencies", "counterparty_contracts", "nomenclature", "nomenclature_types", "units_of_measure"].includes(type)
              ? "directories" : "prices";
    SSEService.notifyEntityChanged(topic);
  }
  return reviewed.count;
}

const pendingContractResetBatch = [
  { requestId: "2407f205-f293-4e22-ae4a-2e34b345dd76", expectedCount: 100 },
  { requestId: "9d8b3bd7-52f6-4674-a2c0-6d40dbad991c", expectedCount: 55 },
] as const;
const pendingContractResetTotal = 155;
const pendingContractResetConfirmation = "СБРОСИТЬ 155 ДОГОВОРОВ";
const pendingContractResetAuditCode = "pending_contract_batch_reset";

async function inspectPendingContractReset(executor: any, lock = false) {
  const requestIds = pendingContractResetBatch.map((batch) => batch.requestId);
  let requestLogQuery = executor.select().from(integrationChangeLogs)
    .where(and(
      eq(integrationChangeLogs.integration, "1c"),
      inArray(integrationChangeLogs.requestId, requestIds),
    ))
    .orderBy(asc(integrationChangeLogs.id));
  const requestChanges = lock
    ? await requestLogQuery.for("update")
    : await requestLogQuery;
  const originalChanges = requestChanges.filter((change: any) =>
    change.operation !== "admin_reset" || change.errorCode !== pendingContractResetAuditCode,
  );
  const resetChanges = requestChanges.filter((change: any) =>
    change.operation === "admin_reset" && change.errorCode === pendingContractResetAuditCode,
  );
  const pendingChanges = originalChanges.filter((change: any) =>
    change.entityType === "counterparty_contracts" &&
    change.outcome === "created" &&
    change.reviewedAt == null,
  );
  const entityIds: string[] = [...new Set<string>(
    pendingChanges.map((change: any) => change.entityId).filter((id: unknown): id is string => typeof id === "string"),
  )];
  const allEntityIds: string[] = [...new Set<string>(
    originalChanges.map((change: any) => change.entityId).filter((id: unknown): id is string => typeof id === "string"),
  )];
  let entityQuery = allEntityIds.length
    ? executor.select().from(counterpartyContracts).where(inArray(counterpartyContracts.id, allEntityIds))
    : null;
  const contractRows: any[] = entityQuery
    ? lock ? await entityQuery.for("update") : await entityQuery
    : [];
  const contractsById = new Map<string, any>(contractRows.map((contract: any) => [contract.id, contract] as [string, any]));
  const expectedByRequestId = new Map(pendingContractResetBatch.map((batch) => [batch.requestId, batch.expectedCount]));
  const originalCountsByRequestId = new Map<string, number>();
  for (const change of originalChanges) {
    originalCountsByRequestId.set(change.requestId, (originalCountsByRequestId.get(change.requestId) ?? 0) + 1);
  }
  const pendingCountsByRequestId = new Map<string, number>();
  for (const change of pendingChanges) {
    pendingCountsByRequestId.set(change.requestId, (pendingCountsByRequestId.get(change.requestId) ?? 0) + 1);
  }

  const dependencies = { appendices: 0, prices: 0, delivery: 0 };
  if (entityIds.length) {
    const target1cIds = contractRows
      .filter((contract: any) => entityIds.includes(contract.id))
      .map((contract: any) => contract.id1c);
    const appendixRefs = await executor.select({ count: sql<number>`count(*)::int` })
      .from(counterpartyContracts)
      .where(or(
        inArray(counterpartyContracts.parentContractId, entityIds),
        inArray(counterpartyContracts.parent1cId, target1cIds),
      ));
    const priceRefs = await executor.select({ count: sql<number>`count(*)::int` })
      .from(prices)
      .where(inArray(prices.contractId, entityIds));
    const deliveryRefs = await executor.select({ count: sql<number>`count(*)::int` })
      .from(deliveryCost)
      .where(inArray(deliveryCost.contractId, entityIds));
    dependencies.appendices = appendixRefs[0]?.count ?? 0;
    dependencies.prices = priceRefs[0]?.count ?? 0;
    dependencies.delivery = deliveryRefs[0]?.count ?? 0;
  }

  const supplierIds = contractRows.flatMap((contract: any) => contract.supplierId ? [contract.supplierId] : []);
  const customerIds = contractRows.flatMap((contract: any) => contract.buyerId ? [contract.buyerId] : []);
  const carrierIds = contractRows.flatMap((contract: any) => contract.carrierId ? [contract.carrierId] : []);
  const activeSuppliers = supplierIds.length
    ? await executor.select({ id: suppliers.id }).from(suppliers)
      .where(and(inArray(suppliers.id, supplierIds), isNull(suppliers.deletedAt)))
    : [];
  const activeCustomers = customerIds.length
    ? await executor.select({ id: customers.id }).from(customers)
      .where(and(inArray(customers.id, customerIds), isNull(customers.deletedAt)))
    : [];
  const activeCarriers = carrierIds.length
    ? await executor.select({ id: logisticsCarriers.id }).from(logisticsCarriers)
      .where(and(inArray(logisticsCarriers.id, carrierIds), isNull(logisticsCarriers.deletedAt)))
    : [];
  const activeSupplierIds = new Set(activeSuppliers.map((row: any) => row.id));
  const activeCustomerIds = new Set(activeCustomers.map((row: any) => row.id));
  const activeCarrierIds = new Set(activeCarriers.map((row: any) => row.id));
  const linkedCounterpartyCount = contractRows.filter((contract: any) =>
    (contract.supplierId && activeSupplierIds.has(contract.supplierId)) ||
    (contract.buyerId && activeCustomerIds.has(contract.buyerId)) ||
    (contract.carrierId && activeCarrierIds.has(contract.carrierId)),
  ).length;
  const missingCounterpartyCount = Math.max(0, pendingChanges.length - linkedCounterpartyCount);
  const alreadyReset =
    originalChanges.length === pendingContractResetTotal &&
    originalChanges.every((change: any) => change.reviewedAt != null) &&
    resetChanges.length === pendingContractResetTotal &&
    contractRows.length === 0;
  const issues: string[] = [];
  if (!alreadyReset) {
    if (originalChanges.length !== pendingContractResetTotal) {
      issues.push(`Ожидалось ${pendingContractResetTotal} исходных записей, найдено ${originalChanges.length}.`);
    }
    for (const [requestId, expectedCount] of expectedByRequestId) {
      const originalCount = originalCountsByRequestId.get(requestId) ?? 0;
      const pendingCount = pendingCountsByRequestId.get(requestId) ?? 0;
      if (originalCount !== expectedCount || pendingCount !== expectedCount) {
        issues.push(`Пакет ${requestId}: ожидалось ${expectedCount} ожидающих записей; найдено ${pendingCount}.`);
      }
    }
    if (originalChanges.some((change: any) =>
      change.integration !== "1c" ||
      change.entityType !== "counterparty_contracts" ||
      change.operation !== "create" ||
      change.outcome !== "created" ||
      change.reviewedAt != null ||
      !change.entityId,
    )) {
      issues.push("В исходных пакетах есть записи другого типа или уже обработанные записи.");
    }
    if (pendingChanges.length !== pendingContractResetTotal || entityIds.length !== pendingContractResetTotal) {
      issues.push("Не удалось однозначно сопоставить все ожидающие записи с договорами.");
    }
    if (contractRows.length !== pendingContractResetTotal ||
        pendingChanges.some((change: any) => {
          const contract = contractsById.get(change.entityId);
          return !contract || contract.id1c !== change.external1cId || contract.deletedAt != null;
        })) {
      issues.push("Состав договоров в базе не совпадает с журналом пакета.");
    }
    if (dependencies.appendices || dependencies.prices || dependencies.delivery) {
      issues.push("У договоров найдены приложения, цены или затраты доставки; сброс остановлен.");
    }
  }

  return {
    available: originalChanges.length > 0 || resetChanges.length > 0,
    ready: !alreadyReset && issues.length === 0,
    alreadyReset,
    expectedCount: pendingContractResetTotal,
    pendingCount: pendingChanges.length,
    linkedCounterpartyCount,
    missingCounterpartyCount,
    requestCounts: pendingContractResetBatch.map((batch) => ({
      requestId: batch.requestId,
      expectedCount: batch.expectedCount,
      pendingCount: pendingCountsByRequestId.get(batch.requestId) ?? 0,
    })),
    dependencies,
    issues,
    originalChanges,
    pendingChanges,
    contractRows,
  };
}

export function registerIntegrationRoutes(app: Express) {
  app.get("/api/integrations/1c/mode", requireAuth, asyncRoute(async (_req, res) => {
    res.json({ counterpartyMasterDataEnabled: await getMasterDataMode() });
  }));

  const apiPrefix = "/api/integrations/1c/v1";
  app.get(`${apiPrefix}/health`, authenticateIntegration, (_req, res) => {
    res.json({ integration: "1c", api_version: "v1", status: "ok" });
  });

  app.get(`${apiPrefix}/counterparties`, authenticateIntegration, async (req, res) => {
    try {
      const all: Array<Record<string, unknown>> = [];
      for (const type of allowedEntities) {
        const table: any = tableByType[type];
        const rows = await db.select().from(table).where(isNull(table.deletedAt));
        for (const row of rows) {
          if (row.integrationMappingId && !row.external1cId) continue;
          all.push({
            type,
            id_1c: row.external1cId ?? null,
            inn: row.inn ?? null,
            name: row.name,
            full_name: row.fullName ?? null,
            status: row.integrationStatus ?? null,
            updated_at: row.updatedAt ?? row.createdAt ?? null,
          });
        }
      }
      req.integrationItemCount = all.length;
      res.json({ items: all, count: all.length });
    } catch (error) {
      console.error("[1C integration] Counterparty export failed:", (error as Error)?.message);
      res.status(500).json({
        code: "export_failed",
        message: "Не удалось выгрузить контрагентов",
        description: describeIntegrationError("export_failed"),
      });
    }
  });

  app.get(`${apiPrefix}/contracts`, authenticateIntegration, asyncRoute(async (req, res) => {
    const rows = await db.select().from(counterpartyContracts)
      .where(isNull(counterpartyContracts.deletedAt));
    req.integrationItemCount = rows.length;
    const id1cByLocalId = new Map(rows.map((row) => [row.id, row.id1c]));
    res.json({
      count: rows.length,
      items: rows.map((row) => ({
        id_1c: row.id1c,
        contract_name: row.contractName,
        contract_number: row.contractNumber,
        contract_date: row.contractDate,
        counterparty_type: row.counterpartyType,
        counterparty_id_1c: row.counterparty1cId,
        parent_contract_id_1c: row.parent1cId ??
          (row.parentContractId ? id1cByLocalId.get(row.parentContractId) ?? null : null),
        status: row.integrationStatus,
        updated_at: row.updatedAt ?? row.createdAt,
      })),
    });
  }));

  app.get(`${apiPrefix}/nomenclature-types`, authenticateIntegration, asyncRoute(async (req, res) => {
    const rows = await db.select().from(nomenclatureTypes)
      .where(isNull(nomenclatureTypes.deletedAt));
    req.integrationItemCount = rows.length;
    res.json({ count: rows.length, items: rows.map((row) => ({
      id_1c: row.id1c, code: row.code, name: row.name, status: row.integrationStatus, updated_at: row.updatedAt ?? row.createdAt,
    })) });
  }));

  app.get(`${apiPrefix}/units-of-measure`, authenticateIntegration, asyncRoute(async (req, res) => {
    const rows = await db.select().from(unitsOfMeasure)
      .where(isNull(unitsOfMeasure.deletedAt));
    req.integrationItemCount = rows.length;
    const referenceIds = rows.flatMap((row) => row.referenceUnitId ? [row.referenceUnitId] : []);
    const referenceRows = referenceIds.length
      ? await db.select({ id: unitsOfMeasure.id, id1c: unitsOfMeasure.id1c }).from(unitsOfMeasure).where(inArray(unitsOfMeasure.id, referenceIds))
      : [];
    const referenceIdByLocalId = new Map(referenceRows.map((row) => [row.id, row.id1c]));
    res.json({ count: rows.length, items: rows.map((row) => ({
      id_1c: row.id1c,
      short_name: row.shortName,
      full_name: row.fullName,
      conversion_factor: row.conversionFactor,
      reference_unit_id_1c: row.referenceUnitId ? referenceIdByLocalId.get(row.referenceUnitId) ?? null : null,
      status: row.integrationStatus,
      updated_at: row.updatedAt ?? row.createdAt,
    })) });
  }));

  app.get(`${apiPrefix}/nomenclature`, authenticateIntegration, asyncRoute(async (req, res) => {
    const rows = await db.select().from(nomenclature)
      .where(isNull(nomenclature.deletedAt));
    req.integrationItemCount = rows.length;
    const relatedTypeIds = rows.flatMap((row) => row.nomenclatureTypeId ? [row.nomenclatureTypeId] : []);
    const relatedUnitIds = rows.map((row) => row.unitId);
    const [typeRows, unitRows] = await Promise.all([
      relatedTypeIds.length ? db.select({ id: nomenclatureTypes.id, id1c: nomenclatureTypes.id1c }).from(nomenclatureTypes).where(inArray(nomenclatureTypes.id, relatedTypeIds)) : [],
      relatedUnitIds.length ? db.select({ id: unitsOfMeasure.id, id1c: unitsOfMeasure.id1c }).from(unitsOfMeasure).where(inArray(unitsOfMeasure.id, relatedUnitIds)) : [],
    ]);
    const typeIdByLocalId = new Map(typeRows.map((row) => [row.id, row.id1c]));
    const unitIdByLocalId = new Map(unitRows.map((row) => [row.id, row.id1c]));
    res.json({ count: rows.length, items: rows.map((row) => ({
      id_1c: row.id1c,
      product_type: row.productType,
      nomenclature_type_id_1c: row.nomenclatureTypeId ? typeIdByLocalId.get(row.nomenclatureTypeId) ?? null : null,
      name: row.name,
      unit_id_1c: unitIdByLocalId.get(row.unitId) ?? null,
      status: row.integrationStatus,
      updated_at: row.updatedAt ?? row.createdAt,
    })) });
  }));

  app.get(`${apiPrefix}/currencies`, authenticateIntegration, asyncRoute(async (req, res) => {
    const rows = await db.select().from(currencies)
      .where(isNull(currencies.deletedAt))
      .orderBy(currencies.code);
    req.integrationItemCount = rows.length;
    res.json({ count: rows.length, items: rows.map((row) => ({
      id_1c: row.id1c,
      code: row.code,
      name: row.name,
      status: row.integrationStatus,
      updated_at: row.updatedAt ?? row.createdAt,
    })) });
  }));

  app.get(`${apiPrefix}/exchange-rates`, authenticateIntegration, asyncRoute(async (req, res) => {
    const limitRaw = req.query.limit === undefined ? "100" : String(req.query.limit);
    const offsetRaw = req.query.offset === undefined ? "0" : String(req.query.offset);
    const limit = /^\d+$/.test(limitRaw) ? Number(limitRaw) : NaN;
    const offset = /^\d+$/.test(offsetRaw) ? Number(offsetRaw) : NaN;
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 500 ||
        !Number.isSafeInteger(offset) || offset < 0) {
      return res.status(400).json({
        code: "invalid_pagination",
        message: "Укажите limit от 1 до 500 и неотрицательный offset",
        description: describeIntegrationError("invalid_pagination"),
      });
    }
    const filter = isNull(exchangeRates.deletedAt);
    const [rows, totalResult] = await Promise.all([
      db.select().from(exchangeRates).where(filter)
        .orderBy(desc(exchangeRates.rateDate), desc(exchangeRates.id)).limit(limit).offset(offset),
      db.select({ count: sql<number>`count(*)::int` }).from(exchangeRates).where(filter),
    ]);
    const totalCount = totalResult[0]?.count ?? 0;
    req.integrationItemCount = rows.length;
    res.json({ items: rows.map((row) => ({
      id_1c: row.id1c,
      currency_code: row.currency,
      target_currency_code: row.targetCurrency,
      rate: row.rate,
      rate_date: row.rateDate,
      source: row.source,
      status: row.integrationStatus,
      updated_at: row.updatedAt ?? row.createdAt,
    })), total_count: totalCount, limit, offset, has_more: offset + rows.length < totalCount });
  }));

  app.get(`${apiPrefix}/bases`, authenticateIntegration, asyncRoute(async (req, res) => {
    const rows = await db.select().from(bases).where(isNull(bases.deletedAt)).orderBy(bases.name);
    req.integrationItemCount = rows.length;
    res.json({ count: rows.length, items: rows.map((row) => ({
      id: row.id,
      name: row.name,
      base_type: row.baseType,
      location: row.location,
      iata_code: row.iataCode,
      is_active: row.isActive,
      updated_at: row.updatedAt ?? row.createdAt,
    })) });
  }));

  app.get(`${apiPrefix}/warehouses`, authenticateIntegration, asyncRoute(async (req, res) => {
    const rows = await db.query.warehouses.findMany({
      where: isNull(warehouses.deletedAt),
      orderBy: (table, { asc }) => [asc(table.name)],
      with: {
        warehouseBases: {
          with: {
            base: true,
          },
        },
      },
    });
    req.integrationItemCount = rows.length;
    res.json({
      count: rows.length,
      items: rows.map((row) => ({
        id: row.id,
        id_1c: row.id1c,
        name: row.name,
        warehouse_type: row.warehouseType,
        responsible_person_name: row.responsiblePersonName,
        responsible_person_position: row.responsiblePersonPosition,
        is_active: row.isActive,
        status: row.integrationStatus,
        bases: row.warehouseBases
          .filter((link) => !link.base.deletedAt)
          .map(({ base }) => ({
            id: base.id,
            name: base.name,
            base_type: base.baseType,
            location: base.location,
            iata_code: base.iataCode,
          })),
        updated_at: row.updatedAt ?? row.createdAt,
      })),
    });
  }));

  app.get(`${apiPrefix}/prices`, authenticateIntegration, asyncRoute(async (req, res) => {
    const limitRaw = req.query.limit === undefined ? "100" : String(req.query.limit);
    const offsetRaw = req.query.offset === undefined ? "0" : String(req.query.offset);
    const limit = /^\d+$/.test(limitRaw) ? Number(limitRaw) : NaN;
    const offset = /^\d+$/.test(offsetRaw) ? Number(offsetRaw) : NaN;
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 500 ||
        !Number.isSafeInteger(offset) || offset < 0) {
      return res.status(400).json({
        code: "invalid_pagination",
        message: "Укажите limit от 1 до 500 и неотрицательный offset",
        description: describeIntegrationError("invalid_pagination"),
      });
    }
    const filter = isNull(prices.deletedAt);
    const [rows, totalResult] = await Promise.all([
      db.select().from(prices).where(filter)
        .orderBy(desc(prices.dateTo), desc(prices.id)).limit(limit).offset(offset),
      db.select({ count: sql<number>`count(*)::int` }).from(prices).where(filter),
    ]);
    const totalCount = totalResult[0]?.count ?? 0;
    req.integrationItemCount = rows.length;
    res.json({ items: rows.map((row) => ({
      id: row.id,
      product_type: row.productType,
      nomenclature_id: row.nomenclatureId,
      counterparty_id: row.counterpartyId,
      counterparty_type: row.counterpartyType,
      counterparty_role: row.counterpartyRole,
      basis: row.basis,
      basis_id: row.basisId,
      loading_basis_id: row.loadingBasisId,
      price_values: row.priceValues,
      volume: row.volume,
      limit_type: row.limitType,
      max_deal_amount: row.maxDealAmount,
      date_from: row.dateFrom,
      date_to: row.dateTo,
      contract_number: row.contractNumber,
      contract_id: row.contractId,
      contract_appendix: row.contractAppendix,
      notes: row.notes,
      volume_unit: row.volumeUnit,
      currency: row.currency,
      currency_id: row.currencyId,
      exchange_rate_id: row.exchangeRateId,
      price_unit: row.priceUnit,
      contract_limit_enabled: row.contractLimitEnabled,
      is_active: row.isActive,
      updated_at: row.updatedAt ?? row.createdAt,
    })), total_count: totalCount, limit, offset, has_more: offset + rows.length < totalCount });
  }));

  app.post(`${apiPrefix}/counterparties/sync`, authenticateIntegration, asyncRoute(async (req, res) => {
    req.integrationItemCount = Array.isArray(req.body?.items) ? req.body.items.length : null;
    const parsed = counterpartySyncBatchSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        code: "invalid_payload",
        message: parsed.error.issues[0]?.message ?? "Некорректный пакет данных",
        description: describeIntegrationError("invalid_payload"),
      });
    }

    req.integrationItemCount = parsed.data.items.length;
    const duplicates = new Set<string>();
    const results = [];
    for (const item of parsed.data.items) {
      const duplicateKey = `${item.type}:${item.id_1c}`;
      if (duplicates.has(duplicateKey)) {
        await logChange({
          requestId: req.integrationRequestId!, type: item.type, external1cId: item.id_1c,
          operation: "sync", outcome: "error", incomingData: sanitizeIncoming(item),
          errorCode: "duplicate_item_in_batch", errorMessage: "Id_1c повторяется в одном пакете",
        });
        results.push(describeSyncResult({ id_1c: item.id_1c, type: item.type, outcome: "error", code: "duplicate_item_in_batch" }));
        continue;
      }
      duplicates.add(duplicateKey);
      results.push(await syncItem(item, req.integrationRequestId!));
    }

    const counts = results.reduce<Record<string, number>>((acc, result) => {
      acc[result.outcome] = (acc[result.outcome] ?? 0) + 1;
      return acc;
    }, {});
    res.json({ request_id: req.integrationRequestId, count: results.length, counts, results });
  }));

  app.post(`${apiPrefix}/warehouses/sync`, authenticateIntegration, asyncRoute(async (req, res) => {
    req.integrationItemCount = Array.isArray(req.body?.items) ? req.body.items.length : null;
    const parsed = warehouseSyncBatchSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        code: "invalid_payload",
        message: parsed.error.issues[0]?.message ?? "Некорректный пакет данных",
        description: describeIntegrationError("invalid_payload"),
      });
    }

    req.integrationItemCount = parsed.data.items.length;
    const response = await syncWarehouseBatch(parsed.data.items, req.integrationRequestId!);
    if (response.results.some((item) => ["created", "updated", "deleted"].includes(item.outcome))) {
      if (response.results.some((item) => item.type === "warehouses")) {
        SSEService.notifyEntityChanged("warehouses-crud");
        SSEService.notifyEntityChanged("directories");
      }
      if (response.results.some((item) => item.type === "equipment")) {
        SSEService.notifyEntityChanged("warehouses-equipment-crud");
      }
    }
    res.json({
      ...response,
      results: response.results.map((result) => describeSyncResult(result)),
    });
  }));

  const catalogSyncEndpoints = [
    { path: "contracts", type: "counterparty_contracts" as const, schema: contractSyncBatchSchema },
    { path: "nomenclature-types", type: "nomenclature_types" as const, schema: nomenclatureTypeSyncBatchSchema },
    { path: "units-of-measure", type: "units_of_measure" as const, schema: unitSyncBatchSchema },
    { path: "nomenclature", type: "nomenclature" as const, schema: nomenclatureSyncBatchSchema },
    { path: "currencies", type: "currencies" as const, schema: currencySyncBatchSchema },
    { path: "exchange-rates", type: "exchange_rates" as const, schema: exchangeRateSyncBatchSchema },
  ];
  for (const endpoint of catalogSyncEndpoints) {
    app.post(`${apiPrefix}/${endpoint.path}/sync`, authenticateIntegration, asyncRoute(async (req, res) => {
      req.integrationItemCount = Array.isArray(req.body?.items) ? req.body.items.length : null;
      const parsed = endpoint.schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          code: "invalid_payload",
          message: parsed.error.issues[0]?.message ?? "Некорректный пакет данных",
          description: describeIntegrationError("invalid_payload"),
        });
      }
      req.integrationItemCount = parsed.data.items.length;
      const response = await syncCatalogBatch(
        endpoint.type,
        parsed.data.items as any[],
        req.integrationRequestId!,
      );
      if (response.results.some((item) => ["created", "updated", "deleted"].includes(item.outcome))) {
        SSEService.notifyEntityChanged("directories");
        SSEService.notifyEntityChanged("prices");
      }
      res.json({
        ...response,
        results: response.results.map((result) => describeSyncResult(result)),
      });
    }));
  }

  app.get("/api/integrations/1c/openapi.json", (_req, res) => res.json(openApiSpec));
  app.use("/api/integrations/1c/docs", swaggerUi.serve, swaggerUi.setup(openApiSpec));

  const adminBase = "/api/admin/integrations/1c";
  app.get(`${adminBase}/status`, requireAdministrator, asyncRoute(async (_req, res) => {
    const [activeKey] = await db.select({
      id: integrationApiKeys.id,
      keyPrefix: integrationApiKeys.keyPrefix,
      createdAt: integrationApiKeys.createdAt,
    }).from(integrationApiKeys).where(
      and(eq(integrationApiKeys.integration, "1c"), isNull(integrationApiKeys.revokedAt)),
    ).orderBy(desc(integrationApiKeys.createdAt)).limit(1);
    const [pending] = await db.select({ count: sql<number>`count(*)::int` }).from(integrationChangeLogs)
      .where(and(
        eq(integrationChangeLogs.outcome, "created"),
        isNull(integrationChangeLogs.reviewedAt),
        inArray(integrationChangeLogs.entityType, [...reviewableEntityTypes]),
      ));
    const pendingByType: Record<string, number> = {};
    for (const type of reviewableEntityTypes) {
      const [typeCount] = await db.select({ count: sql<number>`count(*)::int` }).from(integrationChangeLogs)
        .where(and(
          eq(integrationChangeLogs.outcome, "created"),
          isNull(integrationChangeLogs.reviewedAt),
          eq(integrationChangeLogs.entityType, type),
        ));
      pendingByType[type] = typeCount?.count ?? 0;
    }
    res.json({
      activeKey: activeKey ?? null,
      pendingReviewCount: pending?.count ?? 0,
      pendingByType,
    });
  }));

  app.get(`${adminBase}/pending-contract-reset/preview`, requireAdministrator, asyncRoute(async (_req, res) => {
    const preview = await inspectPendingContractReset(db);
    const { originalChanges: _originalChanges, pendingChanges: _pendingChanges, contractRows: _contractRows, ...summary } = preview;
    res.json(summary);
  }));

  app.post(`${adminBase}/pending-contract-reset`, requireAdministrator, asyncRoute(async (req, res) => {
    if (req.body?.confirmation !== pendingContractResetConfirmation) {
      return res.status(400).json({ message: "Для сброса введите точную фразу подтверждения." });
    }

    const result = await db.transaction(async (tx) => {
      const inspection = await inspectPendingContractReset(tx, true);
      if (inspection.alreadyReset) return { kind: "already_reset" as const };
      if (!inspection.ready) return { kind: "blocked" as const, inspection };

      const entityIdByChangeId = new Map(
        inspection.pendingChanges.map((change: any) => [change.id, change.entityId]),
      );
      await tx.insert(integrationChangeLogs).values(inspection.pendingChanges.map((change: any) => ({
        requestId: change.requestId,
        entityType: "counterparty_contracts",
        entityId: entityIdByChangeId.get(change.id) ?? null,
        external1cId: change.external1cId,
        operation: "admin_reset",
        outcome: "deleted",
        incomingData: change.incomingData,
        oldData: inspection.contractRows.find((contract: any) => contract.id === change.entityId) ?? null,
        newData: null,
        errorCode: pendingContractResetAuditCode,
        errorMessage: "Администратор сбросил неподтверждённый пакет для повторной синхронизации.",
        reviewedAt: sql`NOW()`,
        reviewedById: req.session.userId!,
      })));

      const deletedRows = await tx.delete(counterpartyContracts)
        .where(inArray(counterpartyContracts.id, inspection.contractRows.map((contract: any) => contract.id)))
        .returning({ id: counterpartyContracts.id });
      if (deletedRows.length !== pendingContractResetTotal) {
        throw new Error(`Ожидалось удалить ${pendingContractResetTotal} договоров, удалено ${deletedRows.length}`);
      }

      await tx.update(integrationChangeLogs)
        .set({ reviewedAt: sql`NOW()`, reviewedById: req.session.userId! })
        .where(inArray(integrationChangeLogs.id, inspection.pendingChanges.map((change: any) => change.id)));
      return { kind: "reset" as const, deletedCount: deletedRows.length };
    });

    if (result.kind === "blocked") {
      const { originalChanges: _originalChanges, pendingChanges: _pendingChanges, contractRows: _contractRows, ...preview } = result.inspection;
      return res.status(409).json({
        message: "Состав пакета изменился или проверка зависимостей не пройдена. Ничего не удалено.",
        preview,
      });
    }
    SSEService.notifyEntityChanged("directories");
    SSEService.notifyEntityChanged("prices");
    res.json({
      reset: result.kind === "reset",
      alreadyReset: result.kind === "already_reset",
      deletedCount: result.kind === "reset" ? result.deletedCount : 0,
    });
  }));

  app.post(`${adminBase}/api-key`, requireAdministrator, asyncRoute(async (req, res) => {
    const key = `1c_live_${randomBytes(36).toString("base64url")}`;
    const keyPrefix = key.slice(0, 16);
    const userId = req.session.userId!;
    const [created] = await db.transaction(async (tx) => {
      await tx.update(integrationApiKeys)
        .set({ revokedAt: sql`NOW()`, revokedById: userId })
        .where(and(eq(integrationApiKeys.integration, "1c"), isNull(integrationApiKeys.revokedAt)));
      const [inserted] = await tx.insert(integrationApiKeys).values({
        integration: "1c",
        label: "1С",
        keyPrefix,
        keyHash: hashKey(key),
        createdById: userId,
      }).returning({ id: integrationApiKeys.id, keyPrefix: integrationApiKeys.keyPrefix, createdAt: integrationApiKeys.createdAt });
      await tx.insert(integrationSettings).values({
        id: 1,
        counterpartyMasterDataEnabled: true,
        updatedById: userId,
      }).onConflictDoUpdate({
        target: integrationSettings.id,
        set: { counterpartyMasterDataEnabled: true, updatedAt: sql`NOW()`, updatedById: userId },
      });
      return [inserted];
    });
    res.status(201).json({ apiKey: key, activeKey: created });
  }));

  app.delete(`${adminBase}/api-key`, requireAdministrator, asyncRoute(async (req, res) => {
    await db.transaction(async (tx) => {
      await tx.update(integrationApiKeys).set({ revokedAt: sql`NOW()`, revokedById: req.session.userId! })
        .where(and(eq(integrationApiKeys.integration, "1c"), isNull(integrationApiKeys.revokedAt)));
      await tx.insert(integrationSettings).values({
        id: 1,
        counterpartyMasterDataEnabled: false,
        updatedById: req.session.userId!,
      }).onConflictDoUpdate({
        target: integrationSettings.id,
        set: { counterpartyMasterDataEnabled: false, updatedAt: sql`NOW()`, updatedById: req.session.userId! },
      });
    });
    res.json({ revoked: true });
  }));

  app.get(`${adminBase}/pending`, requireAdministrator, asyncRoute(async (req, res) => {
    const searchTerms = parseIntegrationSearch(req.query.search);
    if (!searchTerms) return res.status(400).json({ message: "Поисковый запрос должен быть строкой не длиннее 200 символов" });
    const rawCursor = req.query.beforeId;
    const cursor = rawCursor === undefined ? null :
      typeof rawCursor === "string" && /^\d+$/.test(rawCursor) ? Number(rawCursor) : NaN;
    if (cursor !== null && (!Number.isSafeInteger(cursor) || cursor < 1)) {
      return res.status(400).json({ message: "Некорректный курсор списка проверки" });
    }
    const rawLimit = req.query.limit;
    const requestedPageSize = rawLimit === undefined ? 50 :
      typeof rawLimit === "string" && /^\d+$/.test(rawLimit) ? Number(rawLimit) : NaN;
    if (!Number.isSafeInteger(requestedPageSize) || requestedPageSize < 1 || requestedPageSize > 50) {
      return res.status(400).json({ message: "Размер страницы должен быть от 1 до 50" });
    }
    const pageSize = requestedPageSize;
    const baseConditions = [
      eq(integrationChangeLogs.outcome, "created"),
      isNull(integrationChangeLogs.reviewedAt),
      inArray(integrationChangeLogs.entityType, [...reviewableEntityTypes]),
    ];
    const searchConditions = buildTextSearchConditions(searchTerms, pendingSearchFields);
    const countConditions = [...baseConditions, ...searchConditions];
    const conditions = [...countConditions];
    if (cursor !== null) conditions.push(lt(integrationChangeLogs.id, cursor));
    const [rows, countRows] = await Promise.all([
      db.select().from(integrationChangeLogs)
        .where(and(...conditions))
        .orderBy(desc(integrationChangeLogs.id))
        .limit(pageSize + 1),
      db.select({ count: sql<number>`count(*)::int` }).from(integrationChangeLogs)
        .where(and(...countConditions)),
    ]);
    const hasMore = rows.length > pageSize;
    const pageRows = rows.slice(0, pageSize);
    const pendingItems = await Promise.all(pageRows.map(async (row) => {
      const table: any = reviewTableByType[row.entityType];
      if (!table || !row.entityId) return { ...row, currentEntity: null };
      const [currentEntity] = await db.select().from(table).where(eq(table.id, row.entityId)).limit(1);
      return { ...row, currentEntity: currentEntity ?? null };
    }));
    res.json({
      items: pendingItems,
      pageSize,
      totalCount: countRows[0]?.count ?? 0,
      hasMore,
      nextCursor: hasMore ? pageRows[pageRows.length - 1]?.id ?? null : null,
    });
  }));

  app.get(`${adminBase}/conflicts`, requireAdministrator, asyncRoute(async (_req, res) => {
    const queryResult = await db.execute(sql`
      SELECT DISTINCT ON (entity_type, id_1c)
        id, integration, request_id AS "requestId",
        entity_type AS "entityType", entity_id AS "entityId",
        id_1c AS "external1cId", operation, outcome,
        incoming_data AS "incomingData", old_data AS "oldData",
        new_data AS "newData", error_code AS "errorCode",
        error_message AS "errorMessage", reviewed_at AS "reviewedAt",
        reviewed_by_id AS "reviewedById", created_at AS "createdAt"
      FROM integration_change_logs
      WHERE integration = '1c'
        AND outcome = 'conflict'
        AND error_code = 'ambiguous_inn'
        AND reviewed_at IS NULL
      ORDER BY entity_type, id_1c, id DESC
    `);
    const conflictRows = (queryResult as any).rows as any[];
    const conflicts = await Promise.all(conflictRows.map(async (row) => {
      const type = row.entityType as CounterpartyType;
      const table: any = tableByType[type];
      const incomingData = row.incomingData ?? {};
      if (!table || !incomingData.inn) return null;

      const [alreadyLinked] = await db.select({ id: table.id }).from(table)
        .where(eq(table.external1cId, row.external1cId))
        .limit(1);
      if (alreadyLinked) return null;
      const [sharedMapping] = await db.select({ id: counterparty1cMappings.id }).from(counterparty1cMappings)
        .where(and(
          eq(counterparty1cMappings.entityType, type),
          eq(counterparty1cMappings.external1cId, row.external1cId),
        ))
        .limit(1);
      if (sharedMapping) return null;

      const candidates = await db.select({
        id: table.id,
        name: table.name,
        fullName: table.fullName,
        inn: table.inn,
      }).from(table).where(and(
        eq(table.inn, incomingData.inn),
        isNull(table.external1cId),
        isNull(table.integrationMappingId),
        eq(table.isActive, true),
        isNull(table.deletedAt),
      ));
      return { ...row, candidates };
    }));
    res.json({ conflicts: conflicts.filter(Boolean) });
  }));

  app.post(`${adminBase}/conflicts/:type/:external1cId/link`, requireAdministrator, asyncRoute(async (req, res) => {
    const type = req.params.type as CounterpartyType;
    const external1cId = req.params.external1cId;
    const parsed = z.object({
      entityId: z.string().uuid().optional(),
      entityIds: z.array(z.string().uuid()).min(2).max(200).optional(),
    }).strict().superRefine((body, context) => {
      if (Boolean(body.entityId) === Boolean(body.entityIds)) {
        context.addIssue({ code: z.ZodIssueCode.custom, message: "Укажите одну запись или несколько записей" });
      }
      if (body.entityIds && new Set(body.entityIds).size !== body.entityIds.length) {
        context.addIssue({ code: z.ZodIssueCode.custom, message: "В списке есть повторяющиеся записи" });
      }
    }).safeParse(req.body);
    if (!allowedEntities.includes(type) || !external1cId || !parsed.success) {
      return res.status(400).json({ code: "invalid_conflict_link", message: "Укажите тип, Id_1c и локальную запись" });
    }

    const table: any = tableByType[type];
    const userId = req.session.userId!;
    const requestId = randomUUID();
    try {
      const result = await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${type}), hashtext(${external1cId}))`);
        const [conflict] = await tx.select().from(integrationChangeLogs).where(and(
          eq(integrationChangeLogs.integration, "1c"),
          eq(integrationChangeLogs.entityType, type),
          eq(integrationChangeLogs.external1cId, external1cId),
          eq(integrationChangeLogs.outcome, "conflict"),
          eq(integrationChangeLogs.errorCode, "ambiguous_inn"),
          isNull(integrationChangeLogs.reviewedAt),
        )).orderBy(desc(integrationChangeLogs.id)).limit(1);
        if (!conflict) return { status: 404, code: "conflict_not_found", message: "Необработанный конфликт не найден" };

        const incomingData = conflict.incomingData as Record<string, unknown> | null;
        const inn = incomingData?.inn;
        if (typeof inn !== "string" || !inn) {
          return { status: 409, code: "conflict_incomplete", message: "В записи конфликта отсутствует ИНН" };
        }

        const [existingLink] = await tx.select({ id: table.id }).from(table)
          .where(eq(table.external1cId, external1cId)).limit(1);
        const [existingMapping] = await tx.select({ id: counterparty1cMappings.id }).from(counterparty1cMappings)
          .where(and(
            eq(counterparty1cMappings.entityType, type),
            eq(counterparty1cMappings.external1cId, external1cId),
          )).limit(1);
        if (existingLink || existingMapping) {
          return { status: 409, code: "id_1c_already_linked", message: "Этот Id_1c уже связан с другой записью" };
        }

        const auditData = {
          type,
          id_1c: external1cId,
          inn,
          name: typeof incomingData.name === "string" ? incomingData.name : "",
          full_name: typeof incomingData.full_name === "string" ? incomingData.full_name : null,
          status: typeof incomingData.status === "string" ? incomingData.status : null,
        };
        let updatedEntities: any[] = [];
        if (parsed.data.entityIds) {
          const candidates = await tx.select().from(table).where(and(
            inArray(table.id, parsed.data.entityIds),
            eq(table.inn, inn),
            isNull(table.external1cId),
            isNull(table.integrationMappingId),
            eq(table.isActive, true),
            isNull(table.deletedAt),
          )).orderBy(asc(table.id)).for("update");
          if (candidates.length !== parsed.data.entityIds.length) {
            return { status: 409, code: "candidate_not_available", message: "Одна или несколько записей не подходят: проверьте справочник, ИНН и активность" };
          }
          const [mapping] = await tx.insert(counterparty1cMappings).values({
            entityType: type,
            external1cId,
            createdById: userId,
          }).returning();
          const primaryEntityId = candidates[0].id;
          for (const entity of candidates) {
            const [updatedEntity] = await tx.update(table).set({
              external1cId: entity.id === primaryEntityId ? external1cId : null,
              integrationMappingId: mapping.id,
              updatedAt: sql`NOW()`,
              updatedById: userId,
            }).where(eq(table.id, entity.id)).returning();
            updatedEntities.push(updatedEntity);
            await insertChangeLog(tx, {
              requestId,
              type,
              entityId: entity.id,
              external1cId,
              operation: "admin_link",
              outcome: "updated",
              incomingData: auditData,
              oldData: {
                id_1c: entity.external1cId ?? null,
                inn: entity.inn ?? null,
                name: entity.name,
                full_name: entity.fullName ?? null,
              },
              newData: {
                id_1c: updatedEntity.external1cId ?? null,
                integration_mapping_id: mapping.id,
                inn: updatedEntity.inn,
                name: updatedEntity.name,
                full_name: updatedEntity.fullName ?? null,
              },
            });
          }
        } else {
          const [entity] = await tx.select().from(table).where(and(
            eq(table.id, parsed.data.entityId!),
            eq(table.inn, inn),
            isNull(table.external1cId),
            isNull(table.integrationMappingId),
            eq(table.isActive, true),
            isNull(table.deletedAt),
          )).limit(1).for("update");
          if (!entity) {
            return { status: 409, code: "candidate_not_available", message: "Запись не подходит: проверьте тип, ИНН и активность" };
          }

          const [updatedEntity] = await tx.update(table).set({
            external1cId,
            updatedAt: sql`NOW()`,
            updatedById: userId,
          }).where(eq(table.id, entity.id)).returning();
          updatedEntities.push(updatedEntity);
          await insertChangeLog(tx, {
            requestId,
            type,
            entityId: entity.id,
            external1cId,
            operation: "admin_link",
            outcome: "updated",
            incomingData: auditData,
            oldData: {
              id_1c: entity.external1cId ?? null,
              inn: entity.inn ?? null,
              name: entity.name,
              full_name: entity.fullName ?? null,
            },
            newData: {
              id_1c: updatedEntity.external1cId,
              inn: updatedEntity.inn,
              name: updatedEntity.name,
              full_name: updatedEntity.fullName ?? null,
            },
          });
        }
        await tx.update(integrationChangeLogs).set({
          reviewedAt: sql`NOW()`,
          reviewedById: userId,
        }).where(and(
          eq(integrationChangeLogs.entityType, type),
          eq(integrationChangeLogs.external1cId, external1cId),
          eq(integrationChangeLogs.outcome, "conflict"),
          eq(integrationChangeLogs.errorCode, "ambiguous_inn"),
          isNull(integrationChangeLogs.reviewedAt),
        ));
        return { status: 200, entityId: updatedEntities[0].id, entityIds: updatedEntities.map((entity) => entity.id) };
      });

      if (result.status !== 200) {
        return res.status(result.status).json({ code: result.code, message: result.message });
      }
      const topic = type === "supplier" ? "suppliers" : type === "customer" ? "customers" : "logistics-directories";
      SSEService.notifyEntityChanged(topic);
      res.json({ linked: true, type, id_1c: external1cId, entity_id: result.entityId, entity_ids: result.entityIds });
    } catch (error: any) {
      if (error?.code === "23505") {
        return res.status(409).json({ code: "id_1c_already_linked", message: "Этот Id_1c уже связан с другой записью" });
      }
      throw error;
    }
  }));

  app.post(`${adminBase}/changes/:id/review`, requireAdministrator, asyncRoute(async (req, res) => {
    const id = Number(req.params.id);
    const action = req.body?.action;
    if (!Number.isInteger(id) || id < 1 || !["approve", "reject"].includes(action)) {
      return res.status(400).json({ message: "Некорректное действие подтверждения" });
    }
    const count = await reviewPendingChanges({
      ids: [id],
      action,
      userId: req.session.userId!,
    });
    if (!count) return res.status(404).json({ message: "Новая запись не найдена или уже обработана" });
    res.json({ reviewed: true, action });
  }));

  app.post(`${adminBase}/changes/review-bulk`, requireAdministrator, asyncRoute(async (req, res) => {
    const { ids, all, excludeIds, action } = req.body ?? {};
    const searchTerms = parseIntegrationSearch(req.body?.search);
    if (!searchTerms) return res.status(400).json({ message: "Поисковый запрос должен быть строкой не длиннее 200 символов" });
    const isIdList = Array.isArray(ids) && ids.length > 0 && ids.length <= 5000 &&
      ids.every((id: unknown) => Number.isSafeInteger(id) && (id as number) > 0);
    const isSelectAll = all === true && (excludeIds === undefined ||
      (Array.isArray(excludeIds) && excludeIds.length <= 5000 &&
        excludeIds.every((id: unknown) => Number.isSafeInteger(id) && (id as number) > 0)));
    if ((!isIdList && !isSelectAll) || !["approve", "reject"].includes(action)) {
      return res.status(400).json({ message: "Укажите выбранные записи или выберите все ожидающие проверки" });
    }
    if (isIdList && new Set(ids).size !== ids.length) {
      return res.status(400).json({ message: "Список содержит повторяющиеся записи" });
    }
    const count = await reviewPendingChanges({
      ids: isIdList ? ids : undefined,
      all: isSelectAll,
      excludeIds: isSelectAll ? excludeIds ?? [] : [],
      searchTerms,
      action,
      userId: req.session.userId!,
    });
    res.json({ reviewed: count, action });
  }));

  app.post(`${adminBase}/entities/:type/:entityId/review`, requireAdministrator, asyncRoute(async (req, res) => {
    const type = req.params.type;
    const action = req.body?.action;
    if (!reviewTableByType[type] || !["approve", "reject"].includes(action)) {
      return res.status(400).json({ message: "Некорректное действие проверки записи из 1С" });
    }
    const [change] = await db.select({ id: integrationChangeLogs.id }).from(integrationChangeLogs)
      .where(and(
        eq(integrationChangeLogs.entityType, type),
        eq(integrationChangeLogs.entityId, req.params.entityId),
        eq(integrationChangeLogs.outcome, "created"),
        isNull(integrationChangeLogs.reviewedAt),
      ))
      .orderBy(desc(integrationChangeLogs.id))
      .limit(1);
    if (!change) return res.status(404).json({ message: "Запись уже обработана или не ожидает проверки" });
    const count = await reviewPendingChanges({
      ids: [change.id],
      action,
      userId: req.session.userId!,
    });
    if (!count) return res.status(404).json({ message: "Запись уже обработана или не ожидает проверки" });
    res.json({ reviewed: true, action });
  }));

  app.get(`${adminBase}/changes`, requireAdministrator, asyncRoute(async (req, res) => {
    const searchTerms = parseIntegrationSearch(req.query.search);
    if (!searchTerms) return res.status(400).json({ message: "Поисковый запрос должен быть строкой не длиннее 200 символов" });
    const rawCursor = req.query.beforeId;
    const cursor = rawCursor === undefined ? null :
      typeof rawCursor === "string" && /^\d+$/.test(rawCursor) ? Number(rawCursor) : NaN;
    if (cursor !== null && (!Number.isSafeInteger(cursor) || cursor < 1)) {
      return res.status(400).json({ message: "Некорректный курсор списка изменений" });
    }
    const rawLimit = req.query.limit;
    const requestedPageSize = rawLimit === undefined ? 50 :
      typeof rawLimit === "string" && /^\d+$/.test(rawLimit) ? Number(rawLimit) : NaN;
    if (!Number.isSafeInteger(requestedPageSize) || requestedPageSize < 1 || requestedPageSize > 50) {
      return res.status(400).json({ message: "Размер страницы должен быть от 1 до 50" });
    }
    const baseConditions = [eq(integrationChangeLogs.integration, "1c")];
    const searchConditions = buildTextSearchConditions(searchTerms, changeSearchFields);
    const countConditions = [...baseConditions, ...searchConditions];
    const conditions = [...countConditions];
    if (cursor !== null) conditions.push(lt(integrationChangeLogs.id, cursor));
    const [rows, totalResult] = await Promise.all([
      db.select().from(integrationChangeLogs)
        .where(and(...conditions))
        .orderBy(desc(integrationChangeLogs.id))
        .limit(requestedPageSize + 1),
      db.select({ count: sql<number>`count(*)::int` }).from(integrationChangeLogs)
        .where(and(...countConditions)),
    ]);
    const hasMore = rows.length > requestedPageSize;
    const changes = rows.slice(0, requestedPageSize);
    res.json({
      changes,
      totalCount: totalResult[0]?.count ?? 0,
      pageSize: requestedPageSize,
      hasMore,
      nextCursor: hasMore ? changes[changes.length - 1]?.id ?? null : null,
    });
  }));

  app.get(`${adminBase}/logs`, requireAdministrator, asyncRoute(async (req, res) => {
    const searchTerms = parseIntegrationSearch(req.query.search);
    if (!searchTerms) return res.status(400).json({ message: "Поисковый запрос должен быть строкой не длиннее 200 символов" });
    const rawCursor = req.query.beforeId;
    const cursor = rawCursor === undefined ? null :
      typeof rawCursor === "string" && /^\d+$/.test(rawCursor) ? Number(rawCursor) : NaN;
    if (cursor !== null && (!Number.isSafeInteger(cursor) || cursor < 1)) {
      return res.status(400).json({ message: "Некорректный курсор журнала" });
    }
    const rawLimit = req.query.limit;
    const requestedPageSize = rawLimit === undefined ? 50 :
      typeof rawLimit === "string" && /^\d+$/.test(rawLimit) ? Number(rawLimit) : NaN;
    if (!Number.isSafeInteger(requestedPageSize) || requestedPageSize < 1 || requestedPageSize > 50) {
      return res.status(400).json({ message: "Размер страницы должен быть от 1 до 50" });
    }
    const pageSize = requestedPageSize;
    const baseConditions = [eq(integrationRequestLogs.integration, "1c")];
    const searchConditions = buildTextSearchConditions(searchTerms, requestSearchFields);
    const countConditions = [...baseConditions, ...searchConditions];
    const conditions = [...countConditions];
    if (cursor !== null) conditions.push(lt(integrationRequestLogs.id, cursor));
    const rows = await db.select().from(integrationRequestLogs)
      .where(and(...conditions))
      .orderBy(desc(integrationRequestLogs.id))
      .limit(pageSize + 1);
    const [totalResult] = await db.select({ count: sql<number>`count(*)::int` }).from(integrationRequestLogs)
      .where(and(...countConditions));
    const hasMoreRequests = rows.length > pageSize;
    const requests = rows.slice(0, pageSize);
    const changes = cursor === null
      ? await db.select().from(integrationChangeLogs)
        .where(eq(integrationChangeLogs.integration, "1c"))
        .orderBy(desc(integrationChangeLogs.id))
        .limit(pageSize)
      : [];
    res.json({
      requests,
      changes,
      totalCount: totalResult?.count ?? 0,
      pageSize,
      hasMoreRequests,
      nextCursor: hasMoreRequests ? requests[requests.length - 1]?.id ?? null : null,
    });
  }));

  // Keep API clients out of the SPA fallback: documented paths with the wrong
  // verb get 405, while unknown paths get a JSON 404 in both dev and production.
  app.use(apiPrefix, (req, res) => {
    const rawPath = req.originalUrl.split("?", 1)[0].slice(apiPrefix.length) || "/";
    const endpointPath = rawPath.length > 1 ? rawPath.replace(/\/+$/, "") : rawPath;
    const operation = openApiSpec.paths[endpointPath as keyof typeof openApiSpec.paths] as
      | Record<string, unknown>
      | undefined;

    if (!operation) {
      return res.status(404).json({
        code: "endpoint_not_found",
        message: "Эндпоинт интеграции не найден",
        description: describeIntegrationError("endpoint_not_found"),
      });
    }

    const allowedMethods = Object.keys(operation).map((method) => method.toUpperCase());
    if (allowedMethods.includes("GET")) allowedMethods.push("HEAD");
    allowedMethods.push("OPTIONS");
    res.setHeader("Allow", allowedMethods.join(", "));

    if (req.method === "OPTIONS") return res.status(204).end();

    return res.status(405).json({
      code: "method_not_allowed",
      message: "Метод не поддерживается для этого эндпоинта",
      description: describeIntegrationError("method_not_allowed"),
      allowed_methods: allowedMethods.filter((method) => method !== "OPTIONS"),
    });
  });
}

export async function enforceIntegrationMasterData(req: Request, res: Response, next: NextFunction) {
  try {
    if (Object.prototype.hasOwnProperty.call(req.body ?? {}, "integrationMappingId") ||
      Object.prototype.hasOwnProperty.call(req.body ?? {}, "integration_mapping_id")) {
      return res.status(400).json({ message: "Общую связь с 1С можно назначить только через раздел неоднозначных ИНН" });
    }
    if (!await getMasterDataMode()) return next();
    if (await isAdministrator(req.session.userId)) return next();
    return res.status(403).json({ message: "Создание и удаление справочников, управляемых 1С, доступно только администратору при включённой интеграции" });
  } catch (error) {
    console.error("[1C integration] Master-data policy check failed:", (error as Error)?.message);
    return res.status(503).json({ message: "Не удалось проверить режим мастер-данных" });
  }
}

export function rejectIntegrationManagedFields(req: Request, res: Response, next: NextFunction) {
  const managedKeys = ["id1c", "id_1c", "integrationMappingId", "integration_mapping_id", "integrationStatus", "integration_status", "deletedAt", "deletedById"];
  if (managedKeys.some((key) => Object.prototype.hasOwnProperty.call(req.body ?? {}, key))) {
    return res.status(400).json({ message: "Связь с 1С и статус удаления можно менять только через API интеграции" });
  }
  next();
}

export function protectLinkedCurrencyFields(req: Request, res: Response, next: NextFunction) {
  const managedKeys = ["id1c", "id_1c", "integrationStatus", "integration_status", "deletedAt", "deletedById"];
  if (managedKeys.some((key) => Object.prototype.hasOwnProperty.call(req.body ?? {}, key))) {
    return res.status(400).json({ message: "Поля синхронизации доступны только через API интеграции" });
  }
  void (async () => {
    try {
      if (await isAdministrator(req.session.userId)) return next();
      const [currency] = await db.select().from(currencies).where(eq(currencies.id, req.params.id)).limit(1);
      if (!currency?.id1c) return next();
      const editableKeys = new Set(["symbol", "updatedById"]);
      if (Object.keys(req.body ?? {}).some((key) => !editableKeys.has(key))) {
        return res.status(403).json({ message: "Для связанной с 1С валюты доступно только редактирование символа" });
      }
      next();
    } catch (error) {
      console.error("[1C integration] Currency field guard failed:", (error as Error)?.message);
      res.status(503).json({ message: "Не удалось проверить связь валюты с 1С" });
    }
  })();
}

export function protectLinkedExchangeRateFields(req: Request, res: Response, next: NextFunction) {
  const managedKeys = ["id1c", "id_1c", "integrationStatus", "integration_status", "deletedAt", "deletedById"];
  if (managedKeys.some((key) => Object.prototype.hasOwnProperty.call(req.body ?? {}, key))) {
    return res.status(400).json({ message: "Поля синхронизации доступны только через API интеграции" });
  }
  void (async () => {
    try {
      if (await isAdministrator(req.session.userId)) return next();
      const [rate] = await db.select().from(exchangeRates).where(eq(exchangeRates.id, req.params.id)).limit(1);
      if (rate?.id1c) {
        return res.status(403).json({ message: "Курс, связанный с 1С, может изменять только администратор" });
      }
      next();
    } catch (error) {
      console.error("[1C integration] Exchange-rate field guard failed:", (error as Error)?.message);
      res.status(503).json({ message: "Не удалось проверить связь курса с 1С" });
    }
  })();
}

export function protectLinkedCounterpartyMasterFields(type: CounterpartyType) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const protectedKeys = ["external1cId", "id_1c", "integrationMappingId", "integration_mapping_id", "integrationStatus", "integrationPendingReview"];
    if (protectedKeys.some((key) => Object.prototype.hasOwnProperty.call(req.body ?? {}, key))) {
      return res.status(400).json({ message: "Поля синхронизации доступны только через API интеграции" });
    }

    try {
      if (await isAdministrator(req.session.userId)) return next();
      const table: any = tableByType[type];
      const [entity] = await db.select().from(table).where(eq(table.id, req.params.id)).limit(1);
      if (!entity?.external1cId && !entity?.integrationMappingId) return next();
      const fieldMap: Record<string, string> = { name: "name", fullName: "fullName", inn: "inn" };
      const changed = Object.entries(fieldMap).some(([inputKey, dbKey]) =>
        Object.prototype.hasOwnProperty.call(req.body ?? {}, inputKey) &&
        (req.body[inputKey] ?? null) !== (entity[dbKey] ?? null),
      );
      if (changed) {
        return res.status(409).json({ message: "ИНН и наименования контрагента синхронизируются из 1С и доступны только для чтения" });
      }
      next();
    } catch (error) {
      console.error("[1C integration] Master-field guard failed:", (error as Error)?.message);
      res.status(503).json({ message: "Не удалось проверить мастер-поля контрагента" });
    }
  };
}
