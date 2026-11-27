import { randomUUID } from "node:crypto";
import type { Express } from "express";
import { and, asc, count, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db";
import { requireAdministrator } from "../../middleware/middleware";
import {
  counterparty1cMappings,
  customers,
  integrationChangeLogs,
  logisticsCarriers,
  suppliers,
  users,
} from "@shared/schema";
import { SSEService } from "../../services/sse-service";

const tableByType = {
  supplier: suppliers,
  customer: customers,
  carrier: logisticsCarriers,
} as const;
type CounterpartyType = keyof typeof tableByType;

function isCounterpartyType(value: string): value is CounterpartyType {
  return Object.prototype.hasOwnProperty.call(tableByType, value);
}

function linkHistorySnapshot(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const snapshot = value as Record<string, unknown>;
  return {
    id_1c: typeof snapshot.id_1c === "string" ? snapshot.id_1c : null,
    integration_mapping_id: typeof snapshot.integration_mapping_id === "string"
      ? snapshot.integration_mapping_id
      : null,
  };
}

function entityTopic(type: CounterpartyType) {
  return type === "supplier" ? "suppliers" : type === "customer" ? "customers" : "logistics-directories";
}

async function writeManualAudit(
  tx: any,
  input: {
    requestId: string;
    type: CounterpartyType;
    entityId: string;
    id1c: string;
    oldData: Record<string, unknown>;
    newData: Record<string, unknown>;
  },
) {
  await tx.insert(integrationChangeLogs).values({
    requestId: input.requestId,
    entityType: input.type,
    entityId: input.entityId,
    external1cId: input.id1c,
    operation: "admin_link",
    outcome: "updated",
    reviewedAt: sql`NOW()`,
    reviewedById: typeof input.newData.updated_by_id === "string" ? input.newData.updated_by_id : null,
    incomingData: { type: input.type, id_1c: input.id1c, source: "admin_ui" },
    oldData: input.oldData,
    newData: input.newData,
  });
}

function auditSnapshot(row: any) {
  return {
    id_1c: row.external1cId ?? null,
    integration_mapping_id: row.integrationMappingId ?? null,
    name: row.name,
    inn: row.inn ?? null,
    updated_by_id: row.updatedById ?? null,
  };
}

async function ensureIdAvailable(tx: any, type: CounterpartyType, id1c: string, exceptMappingId?: string) {
  const table: any = tableByType[type];
  const [direct] = await tx.select({ id: table.id }).from(table)
    .where(eq(table.external1cId, id1c)).limit(1);
  if (direct) return false;
  const conditions = [eq(counterparty1cMappings.entityType, type), eq(counterparty1cMappings.external1cId, id1c)];
  const [mapping] = await tx.select({ id: counterparty1cMappings.id }).from(counterparty1cMappings)
    .where(and(...conditions)).limit(1);
  return !mapping || mapping.id === exceptMappingId;
}

async function removeMember(
  tx: any,
  type: CounterpartyType,
  mapping: typeof counterparty1cMappings.$inferSelect,
  entityId: string,
  userId: string,
  requestId: string,
) {
  const table: any = tableByType[type];
  const members = await tx.select().from(table)
    .where(eq(table.integrationMappingId, mapping.id))
    .orderBy(asc(table.id))
    .for("update");
  const member = members.find((row: any) => row.id === entityId);
  if (!member) return { status: 409, code: "member_not_in_group", message: "Запись не входит в эту общую связь" };

  const remaining = members.filter((row: any) => row.id !== entityId);
  const removedPrimary = member.external1cId === mapping.external1cId;
  await tx.update(table).set({
    external1cId: null,
    integrationMappingId: null,
    updatedAt: sql`NOW()`,
    updatedById: userId,
  }).where(eq(table.id, entityId));

  if (remaining.length === 1) {
    const [promoted] = await tx.update(table).set({
      external1cId: mapping.external1cId,
      integrationMappingId: null,
      updatedAt: sql`NOW()`,
      updatedById: userId,
    }).where(eq(table.id, remaining[0].id)).returning();
    await writeManualAudit(tx, {
      requestId, type, entityId: remaining[0].id, id1c: mapping.external1cId,
      oldData: auditSnapshot(remaining[0]), newData: auditSnapshot(promoted),
    });
    await tx.delete(counterparty1cMappings).where(eq(counterparty1cMappings.id, mapping.id));
  } else if (remaining.length > 1 && removedPrimary) {
    const [promoted] = await tx.update(table).set({
      external1cId: mapping.external1cId,
      updatedAt: sql`NOW()`,
      updatedById: userId,
    }).where(eq(table.id, remaining[0].id)).returning();
    await writeManualAudit(tx, {
      requestId, type, entityId: remaining[0].id, id1c: mapping.external1cId,
      oldData: auditSnapshot(remaining[0]), newData: auditSnapshot(promoted),
    });
  } else if (remaining.length === 0) {
    await tx.delete(counterparty1cMappings).where(eq(counterparty1cMappings.id, mapping.id));
  }

  await writeManualAudit(tx, {
    requestId, type, entityId, id1c: mapping.external1cId,
    oldData: auditSnapshot(member),
    newData: { id_1c: null, integration_mapping_id: null, name: member.name, inn: member.inn ?? null, updated_by_id: userId },
  });
  return { status: 200, remainingCount: remaining.length };
}

async function changeMappingId(
  tx: any,
  type: CounterpartyType,
  mappingId: string,
  newId1c: string,
  userId: string,
  requestId: string,
) {
  const table: any = tableByType[type];
  const [mapping] = await tx.select().from(counterparty1cMappings)
    .where(and(eq(counterparty1cMappings.id, mappingId), eq(counterparty1cMappings.entityType, type)))
    .for("update");
  if (!mapping) return { status: 404, code: "mapping_not_found", message: "Общая связь не найдена" };
  if (mapping.external1cId === newId1c) return { status: 200, unchanged: true };

  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${type}), hashtext(${mapping.external1cId}))`);
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${type}), hashtext(${newId1c}))`);
  if (!await ensureIdAvailable(tx, type, newId1c, mappingId)) {
    return { status: 409, code: "id_1c_already_linked", message: "Этот ID 1С уже связан с другой записью" };
  }
  const members = await tx.select().from(table)
    .where(eq(table.integrationMappingId, mappingId))
    .orderBy(asc(table.id))
    .for("update");
  if (!members.length) return { status: 409, code: "mapping_empty", message: "В общей связи нет локальных записей" };

  const primary = members.find((row: any) => row.external1cId === mapping.external1cId) ?? members[0];
  await tx.update(counterparty1cMappings).set({ external1cId: newId1c })
    .where(eq(counterparty1cMappings.id, mappingId));
  for (const member of members) {
    const [updated] = await tx.update(table).set({
      external1cId: member.id === primary.id ? newId1c : null,
      updatedAt: sql`NOW()`,
      updatedById: userId,
    }).where(eq(table.id, member.id)).returning();
    await writeManualAudit(tx, {
      requestId, type, entityId: member.id, id1c: newId1c,
      oldData: { ...auditSnapshot(member), id_1c: mapping.external1cId },
      newData: { ...auditSnapshot(updated), id_1c: newId1c },
    });
  }
  return { status: 200, memberIds: members.map((row: any) => row.id) };
}

export function registerCounterpartyLinkAdminRoutes(app: Express) {
  const adminBase = "/api/admin/integrations/1c/counterparty-links";

  app.get(`${adminBase}/:type/:entityId/history`, requireAdministrator, async (req, res) => {
    const type = req.params.type;
    if (!isCounterpartyType(type) || !z.string().uuid().safeParse(req.params.entityId).success) {
      return res.status(400).json({ message: "Укажите тип и корректный идентификатор контрагента" });
    }
    const pagination = z.object({
      limit: z.coerce.number().int().min(1).max(100).default(100),
      offset: z.coerce.number().int().min(0).default(0),
    }).safeParse({
      limit: req.query.limit,
      offset: req.query.offset,
    });
    if (!pagination.success) {
      return res.status(400).json({ message: "Укажите корректные параметры загрузки истории" });
    }
    const { limit, offset } = pagination.data;
    const conditions = and(
      eq(integrationChangeLogs.integration, "1c"),
      eq(integrationChangeLogs.entityType, type),
      eq(integrationChangeLogs.entityId, req.params.entityId),
      eq(integrationChangeLogs.operation, "admin_link"),
    );
    try {
      const [totalResult, history] = await Promise.all([
        db.select({ total: count() }).from(integrationChangeLogs).where(conditions),
        db.select({
          id: integrationChangeLogs.id,
          external1cId: integrationChangeLogs.external1cId,
          oldData: integrationChangeLogs.oldData,
          newData: integrationChangeLogs.newData,
          createdAt: integrationChangeLogs.createdAt,
          adminFirstName: users.firstName,
          adminLastName: users.lastName,
        }).from(integrationChangeLogs)
          .leftJoin(users, eq(integrationChangeLogs.reviewedById, users.id))
          .where(conditions)
          .orderBy(desc(integrationChangeLogs.createdAt), desc(integrationChangeLogs.id))
          .limit(limit)
          .offset(offset),
      ]);
      const total = totalResult[0]?.total ?? 0;
      res.json({
        history: history.map((entry) => ({
          id: entry.id,
          external1cId: entry.external1cId,
          oldData: linkHistorySnapshot(entry.oldData),
          newData: linkHistorySnapshot(entry.newData),
          createdAt: entry.createdAt,
          adminName: [entry.adminFirstName, entry.adminLastName].filter(Boolean).join(" ") || "Администратор",
        })),
        total,
        limit,
        offset,
        hasMore: offset + history.length < total,
      });
    } catch (error) {
      console.error("[1C integration] Counterparty link history could not be loaded:", (error as Error)?.message);
      res.status(500).json({ message: "Не удалось загрузить историю связей с 1С" });
    }
  });

  app.get(adminBase, requireAdministrator, async (_req, res) => {
    try {
      const mappings = await db.select().from(counterparty1cMappings).orderBy(
        asc(counterparty1cMappings.entityType),
        asc(counterparty1cMappings.external1cId),
      );
      const groups = [];
      for (const mapping of mappings) {
        const type = mapping.entityType;
        if (!isCounterpartyType(type)) continue;
        const table: any = tableByType[type];
        const members = await db.select({
          id: table.id,
          name: table.name,
          fullName: table.fullName,
          inn: table.inn,
          isActive: table.isActive,
          deletedAt: table.deletedAt,
          external1cId: table.external1cId,
        }).from(table).where(eq(table.integrationMappingId, mapping.id)).orderBy(asc(table.name));
        const inns = [...new Set(members.map((member: any) => member.inn).filter(Boolean))];
        const candidates = inns.length
          ? await db.select({ id: table.id, name: table.name, fullName: table.fullName, inn: table.inn })
            .from(table).where(and(
              inArray(table.inn, inns),
              isNull(table.external1cId),
              isNull(table.integrationMappingId),
              eq(table.isActive, true),
              isNull(table.deletedAt),
            )).orderBy(asc(table.name))
          : [];
        groups.push({
          mappingId: mapping.id,
          type,
          id1c: mapping.external1cId,
          members,
          candidates,
        });
      }
      res.json({ groups });
    } catch (error) {
      console.error("[1C integration] Shared counterparty links could not be loaded:", (error as Error)?.message);
      res.status(500).json({ message: "Не удалось загрузить общие связи контрагентов" });
    }
  });

  app.post(`${adminBase}/:type/:entityId`, requireAdministrator, async (req, res) => {
    const type = req.params.type;
    const parsed = z.object({
      id1c: z.string().uuid().nullable(),
      confirmGroupUpdate: z.boolean().optional(),
    }).strict().safeParse(req.body);
    if (!isCounterpartyType(type) || !z.string().uuid().safeParse(req.params.entityId).success || !parsed.success) {
      return res.status(400).json({ message: "Укажите тип, локальную запись и корректный ID 1С" });
    }
    const table: any = tableByType[type];
    const userId = req.session.userId!;
    const requestId = randomUUID();
    try {
      const result: any = await db.transaction(async (tx) => {
        const [entity] = await tx.select().from(table).where(eq(table.id, req.params.entityId)).for("update");
        if (!entity) return { status: 404, message: "Контрагент не найден" };
        if (entity.external1cId === parsed.data.id1c && !entity.integrationMappingId) {
          return { status: 200, unchanged: true };
        }
        const mapping = entity.integrationMappingId
          ? (await tx.select().from(counterparty1cMappings).where(and(
              eq(counterparty1cMappings.id, entity.integrationMappingId),
              eq(counterparty1cMappings.entityType, type),
            )).for("update"))[0]
          : null;
        if (mapping) {
          if (parsed.data.id1c === mapping.external1cId) return { status: 200, unchanged: true };
          if (parsed.data.id1c === null) {
            return removeMember(tx, type, mapping, entity.id, userId, requestId);
          }
          if (!parsed.data.confirmGroupUpdate) {
            return { status: 409, code: "shared_group_confirmation_required", message: "Изменение ID затронет всю общую группу" };
          }
          return changeMappingId(tx, type, mapping.id, parsed.data.id1c, userId, requestId);
        }

        const oldId1c = entity.external1cId as string | null;
        if (oldId1c) {
          await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${type}), hashtext(${oldId1c}))`);
        }
        if (!parsed.data.id1c) {
          await tx.update(table).set({
            external1cId: null,
            updatedAt: sql`NOW()`,
            updatedById: userId,
          }).where(eq(table.id, entity.id));
          await writeManualAudit(tx, {
            requestId, type, entityId: entity.id, id1c: oldId1c!,
            oldData: auditSnapshot(entity),
            newData: { id_1c: null, integration_mapping_id: null, name: entity.name, inn: entity.inn ?? null, updated_by_id: userId },
          });
          return { status: 200, linked: false };
        }

        const newId1c = parsed.data.id1c;
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${type}), hashtext(${newId1c}))`);
        const [targetMapping] = await tx.select().from(counterparty1cMappings)
          .where(and(eq(counterparty1cMappings.entityType, type), eq(counterparty1cMappings.external1cId, newId1c)))
          .for("update");
        if (targetMapping) {
          const existingMembers = await tx.select().from(table)
            .where(eq(table.integrationMappingId, targetMapping.id)).for("update");
          const eligible = entity.isActive && !entity.deletedAt &&
            Boolean(entity.inn) && existingMembers.some((member: any) => member.inn === entity.inn);
          if (!eligible) return { status: 409, code: "candidate_not_available", message: "Запись должна быть активной и иметь тот же ИНН, что и группа" };
          const [updated] = await tx.update(table).set({
            external1cId: null,
            integrationMappingId: targetMapping.id,
            updatedAt: sql`NOW()`,
            updatedById: userId,
          }).where(eq(table.id, entity.id)).returning();
          await writeManualAudit(tx, {
            requestId, type, entityId: entity.id, id1c: newId1c,
            oldData: auditSnapshot(entity), newData: auditSnapshot(updated),
          });
          return { status: 200, linked: true, group: true };
        }

        const [directTarget] = await tx.select().from(table).where(eq(table.external1cId, newId1c)).for("update");
        if (directTarget && directTarget.id !== entity.id) {
          if (!entity.isActive || entity.deletedAt || !entity.inn || entity.inn !== directTarget.inn ||
              !directTarget.isActive || directTarget.deletedAt || directTarget.integrationMappingId) {
            return { status: 409, code: "candidate_not_available", message: "Для общей связи нужны активные записи одного справочника с одинаковым ИНН" };
          }
          const [newMapping] = await tx.insert(counterparty1cMappings).values({
            entityType: type,
            external1cId: newId1c,
            createdById: userId,
          }).returning();
          const [updatedTarget] = await tx.update(table).set({
            integrationMappingId: newMapping.id,
            updatedAt: sql`NOW()`,
            updatedById: userId,
          }).where(eq(table.id, directTarget.id)).returning();
          const [updatedEntity] = await tx.update(table).set({
            external1cId: null,
            integrationMappingId: newMapping.id,
            updatedAt: sql`NOW()`,
            updatedById: userId,
          }).where(eq(table.id, entity.id)).returning();
          for (const [before, after] of [[directTarget, updatedTarget], [entity, updatedEntity]]) {
            await writeManualAudit(tx, {
              requestId, type, entityId: before.id, id1c: newId1c,
              oldData: auditSnapshot(before), newData: auditSnapshot(after),
            });
          }
          return { status: 200, linked: true, group: true };
        }

        const [targetMappingCollision] = await tx.select({ id: counterparty1cMappings.id })
          .from(counterparty1cMappings).where(and(
            eq(counterparty1cMappings.entityType, type),
            eq(counterparty1cMappings.external1cId, newId1c),
          )).limit(1);
        if (targetMappingCollision) return { status: 409, code: "id_1c_already_linked", message: "Этот ID 1С уже используется" };
        const [updated] = await tx.update(table).set({
          external1cId: newId1c,
          integrationMappingId: null,
          updatedAt: sql`NOW()`,
          updatedById: userId,
        }).where(eq(table.id, entity.id)).returning();
        await writeManualAudit(tx, {
          requestId, type, entityId: entity.id, id1c: newId1c,
          oldData: auditSnapshot(entity), newData: auditSnapshot(updated),
        });
        return { status: 200, linked: true, group: false };
      });
      if (result.status !== 200) return res.status(result.status).json({ code: result.code, message: result.message });
      SSEService.notifyEntityChanged(entityTopic(type));
      res.json(result);
    } catch (error: any) {
      if (error?.code === "23505") {
        return res.status(409).json({ code: "id_1c_already_linked", message: "Этот ID 1С уже связан с другой записью" });
      }
      console.error("[1C integration] Manual counterparty link failed:", error?.message);
      res.status(500).json({ message: "Не удалось изменить связь контрагента с 1С" });
    }
  });

  app.put(`${adminBase}/:type/:mappingId`, requireAdministrator, async (req, res) => {
    const type = req.params.type;
    const parsed = z.object({ id1c: z.string().uuid() }).strict().safeParse(req.body);
    if (!isCounterpartyType(type) || !z.string().uuid().safeParse(req.params.mappingId).success || !parsed.success) {
      return res.status(400).json({ message: "Укажите тип и корректный ID 1С" });
    }
    try {
      const result = await db.transaction((tx) =>
        changeMappingId(tx, type, req.params.mappingId, parsed.data.id1c, req.session.userId!, randomUUID()),
      );
      if (result.status !== 200) return res.status(result.status).json({ code: result.code, message: result.message });
      SSEService.notifyEntityChanged(entityTopic(type));
      res.json(result);
    } catch (error: any) {
      if (error?.code === "23505") {
        return res.status(409).json({ code: "id_1c_already_linked", message: "Этот ID 1С уже связан с другой записью" });
      }
      console.error("[1C integration] Shared counterparty ID update failed:", error?.message);
      res.status(500).json({ message: "Не удалось изменить ID общей связи" });
    }
  });

  app.post(`${adminBase}/:type/:mappingId/members`, requireAdministrator, async (req, res) => {
    const type = req.params.type;
    const parsed = z.object({
      action: z.enum(["add", "remove"]),
      entityId: z.string().uuid(),
    }).strict().safeParse(req.body);
    if (!isCounterpartyType(type) || !z.string().uuid().safeParse(req.params.mappingId).success || !parsed.success) {
      return res.status(400).json({ message: "Укажите тип, локальную запись и действие" });
    }
    const table: any = tableByType[type];
    const requestId = randomUUID();
    try {
      const result = await db.transaction(async (tx) => {
        const [mapping] = await tx.select().from(counterparty1cMappings)
          .where(and(eq(counterparty1cMappings.id, req.params.mappingId), eq(counterparty1cMappings.entityType, type)))
          .for("update");
        if (!mapping) return { status: 404, code: "mapping_not_found", message: "Общая связь не найдена" };
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${type}), hashtext(${mapping.external1cId}))`);
        if (parsed.data.action === "remove") {
          return removeMember(tx, type, mapping, parsed.data.entityId, req.session.userId!, requestId);
        }
        const members = await tx.select().from(table)
          .where(eq(table.integrationMappingId, mapping.id))
          .for("update");
        const [candidate] = await tx.select().from(table).where(eq(table.id, parsed.data.entityId)).for("update");
        if (!candidate || !candidate.isActive || candidate.deletedAt || candidate.external1cId || candidate.integrationMappingId) {
          return { status: 409, code: "candidate_not_available", message: "Запись неактивна, удалена или уже связана с 1С" };
        }
        if (!candidate.inn || !members.some((member: any) => member.inn === candidate.inn)) {
          return { status: 409, code: "candidate_inn_mismatch", message: "Добавить можно только активную запись с тем же ИНН" };
        }
        const [updated] = await tx.update(table).set({
          external1cId: null,
          integrationMappingId: mapping.id,
          updatedAt: sql`NOW()`,
          updatedById: req.session.userId!,
        }).where(eq(table.id, candidate.id)).returning();
        await writeManualAudit(tx, {
          requestId, type, entityId: candidate.id, id1c: mapping.external1cId,
          oldData: auditSnapshot(candidate), newData: auditSnapshot(updated),
        });
        return { status: 200, remainingCount: members.length + 1 };
      });
      if (result.status !== 200) return res.status(result.status).json({ code: result.code, message: result.message });
      SSEService.notifyEntityChanged(entityTopic(type));
      res.json(result);
    } catch (error: any) {
      console.error("[1C integration] Shared counterparty membership update failed:", error?.message);
      res.status(500).json({ message: "Не удалось изменить состав общей связи" });
    }
  });
}
