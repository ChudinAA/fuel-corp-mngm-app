import type { Express } from "express";
import { storage } from "../../../storage/index";
import {
  insertLogisticsTransportUnitSchema,
  insertLogisticsDriverScheduleSchema,
  insertLogisticsVehicleAvailabilitySchema,
  insertLogisticsPlanRouteSchema,
  insertLogisticsPlanCommentSchema,
  insertLogisticsMonthlySyncSchema,
  planEntries,
  logisticsPlanRoutes,
  logisticsMonthlySyncs,
  logisticsPlanNotifications,
  logisticsUnitExtraDrivers,
  warehouseBases,
  warehouses,
  bases,
} from "@shared/schema";
import { z } from "zod";
import { requireAuth, requirePermission as requirePermissionGuard, requireAnyPermission } from "../../../middleware/middleware";
import { auditLog, auditView } from "../../audit/middleware/audit-middleware";
import { ENTITY_TYPES, AUDIT_OPERATIONS } from "../../audit/entities/audit";
import { AuditService } from "../../audit/services/audit-service";
import { db } from "server/db";
import { and, isNull, gte, lte, eq, sql, or } from "drizzle-orm";
import { runAutoAssignment } from "../engine/auto-assign";
import { validatePlanningScope } from "../../planning/scope";
import { SSEService } from "../../../services/sse-service";

function notifyLogisticsPlanChanged() {
  SSEService.notifyEntityChanged("logistics-plan");
}

// The logistics API keeps its existing action permissions, while page reads
// require access to the logistics planning page.
const requirePermission = (module: string, action: string) =>
  module === "planning" && action === "view"
    ? requirePermissionGuard("planning-logistics", "view")
    : requirePermissionGuard(module, action);

async function logRouteAudit(
  req: any,
  routes: any[],
  operation: typeof AUDIT_OPERATIONS.CREATE | typeof AUDIT_OPERATIONS.DELETE,
  extraMeta?: Record<string, string>,
) {
  const context = req.auditContext ?? { userId: req.session?.userId };
  const results = await Promise.allSettled(
    routes.map((route) =>
      AuditService.log({
        entityType: ENTITY_TYPES.LOGISTICS_PLAN_ROUTE,
        entityId: route.id,
        operation,
        oldData: operation === AUDIT_OPERATIONS.DELETE ? route : undefined,
        newData: operation === AUDIT_OPERATIONS.CREATE ? route : undefined,
        context,
        extraMeta,
      }),
    ),
  );
  for (const result of results) {
    if (result.status === "rejected") {
      console.error("Failed to write logistics route audit entry:", result.reason);
    }
  }
}

export function registerLogisticsPlanRoutes(app: Express) {

  // ============ TRANSPORT UNITS ============

  app.get(
    "/api/logistics-plan/transport-units",
    requireAuth,
    requirePermission("planning", "view"),
    async (req, res) => {
      try {
        const { carrierId, periodFrom, periodTo } = req.query as Record<string, string | undefined>;
        const units = await storage.logisticsPlan.getAllTransportUnits({ carrierId, periodFrom, periodTo });

        // Enrich with related data
        const [carriers, vehicles, trailers, drivers] = await Promise.all([
          storage.logistics.getAllLogisticsCarriers(),
          storage.logistics.getAllLogisticsVehicles(),
          storage.logistics.getAllLogisticsTrailers(),
          storage.logistics.getAllLogisticsDrivers(),
        ]);

        // Get driver schedules and vehicle availabilities for period
        const [driverSchedules, vehicleAvailabilities] = await Promise.all([
          storage.logisticsPlan.getAllDriverSchedules({ dateFrom: periodFrom, dateTo: periodTo }),
          storage.logisticsPlan.getAllVehicleAvailabilities({ dateFrom: periodFrom, dateTo: periodTo }),
        ]);

        const enriched = units.map((unit) => {
          const carrier = carriers.find((c) => c.id === unit.carrierId);
          const vehicle = vehicles.find((v) => v.id === unit.vehicleId);
          const trailer = trailers.find((t) => t.id === unit.trailerId);
          const driver = drivers.find((d) => d.id === unit.driverId);

          const driverUnavailable = unit.driverId
            ? driverSchedules.some(
                (s) => s.driverId === unit.driverId && s.type !== "available"
              )
            : false;

          const vehicleUnavailable = unit.vehicleId
            ? vehicleAvailabilities.some((a) => a.vehicleId === unit.vehicleId)
            : false;

          const driverScheduleForPeriod = unit.driverId
            ? driverSchedules.filter((s) => s.driverId === unit.driverId)
            : [];

          const vehicleAvailabilityForPeriod = unit.vehicleId
            ? vehicleAvailabilities.filter((a) => a.vehicleId === unit.vehicleId)
            : [];

          return {
            ...unit,
            carrier,
            vehicle,
            trailer,
            driver,
            driverUnavailable,
            vehicleUnavailable,
            driverScheduleForPeriod,
            vehicleAvailabilityForPeriod,
          };
        });

        res.json(enriched);
      } catch (error) {
        res.status(500).json({ message: "Ошибка получения транспортных единиц" });
      }
    }
  );

  app.get(
    "/api/logistics-plan/transport-units/:id",
    requireAuth,
    requirePermission("planning", "view"),
    async (req, res) => {
      try {
        const unit = await storage.logisticsPlan.getTransportUnit(req.params.id);
        if (!unit) return res.status(404).json({ message: "Транспортная единица не найдена" });
        res.json(unit);
      } catch (error) {
        res.status(500).json({ message: "Ошибка получения транспортной единицы" });
      }
    }
  );

  app.post(
    "/api/logistics-plan/transport-units",
    requireAuth,
    requirePermission("planning", "edit"),
    auditLog({
      entityType: ENTITY_TYPES.LOGISTICS_TRANSPORT_UNIT,
      operation: AUDIT_OPERATIONS.CREATE,
      getNewData: (req) => req.body,
    }),
    async (req, res) => {
      try {
        const data = insertLogisticsTransportUnitSchema.parse({
          ...req.body,
          createdById: req.session.userId,
        });
        const unit = await storage.logisticsPlan.createTransportUnit(data);
        res.status(201).json(unit);
      } catch (error: any) {
        if (error instanceof z.ZodError) {
          return res.status(400).json({ message: error.errors[0].message });
        }
        res.status(500).json({ message: "Ошибка создания транспортной единицы" });
      }
    }
  );

  app.patch(
    "/api/logistics-plan/transport-units/:id",
    requireAuth,
    requirePermission("planning", "edit"),
    auditLog({
      entityType: ENTITY_TYPES.LOGISTICS_TRANSPORT_UNIT,
      operation: AUDIT_OPERATIONS.UPDATE,
      getOldData: async (req) => storage.logisticsPlan.getTransportUnit(req.params.id),
      getNewData: (req) => req.body,
    }),
    async (req, res) => {
      try {
        const unit = await storage.logisticsPlan.updateTransportUnit(req.params.id, {
          ...req.body,
          updatedById: req.session.userId,
        });
        if (!unit) return res.status(404).json({ message: "Транспортная единица не найдена" });
        res.json(unit);
      } catch (error) {
        res.status(500).json({ message: "Ошибка обновления транспортной единицы" });
      }
    }
  );

  app.delete(
    "/api/logistics-plan/transport-units/:id",
    requireAuth,
    requirePermission("planning", "edit"),
    auditLog({
      entityType: ENTITY_TYPES.LOGISTICS_TRANSPORT_UNIT,
      operation: AUDIT_OPERATIONS.DELETE,
      getOldData: async (req) => storage.logisticsPlan.getTransportUnit(req.params.id),
    }),
    async (req, res) => {
      try {
        await storage.logisticsPlan.deleteTransportUnit(req.params.id, req.session.userId);
        res.json({ message: "Транспортная единица удалена" });
      } catch (error) {
        res.status(500).json({ message: "Ошибка удаления транспортной единицы" });
      }
    }
  );

  // ============ DRIVER SCHEDULE ============

  app.get(
    "/api/logistics-plan/driver-schedule",
    requireAuth,
    requirePermission("planning", "view"),
    async (req, res) => {
      try {
        const { driverId, dateFrom, dateTo } = req.query as Record<string, string | undefined>;
        const schedules = driverId
          ? await storage.logisticsPlan.getDriverSchedule(driverId)
          : await storage.logisticsPlan.getAllDriverSchedules({ dateFrom, dateTo });
        res.json(schedules);
      } catch (error) {
        res.status(500).json({ message: "Ошибка получения табеля водителей" });
      }
    }
  );

  app.post(
    "/api/logistics-plan/driver-schedule",
    requireAuth,
    requirePermission("planning", "edit"),
    async (req, res) => {
      try {
        const data = insertLogisticsDriverScheduleSchema.parse({
          ...req.body,
          createdById: req.session.userId,
        });
        const schedule = await storage.logisticsPlan.createDriverSchedule(data);
        res.status(201).json(schedule);
      } catch (error: any) {
        if (error instanceof z.ZodError) {
          return res.status(400).json({ message: error.errors[0].message });
        }
        res.status(500).json({ message: "Ошибка создания записи табеля" });
      }
    }
  );

  app.patch(
    "/api/logistics-plan/driver-schedule/:id",
    requireAuth,
    requirePermission("planning", "edit"),
    async (req, res) => {
      try {
        const schedule = await storage.logisticsPlan.updateDriverSchedule(req.params.id, {
          ...req.body,
          updatedById: req.session.userId,
        });
        if (!schedule) return res.status(404).json({ message: "Запись табеля не найдена" });
        res.json(schedule);
      } catch (error) {
        res.status(500).json({ message: "Ошибка обновления записи табеля" });
      }
    }
  );

  app.delete(
    "/api/logistics-plan/driver-schedule/:id",
    requireAuth,
    requirePermission("planning", "edit"),
    async (req, res) => {
      try {
        await storage.logisticsPlan.deleteDriverSchedule(req.params.id, req.session.userId);
        res.json({ message: "Запись табеля удалена" });
      } catch (error) {
        res.status(500).json({ message: "Ошибка удаления записи табеля" });
      }
    }
  );

  // ============ VEHICLE AVAILABILITY ============

  app.get(
    "/api/logistics-plan/vehicle-availability",
    requireAuth,
    requirePermission("planning", "view"),
    async (req, res) => {
      try {
        const { vehicleId, dateFrom, dateTo } = req.query as Record<string, string | undefined>;
        const availabilities = vehicleId
          ? await storage.logisticsPlan.getVehicleAvailability(vehicleId)
          : await storage.logisticsPlan.getAllVehicleAvailabilities({ dateFrom, dateTo });
        res.json(availabilities);
      } catch (error) {
        res.status(500).json({ message: "Ошибка получения доступности транспорта" });
      }
    }
  );

  app.post(
    "/api/logistics-plan/vehicle-availability",
    requireAuth,
    requirePermission("planning", "edit"),
    async (req, res) => {
      try {
        const data = insertLogisticsVehicleAvailabilitySchema.parse({
          ...req.body,
          createdById: req.session.userId,
        });
        const availability = await storage.logisticsPlan.createVehicleAvailability(data);
        res.status(201).json(availability);
      } catch (error: any) {
        if (error instanceof z.ZodError) {
          return res.status(400).json({ message: error.errors[0].message });
        }
        res.status(500).json({ message: "Ошибка создания записи доступности" });
      }
    }
  );

  app.patch(
    "/api/logistics-plan/vehicle-availability/:id",
    requireAuth,
    requirePermission("planning", "edit"),
    async (req, res) => {
      try {
        const availability = await storage.logisticsPlan.updateVehicleAvailability(req.params.id, {
          ...req.body,
          updatedById: req.session.userId,
        });
        if (!availability) return res.status(404).json({ message: "Запись доступности не найдена" });
        res.json(availability);
      } catch (error) {
        res.status(500).json({ message: "Ошибка обновления записи доступности" });
      }
    }
  );

  app.delete(
    "/api/logistics-plan/vehicle-availability/:id",
    requireAuth,
    requirePermission("planning", "edit"),
    async (req, res) => {
      try {
        await storage.logisticsPlan.deleteVehicleAvailability(req.params.id, req.session.userId);
        res.json({ message: "Запись доступности удалена" });
      } catch (error) {
        res.status(500).json({ message: "Ошибка удаления записи доступности" });
      }
    }
  );

  // ============ PLAN ROUTES ============

  app.get(
    "/api/logistics-plan/routes",
    requireAuth,
    requirePermission("planning", "view"),
    async (req, res) => {
      try {
        const { periodFrom, periodTo, scenarioId, transportUnitId } = req.query as Record<string, string | undefined>;
        const activeSync = periodFrom && periodTo
          ? (await storage.logisticsPlan.getActiveSyncs(periodFrom, periodTo))[0]
          : null;
        if ("scenarioId" in req.query && (scenarioId || null) !== (activeSync?.scenarioId || null)) return res.json([]);
        const routes = activeSync
          ? await storage.logisticsPlan.getPlanRoutes({
              periodFrom,
              periodTo,
              scenarioId: activeSync.scenarioId || undefined,
              transportUnitId,
            })
          : [];
        res.json(routes);
      } catch (error) {
        res.status(500).json({ message: "Ошибка получения маршрутов плана" });
      }
    }
  );

  app.get(
    "/api/logistics-plan/routes/unassigned",
    requireAuth,
    requirePermission("planning", "view"),
    async (req, res) => {
      try {
        const { periodFrom, periodTo, scenarioId } = req.query as Record<string, string | undefined>;
        if (!periodFrom || !periodTo) {
          return res.status(400).json({ message: "Необходимо указать период" });
        }
        const activeSync = (await storage.logisticsPlan.getActiveSyncs(periodFrom, periodTo))[0];
        if ("scenarioId" in req.query && (scenarioId || null) !== (activeSync?.scenarioId || null)) return res.json([]);
        const unassigned = activeSync
          ? await storage.logisticsPlan.getUnassignedRoutes(
              periodFrom,
              periodTo,
              activeSync.scenarioId || undefined,
            )
          : [];
        res.json(unassigned);
      } catch (error) {
        res.status(500).json({ message: "Ошибка получения нераспределённых маршрутов" });
      }
    }
  );

  app.get(
    "/api/logistics-plan/routes/:id",
    requireAuth,
    requirePermission("planning", "view"),
    async (req, res) => {
      try {
        const route = await storage.logisticsPlan.getPlanRoute(req.params.id);
        if (!route) return res.status(404).json({ message: "Маршрут не найден" });
        res.json(route);
      } catch (error) {
        res.status(500).json({ message: "Ошибка получения маршрута" });
      }
    }
  );

  app.post(
    "/api/logistics-plan/routes",
    requireAuth,
    requirePermission("planning", "edit"),
    auditLog({
      entityType: ENTITY_TYPES.LOGISTICS_PLAN_ROUTE,
      operation: AUDIT_OPERATIONS.CREATE,
      getNewData: (req) => req.body,
    }),
    async (req, res) => {
      try {
        const data = insertLogisticsPlanRouteSchema.parse({
          ...req.body,
          createdById: req.session.userId,
        });
        const route = await storage.logisticsPlan.createPlanRoute(data);
        notifyLogisticsPlanChanged();
        res.status(201).json(route);
      } catch (error: any) {
        if (error instanceof z.ZodError) {
          return res.status(400).json({ message: error.errors[0].message });
        }
        res.status(500).json({ message: "Ошибка создания маршрута" });
      }
    }
  );

  app.patch(
    "/api/logistics-plan/routes/:id",
    requireAuth,
    requirePermission("planning", "edit"),
    auditLog({
      entityType: ENTITY_TYPES.LOGISTICS_PLAN_ROUTE,
      operation: AUDIT_OPERATIONS.UPDATE,
      getOldData: async (req) => storage.logisticsPlan.getPlanRoute(req.params.id),
      getNewData: (req) => req.body,
    }),
    async (req, res) => {
      try {
        const route = await storage.logisticsPlan.updatePlanRoute(req.params.id, {
          ...req.body,
          updatedById: req.session.userId,
        });
        if (!route) return res.status(404).json({ message: "Маршрут не найден" });
        notifyLogisticsPlanChanged();
        res.json(route);
      } catch (error) {
        res.status(500).json({ message: "Ошибка обновления маршрута" });
      }
    }
  );

  app.delete(
    "/api/logistics-plan/routes/:id",
    requireAuth,
    requirePermission("planning", "edit"),
    auditLog({
      entityType: ENTITY_TYPES.LOGISTICS_PLAN_ROUTE,
      operation: AUDIT_OPERATIONS.DELETE,
      getOldData: async (req) => storage.logisticsPlan.getPlanRoute(req.params.id),
    }),
    async (req, res) => {
      try {
        await storage.logisticsPlan.deletePlanRoute(req.params.id, req.session.userId);
        notifyLogisticsPlanChanged();
        res.json({ message: "Маршрут удалён" });
      } catch (error) {
        res.status(500).json({ message: "Ошибка удаления маршрута" });
      }
    }
  );

  // ============ PLAN COMMENTS ============

  app.get(
    "/api/logistics-plan/routes/:routeId/comments",
    requireAuth,
    requirePermission("planning", "view"),
    async (req, res) => {
      try {
        const comments = await storage.logisticsPlan.getRouteComments(req.params.routeId);
        res.json(comments);
      } catch (error) {
        res.status(500).json({ message: "Ошибка получения комментариев" });
      }
    }
  );

  app.post(
    "/api/logistics-plan/routes/:routeId/comments",
    requireAuth,
    requirePermission("planning", "view"),
    async (req, res) => {
      try {
        const data = insertLogisticsPlanCommentSchema.parse({
          ...req.body,
          routeId: req.params.routeId,
          createdById: req.session.userId,
        });
        const comment = await storage.logisticsPlan.createRouteComment(data);
        res.status(201).json(comment);
      } catch (error: any) {
        if (error instanceof z.ZodError) {
          return res.status(400).json({ message: error.errors[0].message });
        }
        res.status(500).json({ message: "Ошибка создания комментария" });
      }
    }
  );

  app.delete(
    "/api/logistics-plan/routes/:routeId/comments/:id",
    requireAuth,
    requirePermission("planning", "edit"),
    async (req, res) => {
      try {
        await storage.logisticsPlan.deleteRouteComment(req.params.id, req.session.userId);
        res.json({ message: "Комментарий удалён" });
      } catch (error) {
        res.status(500).json({ message: "Ошибка удаления комментария" });
      }
    }
  );

  app.post(
    "/api/logistics-plan/routes/:routeId/comments/mark-read",
    requireAuth,
    requirePermission("planning", "view"),
    async (req, res) => {
      try {
        await storage.logisticsPlan.markCommentsRead(req.params.routeId);
        res.json({ message: "Комментарии отмечены прочитанными" });
      } catch (error) {
        res.status(500).json({ message: "Ошибка обновления статуса комментариев" });
      }
    }
  );

  // ============ MONTHLY SYNC ============

  app.post(
    "/api/logistics-plan/sync/preflight",
    requireAuth,
    requirePermission("planning", "edit"),
    async (req, res) => {
      try {
        const { scenarioId, periodFrom, periodTo } = req.body as {
          scenarioId?: string | null;
          periodFrom: string;
          periodTo: string;
        };
        if (!periodFrom || !periodTo) {
          return res.status(400).json({ message: "periodFrom и periodTo обязательны" });
        }
        const [year, month, day] = periodFrom.split("-").map(Number);
        const monthEnd = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
        if (day !== 1 || monthEnd !== periodTo) {
          return res.status(400).json({ message: "Синхронизация должна охватывать ровно один календарный месяц" });
        }
        try {
          await validatePlanningScope({ scenarioId: scenarioId || undefined, periodFrom, periodTo });
        } catch (error: any) {
          return res.status(400).json({ message: error.message });
        }

        const conditions: any[] = [
          isNull(planEntries.deletedAt),
          gte(planEntries.date, periodFrom),
          sql`${planEntries.date} < ${periodTo}::date + interval '1 day'`,
          scenarioId ? eq(planEntries.scenarioId, scenarioId) : isNull(planEntries.scenarioId),
        ];
        const entries = await db.select().from(planEntries).where(and(...conditions));
        res.json({
          withoutCustomer: entries.filter((entry) => entry.type === "expense" && !entry.counterpartyId).length,
          withoutSupplier: entries.filter((entry) => entry.type === "income" && !entry.counterpartyId).length,
        });
      } catch (error) {
        console.error("Sync preflight error:", error);
        res.status(500).json({ message: "Ошибка проверки плановых записей" });
      }
    }
  );

  app.get(
    "/api/logistics-plan/sync",
    requireAuth,
    requirePermission("planning", "view"),
    async (req, res) => {
      try {
        const { periodFrom, periodTo, scenarioId } = req.query as Record<string, string | undefined>;
        const syncs = await storage.logisticsPlan.getActiveSyncs(periodFrom, periodTo);
        const recent = await storage.logisticsPlan.getLatestSync(scenarioId, periodFrom, periodTo);
        res.json({ syncs, latest: syncs[0] || null, recent: recent || null });
      } catch (error) {
        res.status(500).json({ message: "Ошибка получения синхронизации" });
      }
    }
  );

  // Check sync status for a specific period+scenario combination
  app.get(
    "/api/logistics-plan/sync/status",
    requireAuth,
    requireAnyPermission(["planning-monthly", "planning-logistics"], "view"),
    async (req, res) => {
      try {
        const { periodFrom, periodTo, scenarioId } = req.query as Record<string, string | undefined>;
        if (!periodFrom || !periodTo) {
          return res.status(400).json({ message: "periodFrom и periodTo обязательны" });
        }
        const activeSync = (await storage.logisticsPlan.getActiveSyncs(periodFrom, periodTo))[0] || null;
        const latestSync = await storage.logisticsPlan.getLatestSync(undefined, periodFrom, periodTo);
        const isActive = !!activeSync &&
          (activeSync.scenarioId || null) === (scenarioId || null);
        res.json({ isActive, sync: activeSync, latestSync });
      } catch (error) {
        res.status(500).json({ message: "Ошибка получения статуса синхронизации" });
      }
    }
  );

  app.post(
    "/api/logistics-plan/sync",
    requireAuth,
    requirePermission("planning", "edit"),
    async (req, res) => {
      try {
        const { scenarioId, periodFrom, periodTo } = req.body as {
          scenarioId?: string;
          periodFrom: string;
          periodTo: string;
        };

        if (!periodFrom || !periodTo) {
          return res.status(400).json({ message: "periodFrom и periodTo обязательны" });
        }
        const [year, month, day] = periodFrom.split("-").map(Number);
        const monthEnd = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
        if (day !== 1 || monthEnd !== periodTo) {
          return res.status(400).json({ message: "Синхронизация должна охватывать ровно один календарный месяц" });
        }
        try {
          await validatePlanningScope({ scenarioId, periodFrom, periodTo });
        } catch (error: any) {
          return res.status(400).json({ message: error.message });
        }
        // Fetch only the selected scenario and month as the logistics snapshot.
        const conditions: any[] = [isNull(planEntries.deletedAt)];
        conditions.push(gte(planEntries.date, periodFrom));
        conditions.push(sql`${planEntries.date} < ${periodTo}::date + interval '1 day'`);
        if (scenarioId) conditions.push(eq(planEntries.scenarioId, scenarioId));
        else conditions.push(isNull(planEntries.scenarioId));

        const entries = await db.select().from(planEntries).where(and(...conditions));

        // A month has one active scenario; launching another month must not retire this one.
        const existingSync = await storage.logisticsPlan.getSyncByPeriodAndScenario(
          periodFrom,
          periodTo,
          scenarioId || null,
        );
        const density = Number(existingSync?.averageDensity ?? 0.8);

        let sync: any;
        let retiredRoutes: any[] = [];
        if (existingSync) {
          await db
            .update(logisticsMonthlySyncs)
            .set({ status: "outdated", updatedAt: sql`NOW()` })
            .where(and(
              eq(logisticsMonthlySyncs.status, "active"),
              sql`date_trunc('month', ${logisticsMonthlySyncs.periodFrom}) = date_trunc('month', ${periodFrom}::timestamp)`,
              sql`date_trunc('month', ${logisticsMonthlySyncs.periodTo}) = date_trunc('month', ${periodTo}::timestamp)`,
              sql`${logisticsMonthlySyncs.id} <> ${existingSync.id}`,
            ));
          // Re-sync: update snapshot
          sync = await storage.logisticsPlan.updateSync(existingSync.id, {
            snapshotData: entries as any,
            periodFrom,
            periodTo,
          });

          // Soft-delete previously auto-generated routes for this period+scenario
          // (not just by syncId — covers edge cases where syncId changed or was re-created)
          // Manual routes (status='manual') are intentionally preserved
          const deleteConds: any[] = [
            eq(logisticsPlanRoutes.status, "auto"),
            isNull(logisticsPlanRoutes.deletedAt),
            eq(logisticsPlanRoutes.syncId, existingSync.id),
          ];
          if (scenarioId) {
            deleteConds.push(eq(logisticsPlanRoutes.scenarioId, scenarioId));
          } else {
            deleteConds.push(isNull(logisticsPlanRoutes.scenarioId));
          }
          retiredRoutes = await db
            .select()
            .from(logisticsPlanRoutes)
            .where(and(...deleteConds));
          await db
            .update(logisticsPlanRoutes)
            .set({ deletedAt: sql`NOW()` })
            .where(and(...deleteConds));
        } else {
          await db
            .update(logisticsMonthlySyncs)
            .set({ status: "outdated", updatedAt: sql`NOW()` })
            .where(and(
              eq(logisticsMonthlySyncs.status, "active"),
              sql`date_trunc('month', ${logisticsMonthlySyncs.periodFrom}) = date_trunc('month', ${periodFrom}::timestamp)`,
              sql`date_trunc('month', ${logisticsMonthlySyncs.periodTo}) = date_trunc('month', ${periodTo}::timestamp)`,
            ));

          // First sync for this scenario. Only the previously active scenario in this month is superseded.
          sync = await storage.logisticsPlan.createSync({
            scenarioId: scenarioId || null,
            periodFrom,
            periodTo,
            status: "active",
            averageDensity: "0.800",
            densityConfirmedAt: null,
            densityConfirmedById: null,
            snapshotData: entries as any,
            createdById: req.session.userId as unknown as string,
          });
        }

        // Run auto-assignment engine — generates logistics_plan_routes from plan_entries
        let stats: Awaited<ReturnType<typeof runAutoAssignment>>;
        try {
          stats = await runAutoAssignment({
            syncId: sync.id,
            periodFrom,
            periodTo,
            scenarioId: scenarioId || null,
            userId: req.session.userId as unknown as string,
            averageDensity: density,
          });
        } catch (error) {
          await logRouteAudit(req, retiredRoutes, AUDIT_OPERATIONS.DELETE);
          throw error;
        }
        await logRouteAudit(req, retiredRoutes, AUDIT_OPERATIONS.DELETE);
        await logRouteAudit(req, stats.createdRoutes, AUDIT_OPERATIONS.CREATE);
        const { createdRoutes: _createdRoutes, ...responseStats } = stats;

        // Create summary notification
        const isResync = !!existingSync;
        const summary = isResync
          ? `План пересинхронизирован. Записей: ${entries.length}. Маршрутов: ${stats.created}, прогонов: ${stats.deadheads}, не назначено: ${stats.unassigned}.`
          : `План запущен в логистику. Записей: ${entries.length}. Маршрутов: ${stats.created}, прогонов: ${stats.deadheads}, не назначено: ${stats.unassigned}.`;

        await storage.logisticsPlan.createNotification({
          syncId: sync.id,
          type: "change",
          message: summary,
          periodFrom,
          periodTo,
        });

        notifyLogisticsPlanChanged();
        res.status(isResync ? 200 : 201).json({ ...sync, stats: responseStats });
      } catch (error) {
        console.error("Sync error:", error);
        res.status(500).json({ message: "Ошибка запуска синхронизации" });
      }
    }
  );

  app.post(
    "/api/logistics-plan/sync/:syncId/confirm-density",
    requireAuth,
    requirePermission("planning", "confirm-density"),
    async (req, res) => {
      try {
        const sync = await storage.logisticsPlan.getSync(req.params.syncId);
        if (!sync || sync.status !== "active") {
          return res.status(404).json({ message: "Активный запуск логистики не найден" });
        }
        if (sync.densityConfirmedAt) {
          return res.status(409).json({ message: "Плотность для этого запуска уже подтверждена" });
        }

        const density = Number(req.body?.averageDensity);
        if (!Number.isFinite(density) || density < 0.1 || density > 2) {
          return res.status(400).json({ message: "Плотность должна быть от 0,1 до 2,0 т/м³" });
        }
        if (!sync.periodFrom || !sync.periodTo) {
          return res.status(409).json({ message: "У запуска не указан период" });
        }

        const periodFrom = sync.periodFrom.slice(0, 10);
        const periodTo = sync.periodTo.slice(0, 10);
        const retiredAt = new Date().toISOString();
        const retiredRoutes = await db.select()
          .from(logisticsPlanRoutes)
          .where(and(
            eq(logisticsPlanRoutes.syncId, sync.id),
            eq(logisticsPlanRoutes.status, "auto"),
            isNull(logisticsPlanRoutes.deletedAt),
          ));
        await db.update(logisticsPlanRoutes)
          .set({ deletedAt: retiredAt })
          .where(and(
            eq(logisticsPlanRoutes.syncId, sync.id),
            eq(logisticsPlanRoutes.status, "auto"),
            isNull(logisticsPlanRoutes.deletedAt),
          ));
        let stats: any;
        try {
          stats = await runAutoAssignment({
            syncId: sync.id,
            periodFrom,
            periodTo,
            scenarioId: sync.scenarioId,
            userId: req.session.userId as unknown as string,
            averageDensity: density,
          });
        } catch (error) {
          await db.update(logisticsPlanRoutes)
            .set({ deletedAt: new Date().toISOString() })
            .where(and(
              eq(logisticsPlanRoutes.syncId, sync.id),
              eq(logisticsPlanRoutes.status, "auto"),
              isNull(logisticsPlanRoutes.deletedAt),
            ));
          await db.update(logisticsPlanRoutes)
            .set({ deletedAt: null })
            .where(and(
              eq(logisticsPlanRoutes.syncId, sync.id),
              eq(logisticsPlanRoutes.status, "auto"),
              eq(logisticsPlanRoutes.deletedAt, retiredAt),
            ));
          throw error;
        }

        const confirmedAt = new Date().toISOString();
        let updatedSync;
        try {
          updatedSync = await storage.logisticsPlan.updateSync(sync.id, {
            averageDensity: density.toFixed(3),
            densityConfirmedAt: confirmedAt,
            densityConfirmedById: req.session.userId as unknown as string,
          });
        } catch (error) {
          await db.update(logisticsPlanRoutes)
            .set({ deletedAt: new Date().toISOString() })
            .where(and(
              eq(logisticsPlanRoutes.syncId, sync.id),
              eq(logisticsPlanRoutes.status, "auto"),
              isNull(logisticsPlanRoutes.deletedAt),
            ));
          await db.update(logisticsPlanRoutes)
            .set({ deletedAt: null })
            .where(and(
              eq(logisticsPlanRoutes.syncId, sync.id),
              eq(logisticsPlanRoutes.status, "auto"),
              eq(logisticsPlanRoutes.deletedAt, retiredAt),
            ));
          throw error;
        }

        const densityAuditNote =
          `Плотность сценария: ${Number(sync.averageDensity ?? 0.8).toFixed(3)} → ${density.toFixed(3)} т/м³`;
        const densityAuditMeta = { __auditNote: densityAuditNote };
        await logRouteAudit(req, retiredRoutes, AUDIT_OPERATIONS.DELETE, densityAuditMeta);
        await logRouteAudit(req, stats.createdRoutes ?? [], AUDIT_OPERATIONS.CREATE, densityAuditMeta);
        const { createdRoutes: _createdRoutes, ...responseStats } = stats;

        try {
          await storage.logisticsPlan.createNotification({
            syncId: sync.id,
            type: "change",
            message: `Оператор плана логистики подтвердил плотность ${density.toFixed(3)} т/м³. Маршруты пересчитаны.`,
            periodFrom,
            periodTo,
          });
        } catch (error) {
          console.warn("Density confirmation notification failed:", error);
        }
        notifyLogisticsPlanChanged();
        return res.json({ ...updatedSync, stats: responseStats });
      } catch (error) {
        console.error("Density confirmation error:", error);
        res.status(500).json({ message: "Не удалось подтвердить плотность и пересчитать маршруты" });
      }
    }
  );

  app.post(
    "/api/logistics-plan/sync/cancel",
    requireAuth,
    requirePermission("planning", "edit"),
    async (req, res) => {
      try {
        const { periodFrom, periodTo, scenarioId } = req.body as {
          periodFrom?: string;
          periodTo?: string;
          scenarioId?: string | null;
        };
        if (!periodFrom || !periodTo) return res.status(400).json({ message: "Период обязателен" });
        const sync = await storage.logisticsPlan.getSyncByPeriodAndScenario(
          periodFrom, periodTo, scenarioId || null,
        );
        if (!sync) return res.status(404).json({ message: "Активный сценарий не найден" });

        const routeScenarioCondition = scenarioId
          ? eq(logisticsPlanRoutes.scenarioId, scenarioId)
          : isNull(logisticsPlanRoutes.scenarioId);
        const retiredRoutes = await db.transaction(async (tx) => {
          const routes = await tx.update(logisticsPlanRoutes)
            .set({ deletedAt: sql`NOW()` })
            .where(and(
              isNull(logisticsPlanRoutes.deletedAt),
              or(
                eq(logisticsPlanRoutes.syncId, sync.id),
                and(
                  sql`date_trunc('month', ${logisticsPlanRoutes.periodFrom}) = date_trunc('month', ${periodFrom}::timestamp)`,
                  sql`date_trunc('month', ${logisticsPlanRoutes.periodTo}) = date_trunc('month', ${periodTo}::timestamp)`,
                  routeScenarioCondition,
                ),
              ),
            ))
            .returning();
          await tx.update(logisticsMonthlySyncs)
            .set({ status: "cancelled", updatedAt: sql`NOW()` })
            .where(eq(logisticsMonthlySyncs.id, sync.id));
          await tx.insert(logisticsPlanNotifications).values({
            syncId: sync.id,
            type: "change",
            message: "План логистики отменён пользователем. Автоматические и ручные маршруты этого запуска скрыты.",
            periodFrom,
            periodTo,
          });
          return routes;
        });
        await logRouteAudit(req, retiredRoutes, AUDIT_OPERATIONS.DELETE);
        notifyLogisticsPlanChanged();
        res.json({ ok: true });
      } catch (error) {
        console.error("Sync cancellation error:", error);
        res.status(500).json({ message: "Ошибка отмены сценария" });
      }
    },
  );

  // ============ NOTIFICATIONS ============

  app.get(
    "/api/logistics-plan/notifications",
    requireAuth,
    requirePermission("planning", "view"),
    async (req, res) => {
      try {
        const { periodFrom, periodTo } = req.query as Record<string, string | undefined>;
        const [notifications, unreadCount] = await Promise.all([
          storage.logisticsPlan.getNotifications({ periodFrom, periodTo }),
          storage.logisticsPlan.getUnreadNotificationsCount(periodFrom, periodTo),
        ]);
        res.json({ notifications, unreadCount });
      } catch (error) {
        res.status(500).json({ message: "Ошибка получения уведомлений" });
      }
    }
  );

  app.patch(
    "/api/logistics-plan/notifications/:id/read",
    requireAuth,
    requirePermission("planning", "view"),
    async (req, res) => {
      try {
        await storage.logisticsPlan.markNotificationRead(req.params.id);
        res.json({ message: "Уведомление прочитано" });
      } catch (error) {
        res.status(500).json({ message: "Ошибка обновления уведомления" });
      }
    }
  );

  app.post(
    "/api/logistics-plan/notifications/mark-all-read",
    requireAuth,
    requirePermission("planning", "view"),
    async (req, res) => {
      try {
        const { periodFrom, periodTo } = req.body as { periodFrom?: string; periodTo?: string };
        await storage.logisticsPlan.markAllNotificationsRead(periodFrom, periodTo);
        res.json({ message: "Все уведомления отмечены прочитанными" });
      } catch (error) {
        res.status(500).json({ message: "Ошибка обновления уведомлений" });
      }
    }
  );

  // ============ PLAN DATA AGGREGATION (for calendar view) ============

  app.get(
    "/api/logistics-plan/calendar",
    requireAuth,
    requirePermission("planning", "view"),
    async (req, res) => {
      try {
        const { periodFrom, periodTo, scenarioId } = req.query as Record<string, string | undefined>;
        if (!periodFrom || !periodTo) {
          return res.status(400).json({ message: "Необходимо указать период" });
        }

        const activeSync = (await storage.logisticsPlan.getActiveSyncs(periodFrom, periodTo))[0] || null;
        const [rawUnits, notifications, allWbRows, allBases, allWarehouses, carriers, vehicles, trailers, drivers, driverSchedules, vehicleAvailabilities, allExtraDrivers] = await Promise.all([
          storage.logisticsPlan.getAllTransportUnits({ periodFrom, periodTo }),
          storage.logisticsPlan.getNotifications({ periodFrom, periodTo }),
          db.select().from(warehouseBases),
          storage.bases.getAllBases(),
          storage.warehouses.getAllWarehouses(),
          storage.logistics.getAllLogisticsCarriers(),
          storage.logistics.getAllLogisticsVehicles(),
          storage.logistics.getAllLogisticsTrailers(),
          storage.logistics.getAllLogisticsDrivers(),
          storage.logisticsPlan.getAllDriverSchedules({ dateFrom: periodFrom, dateTo: periodTo }),
          storage.logisticsPlan.getAllVehicleAvailabilities({ dateFrom: periodFrom, dateTo: periodTo }),
          db.select().from(logisticsUnitExtraDrivers).where(isNull(logisticsUnitExtraDrivers.deletedAt)),
        ]);
        const [routes, unassignedEntries] = activeSync
          ? await Promise.all([
              storage.logisticsPlan.getPlanRoutes({
                periodFrom,
                periodTo,
                scenarioId: activeSync.scenarioId || undefined,
              }),
              storage.logisticsPlan.getUnassignedRoutes(
                periodFrom,
                periodTo,
                activeSync.scenarioId || undefined,
              ),
            ])
          : [[], []];

        // Enrich transport units (same as /transport-units endpoint)
        const transportUnits = rawUnits.map((unit: any) => {
          const carrier = (carriers as any[]).find((c: any) => c.id === unit.carrierId);
          const vehicle = (vehicles as any[]).find((v: any) => v.id === unit.vehicleId);
          const trailer = (trailers as any[]).find((t: any) => t.id === unit.trailerId);
          const driver = (drivers as any[]).find((d: any) => d.id === unit.driverId);
          const driverUnavailable = unit.driverId
            ? (driverSchedules as any[]).some((s: any) => s.driverId === unit.driverId && s.type !== "available")
            : false;
          const vehicleUnavailable = unit.vehicleId
            ? (vehicleAvailabilities as any[]).some((a: any) => a.vehicleId === unit.vehicleId)
            : false;
          const driverScheduleForPeriod = unit.driverId
            ? (driverSchedules as any[]).filter((s: any) => s.driverId === unit.driverId)
            : [];
          const vehicleAvailabilityForPeriod = unit.vehicleId
            ? (vehicleAvailabilities as any[]).filter((a: any) => a.vehicleId === unit.vehicleId)
            : [];
          // Extra drivers for this unit (enriched with driver fullName)
          const unitExtraRaw = (allExtraDrivers as any[]).filter((ed: any) => ed.transportUnitId === unit.id);
          const extraDriversEnriched = unitExtraRaw.map((ed: any) => {
            const edDriver = (drivers as any[]).find((d: any) => d.id === ed.driverId);
            return { ...ed, driver: edDriver ?? null };
          });
          return { ...unit, carrier, vehicle, trailer, driver, driverUnavailable, vehicleUnavailable, driverScheduleForPeriod, vehicleAvailabilityForPeriod, extraDriversForPeriod: extraDriversEnriched };
        });

        // Build lookup maps for unassigned demand enrichment
        const basesMap = new Map((allBases as any[]).map((b: any) => [b.id, b.name]));
        const warehousesMap = new Map((allWarehouses as any[]).map((w: any) => [w.id, w]));
        const wbPrimary = new Map<string, string>();
        for (const wb of allWbRows) {
          if (!wbPrimary.has(wb.warehouseId)) wbPrimary.set(wb.warehouseId, wb.baseId);
        }

        // Enrich each unassigned plan_entry with names, entity types, volumeTonnes and deadline.
        const DTYPE = { BASE: "base", WAREHOUSE: "warehouse" };
        const unassignedDemands = unassignedEntries.map((entry: any) => {
          const wBasisId = wbPrimary.get(entry.warehouseId);
          const wName = warehousesMap.get(entry.warehouseId)?.name ?? "Склад";
          let fromEntityName = "";
          let toEntityName = "";
          let fromEntityType = "";
          let fromEntityId = "";
          let toEntityType = "";
          let toEntityId = "";
          if (entry.type === "income") {
            fromEntityType = entry.basisId ? DTYPE.BASE : DTYPE.WAREHOUSE;
            fromEntityId = entry.basisId ?? entry.warehouseId;
            fromEntityName = entry.basisId ? (basesMap.get(entry.basisId) ?? "Базис") : "—";
            toEntityType = wBasisId ? DTYPE.BASE : DTYPE.WAREHOUSE;
            toEntityId = wBasisId ?? entry.warehouseId;
            toEntityName = wBasisId ? (basesMap.get(wBasisId) ?? wName) : wName;
          } else if (entry.type === "expense") {
            fromEntityType = wBasisId ? DTYPE.BASE : DTYPE.WAREHOUSE;
            fromEntityId = wBasisId ?? entry.warehouseId;
            fromEntityName = wBasisId ? (basesMap.get(wBasisId) ?? wName) : wName;
            toEntityType = entry.basisId ? DTYPE.BASE : DTYPE.WAREHOUSE;
            toEntityId = entry.basisId ?? entry.warehouseId;
            toEntityName = entry.basisId ? (basesMap.get(entry.basisId) ?? "Базис") : "—";
          }
          // deliveryDeadline = entry.date - 2 days
          const d = new Date(entry.date);
          d.setUTCDate(d.getUTCDate() - 2);
          const volumeTonnes =
            entry.volumeTonnes == null ? null : Number(entry.volumeTonnes);
          // Explain why from/to entity might be missing
          let missingDataReason: string | null = null;
          if (entry.type === "income" && !entry.basisId) {
            missingDataReason = "Поставщик (базис) не указан в записи плана — невозможно определить маршрут прихода";
          } else if (entry.type === "expense" && !entry.basisId) {
            missingDataReason = "Клиент (базис) не указан в записи плана — невозможно определить маршрут расхода";
          }
          return {
            ...entry,
            fromEntityName,
            toEntityName,
            fromEntityType,
            fromEntityId,
            toEntityType,
            toEntityId,
            volumeTonnes,
            missingDataReason,
            deliveryDeadline: d.toISOString(),
          };
        });

        const unreadCount = notifications.filter((n: any) => !n.isRead).length;

        res.json({
          routes,
          transportUnits,
          notifications: notifications.slice(0, 50),
          unreadCount,
          unassignedDemands,
        });
      } catch (error: any) {
        console.error("Calendar endpoint error:", error?.message, error?.stack);
        res.status(500).json({ message: "Ошибка получения данных календаря", detail: error?.message });
      }
    }
  );

  // ============ SOURCE PLAN ENTRIES for logistics ============

  app.get(
    "/api/logistics-plan/source-entries",
    requireAuth,
    requirePermission("planning", "view"),
    async (req, res) => {
      try {
        const { periodFrom, periodTo, scenarioId } = req.query as Record<string, string | undefined>;
        if (!periodFrom || !periodTo) {
          return res.status(400).json({ message: "Необходимо указать период" });
        }

        const conditions: any[] = [isNull(planEntries.deletedAt)];
        if (periodFrom) conditions.push(gte(planEntries.date, periodFrom));
        if (periodTo) conditions.push(lte(planEntries.date, periodTo));
        if (scenarioId) conditions.push(eq(planEntries.scenarioId, scenarioId));

        const entries = await db.select().from(planEntries).where(and(...conditions));

        // Enrich with warehouse info
        const allWarehouses = await storage.warehouses.getAllWarehouses();
        const allBases = await storage.bases.getAllBases();

        const enriched = entries.map((entry) => ({
          ...entry,
          warehouse: allWarehouses.find((w) => w.id === entry.warehouseId),
          basis: allBases.find((b) => b.id === entry.basisId),
        }));

        res.json(enriched);
      } catch (error) {
        res.status(500).json({ message: "Ошибка получения плановых записей" });
      }
    }
  );

  // ============ EXTRA DRIVERS (Дополнительные водители ТС) ============

  app.get(
    "/api/logistics-plan/transport-units/:id/extra-drivers",
    requireAuth,
    requirePermission("planning", "view"),
    async (req, res) => {
      try {
        const { id } = req.params;
        const extraDrivers = await storage.logisticsPlan.getExtraDriversForUnit(id);
        const allDrivers = await storage.logistics.getAllLogisticsDrivers();
        const enriched = extraDrivers.map((ed) => ({
          ...ed,
          driver: allDrivers.find((d) => d.id === ed.driverId),
        }));
        res.json(enriched);
      } catch (error) {
        res.status(500).json({ message: "Ошибка получения дополнительных водителей" });
      }
    }
  );

  app.post(
    "/api/logistics-plan/transport-units/:id/extra-drivers",
    requireAuth,
    requirePermission("planning", "edit"),
    async (req, res) => {
      try {
        const { id } = req.params;
        const { driverId, notes, dateFrom, dateTo, scheduleType } = req.body as {
          driverId: string;
          notes?: string;
          dateFrom?: string;
          dateTo?: string;
          scheduleType?: string;
        };
        if (!driverId) {
          return res.status(400).json({ message: "driverId обязателен" });
        }
        const created = await storage.logisticsPlan.addExtraDriver({
          transportUnitId: id,
          driverId,
          notes: notes ?? null,
          dateFrom: dateFrom ?? null,
          dateTo: dateTo ?? null,
          scheduleType: scheduleType ?? null,
          createdById: req.session.userId as unknown as string,
        });
        const allDrivers = await storage.logistics.getAllLogisticsDrivers();
        res.status(201).json({
          ...created,
          driver: allDrivers.find((d) => d.id === driverId),
        });
      } catch (error) {
        res.status(500).json({ message: "Ошибка добавления водителя" });
      }
    }
  );

  app.delete(
    "/api/logistics-plan/extra-drivers/:id",
    requireAuth,
    requirePermission("planning", "edit"),
    async (req, res) => {
      try {
        const { id } = req.params;
        await storage.logisticsPlan.removeExtraDriver(id);
        res.status(204).end();
      } catch (error) {
        res.status(500).json({ message: "Ошибка удаления водителя" });
      }
    }
  );
}
