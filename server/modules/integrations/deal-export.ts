import { and, asc, eq, gt, inArray, isNull, or } from "drizzle-orm";
import { amountExcludingVat, amountOfStoredVat } from "@shared/vat";
import { db } from "../../db";
import {
  aircraftRefueling,
  counterparty1cMappings,
  counterpartyContracts,
  currencies,
  customers,
  nomenclature,
  nomenclatureTypes,
  opt,
  prices,
  refuelingAbroad,
  suppliers,
  vatRates,
  warehouses,
} from "@shared/schema";

export type OneCDealKind = "opt" | "refueling" | "lik_refueling" | "abroad";
export type OneCDealStatus = "exported" | "posted" | null;

type DealRow = Record<string, any> & {
  id: string;
  supplierId?: string | null;
  buyerId?: string | null;
  warehouseId?: string | null;
  nomenclatureId?: string | null;
  purchasePriceId?: string | null;
  purchasePriceIndex?: number | null;
  salePriceId?: string | null;
  salePriceIndex?: number | null;
  purchaseVatRateId?: string | null;
  saleVatRateId?: string | null;
  integration1cStatus?: string | null;
  integration1cVersion?: number;
  document1cNumber?: string | null;
  document1cDate?: string | null;
};

type DealLookup = {
  missingIds: string[];
  validationIssues: string[];
  supplierId1c: string | null;
  buyerId1c: string | null;
  warehouseId1c: string | null;
  supplierContractId1c: string | null;
  buyerContractId1c: string | null;
  nomenclatureId1c: string | null;
  nomenclatureTypeId1c: string | null;
  purchaseVatRateId1c: string | null;
  saleVatRateId1c: string | null;
  purchaseCurrencyId1c: string | null;
  saleCurrencyId1c: string | null;
  purchaseVatRate: string | null;
  saleVatRate: string | null;
  purchasePrice: any;
  salePrice: any;
};

const dealTables = {
  opt,
  refueling: aircraftRefueling,
  lik_refueling: aircraftRefueling,
  abroad: refuelingAbroad,
} as const;

function unique(values: Array<string | null | undefined>): string[] {
  return [...new Set(values.filter((value): value is string => Boolean(value)))];
}

function id1cForParty(
  row: any | undefined,
  mappingType: "supplier" | "customer",
  mappings: Map<string, string>,
): string | null {
  if (!row) return null;
  return row.external1cId ?? (row.integrationMappingId
    ? mappings.get(`${mappingType}:${row.integrationMappingId}`) ?? null
    : null);
}

function amountWithoutVat(
  gross: unknown,
  savedVat: unknown,
  rate: unknown,
): number | null {
  if (gross === null || gross === undefined || gross === "") return null;
  const value = Number(gross);
  if (!Number.isFinite(value)) return null;
  return savedVat !== null && savedVat !== undefined && savedVat !== ""
    ? amountOfStoredVat(value, Number(savedVat))
    : amountExcludingVat(value, rate as number | string | null | undefined);
}

function hasPositiveNumber(value: unknown): boolean {
  const number = Number(value);
  return value !== null && value !== undefined && value !== "" &&
    Number.isFinite(number) && number > 0;
}

function isForeignIncomplete(deal: DealRow): boolean {
  return !hasPositiveNumber(deal.purchaseExchangeRateValue) ||
    !hasPositiveNumber(deal.saleExchangeRateValue);
}

export function getOneCDealTable(kind: OneCDealKind) {
  return dealTables[kind];
}

/**
 * Returns status diagnostics for list rows without changing the underlying deal.
 * Catalog lookups are batched so a page of deals does not issue one query per row.
 */
export async function getOneCDealReadiness(
  kind: OneCDealKind,
  deals: DealRow[],
  executor: any = db,
): Promise<Map<string, DealLookup & {
  status: "ready" | "missing_ids" | "invalid" | "exported" | "posted" | null;
}>> {
  const result = new Map<string, DealLookup & {
    status: "ready" | "missing_ids" | "invalid" | "exported" | "posted" | null;
  }>();
  if (deals.length === 0) return result;

  const supplierIds = unique(deals.map((deal) => deal.supplierId));
  const buyerIds = unique(deals.map((deal) => deal.buyerId));
  const dealWarehouseIds = unique(deals.map((deal) => deal.warehouseId));
  const priceIds = unique(deals.flatMap((deal) => [deal.purchasePriceId, deal.salePriceId]));
  const directNomenclatureIds = unique(deals.map((deal) => deal.nomenclatureId));
  const directVatIds = unique(deals.flatMap((deal) => [deal.purchaseVatRateId, deal.saleVatRateId]));

  const [supplierRows, buyerRows, priceRows, directWarehouses] =
    await Promise.all([
      supplierIds.length ? executor.select({
        id: suppliers.id, external1cId: suppliers.external1cId,
        integrationMappingId: suppliers.integrationMappingId, isWarehouse: suppliers.isWarehouse,
        warehouseId: suppliers.warehouseId, deletedAt: suppliers.deletedAt,
      }).from(suppliers).where(inArray(suppliers.id, supplierIds)) : [],
      buyerIds.length ? executor.select({
        id: customers.id, external1cId: customers.external1cId,
        integrationMappingId: customers.integrationMappingId, deletedAt: customers.deletedAt,
      }).from(customers).where(inArray(customers.id, buyerIds)) : [],
      priceIds.length ? executor.select().from(prices).where(inArray(prices.id, priceIds)) : [],
      dealWarehouseIds.length ? executor.select().from(warehouses)
        .where(inArray(warehouses.id, dealWarehouseIds)) : [],
    ]);

  const priceById = new Map((priceRows as any[]).map((row) => [row.id, row]));
  const supplierById = new Map((supplierRows as any[]).map((row) => [row.id, row]));
  const buyerById = new Map((buyerRows as any[]).map((row) => [row.id, row]));
  const warehouseById = new Map((directWarehouses as any[]).map((row) => [row.id, row]));
  const nomenclatureIds = unique([
    ...directNomenclatureIds,
    ...(priceRows as any[]).flatMap((row) => [row.nomenclatureId]),
  ]);
  const contractIds = unique((priceRows as any[]).map((row) => row.contractId));
  const currencyIds = unique((priceRows as any[]).map((row) => row.currencyId));
  const vatIds = unique([
    ...directVatIds,
    ...(priceRows as any[]).map((row) => row.vatRateId),
    ...(directWarehouses as any[]).map((row) => row.vatRateId),
  ]);
  const allWarehouseIds = unique([
    ...dealWarehouseIds,
    ...(supplierRows as any[]).map((row) => row.warehouseId),
  ]);
  const missingWarehouseIds = allWarehouseIds.filter((id) => !warehouseById.has(id));

  const hasWarehousePurchase = deals.some((deal) =>
    supplierById.get(deal.supplierId)?.isWarehouse &&
    !priceById.get(deal.purchasePriceId) &&
    (supplierById.get(deal.supplierId)?.warehouseId || deal.warehouseId),
  );
  const [
    contracts,
    currenciesRows,
    vatRows,
    nomenclatureRows,
    warehousesExtra,
    mappingRows,
    rubCurrencyRows,
  ] =
    await Promise.all([
      contractIds.length ? executor.select().from(counterpartyContracts)
        .where(inArray(counterpartyContracts.id, contractIds)) : [],
      currencyIds.length ? executor.select().from(currencies)
        .where(inArray(currencies.id, currencyIds)) : [],
      vatIds.length ? executor.select().from(vatRates).where(inArray(vatRates.id, vatIds)) : [],
      nomenclatureIds.length ? executor.select().from(nomenclature)
        .where(inArray(nomenclature.id, nomenclatureIds)) : [],
      missingWarehouseIds.length ? executor.select().from(warehouses)
        .where(inArray(warehouses.id, missingWarehouseIds)) : [],
      (() => {
        const mappingIds = unique([
          ...(supplierRows as any[]).map((row) => row.integrationMappingId),
          ...(buyerRows as any[]).map((row) => row.integrationMappingId),
        ]);
        return mappingIds.length
          ? executor.select().from(counterparty1cMappings)
            .where(inArray(counterparty1cMappings.id, mappingIds))
          : [];
      })(),
      hasWarehousePurchase
        ? executor.select().from(currencies)
          .where(and(eq(currencies.code, "RUB"), isNull(currencies.deletedAt)))
          .limit(1)
        : [],
    ]);

  const contractById = new Map((contracts as any[]).map((row) => [row.id, row]));
  const currencyById = new Map([
    ...(currenciesRows as any[]).map((row) => [row.id, row] as const),
    ...(rubCurrencyRows as any[]).map((row) => [row.id, row] as const),
  ]);
  const vatById = new Map((vatRows as any[]).map((row) => [row.id, row]));
  const nomenclatureById = new Map((nomenclatureRows as any[]).map((row) => [row.id, row]));
  const warehouseByIdExtended = new Map([
    ...warehouseById.entries(),
    ...(warehousesExtra as any[]).map((row) => [row.id, row] as const),
  ]);
  const mappingById = new Map((mappingRows as any[]).map((row) =>
    [`${row.entityType}:${row.id}`, row.external1cId] as const,
  ));
  const typeIds = unique((nomenclatureRows as any[]).map((row) => row.nomenclatureTypeId));
  const typeRows = typeIds.length
    ? await executor.select().from(nomenclatureTypes).where(inArray(nomenclatureTypes.id, typeIds))
    : [];
  const typeById = new Map((typeRows as any[]).map((row) => [row.id, row]));

  for (const deal of deals) {
    const missingIds: string[] = [];
    const validationIssues: string[] = [];
    const addMissing = (label: string, linked: unknown) => {
      if (!linked && !missingIds.includes(label)) missingIds.push(label);
    };
    const supplier = supplierById.get(deal.supplierId);
    const buyer = buyerById.get(deal.buyerId);
    const purchasePrice = priceById.get(deal.purchasePriceId);
    const salePrice = priceById.get(deal.salePriceId);
    const supplierWarehouseId = supplier?.isWarehouse
      ? supplier.warehouseId ?? deal.warehouseId ?? null
      : null;
    const supplierWarehouse = supplierWarehouseId
      ? warehouseByIdExtended.get(supplierWarehouseId)
      : undefined;
    const warehouseNeedsId = Boolean(
      supplier?.isWarehouse &&
      ["stationary_warehouse", "custodian_warehouse"].includes(supplierWarehouse?.warehouseType),
    );
    const warehousePurchase = Boolean(
      supplier?.isWarehouse && !purchasePrice && supplierWarehouseId && warehouseNeedsId,
    );
    const supplierId1c = warehousePurchase || supplier?.deletedAt
      ? null
      : id1cForParty(supplier, "supplier", mappingById);
    const buyerId1c = buyer?.deletedAt ? null : id1cForParty(buyer, "customer", mappingById);
    if (!warehousePurchase) addMissing("Поставщик", supplierId1c);
    addMissing("Покупатель", buyerId1c);

    const supplierContract = purchasePrice?.contractId
      ? contractById.get(purchasePrice.contractId) : undefined;
    const buyerContract = salePrice?.contractId
      ? contractById.get(salePrice.contractId) : undefined;
    const supplierContractId1c = supplierContract?.deletedAt ? null : supplierContract?.id1c ?? null;
    const buyerContractId1c = buyerContract?.deletedAt ? null : buyerContract?.id1c ?? null;
    if (!warehousePurchase) addMissing("Договор поставки", supplierContractId1c);
    addMissing("Договор покупателя", buyerContractId1c);

    const warehouseId1c = warehouseNeedsId && !supplierWarehouse?.deletedAt
      ? supplierWarehouse?.id1c ?? null
      : null;
    if (warehouseNeedsId) addMissing("Склад", warehouseId1c);

    const nomenclatureId = deal.nomenclatureId ??
      purchasePrice?.nomenclatureId ?? salePrice?.nomenclatureId ?? null;
    const nomenclatureRow = nomenclatureId ? nomenclatureById.get(nomenclatureId) : undefined;
    const nomenclatureType = nomenclatureRow?.nomenclatureTypeId
      ? typeById.get(nomenclatureRow.nomenclatureTypeId) : undefined;
    const nomenclatureId1c = nomenclatureRow?.deletedAt ? null : nomenclatureRow?.id1c ?? null;
    const nomenclatureTypeId1c = nomenclatureType?.deletedAt ? null : nomenclatureType?.id1c ?? null;
    addMissing("Номенклатура", nomenclatureId1c);
    addMissing("Тип номенклатуры", nomenclatureTypeId1c);

    const purchaseVatId = warehousePurchase
      ? (supplierWarehouse?.vatRateAssigned ? supplierWarehouse.vatRateId : null)
      : deal.purchaseVatRateId ?? purchasePrice?.vatRateId;
    const saleVatId = deal.saleVatRateId ?? salePrice?.vatRateId;
    const purchaseVat = purchaseVatId ? vatById.get(purchaseVatId) : undefined;
    const saleVat = saleVatId ? vatById.get(saleVatId) : undefined;
    const purchaseVatRateId1c = purchaseVat?.deletedAt ? null : purchaseVat?.id1c ?? null;
    const saleVatRateId1c = saleVat?.deletedAt ? null : saleVat?.id1c ?? null;
    addMissing("Ставка НДС (покупка)", purchaseVatRateId1c);
    addMissing("Ставка НДС (продажа)", saleVatRateId1c);

    const purchaseCurrencyId = warehousePurchase
      ? (rubCurrencyRows as any[])[0]?.id
      : purchasePrice?.currencyId;
    const purchaseCurrency = purchaseCurrencyId
      ? currencyById.get(purchaseCurrencyId) : undefined;
    const saleCurrency = salePrice?.currencyId
      ? currencyById.get(salePrice.currencyId) : undefined;
    const purchaseCurrencyId1c = purchaseCurrency?.deletedAt ? null : purchaseCurrency?.id1c ?? null;
    const saleCurrencyId1c = saleCurrency?.deletedAt ? null : saleCurrency?.id1c ?? null;
    addMissing("Валюта покупки", purchaseCurrencyId1c);
    addMissing("Валюта продажи", saleCurrencyId1c);

    if (!deal.refuelingDate && !deal.dealDate) validationIssues.push("Не указана дата сделки");
    if (!deal.nomenclatureUnitCode || !hasPositiveNumber(deal.nomenclatureQuantity)) {
      validationIssues.push("Не задано количество в единице номенклатуры");
    }
    if (!deal.supplierId || !deal.buyerId) validationIssues.push("Не выбраны поставщик и покупатель");
    if (
      (kind === "abroad" && (deal.purchaseAmountUsd == null || deal.saleAmountUsd == null)) ||
      (kind !== "abroad" && (deal.purchaseAmount == null || deal.saleAmount == null))
    ) validationIssues.push("Не рассчитаны цены покупки и продажи");
    if (kind === "abroad" && isForeignIncomplete(deal)) {
      validationIssues.push("Не завершена: отсутствует курс покупки или продажи");
    }
    if (kind !== "abroad" && (deal.isApproxVolume || deal.isPlannedDeal)) {
      validationIssues.push(deal.isApproxVolume ? "Указан примерный объём" : "Сделка планируемая");
    }

    let status: "ready" | "missing_ids" | "invalid" | "exported" | "posted" | null = null;
    if (deal.integration1cStatus === "posted") status = "posted";
    else if (deal.integration1cStatus === "exported") status = "exported";
    else if (deal.isDraft) status = null;
    else if (kind !== "abroad" && (deal.isApproxVolume || deal.isPlannedDeal)) status = null;
    else if (missingIds.length) status = "missing_ids";
    else if (kind === "abroad" && isForeignIncomplete(deal)) status = null;
    else if (validationIssues.length) status = "invalid";
    else status = "ready";

    result.set(deal.id, {
      missingIds,
      validationIssues,
      supplierId1c,
      buyerId1c,
      warehouseId1c,
      supplierContractId1c,
      buyerContractId1c,
      nomenclatureId1c,
      nomenclatureTypeId1c,
      purchaseVatRateId1c,
      saleVatRateId1c,
      purchaseCurrencyId1c,
      saleCurrencyId1c,
      purchaseVatRate: purchaseVat?.rate ?? null,
      saleVatRate: saleVat?.rate ?? null,
      purchasePrice,
      salePrice,
      status,
    });
  }
  return result;
}

export function withOneCDealReadiness<T extends DealRow>(
  deal: T,
  readiness: DealLookup & { status: "ready" | "missing_ids" | "invalid" | "exported" | "posted" | null },
) {
  return {
    ...deal,
    oneCExportStatus: readiness.status,
    oneCMissingEntities: readiness.missingIds,
    oneCValidationIssues: readiness.validationIssues,
    document1c: deal.document1cNumber
      ? { number: deal.document1cNumber, date: deal.document1cDate ?? null }
      : null,
  };
}

function dealAmounts(kind: OneCDealKind, deal: DealRow, purchaseRate: unknown, saleRate: unknown) {
  const purchaseGross = kind === "abroad" ? deal.purchaseAmountUsd : deal.purchaseAmount;
  const saleGross = kind === "abroad" ? deal.saleAmountUsd : deal.saleAmount;
  const purchaseVat = kind === "abroad" ? deal.purchaseVatAmountUsd : deal.purchaseVatAmount;
  const saleVat = kind === "abroad" ? deal.saleVatAmountUsd : deal.saleVatAmount;
  const purchaseNet = amountWithoutVat(purchaseGross, purchaseVat, purchaseRate);
  const saleNet = amountWithoutVat(saleGross, saleVat, saleRate);
  const quantity = Number(deal.nomenclatureQuantity);
  return {
    purchasePriceWithoutVat: purchaseNet === null || !(quantity > 0) ? null : purchaseNet / quantity,
    salePriceWithoutVat: saleNet === null || !(quantity > 0) ? null : saleNet / quantity,
  };
}

export function toOneCDealPayload(
  kind: OneCDealKind,
  deal: DealRow,
  lookup: DealLookup,
): Record<string, unknown> {
  const purchaseRate = deal.purchaseVatRate ?? lookup.purchaseVatRate;
  const saleRate = deal.saleVatRate ?? lookup.saleVatRate;
  const amounts = dealAmounts(kind, deal, purchaseRate, saleRate);
  const operationTypes = {
    opt: ["ОПТ", "opt"],
    refueling: ["Заправка ВС", "refueling"],
    lik_refueling: ["Заправка ВС ОП", "lik_refueling"],
    abroad: ["Заправка ВС Зарубеж", "abroad"],
  } as const;
  return {
    id_web: deal.id,
    operation_type: operationTypes[kind][0],
    operation_key: operationTypes[kind][1],
    deal_date: deal.dealDate ?? deal.refuelingDate ?? null,
    aircraft_number: deal.aircraftNumber ?? null,
    rt_number: deal.rtNumber ?? deal.orderNumber ?? null,
    supplier_id_1c: lookup.supplierId1c,
    supplier_contract_id_1c: lookup.supplierContractId1c,
    warehouse_id_1c: lookup.warehouseId1c,
    buyer_id_1c: lookup.buyerId1c,
    buyer_contract_id_1c: lookup.buyerContractId1c,
    nomenclature_id_1c: lookup.nomenclatureId1c,
    nomenclature_type_id_1c: lookup.nomenclatureTypeId1c,
    purchase_vat_rate_id_1c: lookup.purchaseVatRateId1c,
    purchase_currency_id_1c: lookup.purchaseCurrencyId1c,
    sale_vat_rate_id_1c: lookup.saleVatRateId1c,
    sale_currency_id_1c: lookup.saleCurrencyId1c,
    supplier_basis_id: deal.basisId ?? null,
    buyer_basis_id: deal.customerBasisId ?? null,
    purchase_price_without_vat: amounts.purchasePriceWithoutVat,
    sale_price_without_vat: amounts.salePriceWithoutVat,
    quantity: deal.nomenclatureQuantity ?? null,
    unit_code: deal.nomenclatureUnitCode ?? null,
    document_1c: deal.document1cNumber
      ? { number: deal.document1cNumber, date: deal.document1cDate ?? null }
      : null,
    deal_url: `https://avia-service.site/deal_id=${deal.id}`,
    version: deal.integration1cVersion ?? 0,
  };
}

export async function listOneCExportDeals(
  kind: OneCDealKind,
  limit: number,
  offset: number,
): Promise<{ items: Record<string, unknown>[]; count: number; limit: number; offset: number; has_more: boolean }> {
  const table = dealTables[kind];
  const dateColumn = kind === "opt" ? opt.dealDate : kind === "abroad"
    ? refuelingAbroad.refuelingDate : aircraftRefueling.refuelingDate;
  const conditions: any[] = [
    isNull((table as any).deletedAt),
    eq((table as any).isDraft, false),
    isNull((table as any).integration1cStatus),
  ];
  if (kind !== "abroad") {
    conditions.push(
      eq((table as any).isApproxVolume, false),
      eq((table as any).isPlannedDeal, false),
    );
    if (kind === "lik_refueling") {
      conditions.push(eq(aircraftRefueling.equipmentType, "lik"));
    } else if (kind === "refueling") {
      conditions.push(or(
        eq(aircraftRefueling.equipmentType, "common"),
        isNull(aircraftRefueling.equipmentType),
      ));
    }
  } else {
    conditions.push(
      gt(refuelingAbroad.purchaseExchangeRateValue, "0"),
      gt(refuelingAbroad.saleExchangeRateValue, "0"),
    );
  }

  const rows: Record<string, unknown>[] = [];
  let cursor = 0;
  const needed = offset + limit + 1;
  while (rows.length < needed) {
    const batch = await db.select().from(table as any)
      .where(and(...conditions))
      .orderBy(asc(dateColumn), asc((table as any).id))
      .limit(250)
      .offset(cursor) as DealRow[];
    if (batch.length === 0) break;
    cursor += batch.length;
    const readiness = await getOneCDealReadiness(kind, batch);
    for (const deal of batch) {
      const status = readiness.get(deal.id);
      if (status?.status === "ready") {
        rows.push(toOneCDealPayload(kind, deal as DealRow, status));
        if (rows.length >= needed) break;
      }
    }
    if (batch.length < 250) break;
  }

  const page = rows.slice(offset, offset + limit);
  return { items: page, count: page.length, limit, offset, has_more: rows.length > offset + limit };
}

export class OneCDealStatusError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly code: string,
  ) {
    super(message);
    this.name = "OneCDealStatusError";
  }
}

export async function applyOneCDealStatus(input: {
  kind: OneCDealKind;
  dealId: string;
  status: "exported" | "posted";
  version: number;
  documentNumber?: string;
  documentDate?: string;
}) {
  const table = dealTables[input.kind] as any;
  return db.transaction(async (tx) => {
    const [deal] = await tx.select().from(table)
      .where(and(eq(table.id, input.dealId), isNull(table.deletedAt)))
      .for("update")
      .limit(1) as DealRow[];
    if (!deal) {
      throw new OneCDealStatusError("Сделка не найдена", 404, "deal_not_found");
    }
    if ((deal.integration1cVersion ?? 0) !== input.version) {
      throw new OneCDealStatusError(
        "Сделка изменилась после выгрузки; запросите её повторно",
        409,
        "stale_deal_version",
      );
    }
    if (
      (input.kind === "lik_refueling" && deal.equipmentType !== "lik") ||
      (input.kind === "refueling" && deal.equipmentType === "lik")
    ) {
      throw new OneCDealStatusError("Тип сделки не соответствует URL запроса", 404, "deal_kind_mismatch");
    }

    if (input.status === "exported") {
      if (
        deal.integration1cStatus === "exported" &&
        deal.document1cNumber === input.documentNumber &&
        deal.document1cDate === input.documentDate
      ) return deal;
      if (deal.integration1cStatus === "posted") {
        throw new OneCDealStatusError("Проведённую сделку нельзя менять", 409, "deal_already_posted");
      }
      const readiness = await getOneCDealReadiness(input.kind, [deal], tx);
      const check = readiness.get(deal.id);
      if (check?.status !== "ready") {
        throw new OneCDealStatusError(
          "Сделка больше не готова к выгрузке",
          409,
          "deal_not_ready",
        );
      }
      if (!input.documentNumber || !input.documentDate) {
        throw new OneCDealStatusError(
          "Для статуса выгрузки укажите номер и дату документа 1С",
          400,
          "document_required",
        );
      }
    } else {
      if (deal.integration1cStatus === "posted") return deal;
      if (deal.integration1cStatus !== "exported") {
        throw new OneCDealStatusError(
          "Провести можно только сделку, ранее выгруженную в 1С",
          409,
          "deal_not_exported",
        );
      }
      if (
        input.documentNumber !== undefined &&
        (input.documentNumber !== deal.document1cNumber ||
          input.documentDate !== deal.document1cDate)
      ) {
        throw new OneCDealStatusError(
          "Документ 1С не совпадает с ранее сохранённым",
          409,
          "document_mismatch",
        );
      }
    }

    const [updated] = await tx.update(table).set({
      integration1cStatus: input.status,
      document1cNumber: input.documentNumber ?? deal.document1cNumber,
      document1cDate: input.documentDate ?? deal.document1cDate,
      updatedAt: new Date().toISOString(),
    }).where(eq(table.id, input.dealId)).returning();
    return updated;
  });
}

export async function markDealChangedForOneC(
  transaction: any,
  table: any,
  dealId: string,
) {
  const [current] = await transaction.select({
    id: table.id,
    integration1cStatus: table.integration1cStatus,
    integration1cVersion: table.integration1cVersion,
  }).from(table).where(eq(table.id, dealId)).for("update").limit(1);
  if (!current) return;
  if (current.integration1cStatus === "posted") {
    throw new OneCDealStatusError(
      "Сделка проведена в 1С и закрыта для изменений",
      409,
      "deal_locked_by_1c",
    );
  }
  await transaction.update(table).set({
    integration1cStatus: null,
    integration1cVersion: current.integration1cVersion + 1,
  }).where(eq(table.id, dealId));
}

export async function assertDealNotPosted(transaction: any, table: any, dealId: string) {
  const [current] = await transaction.select({
    integration1cStatus: table.integration1cStatus,
  }).from(table).where(eq(table.id, dealId)).for("update").limit(1);
  if (current?.integration1cStatus === "posted") {
    throw new OneCDealStatusError(
      "Сделка проведена в 1С и закрыта для изменений",
      409,
      "deal_locked_by_1c",
    );
  }
}
