import type { Express } from "express";
import { storage } from "../../../storage/index";
import { z } from "zod";
import {
  requireAdministrator,
  requireAuth,
  requirePermission,
} from "../../../middleware/middleware";
import { auditLog, auditView } from "../../audit/middleware/audit-middleware";
import { ENTITY_TYPES, AUDIT_OPERATIONS } from "../../audit/entities/audit";
import { AuditService } from "../../audit/services/audit-service";
import { PRODUCT_TYPE, TRANSACTION_TYPE } from "@shared/constants";
import { SSEService } from "../../../services/sse-service";
import { db } from "../../../db";
import { vatRates, warehouses } from "@shared/schema";
import { and, eq, isNull, sql } from "drizzle-orm";
import { RecalculationQueueService } from "../services/recalculation-queue-service";
import { format } from "date-fns";
import { insertWarehouseSchema } from "../entities/warehouses";
import { protectWarehouseIntegrationFields } from "../../integrations/linked-record-guards";
import { isInventoryNomenclatureCompatible } from "../inventory-nomenclature";

export function registerWarehousesOperationsRoutes(app: Express) {
  app.get(
    "/api/warehouses",
    requireAuth,
    requirePermission("warehouses", "view"),
    async (req, res) => {
      const data = await storage.warehouses.getAllWarehouses();
      res.json(data);
    },
  );

  // Must be registered BEFORE /api/warehouses/:id to avoid "lik" being parsed as UUID
  app.get(
    "/api/warehouses/lik",
    requireAuth,
    async (req, res) => {
      try {
        const allowedIds = await storage.warehouses.getUserAllowedLikWarehouseIds(
          req.session.userId as unknown as string,
        );
        const data = await storage.warehouses.getLikWarehouses(allowedIds);
        res.json(data);
      } catch (error) {
        res.status(500).json({ message: "Ошибка получения складов ОП" });
      }
    },
  );

  app.get(
    "/api/warehouses/recalculation-issues",
    requireAuth,
    requirePermission("warehouses", "view"),
    async (_req, res) => {
      try {
        res.json(await RecalculationQueueService.getIssuesNeedingAttention());
      } catch (error) {
        console.error("Failed to load warehouse recalculation issues:", error);
        res.status(500).json({ message: "Не удалось получить статус пересчёта складов" });
      }
    },
  );

  app.get(
    "/api/warehouses/inventory-nomenclature",
    requireAuth,
    requirePermission("warehouses", "edit"),
    async (req, res) => {
      const productType = z.enum([PRODUCT_TYPE.KEROSENE, PRODUCT_TYPE.PVKJ]).safeParse(
        req.query.productType,
      );
      if (!productType.success) {
        return res.status(400).json({ message: "Выберите керосин или ПВКЖ" });
      }
      res.json(await storage.catalogs.getNomenclature(productType.data));
    },
  );

  app.post(
    "/api/warehouses/recalculation-issues/:id/restart",
    requireAuth,
    requireAdministrator,
    async (req, res) => {
      try {
        const restarted = await RecalculationQueueService.restartFailedTask(
          req.params.id,
        );
        if (!restarted) {
          return res.status(409).json({
            message: "Пересчёт уже не находится в состоянии ошибки",
          });
        }
        res.json({ message: "Пересчёт склада поставлен в очередь" });
      } catch (error) {
        console.error("Failed to restart warehouse recalculation:", error);
        res.status(500).json({ message: "Не удалось перезапустить пересчёт склада" });
      }
    },
  );

  app.get(
    "/api/warehouses/:id",
    requireAuth,
    requirePermission("warehouses", "view"),
    async (req, res) => {
      const id = req.params.id;
      const warehouse = await storage.warehouses.getWarehouse(id);
      if (!warehouse) {
        return res.status(404).json({ message: "Склад не найден" });
      }
        res.json(warehouse);
    },
  );

  app.post(
    "/api/warehouses",
    requireAuth,
    requirePermission("warehouses", "create"),
    protectWarehouseIntegrationFields,
    auditLog({
      entityType: ENTITY_TYPES.WAREHOUSE,
      operation: AUDIT_OPERATIONS.CREATE,
      // Читаем фактически сохранённую запись после всех связей с базисами,
      // услугами и поставщиком, а не повторно собираем её из формы.
      getNewData: async (req) => {
        const warehouseId = (req as any)._auditWarehouseId;
        return warehouseId
          ? await storage.warehouses.getWarehouse(warehouseId)
          : undefined;
      },
    }),
    async (req, res) => {
      try {
        const {
          supplierLinkMode,
          linkedSupplierId,
          newSupplierData,
          createSupplier,
          bases,
          services,
          ...warehouseData
        } = req.body;
        const parsedWarehouse = insertWarehouseSchema.safeParse({
          ...warehouseData,
          webName: typeof warehouseData.webName === "string" && warehouseData.webName.trim()
            ? warehouseData.webName.trim()
            : warehouseData.name,
          createdById: req.session.userId,
        });
        if (!parsedWarehouse.success) {
          return res.status(400).json(parsedWarehouse.error);
        }

        const baseIds = Array.isArray(bases)
          ? bases.map((b: { baseId: string }) => b.baseId).filter(Boolean)
          : [];

        const parsedServices = Array.isArray(services)
          ? services.filter((s: any) => s.serviceType && s.serviceValue)
          : [];

        const data = {
          ...parsedWarehouse.data,
          vatRateId: null,
          baseIds,
          services: parsedServices,
          createdById: req.session.userId!,
          supplierId: warehouseData.supplierId || null,
          storageCost:
            warehouseData.storageCost === "" ? null : warehouseData.storageCost,
          isExport: warehouseData.isExport ?? false,
        };

        const item = await storage.warehouses.createWarehouse(data);
        (req as any)._auditWarehouseId = item.id;

        // Determine effective link mode (support both new and legacy field)
        const effectiveLinkMode = supplierLinkMode || (createSupplier ? "create" : "none");

        if (effectiveLinkMode === "link" && linkedSupplierId) {
          // Link existing supplier
          try {
            const targetSupplier = await storage.suppliers.getSupplier(linkedSupplierId);
            if (targetSupplier?.warehouseId && targetSupplier.warehouseId !== item.id) {
              // Supplier already linked, just skip silently or log
              console.warn("Supplier already linked to another warehouse, skipping");
            } else {
              await storage.warehouses.updateWarehouse(item.id, {
                supplierId: linkedSupplierId,
                updatedById: req.session.userId ? String(req.session.userId) : null,
              } as any);
              await storage.suppliers.updateSupplier(linkedSupplierId, {
                isWarehouse: true,
                warehouseId: item.id,
              });
            }
          } catch (e) {
            console.error("Failed to link supplier for warehouse:", e);
          }
        } else if (effectiveLinkMode === "create") {
          // Create new supplier and link
          try {
            const supplierName = newSupplierData?.name || data.name;
            const supplierData: any = {
              name: supplierName,
              fullName: newSupplierData?.fullName || null,
              inn: newSupplierData?.inn || null,
              baseIds: baseIds,
              isWarehouse: true,
              warehouseId: item.id,
              storageCost: data.storageCost || null,
              isActive: true,
              createdById: req.session.userId ? String(req.session.userId) : null,
            };

            const supplier = await storage.suppliers.createSupplier(supplierData);
            await storage.warehouses.updateWarehouse(item.id, {
              supplierId: supplier.id,
              updatedById: req.session.userId ? String(req.session.userId) : null,
            } as any);

            // Аудит автоматически созданного поставщика
            AuditService.log({
              entityType: ENTITY_TYPES.SUPPLIER,
              entityId: supplier.id,
              operation: AUDIT_OPERATIONS.CREATE,
              newData: supplierData,
              context: (req as any).auditContext || null,
            }).catch((e) => console.error("Supplier audit log failed:", e));
          } catch (suppError: any) {
            console.error("Failed to auto-create supplier for warehouse:", suppError);
          }
        }

        SSEService.notifyEntityChanged("warehouses-crud", SSEService.extractClientId(req.headers["x-client-id"]));
        res.status(201).json(item);
      } catch (error: any) {
        console.error("Warehouse creation error:", error);
        if (error instanceof z.ZodError) {
          return res.status(400).json({ message: error.errors[0].message });
        }
        if (error.message === "Такая запись уже существует") {
          return res.status(400).json({ message: error.message });
        }
        res
          .status(500)
          .json({ message: "Ошибка создания склада", error: error.message });
      }
    },
  );

  app.patch(
    "/api/warehouses/:id",
    requireAuth,
    requirePermission("warehouses", "edit"),
    protectWarehouseIntegrationFields,
    auditLog({
      entityType: ENTITY_TYPES.WAREHOUSE,
      operation: AUDIT_OPERATIONS.UPDATE,
      getOldData: async (req) => {
        return await storage.warehouses.getWarehouse(req.params.id);
      },
      // После обновления берём полное сохранённое состояние: PATCH может быть
      // частичным, а действия с поставщиком и связями выполняются отдельно.
      getNewData: async (req) =>
        await storage.warehouses.getWarehouse(req.params.id),
    }),
    async (req, res) => {
      try {
        const id = req.params.id;
        const {
          supplierLinkMode,
          linkedSupplierId,
          newSupplierData,
          bases,
          services,
          ...warehouseData
        } = req.body;
        const parsedWarehouse = insertWarehouseSchema.partial().safeParse(warehouseData);
        if (!parsedWarehouse.success) {
          return res.status(400).json(parsedWarehouse.error);
        }

        const updateData: any = {
          ...parsedWarehouse.data,
          updatedById: req.session.userId,
        };
        let requireVatRateUnassigned = false;

        if (updateData.storageCost === "") updateData.storageCost = null;
        if (Object.prototype.hasOwnProperty.call(warehouseData, "vatRateId")) {
          const [currentWarehouse] = await db.select({
            id: warehouses.id,
            vatRateAssigned: warehouses.vatRateAssigned,
            vatRateId: warehouses.vatRateId,
          }).from(warehouses).where(eq(warehouses.id, id)).limit(1);
          if (!currentWarehouse) {
            return res.status(404).json({ message: "Склад не найден" });
          }
          const requestedVatRateId = parsedWarehouse.data.vatRateId ?? null;
          if (currentWarehouse.vatRateAssigned) {
            if (requestedVatRateId !== currentWarehouse.vatRateId) {
              return res.status(409).json({
                message: "Ставка НДС склада уже закреплена и не может быть изменена",
              });
            }
            delete updateData.vatRateId;
          } else if (requestedVatRateId) {
            const [selectedVatRate] = await db.select({
              id: vatRates.id,
              rate: vatRates.rate,
            }).from(vatRates).where(and(
              eq(vatRates.id, requestedVatRateId),
              isNull(vatRates.deletedAt),
            )).limit(1);
            if (!selectedVatRate) {
              return res.status(400).json({ message: "Выбранная ставка НДС не найдена" });
            }
            updateData.vatRateId = selectedVatRate.id;
            updateData.vatRate = selectedVatRate.rate;
            updateData.vatRateAssigned = true;
            requireVatRateUnassigned = true;
          } else {
            delete updateData.vatRateId;
          }
        }

        if (bases !== undefined) {
          updateData.baseIds = Array.isArray(bases)
            ? bases.map((b: { baseId: string }) => b.baseId).filter(Boolean)
            : [];
        }

        if (services !== undefined) {
          updateData.services = Array.isArray(services)
            ? services.filter((s: any) => s.serviceType && s.serviceValue)
            : [];
        }

        // Handle supplier linking actions
        if (supplierLinkMode === "link" && linkedSupplierId) {
          // Check supplier is not already linked to another warehouse
          const targetSupplier = await storage.suppliers.getSupplier(linkedSupplierId);
          if (targetSupplier?.warehouseId && targetSupplier.warehouseId !== id) {
            return res.status(400).json({ message: "Этот поставщик уже привязан к другому складу" });
          }
          // Unlink old supplier if different
          const current = await storage.warehouses.getWarehouse(id);
          if (current?.supplierId && current.supplierId !== linkedSupplierId) {
            await storage.suppliers.updateSupplier(current.supplierId, {
              isWarehouse: false,
              warehouseId: null,
            });
          }
          updateData.supplierId = linkedSupplierId;
          await storage.suppliers.updateSupplier(linkedSupplierId, {
            isWarehouse: true,
            warehouseId: id,
          });
        } else if (supplierLinkMode === "unlink") {
          const current = await storage.warehouses.getWarehouse(id);
          if (current?.supplierId) {
            await storage.suppliers.updateSupplier(current.supplierId, {
              isWarehouse: false,
              warehouseId: null,
            });
          }
          updateData.supplierId = null;
          updateData.supplier1cConflictId = null;
        } else if (supplierLinkMode === "create" && newSupplierData) {
          // Unlink old supplier first
          const current = await storage.warehouses.getWarehouse(id);
          if (current?.supplierId) {
            await storage.suppliers.updateSupplier(current.supplierId, {
              isWarehouse: false,
              warehouseId: null,
            });
          }
          const warehouseBaseIds = updateData.baseIds || current?.baseIds || [];
          const supplier = await storage.suppliers.createSupplier({
            name: newSupplierData.name,
            fullName: newSupplierData.fullName || null,
            inn: newSupplierData.inn || null,
            baseIds: warehouseBaseIds,
            isWarehouse: true,
            warehouseId: id,
            isActive: true,
            createdById: req.session.userId,
          } as any);
          updateData.supplierId = supplier.id;
          updateData.supplier1cConflictId = null;
        }

        const item = await storage.warehouses.updateWarehouse(id, updateData, {
          requireVatRateUnassigned,
        });
        if (!item) {
          return res.status(404).json({ message: "Склад не найден" });
        }
        if (supplierLinkMode === "link" && linkedSupplierId) {
          await storage.warehouses.updateWarehouse(id, { supplier1cConflictId: null } as any);
        }
        SSEService.notifyEntityChanged("warehouses-crud", SSEService.extractClientId(req.headers["x-client-id"]));
        res.json(item);
      } catch (error) {
        if (error instanceof Error && error.message === "WAREHOUSE_VAT_RATE_ALREADY_ASSIGNED") {
          return res.status(409).json({
            message: "За время редактирования ставка НДС склада была закреплена. Обновите данные и повторите попытку",
          });
        }
        console.error("Warehouse update error:", error);
        res.status(500).json({ message: "Ошибка обновления склада" });
      }
    },
  );

  app.delete(
    "/api/warehouses/:id",
    requireAuth,
    requirePermission("warehouses", "delete"),
    protectWarehouseIntegrationFields,
    auditLog({
      entityType: ENTITY_TYPES.WAREHOUSE,
      operation: AUDIT_OPERATIONS.DELETE,
      getOldData: async (req) => {
        return await storage.warehouses.getWarehouse(req.params.id);
      },
    }),
    async (req, res) => {
      try {
        const id = req.params.id;

        const warehouse = await storage.warehouses.getWarehouse(id);

        if (!warehouse) {
          return res.status(404).json({ message: "Склад не найден" });
        }

        if (warehouse.supplierId) {
          try {
            await storage.suppliers.updateSupplier(warehouse.supplierId, {
              isWarehouse: false,
              warehouseId: null,
              storageCost: null,
            });
          } catch (supplierError) {
            console.error(
              "Error updating supplier during warehouse deletion:",
              supplierError,
            );
          }
        }

        await storage.warehouses.deleteWarehouse(
          id,
          req.session.userId ? String(req.session.userId) : undefined,
        );
        SSEService.notifyEntityChanged("warehouses-crud", SSEService.extractClientId(req.headers["x-client-id"]));
        res.json({ message: "Склад удален" });
      } catch (error: any) {
        console.error("Warehouse deletion error:", error);
        res
          .status(500)
          .json({
            message: "Ошибка удаления склада",
            error: error?.message || String(error),
          });
      }
    },
  );

  // ===== PIN WAREHOUSE =====
  app.patch(
    "/api/warehouses/:id/pin",
    requireAuth,
    requirePermission("warehouses", "edit"),
    auditLog({
      entityType: ENTITY_TYPES.WAREHOUSE,
      operation: AUDIT_OPERATIONS.UPDATE,
      getOldData: async (req) => storage.warehouses.getWarehouse(req.params.id),
      getNewData: async (req) => storage.warehouses.getWarehouse(req.params.id),
    }),
    async (req, res) => {
      try {
        const warehouseId = req.params.id;
        const { isPinned } = req.body;
        const userId = req.session.userId ? String(req.session.userId) : undefined;

        await db
          .update(warehouses)
          .set({
            isPinned: isPinned ?? true,
            updatedAt: sql`NOW()`,
            updatedById: userId,
          })
          .where(eq(warehouses.id, warehouseId));

        const updated = await storage.warehouses.getWarehouse(warehouseId);
        if (!updated) return res.status(404).json({ message: "Склад не найден" });
        SSEService.notifyEntityChanged("warehouses-crud", SSEService.extractClientId(req.headers["x-client-id"]));
        res.json(updated);
      } catch (error: any) {
        console.error("Pin warehouse error:", error);
        res.status(500).json({ message: "Ошибка закрепления склада", error: error.message });
      }
    },
  );

  // ===== SET LIMIT =====
  app.post(
    "/api/warehouses/:id/set-limit",
    requireAuth,
    requirePermission("warehouses", "edit"),
    auditLog({
      entityType: ENTITY_TYPES.WAREHOUSE,
      operation: AUDIT_OPERATIONS.UPDATE,
      getOldData: async (req) => storage.warehouses.getWarehouse(req.params.id),
      getNewData: async (req) => storage.warehouses.getWarehouse(req.params.id),
    }),
    async (req, res) => {
      try {
        const warehouseId = req.params.id;
        const inputSchema = z.object({
          limitVolumeTonnes: z
            .union([z.string(), z.number()])
            .nullable()
            .optional(),
          limitProductType: z.string().nullable().optional(),
        });
        const parsed = inputSchema.safeParse(req.body);
        if (!parsed.success) {
          return res.status(400).json({ message: "Неверные параметры лимита" });
        }
        if (parsed.data.limitVolumeTonnes === undefined) {
          return res.status(400).json({ message: "Не указан объём лимита" });
        }
        const rawLimit = parsed.data.limitVolumeTonnes;
        let limitVolumeTonnes: string | null;
        if (rawLimit === null) {
          limitVolumeTonnes = null;
        } else {
          const rawValue = String(rawLimit).trim();
          const numericValue = Number(rawValue);
          if (
            !/^\d+(?:\.\d{1,5})?$/.test(rawValue) ||
            !Number.isFinite(numericValue) ||
            numericValue < 0
          ) {
          return res.status(400).json({
            message: "Лимит должен быть неотрицательным числом с точностью до 5 знаков",
          });
          }
          limitVolumeTonnes = numericValue.toFixed(5);
        }
        const { limitProductType } = parsed.data;
        const hasLimit = limitVolumeTonnes != null;
        const userId = req.session.userId ? String(req.session.userId) : undefined;

        let limitExpiresAt: string | null = null;
        if (hasLimit) {
          const now = new Date();
          const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
          limitExpiresAt = format(nextMonth, "yyyy-MM-dd");
        }

        await db
          .update(warehouses)
          .set({
            limitVolumeTonnes,
            limitProductType: hasLimit
              ? limitProductType || PRODUCT_TYPE.KEROSENE
              : null,
            limitExpiresAt: limitExpiresAt,
            updatedAt: sql`NOW()`,
            updatedById: userId,
          })
          .where(eq(warehouses.id, warehouseId));

        const updated = await storage.warehouses.getWarehouse(warehouseId);
        if (!updated) return res.status(404).json({ message: "Склад не найден" });
        SSEService.notifyEntityChanged("warehouses-crud", SSEService.extractClientId(req.headers["x-client-id"]));
        res.json(updated);
      } catch (error: any) {
        console.error("Set limit error:", error);
        res.status(500).json({ message: "Ошибка установки лимита", error: error.message });
      }
    },
  );

  // ===== INVENTORY =====
  app.post(
    "/api/warehouses/:id/inventory",
    requireAuth,
    requirePermission("warehouses", "edit"),
    async (req, res) => {
      try {
        const warehouseId = req.params.id;
        const {
          productType,
          targetDate,
          targetBalanceTonnes,
          targetAverageCostPerTonne,
          nomenclatureId,
        } = req.body;
        const userId = req.session.userId ? String(req.session.userId) : undefined;

        const inventoryInput = z.object({
          productType: z.enum([PRODUCT_TYPE.KEROSENE, PRODUCT_TYPE.PVKJ]),
          targetDate: z.string().date(),
          targetBalanceTonnes: z.union([z.string(), z.number()]),
          targetAverageCostPerTonne: z.union([z.string(), z.number()]),
          nomenclatureId: z.string().uuid().nullable().optional(),
        }).safeParse({
          productType,
          targetDate,
          targetBalanceTonnes,
          targetAverageCostPerTonne,
          nomenclatureId,
        });
        if (!inventoryInput.success) {
          return res.status(400).json({ message: "Проверьте тип продукта, дату, количество и номенклатуру" });
        }
        if (inventoryInput.data.nomenclatureId) {
          const item = await storage.catalogs.getNomenclatureItem(inventoryInput.data.nomenclatureId);
          if (!isInventoryNomenclatureCompatible(item, inventoryInput.data.productType)) {
            return res.status(400).json({
              message: "Выбранная номенклатура должна относиться к типу продукта и иметь единицу измерения",
            });
          }
        }

        const balanceTonnes =
          inventoryInput.data.targetBalanceTonnes === undefined ||
          inventoryInput.data.targetBalanceTonnes === null ||
          String(inventoryInput.data.targetBalanceTonnes).trim() === ""
            ? Number.NaN
            : Number(inventoryInput.data.targetBalanceTonnes);
        const averageCostPerTonne =
          inventoryInput.data.targetAverageCostPerTonne === undefined ||
          inventoryInput.data.targetAverageCostPerTonne === null ||
          String(inventoryInput.data.targetAverageCostPerTonne).trim() === ""
            ? Number.NaN
            : Number(inventoryInput.data.targetAverageCostPerTonne);

        if (
          !Number.isFinite(balanceTonnes) ||
          !Number.isFinite(averageCostPerTonne) ||
          balanceTonnes < 0 ||
          averageCostPerTonne < 0
        ) {
          return res.status(400).json({ message: "Не указаны обязательные параметры" });
        }

        const result = await storage.warehouses.createInventoryTransaction({
          warehouseId,
          productType: inventoryInput.data.productType,
          targetDate: inventoryInput.data.targetDate,
          nomenclatureId: inventoryInput.data.nomenclatureId ?? null,
          targetBalanceTonnes: balanceTonnes,
          targetAverageCostPerTonne: averageCostPerTonne,
          userId,
        });

        const txDate = format(
          new Date(new Date(inventoryInput.data.targetDate).setHours(23, 59, 0, 0)),
          "yyyy-MM-dd'T'HH:mm:ss",
        );

        await RecalculationQueueService.addToQueue(
          warehouseId,
          inventoryInput.data.productType,
          txDate,
          userId,
          1,
        );

        res.json(result);
      } catch (error: any) {
        console.error("Inventory error:", error);
        res.status(500).json({ message: "Ошибка инвентаризации", error: error.message });
      }
    },
  );

  app.get(
    "/api/warehouses/:id/transactions",
    requireAuth,
    requirePermission("warehouses", "view"),
    async (req, res) => {
      try {
        const id = req.params.id;
        const limit = parseInt(req.query.limit as string) || 50;
        const offset = parseInt(req.query.offset as string) || 0;
        const result = await storage.warehouses.getWarehouseTransactions(
          id,
          limit,
          offset,
        );
        res.json({
          ...result,
          transactions: result.transactions,
        });
      } catch (error) {
        console.error("Error fetching transactions:", error);
        res.status(500).json({ message: "Ошибка получения транзакций склада" });
      }
    },
  );

  app.get(
    "/api/warehouses/:id/monthly-stats",
    requireAuth,
    requirePermission("warehouses", "view"),
    async (req, res) => {
      try {
        const id = req.params.id;
        const now = new Date();
        const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

        const stats = await storage.warehouses.getWarehouseMonthlyStats(
          id,
          startOfMonth,
        );
        res.json(stats);
      } catch (error) {
        console.error("Error calculating monthly stats:", error);
        res.status(500).json({ message: "Ошибка получения статистики склада" });
      }
    },
  );

  app.get(
    "/api/warehouses/:id/balance",
    requireAuth,
    requirePermission("warehouses", "view"),
    async (req, res) => {
      try {
        const id = req.params.id;
        const dateStr = req.query.date as string;
        const productType =
          (req.query.productType as string) || PRODUCT_TYPE.KEROSENE;
        if (!dateStr) {
          return res.status(400).json({ message: "Дата не указана" });
        }
        const date = new Date(dateStr);
        const balanceData = await storage.warehouses.getWarehouseBalanceAtDate(
          id,
          date,
          productType,
        );
        res.json(balanceData);
      } catch (error) {
        res.status(500).json({ message: "Ошибка получения остатка склада" });
      }
    },
  );

  app.get(
    "/api/warehouses/:id/equipment",
    requireAuth,
    requirePermission("warehouses", "view"),
    async (req, res) => {
      try {
        const id = req.params.id;
        const equipment = await storage.equipment.getEquipmentsByWarehouse(id);
        res.json(equipment);
      } catch (error: any) {
        console.error("Error fetching warehouse equipment:", error);
        res
          .status(500)
          .json({
            message: "Ошибка получения оборудования склада",
            error: error.message,
          });
      }
    },
  );

  // ============ USER WAREHOUSE ACCESS (admin) ============

  app.get(
    "/api/admin/users/:userId/warehouse-access",
    requireAuth,
    requirePermission("admin", "view"),
    async (req, res) => {
      try {
        const { userId } = req.params;
        const rows = await storage.warehouses.getUserWarehouseAccess(userId);
        res.json(rows.map((r) => r.warehouseId));
      } catch (error) {
        res.status(500).json({ message: "Ошибка получения доступа к складам" });
      }
    },
  );

  app.put(
    "/api/admin/users/:userId/warehouse-access",
    requireAuth,
    requirePermission("admin", "edit"),
    async (req, res) => {
      try {
        const { userId } = req.params;
        const schema = z.object({
          warehouseIds: z.array(z.string().uuid()),
        });
        const { warehouseIds } = schema.parse(req.body);
        await storage.warehouses.setUserWarehouseAccess(
          userId,
          warehouseIds,
          req.session.userId as unknown as string,
        );
        res.json({ message: "Доступ к складам обновлён" });
      } catch (error) {
        if (error instanceof z.ZodError) {
          return res.status(400).json({ message: error.errors[0].message });
        }
        res.status(500).json({ message: "Ошибка обновления доступа к складам" });
      }
    },
  );

  app.get("/api/warehouses/sse/events", (req, res) => {
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();

    if (!req.session.userId) {
      res.write('event: auth_error\ndata: {"message":"unauthorized"}\n\n');
      res.end();
      return;
    }

    res.write('data: {"type":"connected"}\n\n');

    const clientId = (req.query.clientId as string) || null;
    SSEService.register(res, clientId);

    req.on("close", () => {
      res.end();
    });
  });
}
