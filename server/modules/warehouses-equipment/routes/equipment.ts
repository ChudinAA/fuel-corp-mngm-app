import { Router } from "express";
import { equipmentStorage } from "../storage/equipment-storage";
import { insertEquipmentSchema } from "../entities/equipment";
import {
  requireAdministrator,
  requireAuth,
  requirePermission,
} from "../../../middleware/middleware";
import { auditLog, auditView } from "../../audit/middleware/audit-middleware";
import { ENTITY_TYPES, AUDIT_OPERATIONS } from "../../audit/entities/audit";
import { SSEService } from "../../../services/sse-service";
import { EquipmentRecalculationQueueService } from "../services/equipment-recalculation-queue-service";
import { protectEquipmentIntegrationFields } from "../../integrations/linked-record-guards";

export function registerEquipmentRoutes(app: Router) {
  const router = Router();

  router.get(
    "/recalculation-issues",
    requireAuth,
    requirePermission("equipment", "view"),
    async (_req, res) => {
      try {
        res.json(
          await EquipmentRecalculationQueueService.getIssuesNeedingAttention(),
        );
      } catch (error) {
        console.error("Failed to load equipment recalculation issues:", error);
        res.status(500).json({ message: "Не удалось получить статус пересчёта оборудования" });
      }
    },
  );

  router.post(
    "/recalculation-issues/:id/restart",
    requireAuth,
    requireAdministrator,
    async (req, res) => {
      try {
        const restarted =
          await EquipmentRecalculationQueueService.restartFailedTask(
            req.params.id,
          );
        if (!restarted) {
          return res.status(409).json({
            message: "Пересчёт уже не находится в состоянии ошибки",
          });
        }
        res.json({ message: "Пересчёт оборудования поставлен в очередь" });
      } catch (error) {
        console.error("Failed to restart equipment recalculation:", error);
        res.status(500).json({
          message: "Не удалось перезапустить пересчёт оборудования",
        });
      }
    },
  );

  router.get(
    "/",
    requireAuth,
    requirePermission("equipment", "view"),
    async (req, res) => {
      const data = await equipmentStorage.getEquipments();
      res.json(data);
    },
  );

  router.get(
    "/:id",
    requireAuth,
    requirePermission("equipment", "view"),
    async (req, res) => {
      const data = await equipmentStorage.getEquipment(req.params.id);
      if (!data) return res.status(404).json({ message: "Not found" });
      res.json(data);
    },
  );

  router.post(
    "/",
    requireAuth,
    requirePermission("equipment", "create"),
    protectEquipmentIntegrationFields,
    auditLog({
      entityType: ENTITY_TYPES.EQUIPMENT,
      operation: AUDIT_OPERATIONS.CREATE,
      getNewData: (req) => req.body,
    }),
    async (req, res) => {
      try {
        const { warehouseId, ...equipmentData } = req.body;
        const parsed = insertEquipmentSchema.safeParse(equipmentData);
        if (!parsed.success) return res.status(400).json(parsed.error);

        const data = await equipmentStorage.createEquipment({
          ...parsed.data,
          createdById: req.session.userId as string,
        });

        SSEService.notifyEntityChanged("warehouses-equipment-crud", SSEService.extractClientId(req.headers["x-client-id"]));
        res.status(201).json(data);
      } catch (error: any) {
        res.status(409).json({ message: error.message || "Ошибка при создании СЗ" });
      }
    },
  );

  router.patch(
    "/:id",
    requireAuth,
    requirePermission("equipment", "edit"),
    protectEquipmentIntegrationFields,
    auditLog({
      entityType: ENTITY_TYPES.EQUIPMENT,
      operation: AUDIT_OPERATIONS.UPDATE,
      getOldData: async (req) => equipmentStorage.getEquipment(req.params.id),
      getNewData: (req) => req.body,
    }),
    async (req, res) => {
      try {
        const data = await equipmentStorage.updateEquipment(req.params.id, {
          ...req.body,
          updatedById: req.session.userId as string,
        });
        if (!data) return res.status(404).json({ message: "Not found" });
        SSEService.notifyEntityChanged("warehouses-equipment-crud", SSEService.extractClientId(req.headers["x-client-id"]));
        res.json(data);
      } catch (error: any) {
        res.status(500).json({ message: error.message || "Ошибка при обновлении СЗ" });
      }
    },
  );

  router.delete(
    "/:id",
    requireAuth,
    requirePermission("equipment", "delete"),
    protectEquipmentIntegrationFields,
    auditLog({
      entityType: ENTITY_TYPES.EQUIPMENT,
      operation: AUDIT_OPERATIONS.DELETE,
      getOldData: async (req) => equipmentStorage.getEquipment(req.params.id),
    }),
    async (req, res) => {
      try {
        await equipmentStorage.deleteEquipment(req.params.id, req.session.userId as string);
        SSEService.notifyEntityChanged("warehouses-equipment-crud", SSEService.extractClientId(req.headers["x-client-id"]));
        res.status(204).end();
      } catch (error: any) {
        res.status(500).json({ message: error.message || "Ошибка при удалении СЗ" });
      }
    },
  );

  router.get(
    "/:id/balance",
    requireAuth,
    requirePermission("equipment", "view"),
    async (req, res) => {
      try {
        const id = req.params.id;
        const dateStr = req.query.date as string;
        const productType = (req.query.productType as string) || "kerosene";
        if (!dateStr) {
          return res.status(400).json({ message: "Дата не указана" });
        }
        const date = new Date(dateStr);
        const balanceData = await equipmentStorage.getEquipmentBalanceAtDate(id, date, productType);
        res.json(balanceData);
      } catch (error) {
        res.status(500).json({ message: "Ошибка получения баланса СЗ" });
      }
    },
  );

  router.get(
    "/:id/transactions",
    requireAuth,
    requirePermission("equipment", "view"),
    async (req, res) => {
      const limit = parseInt(req.query.limit as string) || 25;
      const offset = parseInt(req.query.offset as string) || 0;
      const data = await equipmentStorage.getTransactions(req.params.id, limit, offset);
      res.json(data);
    },
  );

  app.use("/api/warehouses-equipment", router);
}
