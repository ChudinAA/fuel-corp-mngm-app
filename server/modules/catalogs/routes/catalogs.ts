import type { Express, NextFunction, Request, Response } from "express";
import { storage } from "../../../storage";
import { requireAdministrator, requireAuth, requirePermission } from "../../../middleware/middleware";
import { auditLog } from "../../audit/middleware/audit-middleware";
import { AUDIT_OPERATIONS, ENTITY_TYPES } from "../../audit/entities/audit";
import {
  counterpartyContractBaseSchema,
  insertCounterpartyContractSchema,
  insertNomenclatureSchema,
  insertNomenclatureTypeSchema,
  insertUnitOfMeasureSchema,
} from "../entities";
import { z } from "zod";

const managed1cFields = ["id1c", "integrationStatus", "counterparty1cId", "counterpartyType", "parent1cId"];

function rejectManaged1cFields(req: Request, res: Response, next: NextFunction) {
  if (managed1cFields.some((field) => Object.prototype.hasOwnProperty.call(req.body ?? {}, field))) {
    return res.status(400).json({ message: "Поля синхронизации с 1С можно изменять только через API интеграции" });
  }
  next();
}

function allowOnlyUnlinkedForNonAdmin(getRecord: (id: string) => Promise<any>, linkedEditableFields: string[] = []) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = await storage.users.getUser(req.session.userId!);
      const role = user?.roleId ? await storage.roles.getRole(user.roleId) : null;
      if (role?.name === "Админ" || role?.name === "Ген.дир") return next();
      const record = await getRecord(req.params.id);
      if (record?.id1c) {
        if (linkedEditableFields.length === 0 || Object.keys(req.body ?? {}).length === 0) {
          return res.status(403).json({ message: "Связанную с 1С запись может менять или удалять только администратор" });
        }
        const disallowed = Object.keys(req.body ?? {}).filter((key) => !linkedEditableFields.includes(key));
        if (disallowed.length) {
          return res.status(403).json({ message: "Связанную с 1С запись может менять только администратор, кроме разрешённых локальных настроек" });
        }
      }
      next();
    } catch {
      res.status(500).json({ message: "Не удалось проверить связь записи с 1С" });
    }
  };
}

async function requireExactCatalogAdmin(req: Request, res: Response, next: NextFunction) {
  try {
    const user = await storage.users.getUser(req.session.userId!);
    const role = user?.roleId ? await storage.roles.getRole(user.roleId) : null;
    if (role?.name !== "Админ") {
      return res.status(403).json({ message: "Назначить тип продукта может только администратор" });
    }
    next();
  } catch {
    res.status(500).json({ message: "Не удалось проверить права администратора" });
  }
}

function rejectLinkedProductTypeChangeForNonAdmin(req: Request, res: Response, next: NextFunction) {
  void (async () => {
    try {
      if (!Object.prototype.hasOwnProperty.call(req.body ?? {}, "productType")) return next();
      const current = await storage.catalogs.getNomenclatureItem(req.params.id);
      if (!current?.id1c || req.body.productType === current.productType) return next();
      const user = await storage.users.getUser(req.session.userId!);
      const role = user?.roleId ? await storage.roles.getRole(user.roleId) : null;
      if (role?.name !== "Админ") {
        return res.status(403).json({ message: "Изменить тип продукта у связанной с 1С позиции может только администратор" });
      }
      next();
    } catch {
      res.status(500).json({ message: "Не удалось проверить права на изменение типа продукта" });
    }
  })();
}

const nomenclatureProductTypeSchema = z.object({
  productType: z.enum(["kerosene", "pvkj", "service"]),
}).strict();

type ContractPartyReference = {
  type: "supplier" | "buyer" | "carrier";
  id: string;
};

const contractNomenclatureInputSchema = z.array(z.object({
  nomenclatureId: z.string().uuid(),
  productType: z.enum(["kerosene", "pvkj", "service"]),
  isDefault: z.boolean().optional(),
})).max(500);

async function validateContractNomenclatureSelections(value: unknown) {
  const parsed = contractNomenclatureInputSchema.safeParse(value);
  if (!parsed.success) throw new z.ZodError(parsed.error.issues);
  const unique = new Set<string>();
  const defaultsByType = new Map<string, number>();
  for (const item of parsed.data) {
    const key = `${item.productType}:${item.nomenclatureId}`;
    if (unique.has(key)) throw new Error("Номенклатура не должна повторяться в одном типе продукта");
    unique.add(key);
    if (item.isDefault) defaultsByType.set(item.productType, (defaultsByType.get(item.productType) ?? 0) + 1);
    const record = await storage.catalogs.getNomenclatureItem(item.nomenclatureId);
    if (!record || record.productType !== item.productType || !record.unitId) {
      throw new Error("Выберите активную номенклатуру с единицей измерения для указанного типа продукта");
    }
  }
  if ([...defaultsByType.values()].some((count) => count > 1)) {
    throw new Error("Для каждого типа продукта можно выбрать только одну номенклатуру по умолчанию");
  }
  const countByType = new Map<string, number>();
  for (const item of parsed.data) countByType.set(item.productType, (countByType.get(item.productType) ?? 0) + 1);
  return parsed.data.map((item) => ({
    ...item,
    isDefault: item.isDefault === true || (countByType.get(item.productType) === 1),
  }));
}

function getContractPartyReference(contract: {
  supplierId?: string | null;
  buyerId?: string | null;
  carrierId?: string | null;
}): ContractPartyReference | null {
  if (contract.supplierId) return { type: "supplier", id: contract.supplierId };
  if (contract.buyerId) return { type: "buyer", id: contract.buyerId };
  if (contract.carrierId) return { type: "carrier", id: contract.carrierId };
  return null;
}

async function contractPartiesMatch(
  parent: { supplierId?: string | null; buyerId?: string | null; carrierId?: string | null },
  child: { supplierId?: string | null; buyerId?: string | null; carrierId?: string | null },
) {
  const parentParty = getContractPartyReference(parent);
  const childParty = getContractPartyReference(child);
  return Boolean(
    parentParty
    && childParty
    && parentParty.type === childParty.type
    && await storage.catalogs.counterpartyMatches(parentParty.type, parentParty.id, childParty.id),
  );
}

export function registerCatalogRoutes(app: Express) {
  const view = requirePermission("directories", "view");
  const create = requirePermission("directories", "create");
  const edit = requirePermission("directories", "edit");
  const remove = requirePermission("directories", "delete");

  app.get("/api/vat-rates", requireAuth, view, async (_req, res) => {
    const rates = await storage.catalogs.getVatRates();
    res.json(rates.map(({ id, id1c, name, rate, isDefault }) => ({
      id,
      id1c,
      name,
      rate,
      isDefault,
    })));
  });

  app.patch("/api/vat-rates/:id/default", requireAuth, edit, auditLog({
    entityType: ENTITY_TYPES.VAT_RATE,
    operation: AUDIT_OPERATIONS.UPDATE,
    getOldData: (req) => storage.catalogs.getVatRate(req.params.id),
    getNewData: (req) => req.body,
  }), async (req, res) => {
    const parsed = z.object({ isDefault: z.boolean() }).strict().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Укажите, является ли ставка значением по умолчанию" });
    const row = await storage.catalogs.setVatRateDefault(req.params.id, parsed.data.isDefault, req.session.userId);
    if (!row) return res.status(404).json({ message: "Ставка НДС не найдена" });
    res.json(row);
  });

  app.patch("/api/vat-rates/:id", requireAuth, requireAdministrator, auditLog({
    entityType: ENTITY_TYPES.VAT_RATE,
    operation: AUDIT_OPERATIONS.UPDATE,
    getOldData: (req) => storage.catalogs.getVatRate(req.params.id),
    getNewData: (req) => req.body,
  }), async (req, res) => {
    const parsed = z.object({
      name: z.string().trim().min(1).max(255).optional(),
      rate: z.number().finite().min(0).max(100).optional(),
    }).strict().refine((data) => Object.keys(data).length > 0, "Укажите наименование или ставку")
      .safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message });
    const row = await storage.catalogs.updateVatRate(req.params.id, {
      ...parsed.data,
      rate: parsed.data.rate === undefined ? undefined : String(parsed.data.rate),
      updatedById: req.session.userId,
    });
    if (!row) return res.status(404).json({ message: "Ставка НДС не найдена" });
    res.json(row);
  });

  app.get("/api/contracts", requireAuth, view, async (req, res) => {
    try {
      const contracts = await storage.catalogs.getContracts({
        supplierId: req.query.supplierId as string | undefined,
        buyerId: req.query.buyerId as string | undefined,
        carrierId: req.query.carrierId as string | undefined,
      });
      res.json(contracts);
    } catch (error) {
      console.error("Get contracts failed:", error);
      res.status(500).json({ message: "Не удалось загрузить договоры" });
    }
  });
  app.get("/api/contracts/page", requireAuth, view, async (req, res) => {
    const pagination = z.object({
      limit: z.coerce.number().int().min(1).max(100).default(100),
      offset: z.coerce.number().int().min(0).default(0),
      search: z.string().max(250).default(""),
      recordType: z.enum(["all", "contract", "appendix"]).default("all"),
      partyType: z.enum(["all", "supplier", "buyer", "carrier"]).default("all"),
      detailsFilter: z.enum(["all", "missing-number", "missing-date", "missing-either", "missing-both"]).default("all"),
    }).safeParse(req.query);
    if (!pagination.success) {
      return res.status(400).json({ message: "Укажите корректные параметры загрузки договоров" });
    }
    try {
      res.json(await storage.catalogs.getContractsPage(pagination.data));
    } catch (error) {
      console.error("Get contract page failed:", error);
      res.status(500).json({ message: "Не удалось загрузить договоры" });
    }
  });
  app.put("/api/contracts/apply-nomenclature-template", requireAuth, edit, requireAdministrator, auditLog({
    entityType: ENTITY_TYPES.CONTRACT,
    operation: AUDIT_OPERATIONS.UPDATE,
    getNewData: (req) => req.body,
  }), async (req, res) => {
    try {
      const parsed = z.object({
        isForeign: z.boolean(),
        nomenclatureSelections: contractNomenclatureInputSchema,
      }).strict().parse(req.body);
      const selections = await validateContractNomenclatureSelections(parsed.nomenclatureSelections);
      res.json(await storage.catalogs.applyContractNomenclatureTemplate(
        parsed.isForeign,
        selections,
        String(req.session.userId),
      ));
    } catch (error) {
      res.status(error instanceof z.ZodError ? 400 : 400).json({
        message: error instanceof Error ? error.message : "Не удалось применить шаблон номенклатуры",
      });
    }
  });
  app.put("/api/contracts/:id/nomenclature", requireAuth, edit,
    allowOnlyUnlinkedForNonAdmin((id) => storage.catalogs.getContract(id), ["nomenclatureSelections"]),
    auditLog({
      entityType: ENTITY_TYPES.CONTRACT,
      operation: AUDIT_OPERATIONS.UPDATE,
      getOldData: (req) => storage.catalogs.getContract(req.params.id),
      getNewData: (req) => req.body,
    }), async (req, res) => {
      try {
        const parsed = z.object({ nomenclatureSelections: contractNomenclatureInputSchema }).strict().parse(req.body);
        const contract = await storage.catalogs.getContract(req.params.id);
        if (!contract) return res.status(404).json({ message: "Договор не найден" });
        const selections = await validateContractNomenclatureSelections(parsed.nomenclatureSelections);
        await storage.catalogs.setContractNomenclature(req.params.id, selections, String(req.session.userId));
        const [updated] = await storage.catalogs.getContracts({ contractIds: [req.params.id] });
        res.json(updated);
      } catch (error) {
        res.status(400).json({ message: error instanceof Error ? error.message : "Не удалось сохранить номенклатуру договора" });
      }
    });
  app.post("/api/contracts", requireAuth, create, rejectManaged1cFields, auditLog({
    entityType: ENTITY_TYPES.CONTRACT,
    operation: AUDIT_OPERATIONS.CREATE,
    getNewData: (req) => req.body,
  }), async (req, res) => {
    try {
      const nomenclatureSelections = Object.prototype.hasOwnProperty.call(req.body ?? {}, "nomenclatureSelections")
        ? await validateContractNomenclatureSelections(req.body.nomenclatureSelections)
        : [];
      const data = insertCounterpartyContractSchema.parse({ ...req.body, createdById: req.session.userId });
      if (data.parentContractId) {
        const parent = await storage.catalogs.getContract(data.parentContractId);
        if (!parent || parent.parentContractId || !(await contractPartiesMatch(parent, data))) {
          return res.status(400).json({ message: "Приложение должно быть связано с основным договором того же контрагента" });
        }
        data.parent1cId = parent.id1c;
      }
      const created = await storage.catalogs.createContract(data);
      if (nomenclatureSelections.length) {
        await storage.catalogs.setContractNomenclature(created.id, nomenclatureSelections, String(req.session.userId));
      }
      const [item] = await storage.catalogs.getContracts({ contractIds: [created.id] });
      res.status(201).json(item);
    } catch (error: any) {
      res.status(error instanceof z.ZodError ? 400 : 500).json({ message: error instanceof z.ZodError ? error.errors[0]?.message : "Не удалось создать договор" });
    }
  });
  app.patch("/api/contracts/:id", requireAuth, edit, allowOnlyUnlinkedForNonAdmin((id) => storage.catalogs.getContract(id), ["isDefault", "nomenclatureSelections"]), rejectManaged1cFields, auditLog({
    entityType: ENTITY_TYPES.CONTRACT,
    operation: AUDIT_OPERATIONS.UPDATE,
    getOldData: (req) => storage.catalogs.getContract(req.params.id),
    getNewData: (req) => req.body,
  }), async (req, res) => {
    try {
      const nomenclatureSelections = Object.prototype.hasOwnProperty.call(req.body ?? {}, "nomenclatureSelections")
        ? await validateContractNomenclatureSelections(req.body.nomenclatureSelections)
        : undefined;
      const data = counterpartyContractBaseSchema.partial().parse({ ...req.body, updatedById: req.session.userId });
      const current = await storage.catalogs.getContract(req.params.id);
      if (!current) return res.status(404).json({ message: "Договор не найден" });
      if (current.parentContractId &&
          Object.prototype.hasOwnProperty.call(req.body ?? {}, "parentContractId") &&
          !req.body.parentContractId) {
        return res.status(400).json({ message: "Нельзя отвязать приложение от основного договора" });
      }
      const effective = { ...current, ...data };
      insertCounterpartyContractSchema.parse(effective);
      if (effective.parentContractId) {
        const parent = await storage.catalogs.getContract(effective.parentContractId);
        if (!parent || parent.id === req.params.id || parent.parentContractId || !(await contractPartiesMatch(parent, effective))) {
          return res.status(400).json({ message: "Приложение должно быть связано с основным договором того же контрагента" });
        }
        data.parent1cId = parent.id1c;
      } else if (Object.prototype.hasOwnProperty.call(data, "parentContractId")) {
        data.parent1cId = null;
      }
      const item = await storage.catalogs.updateContract(req.params.id, data);
      if (!item) return res.status(404).json({ message: "Договор не найден" });
      if (nomenclatureSelections !== undefined) {
        await storage.catalogs.setContractNomenclature(req.params.id, nomenclatureSelections, String(req.session.userId));
      }
      const [updated] = await storage.catalogs.getContracts({ contractIds: [req.params.id] });
      res.json(updated);
    } catch (error: any) {
      res.status(error instanceof z.ZodError ? 400 : 500).json({ message: error instanceof z.ZodError ? error.errors[0]?.message : "Не удалось обновить договор" });
    }
  });
  app.delete("/api/contracts/:id", requireAuth, remove, allowOnlyUnlinkedForNonAdmin((id) => storage.catalogs.getContract(id)), auditLog({
    entityType: ENTITY_TYPES.CONTRACT,
    operation: AUDIT_OPERATIONS.DELETE,
    getOldData: (req) => storage.catalogs.getContract(req.params.id),
  }), async (req, res) => {
    const item = await storage.catalogs.deleteContract(req.params.id, String(req.session.userId));
    if (!item) return res.status(404).json({ message: "Договор не найден" });
    res.json(item);
  });

  app.get("/api/nomenclature-types", requireAuth, view, async (_req, res) => res.json(await storage.catalogs.getNomenclatureTypes()));
  app.get("/api/units-of-measure", requireAuth, view, async (_req, res) => res.json(await storage.catalogs.getUnits()));
  app.get("/api/nomenclature", requireAuth, view, async (req, res) => {
    res.json(await storage.catalogs.getNomenclature(req.query.typeCode as string | undefined));
  });

  app.patch("/api/nomenclature/:id/product-type", requireAuth, requirePermission("directories", "edit"), requireExactCatalogAdmin, auditLog({
    entityType: ENTITY_TYPES.NOMENCLATURE,
    operation: AUDIT_OPERATIONS.UPDATE,
    getOldData: (req) => storage.catalogs.getNomenclatureItem(req.params.id),
    getNewData: (req) => req.body,
  }), async (req, res) => {
    const parsed = nomenclatureProductTypeSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Выберите тип продукта" });
    }
    const current = await storage.catalogs.getNomenclatureItem(req.params.id);
    if (!current) return res.status(404).json({ message: "Номенклатура не найдена" });
    if (!current.id1c) {
      return res.status(409).json({ message: "Тип продукта через эту форму можно назначить только позиции из 1С" });
    }
    try {
      const item = await storage.catalogs.updateNomenclature(req.params.id, parsed.data);
      if (!item) return res.status(404).json({ message: "Номенклатура не найдена" });
      res.json(item);
    } catch (error) {
      res.status(400).json({ message: error instanceof Error ? error.message : "Не удалось изменить тип продукта" });
    }
  });

  registerSimpleCatalog(app, {
    path: "/api/nomenclature-types",
    entityType: ENTITY_TYPES.NOMENCLATURE_TYPE,
    parse: insertNomenclatureTypeSchema,
    get: (id) => storage.catalogs.getNomenclatureType(id),
    guard: (id) => storage.catalogs.getNomenclatureType(id),
    create: (data) => storage.catalogs.createType(data),
    update: (id, data) => storage.catalogs.updateType(id, data),
    delete: (id, userId) => storage.catalogs.deleteType(id, userId),
  });
  registerSimpleCatalog(app, {
    path: "/api/units-of-measure",
    entityType: ENTITY_TYPES.UNIT_OF_MEASURE,
    parse: insertUnitOfMeasureSchema,
    get: (id) => storage.catalogs.getUnit(id),
    guard: (id) => storage.catalogs.getUnit(id),
    create: (data) => storage.catalogs.createUnit(data),
    update: (id, data) => storage.catalogs.updateUnit(id, data),
    delete: (id, userId) => storage.catalogs.deleteUnit(id, userId),
  });
  registerSimpleCatalog(app, {
    path: "/api/nomenclature",
    entityType: ENTITY_TYPES.NOMENCLATURE,
    parse: insertNomenclatureSchema,
    get: (id) => storage.catalogs.getNomenclatureItem(id),
    guard: (id) => storage.catalogs.getNomenclatureItem(id),
    create: (data) => storage.catalogs.createNomenclature(data),
    update: (id, data) => storage.catalogs.updateNomenclature(id, data),
    delete: (id, userId) => storage.catalogs.deleteNomenclature(id, userId),
    linkedEditableFields: ["isDefault"],
    beforeUpdate: [rejectLinkedProductTypeChangeForNonAdmin],
  });
}

function registerSimpleCatalog(app: Express, config: {
  path: string;
  entityType: any;
  parse: z.AnyZodObject;
  get: (id: string) => Promise<any>;
  guard: (id: string) => Promise<any>;
  create: (data: any) => Promise<any>;
  update: (id: string, data: any) => Promise<any>;
  delete: (id: string, userId: string) => Promise<any>;
  linkedEditableFields?: string[];
  beforeUpdate?: Array<(req: Request, res: Response, next: NextFunction) => void>;
}) {
  app.post(config.path, requireAuth, requirePermission("directories", "create"), rejectManaged1cFields, auditLog({
    entityType: config.entityType,
    operation: AUDIT_OPERATIONS.CREATE,
    getNewData: (req) => req.body,
  }), async (req, res) => {
    try {
      const data = config.parse.parse({ ...req.body, createdById: req.session.userId });
      res.status(201).json(await config.create(data));
    } catch (error: any) {
      const duplicateInternationalCode = error?.constraint === "units_of_measure_international_code_unique";
      res.status(error instanceof z.ZodError ? 400 : duplicateInternationalCode ? 409 : 500).json({
        message: error instanceof z.ZodError
          ? error.errors[0]?.message
          : duplicateInternationalCode
            ? "Международное сокращение уже используется другой единицей измерения"
            : "Не удалось создать запись справочника",
      });
    }
  });
  app.patch(`${config.path}/:id`, requireAuth, requirePermission("directories", "edit"), allowOnlyUnlinkedForNonAdmin(config.guard, config.linkedEditableFields), ...(config.beforeUpdate ?? []), rejectManaged1cFields, auditLog({
    entityType: config.entityType,
    operation: AUDIT_OPERATIONS.UPDATE,
    getOldData: (req) => config.get(req.params.id),
    getNewData: (req) => req.body,
  }), async (req, res) => {
    try {
      const data = config.parse.partial().parse({ ...req.body, updatedById: req.session.userId });
      const item = await config.update(req.params.id, data);
      if (!item) return res.status(404).json({ message: "Запись не найдена" });
      res.json(item);
    } catch (error: any) {
      const duplicateInternationalCode = error?.constraint === "units_of_measure_international_code_unique";
      res.status(error instanceof z.ZodError ? 400 : duplicateInternationalCode ? 409 : 500).json({
        message: error instanceof z.ZodError
          ? error.errors[0]?.message
          : duplicateInternationalCode
            ? "Международное сокращение уже используется другой единицей измерения"
            : "Не удалось обновить запись справочника",
      });
    }
  });
  app.delete(`${config.path}/:id`, requireAuth, requirePermission("directories", "delete"), allowOnlyUnlinkedForNonAdmin(config.guard), auditLog({
    entityType: config.entityType,
    operation: AUDIT_OPERATIONS.DELETE,
    getOldData: (req) => config.get(req.params.id),
  }), async (req, res) => {
    try {
      const item = await config.delete(req.params.id, String(req.session.userId));
      if (!item) return res.status(404).json({ message: "Запись не найдена" });
      res.json(item);
    } catch (error) {
      res.status(409).json({ message: error instanceof Error ? error.message : "Не удалось удалить запись" });
    }
  });
}
