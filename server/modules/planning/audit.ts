import type { Express } from "express";
import { and, eq, getTableName, isNull, sql } from "drizzle-orm";
import { db } from "../../db";
import {
  planEntries, freeVolumeAllocations, supplierAllocatedVolumes, planningTopLevelVolumes,
  planningComments, planningScenarios, warehouseSupplyTags,
} from "@shared/schema";
import { AuditService } from "../audit/services/audit-service";
import { getAuditContext } from "../audit/middleware/audit-middleware";
import type { EntityType } from "../audit/entities/audit";

/** Capture persisted snapshots rather than partial form payloads. */
export function registerPlanningAudit(app: Express) {
  const tables: Record<string, any> = {
    entries: planEntries, allocations: freeVolumeAllocations,
    "allocated-volumes": supplierAllocatedVolumes, "top-level-volumes": planningTopLevelVolumes,
    comments: planningComments, scenarios: planningScenarios, "warehouse-tags": warehouseSupplyTags,
  };
  app.use("/api/planning", async (req, res, next) => {
    const match = /^\/([^/]+)(?:\/([0-9a-f-]{36}))?\/?$/i.exec(req.path);
    const table = match && tables[match[1]];
    if (!table || !req.session.userId || !["POST", "PATCH", "DELETE"].includes(req.method)) return next();
    try {
      const id = match![2];
      let oldData: any;
      if (id) [oldData] = await db.select().from(table).where(eq(table.id, id));
      if (req.method === "POST" && table === supplierAllocatedVolumes) {
        [oldData] = await db.select().from(table).where(and(
          eq(table.supplierId, req.body.supplierId),
          sql`${table.periodFrom}::date = ${req.body.periodFrom}::date`,
          sql`${table.periodTo}::date = ${req.body.periodTo}::date`,
          req.body.scenarioId ? eq(table.scenarioId, req.body.scenarioId) : isNull(table.scenarioId),
          isNull(table.deletedAt),
        ));
      }
      const send = res.send.bind(res);
      res.send = function (body: any) {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          const operation = req.method === "DELETE" ? "DELETE"
            : req.method === "PATCH" || oldData ? "UPDATE" : "CREATE";
          const data = typeof body === "string" ? JSON.parse(body) : body;
          const entityId = id || data?.id;
          if (entityId) {
            const entityType = getTableName(table) as EntityType;
            void AuditService.log({
              entityType, entityId, operation, oldData,
              newData: operation === "DELETE" ? undefined : data,
              context: (req as any).auditContext || getAuditContext(req),
            });
          }
        }
        return send(body);
      };
      next();
    } catch (error) {
      console.error("Planning audit capture failed:", error);
      next(error);
    }
  });
}
