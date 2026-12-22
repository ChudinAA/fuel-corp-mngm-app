import type { NextFunction, Request, Response } from "express";
import { eq } from "drizzle-orm";
import { db } from "../../db";
import { storage } from "../../storage";
import { equipments, warehouses } from "@shared/schema";

async function isAdministrator(userId?: string) {
  if (!userId) return false;
  const user = await storage.users.getUser(userId);
  if (!user?.roleId) return false;
  const role = await storage.roles.getRole(user.roleId);
  return role?.name === "Админ" || role?.name === "Ген.дир";
}

function normalizeField(key: string, value: unknown) {
  if (key === "warehouseType" || key === "responsiblePersonName" || key === "responsiblePersonPosition") {
    return typeof value === "string" && !value.trim() ? null : value ?? null;
  }
  return value ?? null;
}

function linkedRecordGuard(kind: "warehouse" | "equipment") {
  const table: any = kind === "warehouse" ? warehouses : equipments;
  const otherTable: any = kind === "warehouse" ? equipments : warehouses;
  const protectedFields = kind === "warehouse"
    ? ["name", "warehouseType", "responsiblePersonName", "responsiblePersonPosition"]
    : ["name"];

  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body ?? {};
      const admin = await isAdministrator(req.session.userId);
      const forbiddenKeys = ["id", "createdAt", "createdById", "deletedAt", "deletedById", "created_at", "deleted_at", "deleted_by_id"];
      if (forbiddenKeys.some((key) => Object.prototype.hasOwnProperty.call(body, key))) {
        return res.status(400).json({ message: "Системные поля записи нельзя изменять через этот запрос" });
      }
      const hasIdAlias = Object.prototype.hasOwnProperty.call(body, "id_1c");
      if (hasIdAlias) {
        return res.status(400).json({ message: "Передавайте ID 1С только в поле id1c" });
      }
      if (Object.prototype.hasOwnProperty.call(body, "integrationStatus") ||
          Object.prototype.hasOwnProperty.call(body, "integration_status")) {
        return res.status(400).json({ message: "Статус синхронизации меняется только через API интеграции" });
      }
      if (Object.prototype.hasOwnProperty.call(body, "supplier1cConflictId")) {
        return res.status(400).json({ message: "Предупреждение о связи с 1С меняется только через синхронизацию или администратора" });
      }
      if (Object.prototype.hasOwnProperty.call(body, "id1c") && !admin) {
        return res.status(403).json({ message: "Связать запись с ID 1С может только администратор" });
      }
      if (
        kind === "warehouse" &&
        Object.prototype.hasOwnProperty.call(body, "vatRateId") &&
        !admin
      ) {
        return res.status(403).json({ message: "Закрепить ставку НДС за складом может только администратор" });
      }

      if (body.id1c) {
        if (typeof body.id1c !== "string" ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.id1c)) {
          return res.status(400).json({ message: "ID 1С должен быть UUID" });
        }
        const [conflict] = await db.select({ id: otherTable.id }).from(otherTable)
          .where(eq(otherTable.id1c, body.id1c)).limit(1);
        if (conflict) {
          return res.status(409).json({ message: "Этот ID 1С уже связан с записью другого типа" });
        }
        const [duplicate] = await db.select({ id: table.id }).from(table)
          .where(eq(table.id1c, body.id1c)).limit(1);
        if (duplicate && duplicate.id !== req.params.id) {
          return res.status(409).json({ message: "Этот ID 1С уже связан с другой записью" });
        }
      }

      const recordId = req.params.id;
      if (recordId) {
        const [record] = await db.select().from(table).where(eq(table.id, recordId)).limit(1);
        if (
          kind === "warehouse" &&
          record?.id1c &&
          Object.prototype.hasOwnProperty.call(body, "name") &&
          normalizeField("name", body.name) !== normalizeField("name", record.name)
        ) {
          return res.status(403).json({ message: "Название 1С синхронизированной записи меняется только через 1С" });
        }
        if (record?.id1c && !admin) {
          if (req.method === "DELETE") {
            return res.status(403).json({ message: "Удалить синхронизированную с 1С запись может только администратор" });
          }
          const changedProtectedField = protectedFields.some((key) =>
            Object.prototype.hasOwnProperty.call(body, key) &&
            normalizeField(key, body[key]) !== normalizeField(key, record[key]),
          );
          if (changedProtectedField) {
            return res.status(403).json({ message: "Название и мастер-данные синхронизированной записи может менять только администратор" });
          }
        }
      }
      next();
    } catch (error) {
      console.error(`[1C integration] ${kind} edit policy check failed:`, (error as Error)?.message);
      res.status(503).json({ message: "Не удалось проверить связь записи с 1С" });
    }
  };
}

export const protectWarehouseIntegrationFields = linkedRecordGuard("warehouse");
export const protectEquipmentIntegrationFields = linkedRecordGuard("equipment");
