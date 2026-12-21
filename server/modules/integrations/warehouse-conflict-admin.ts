import type { Express } from "express";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db";
import { requireAdministrator } from "../../middleware/middleware";
import { AuditService } from "../audit/services/audit-service";
import { AUDIT_OPERATIONS, ENTITY_TYPES } from "../audit/entities/audit";
import { suppliers, warehouses } from "@shared/schema";
import { SSEService } from "../../services/sse-service";

const warehouseIdSchema = z.string().uuid();

export function registerWarehouseConflictAdminRoutes(app: Express) {
  const base = "/api/admin/integrations/1c/warehouse-conflicts";

  app.get(base, requireAdministrator, async (_req, res) => {
    try {
      const conflicts = await db.select({
        id: warehouses.id,
        id1c: warehouses.id1c,
        name: sql<string>`COALESCE(${warehouses.webName}, ${warehouses.name})`,
        name1c: warehouses.name,
        warehouseType: warehouses.warehouseType,
        supplierId: warehouses.supplierId,
        supplierName: suppliers.name,
        supplier1cConflictId: warehouses.supplier1cConflictId,
        deletedAt: warehouses.deletedAt,
      }).from(warehouses)
        .leftJoin(suppliers, eq(warehouses.supplierId, suppliers.id))
        .where(isNotNull(warehouses.supplier1cConflictId))
        .orderBy(sql`COALESCE(${warehouses.webName}, ${warehouses.name})`, warehouses.id);

      res.json({ conflicts });
    } catch (error) {
      console.error("[1C integration] Warehouse conflicts could not be loaded:", (error as Error)?.message);
      res.status(500).json({ message: "Не удалось загрузить конфликты связей складов" });
    }
  });

  app.delete(`${base}/:warehouseId`, requireAdministrator, async (req, res) => {
    const parsedId = warehouseIdSchema.safeParse(req.params.warehouseId);
    if (!parsedId.success) {
      return res.status(400).json({ message: "Укажите корректный идентификатор склада" });
    }

    try {
      const result = await db.transaction(async (tx) => {
        const [warehouse] = await tx.select().from(warehouses)
          .where(eq(warehouses.id, parsedId.data))
          .for("update");
        if (!warehouse) return { status: 404 as const };
        if (!warehouse.supplier1cConflictId) {
          return { status: 200 as const, unchanged: true };
        }

        const [updated] = await tx.update(warehouses).set({
          supplier1cConflictId: null,
          updatedAt: sql`NOW()`,
          updatedById: req.session.userId!,
        }).where(and(
          eq(warehouses.id, warehouse.id),
          isNotNull(warehouses.supplier1cConflictId),
        )).returning();

        if (!updated) return { status: 409 as const };

        await AuditService.log({
          entityType: ENTITY_TYPES.WAREHOUSE,
          entityId: warehouse.id,
          operation: AUDIT_OPERATIONS.UPDATE,
          oldData: { supplier1cConflictId: warehouse.supplier1cConflictId },
          newData: { supplier1cConflictId: null },
          context: (req as any).auditContext || {
            userId: String(req.session.userId),
            ipAddress: req.ip,
            userAgent: String(req.headers["user-agent"] ?? ""),
          },
        }, tx, true);

        return {
          status: 200 as const,
          warehouse: updated,
          clearedId: warehouse.supplier1cConflictId,
        };
      });

      if (result.status === 404) {
        return res.status(404).json({ message: "Склад не найден" });
      }
      if (result.status === 409) {
        return res.status(409).json({ message: "Конфликт уже изменён. Обновите список." });
      }
      if ("warehouse" in result) {
        SSEService.notifyEntityChanged(
          "warehouses-crud",
          SSEService.extractClientId(req.headers["x-client-id"]),
        );
      }
      return res.json(result);
    } catch (error) {
      console.error("[1C integration] Warehouse conflict could not be cleared:", (error as Error)?.message);
      return res.status(500).json({ message: "Не удалось очистить конфликт связи склада" });
    }
  });
}
