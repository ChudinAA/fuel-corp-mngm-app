import type { Express } from "express";
import { storage } from "../../../storage/index";
import {
  getOperationNomenclatureError,
  getOperationNomenclatureUpdateError,
} from "../../catalogs/nomenclature-validation";
import { withNomenclatureUnitSnapshot } from "../../catalogs/nomenclature-unit-snapshot";
import { insertAircraftRefuelingSchema } from "@shared/schema";
import { z } from "zod";
import { requireAuth, requirePermission, requireAnyPermission } from "../../../middleware/middleware";
import {
  auditLog,
  auditView,
  getAuditContext,
} from "../../audit/middleware/audit-middleware";
import { ENTITY_TYPES, AUDIT_OPERATIONS } from "../../audit/entities/audit";
import { AuditService } from "../../audit/services/audit-service";
import { SSEService } from "../../../services/sse-service";
import { OneCDealStatusError } from "../../integrations/deal-export";
import { formatTonnes } from "@shared/units";
import {
  RefuelingApiInputError,
  normalizeRefuelingInput,
} from "../refueling-input-validation";

const refuelingProductLabel = (type: string) =>
  type === "kerosene" ? "Керосин" : type === "pvkj" ? "ПВКЖ" : type === "service" ? "Услуга" : type;

const getOrderProductSummary = (deals: Array<{
  productType: string;
  quantityTonnes?: unknown;
}>) =>
  deals
    .map((deal) => {
      const quantityTonnes = Number(deal.quantityTonnes);
      return `${refuelingProductLabel(deal.productType)}${quantityTonnes ? ` — ${formatTonnes(quantityTonnes)} т` : ""}`;
    })
    .join(", ");

export function registerRefuelingOperationsRoutes(app: Express) {
  app.get(
    "/api/refueling",
    requireAuth,
    requireAnyPermission(["refueling", "lik-refueling"], "view"),
    async (req, res) => {
      try {
        const offset = parseInt(req.query.offset as string) || 0;
        const pageSize = parseInt(req.query.pageSize as string) || 100;
        const equipmentType = req.query.equipmentType as string | undefined;
        const search = req.query.search as string | undefined;

        const filters: Record<string, string[]> = {};
        Object.entries(req.query).forEach(([key, value]) => {
          if (key.startsWith("filter_") && typeof value === "string") {
            const columnId = key.replace("filter_", "");
            filters[columnId] = value.split(",").filter(Boolean);
          }
        });

        // Поддержка диапазона дат из фильтра
        const dateFrom = req.query.dateFrom as string | undefined;
        const dateTo = req.query.dateTo as string | undefined;
        if (dateFrom) filters["dateFrom"] = [dateFrom];
        if (dateTo) filters["dateTo"] = [dateTo];

        // For LIK refueling, get allowed warehouse IDs for the current user
        let allowedWarehouseIds: string[] | null = null;
        if (equipmentType === "lik") {
          allowedWarehouseIds =
            await storage.warehouses.getUserAllowedLikWarehouseIds(
              String(req.session.userId),
            );
        }

        const result = await (storage.aircraftRefueling as any).getRefuelings(
          offset,
          pageSize,
          equipmentType,
          search,
          filters,
          allowedWarehouseIds,
        );
        res.json(result);
      } catch (error) {
        console.error("Error loading aircraft refueling list:", error);
        res.status(500).json({
          message: "Не удалось загрузить список заправок ВС",
        });
      }
    }
  );

  app.get(
    "/api/refueling/filter-values",
    requireAuth,
    requireAnyPermission(["refueling", "lik-refueling"], "view"),
    async (req, res) => {
      try {
        const column = req.query.column as string;
        const q = (req.query.q as string) || "";
        const result = await (storage.aircraftRefueling as any).getFilterValues(column, q);
        res.json(result);
      } catch (err) {
        res.status(500).json([]);
      }
    }
  );

  app.get(
    "/api/refueling/contract-used/:priceId",
    requireAuth,
    requireAnyPermission(["refueling", "lik-refueling"], "view"),
    async (req, res) => {
      try {
        const { priceId } = req.params;
        const volume = await storage.aircraftRefueling.getUsedVolumeByPrice(priceId);
        res.json(volume);
      } catch (error) {
        console.error("Error getting used volume:", error);
        res.status(500).json({ message: "Ошибка получения использованного объема" });
      }
    }
  );

  app.get(
    "/api/refueling/contract-used-amount/:priceId",
    requireAuth,
    requireAnyPermission(["refueling", "lik-refueling"], "view"),
    async (req, res) => {
      try {
        const { priceId } = req.params;
        const usedAmount = await storage.aircraftRefueling.getUsedAmountByPrice(priceId);
        res.json({ usedAmount });
      } catch (error) {
        console.error("Error getting used amount:", error);
        res.status(500).json({ message: "Ошибка получения использованной суммы" });
      }
    }
  );

  app.get(
    "/api/refueling/:id",
    requireAuth,
    requireAnyPermission(["refueling", "lik-refueling"], "view"),
    async (req, res) => {
      const id = req.params.id;
      const item = await storage.aircraftRefueling.getRefueling(id);
      if (!item) {
        return res.status(404).json({ message: "Заправка не найдена" });
      }
      res.json(item);
    }
  );

  app.get(
    "/api/refueling/order/:id",
    requireAuth,
    requireAnyPermission(["refueling", "lik-refueling"], "view"),
    async (req, res) => {
      try {
        const deals = await storage.aircraftRefueling.getRefuelingOrder(req.params.id);
        if (!deals.length) {
          return res.status(404).json({ message: "Заказ заправки не найден" });
        }
        res.json(deals);
      } catch (error) {
        console.error("Error fetching refueling order:", error);
        res.status(500).json({ message: "Ошибка загрузки заказа заправки" });
      }
    },
  );

  app.post(
    "/api/refueling/check-duplicate",
    requireAuth,
    async (req, res) => {
      try {
        const isDuplicate = await storage.aircraftRefueling.checkDuplicate(
          normalizeRefuelingInput(req.body) as Parameters<
            typeof storage.aircraftRefueling.checkDuplicate
          >[0],
        );
        res.json({ isDuplicate });
      } catch (error) {
        if (error instanceof RefuelingApiInputError) {
          return res.status(400).json({ message: error.message });
        }
        console.error("Error checking duplicate refueling:", error);
        res.status(500).json({ message: "Ошибка проверки дубликата" });
      }
    }
  );

  app.post(
    "/api/refueling",
    requireAuth,
    requireAnyPermission(["refueling", "lik-refueling"], "create"),
    async (req, res) => {
      try {
        // For LIK refueling, check warehouse access
        if (req.body.equipmentType === "lik" && req.body.warehouseId) {
          const allowedWarehouseIds = await storage.warehouses.getUserAllowedLikWarehouseIds(
            String(req.session.userId),
          );
          if (allowedWarehouseIds !== null && !allowedWarehouseIds.includes(req.body.warehouseId)) {
            return res.status(403).json({ message: "Нет доступа к указанному складу" });
          }
        }

        const normalized = normalizeRefuelingInput(req.body);
        const unitSnapshot = await withNomenclatureUnitSnapshot(
          normalized as Parameters<typeof withNomenclatureUnitSnapshot>[0],
          (id) => storage.catalogs.getNomenclatureUnitInfo(id),
        );
        const data = insertAircraftRefuelingSchema.parse({
          ...unitSnapshot,
          createdById: String(req.session.userId),
        });
        const nomenclatureError = await getOperationNomenclatureError(
          data,
          (id) => storage.catalogs.getNomenclatureItem(id),
        );
        if (nomenclatureError) {
          return res.status(400).json({ message: nomenclatureError });
        }
        const item = await storage.aircraftRefueling.createRefueling(data);
        await AuditService.log({
          entityType: ENTITY_TYPES.AIRCRAFT_REFUELING,
          entityId: item.id,
          operation: AUDIT_OPERATIONS.CREATE,
          newData: item,
          context: (req as any).auditContext || getAuditContext(req),
          extraMeta: { orderProducts: getOrderProductSummary([item]) },
        });
        SSEService.notifyEntityChanged("refueling", SSEService.extractClientId(req.headers["x-client-id"]));
        res.status(201).json(item);
      } catch (error: any) {
        if (error instanceof RefuelingApiInputError) {
          return res.status(400).json({ message: error.message });
        }
        if (error instanceof z.ZodError) {
          return res.status(400).json({ message: error.errors[0].message });
        }
        console.error("Error creating refueling:", error?.message || error);
        res.status(500).json({ message: "Ошибка создания заправки" });
      }
    }
  );

  app.post(
    "/api/refueling/bulk",
    requireAuth,
    requireAnyPermission(["refueling", "lik-refueling"], "create"),
    async (req, res) => {
      try {
        const requestSchema = z.object({
          deals: z.array(z.record(z.any())).min(1).max(10),
        }).superRefine(({ deals }, context) => {
          const types = deals.map((deal) => deal.productType || "");
          if (
            types.some((type) => !["kerosene", "pvkj", "service"].includes(type)) ||
            types.filter((type) => type === "kerosene").length > 1 ||
            types.filter((type) => type === "pvkj").length > 1
          ) {
            context.addIssue({
              code: z.ZodIssueCode.custom,
              message: "В заказе может быть не более одной позиции керосина и ПВКЖ; услуг может быть несколько",
            });
          }
        });
        const { deals } = requestSchema.parse(req.body);
        const userId = String(req.session.userId);

        for (const deal of deals) {
          if (deal.equipmentType === "lik" && deal.warehouseId) {
            const allowedWarehouseIds =
              await storage.warehouses.getUserAllowedLikWarehouseIds(userId);
            if (
              allowedWarehouseIds !== null &&
              !allowedWarehouseIds.includes(deal.warehouseId)
            ) {
              return res
                .status(403)
                .json({ message: "Нет доступа к указанному складу" });
            }
          }
        }

        const validatedDeals = await Promise.all(deals.map(async (deal) => {
          const normalized = normalizeRefuelingInput(deal);
          const unitSnapshot = await withNomenclatureUnitSnapshot(
            normalized as Parameters<typeof withNomenclatureUnitSnapshot>[0],
            (id) => storage.catalogs.getNomenclatureUnitInfo(id),
          );
          return insertAircraftRefuelingSchema.parse({
            ...unitSnapshot,
            createdById: userId,
          });
        }));
        for (const deal of validatedDeals) {
          const nomenclatureError = await getOperationNomenclatureError(
            deal,
            (id) => storage.catalogs.getNomenclatureItem(id),
          );
          if (nomenclatureError) {
            return res.status(400).json({ message: nomenclatureError });
          }
        }
        const created = await storage.aircraftRefueling.createRefuelings(
          validatedDeals,
        );

        const context = (req as any).auditContext || getAuditContext(req);
        const productSummary = getOrderProductSummary(created);
        await Promise.all(
          created.map((item) =>
            AuditService.log({
              entityType: ENTITY_TYPES.AIRCRAFT_REFUELING,
              entityId: item.id,
              operation: AUDIT_OPERATIONS.CREATE,
              newData: item,
              context,
              extraMeta: { orderProducts: productSummary },
            }).catch((auditError) => {
              console.error("Error logging refueling order item audit:", auditError);
            }),
          ),
        );
        SSEService.notifyEntityChanged(
          "refueling",
          SSEService.extractClientId(req.headers["x-client-id"]),
        );
        res.status(201).json(created);
      } catch (error: any) {
        if (error instanceof RefuelingApiInputError) {
          return res.status(400).json({ message: error.message });
        }
        if (error instanceof z.ZodError) {
          return res.status(400).json({ message: error.errors[0].message });
        }
        console.error("Error creating refueling order:", error?.message || error);
        res.status(500).json({ message: "Ошибка создания заказа заправки" });
      }
    },
  );

  app.patch(
    "/api/refueling/:id",
    requireAuth,
    requireAnyPermission(["refueling", "lik-refueling"], "edit"),
    auditLog({
      entityType: ENTITY_TYPES.AIRCRAFT_REFUELING,
      operation: AUDIT_OPERATIONS.UPDATE,
      getOldData: async (req) => {
        const item = await storage.aircraftRefueling.getRefueling(req.params.id);
        return item;
      },
      getNewData: (req) => req.body,
    }),
    async (req, res) => {
      try {
        const id = req.params.id;
        const current = await storage.aircraftRefueling.getRefueling(id);
        if (!current) {
          return res.status(404).json({ message: "Заправка не найдена" });
        }

        // For LIK refueling, check warehouse access
        if (req.body.equipmentType === "lik" && req.body.warehouseId) {
          const allowedWarehouseIds = await storage.warehouses.getUserAllowedLikWarehouseIds(
            String(req.session.userId),
          );
          if (allowedWarehouseIds !== null && !allowedWarehouseIds.includes(req.body.warehouseId)) {
            return res.status(403).json({ message: "Нет доступа к указанному складу" });
          }
        }

        const normalized = normalizeRefuelingInput(req.body) as Record<
          string,
          unknown
        >;
        const nomenclatureError = await getOperationNomenclatureUpdateError(
          current,
          normalized,
          (nomenclatureId) =>
            storage.catalogs.getNomenclatureItem(nomenclatureId),
        );
        if (nomenclatureError) {
          return res.status(400).json({ message: nomenclatureError });
        }

        const unitSnapshot = await withNomenclatureUnitSnapshot(
          { ...current, ...normalized } as Parameters<typeof withNomenclatureUnitSnapshot>[0],
          (nomenclatureId) => storage.catalogs.getNomenclatureUnitInfo(nomenclatureId),
        );
        const item = await storage.aircraftRefueling.updateRefueling(id, {
          ...normalized,
          nomenclatureUnitCode: unitSnapshot.nomenclatureUnitCode,
          nomenclatureQuantity: unitSnapshot.nomenclatureQuantity,
          updatedById: req.session.userId,
        });
        if (!item) {
          return res.status(404).json({ message: "Заправка не найдена" });
        }
        SSEService.notifyEntityChanged("refueling", SSEService.extractClientId(req.headers["x-client-id"]));
        res.json(item);
      } catch (error) {
        if (error instanceof OneCDealStatusError) {
          return res.status(error.statusCode).json({ code: error.code, message: error.message });
        }
        if (error instanceof RefuelingApiInputError) {
          return res.status(400).json({ message: error.message });
        }
        console.error("Error updating refueling:", error);
        res.status(500).json({ message: "Ошибка обновления заправки" });
      }
    }
  );

  app.put(
    "/api/refueling/order/:id",
    requireAuth,
    requireAnyPermission(["refueling", "lik-refueling"], "edit"),
    async (req, res) => {
      try {
        const requestSchema = z.object({
          deals: z.array(z.record(z.any())).min(1).max(10),
        }).superRefine(({ deals }, context) => {
          const types = deals.map((deal) => deal.productType || "");
          if (
            types.some((type) => !["kerosene", "pvkj", "service"].includes(type)) ||
            types.filter((type) => type === "kerosene").length > 1 ||
            types.filter((type) => type === "pvkj").length > 1
          ) {
            context.addIssue({
              code: z.ZodIssueCode.custom,
              message: "В заказе может быть не более одной позиции керосина и ПВКЖ; услуг может быть несколько",
            });
          }
        });
        const { deals } = requestSchema.parse(req.body);
        const userId = String(req.session.userId);
        const existingDeals = await storage.aircraftRefueling.getRefuelingOrder(
          req.params.id,
        );
        for (const deal of deals) {
          if (deal.equipmentType === "lik" && deal.warehouseId) {
            const allowedWarehouseIds =
              await storage.warehouses.getUserAllowedLikWarehouseIds(userId);
            if (
              allowedWarehouseIds !== null &&
              !allowedWarehouseIds.includes(deal.warehouseId)
            ) {
              return res.status(403).json({ message: "Нет доступа к указанному складу" });
            }
          }
        }
        const validatedDeals = await Promise.all(deals.map(async (deal) => {
          const dealId = deal.id === undefined
            ? undefined
            : z.string().uuid().parse(deal.id);
          const { id: _dealId, ...dealFields } = deal;
          const normalized = normalizeRefuelingInput(dealFields);
          const existing = existingDeals.find((item) => item.id === dealId)
            ?? (deal.productType === "service" ? undefined : existingDeals.find(
              (item) => item.productType === deal.productType,
            ));
          const unitSnapshot = await withNomenclatureUnitSnapshot(
            { ...existing, ...normalized } as Parameters<typeof withNomenclatureUnitSnapshot>[0],
            (id) => storage.catalogs.getNomenclatureUnitInfo(id),
          );
          const validated = insertAircraftRefuelingSchema.parse({
            ...normalized,
            nomenclatureUnitCode: unitSnapshot.nomenclatureUnitCode,
            nomenclatureQuantity: unitSnapshot.nomenclatureQuantity,
            updatedById: userId,
          });
          return { ...validated, ...(dealId ? { id: dealId } : {}) };
        }));
        for (const deal of validatedDeals) {
          const existingDeal = existingDeals.find((existing) => existing.id === deal.id)
            ?? (deal.productType === "service" ? undefined : existingDeals.find(
              (existing) => existing.productType === deal.productType,
            ));
          const nomenclatureError =
            await getOperationNomenclatureUpdateError(
              existingDeal,
              deal,
              (id) => storage.catalogs.getNomenclatureItem(id),
            );
          if (nomenclatureError) {
            return res.status(400).json({ message: nomenclatureError });
          }
        }
        const { oldDeals, deals: savedDeals } =
          await storage.aircraftRefueling.updateRefuelingOrder(
            req.params.id,
            validatedDeals,
            userId,
          );
        const context = (req as any).auditContext || getAuditContext(req);
        const oldById = new Map(oldDeals.map((deal) => [deal.id, deal]));
        const newById = new Map(savedDeals.map((deal) => [deal.id, deal]));
        const productSummary = getOrderProductSummary(savedDeals);
        const previousProductSummary = getOrderProductSummary(oldDeals);

        await Promise.all([
          ...savedDeals.map((deal) => {
            const old = oldById.get(deal.id);
            return AuditService.log({
              entityType: ENTITY_TYPES.AIRCRAFT_REFUELING,
              entityId: deal.id,
              operation: old ? AUDIT_OPERATIONS.UPDATE : AUDIT_OPERATIONS.CREATE,
              oldData: old || undefined,
              newData: deal,
              context,
              extraMeta: { orderProducts: productSummary },
            });
          }),
          ...oldDeals
            .filter((deal) => !newById.has(deal.id))
            .map((deal) =>
              AuditService.log({
                entityType: ENTITY_TYPES.AIRCRAFT_REFUELING,
                entityId: deal.id,
                operation: AUDIT_OPERATIONS.DELETE,
                oldData: deal,
                context,
                extraMeta: { orderProducts: previousProductSummary },
              }),
            ),
        ]);
        SSEService.notifyEntityChanged("refueling", SSEService.extractClientId(req.headers["x-client-id"]));
        res.json(savedDeals);
      } catch (error: unknown) {
        if (error instanceof RefuelingApiInputError) {
          return res.status(400).json({ message: error.message });
        }
        if (error instanceof z.ZodError) {
          return res.status(400).json({ message: error.errors[0].message });
        }

        const expectedErrors = new Map<string, { status: number; message: string }>([
          ["Заказ должен содержать от одного до трёх продуктов", {
            status: 400,
            message: "Заказ должен содержать от одного до трёх продуктов",
          }],
          ["В заказе не должно быть повторяющихся или неизвестных продуктов", {
            status: 400,
            message: "В заказе не должно быть повторяющихся или неизвестных продуктов",
          }],
          ["Заказ заправки не найден", {
            status: 404,
            message: "Заказ заправки не найден",
          }],
          ["Заказ изменён другим пользователем. Обновите список и попробуйте снова", {
            status: 409,
            message: "Заказ изменён другим пользователем. Обновите список и попробуйте снова",
          }],
          ["Оборудование не найдено", {
            status: 409,
            message: "Оборудование заправки не найдено. Обновите данные и попробуйте снова.",
          }],
        ]);
        const errorMessage = error instanceof Error ? error.message : "";
        const expectedFailure =
          expectedErrors.get(errorMessage) ||
          (/^Warehouse .+ not found$/.test(errorMessage)
            ? {
                status: 409,
                message: "Склад заправки не найден. Обновите данные и попробуйте снова.",
              }
            : undefined);
        if (expectedFailure) {
          return res.status(expectedFailure.status).json({ message: expectedFailure.message });
        }

        if (error instanceof OneCDealStatusError) {
          return res.status(error.statusCode).json({ code: error.code, message: error.message });
        }
        console.error("Error updating refueling order:", error);
        return res.status(500).json({
          message: "Не удалось сохранить заказ заправки. Попробуйте снова.",
        });
      }
    },
  );

  app.delete(
    "/api/refueling/order/:id",
    requireAuth,
    requireAnyPermission(["refueling", "lik-refueling"], "delete"),
    async (req, res) => {
      try {
        const oldDeals = await storage.aircraftRefueling.deleteRefuelingOrder(
          req.params.id,
          String(req.session.userId),
        );
        if (!oldDeals.length) {
          return res.status(404).json({ message: "Заказ заправки не найден" });
        }
        const context = (req as any).auditContext || getAuditContext(req);
        const productSummary = getOrderProductSummary(oldDeals);
        await Promise.all(
          oldDeals.map((deal) =>
            AuditService.log({
              entityType: ENTITY_TYPES.AIRCRAFT_REFUELING,
              entityId: deal.id,
              operation: AUDIT_OPERATIONS.DELETE,
              oldData: deal,
              context,
              extraMeta: { orderProducts: productSummary },
            }),
          ),
        );
        SSEService.notifyEntityChanged("refueling", SSEService.extractClientId(req.headers["x-client-id"]));
        res.json({ message: "Заказ заправки удалён", deletedDeals: oldDeals.length });
      } catch (error: any) {
        if (error instanceof OneCDealStatusError) {
          return res.status(error.statusCode).json({ code: error.code, message: error.message });
        }
        console.error("Error deleting refueling order:", error?.message || error);
        res.status(500).json({ message: error?.message || "Ошибка удаления заказа заправки" });
      }
    },
  );

  app.delete(
    "/api/refueling/:id",
    requireAuth,
    requireAnyPermission(["refueling", "lik-refueling"], "delete"),
    async (req, res) => {
      try {
        const oldDeals = await storage.aircraftRefueling.deleteRefuelingOrder(
          req.params.id,
          String(req.session.userId),
        );
        if (!oldDeals.length) {
          return res.status(404).json({ message: "Заказ заправки не найден" });
        }
        const context = (req as any).auditContext || getAuditContext(req);
        const productSummary = getOrderProductSummary(oldDeals);
        await Promise.all(
          oldDeals.map((deal) =>
            AuditService.log({
              entityType: ENTITY_TYPES.AIRCRAFT_REFUELING,
              entityId: deal.id,
              operation: AUDIT_OPERATIONS.DELETE,
              oldData: deal,
              context,
              extraMeta: { orderProducts: productSummary },
            }),
          ),
        );
        SSEService.notifyEntityChanged("refueling", SSEService.extractClientId(req.headers["x-client-id"]));
        res.json({ message: "Заказ заправки удалён", deletedDeals: oldDeals.length });
      } catch (error: any) {
        if (error instanceof OneCDealStatusError) {
          return res.status(error.statusCode).json({ code: error.code, message: error.message });
        }
        console.error("Error deleting refueling:", error?.message || error);
        res.status(500).json({ message: error?.message || "Ошибка удаления заказа заправки" });
      }
    }
  );
}
