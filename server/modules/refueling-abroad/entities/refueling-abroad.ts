import { sql, relations } from "drizzle-orm";
import {
  pgTable,
  text,
  decimal,
  date,
  boolean,
  timestamp,
  uuid,
  index,
  integer,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { users } from "../../users/entities/users";
import { suppliers } from "../../suppliers/entities/suppliers";
import { customers } from "../../customers/entities/customers";
import { prices } from "../../prices/entities/prices";
import { nomenclature } from "../../catalogs/entities/nomenclature";
import {
  storageCards,
  storageCardTransactions,
} from "../../storage-cards/entities/storage-cards";
import { exchangeRates } from "../../exchange-rates/entities/exchange-rates";
import { refuelingAbroadIntermediaries } from "./refueling-abroad-intermediaries";
import { bases } from "@shared/schema";
import { vatRates } from "../../catalogs/entities/vat-rates";

export const refuelingAbroad = pgTable(
  "refueling_abroad",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    refuelingDate: timestamp("refueling_date", { mode: "string" }),
    productType: text("product_type"),
    nomenclatureId: uuid("nomenclature_id").references(() => nomenclature.id),
    nomenclatureUnitCode: text("nomenclature_unit_code"),
    nomenclatureQuantity: decimal("nomenclature_quantity", { precision: 22, scale: 6 }),
    aircraftNumber: text("aircraft_number"),
    orderNumber: text("order_number"),
    flightNumber: text("flight_number"),
    airport: text("airport"),
    country: text("country"),
    supplierId: uuid("supplier_id").references(() => suppliers.id),
    buyerId: uuid("buyer_id").references(() => customers.id),
    basisId: uuid("basis_id").references(() => bases.id),
    storageCardId: uuid("storage_card_id").references(() => storageCards.id),
    intermediaryId: uuid("intermediary_id").references(() => suppliers.id),
    intermediaryCommissionFormula: text("intermediary_commission_formula"),
    intermediaryCommissionUsd: decimal("intermediary_commission_usd", {
      precision: 15,
      scale: 6,
    }),
    intermediaryCommissionRub: decimal("intermediary_commission_rub", {
      precision: 15,
      scale: 2,
    }),
    quantityLiters: decimal("quantity_liters", { precision: 15, scale: 2 }),
    density: decimal("density", { precision: 6, scale: 4 }),
    quantityTonnes: decimal("quantity_tonnes", { precision: 18, scale: 5 }),
    inputMode: text("input_mode"),
    currency: text("currency").default("USD").notNull(),
    exchangeRateId: uuid("exchange_rate_id").references(() => exchangeRates.id),
    exchangeRateValue: decimal("exchange_rate_value", {
      precision: 15,
      scale: 6,
    }),
    transactionId: uuid("transaction_id").references(
      () => storageCardTransactions.id,
    ),
    purchaseExchangeRateId: uuid("purchase_exchange_rate_id").references(
      () => exchangeRates.id,
    ),
    purchaseExchangeRateValue: decimal("purchase_exchange_rate_value", {
      precision: 15,
      scale: 6,
    }),
    saleExchangeRateId: uuid("sale_exchange_rate_id").references(
      () => exchangeRates.id,
    ),
    saleExchangeRateValue: decimal("sale_exchange_rate_value", {
      precision: 15,
      scale: 6,
    }),
    saleExchangeRateDate: text("sale_exchange_rate_date"),
    purchaseExchangeRateDate: text("purchase_exchange_rate_date"),
    purchasePriceUsdPerTonne: decimal("purchase_price_usd_per_tonne", {
      precision: 22,
      scale: 6,
    }),
    purchasePriceRubPerTonne: decimal("purchase_price_rub_per_tonne", {
      precision: 22,
      scale: 6,
    }),
    purchasePriceId: uuid("purchase_price_id").references(() => prices.id),
    purchasePriceIndex: integer("purchase_price_index").default(0),
    purchaseVatRateId: uuid("purchase_vat_rate_id").references(() => vatRates.id),
    purchaseVatRate: decimal("purchase_vat_rate", { precision: 8, scale: 4 }),
    purchaseVatAmountUsd: decimal("purchase_vat_amount_usd", { precision: 15, scale: 2 }),
    purchaseVatAmountRub: decimal("purchase_vat_amount_rub", { precision: 15, scale: 2 }),
    salePriceUsdPerTonne: decimal("sale_price_usd_per_tonne", {
      precision: 22,
      scale: 6,
    }),
    salePriceRubPerTonne: decimal("sale_price_rub_per_tonne", {
      precision: 22,
      scale: 6,
    }),
    salePriceId: uuid("sale_price_id").references(() => prices.id),
    salePriceIndex: integer("sale_price_index").default(0),
    saleVatRateId: uuid("sale_vat_rate_id").references(() => vatRates.id),
    saleVatRate: decimal("sale_vat_rate", { precision: 8, scale: 4 }),
    saleVatAmountUsd: decimal("sale_vat_amount_usd", { precision: 15, scale: 2 }),
    saleVatAmountRub: decimal("sale_vat_amount_rub", { precision: 15, scale: 2 }),
    purchaseAmountUsd: decimal("purchase_amount_usd", {
      precision: 15,
      scale: 2,
    }),
    purchaseAmountRub: decimal("purchase_amount_rub", {
      precision: 15,
      scale: 2,
    }),
    saleAmountUsd: decimal("sale_amount_usd", { precision: 15, scale: 2 }),
    saleAmountRub: decimal("sale_amount_rub", { precision: 15, scale: 2 }),
    profitUsd: decimal("profit_usd", { precision: 15, scale: 2 }),
    profitRub: decimal("profit_rub", { precision: 15, scale: 2 }),
    bankCommissionUsd: decimal("bank_commission_usd", { precision: 15, scale: 6 }),
    bankCommissionRub: decimal("bank_commission_rub", { precision: 15, scale: 6 }),
    contractNumber: text("contract_number"),
    notes: text("notes"),
    isApproxVolume: boolean("is_approx_volume").default(false),
    purchasePriceModified: boolean("purchase_price_modified").default(false),
    createdAt: timestamp("created_at", { mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { mode: "string" }),
    createdById: uuid("created_by_id").references(() => users.id),
    updatedById: uuid("updated_by_id").references(() => users.id),
    deletedAt: timestamp("deleted_at", { mode: "string" }),
    deletedById: uuid("deleted_by_id").references(() => users.id),
    isDraft: boolean("is_draft").default(false).notNull(),
    needsTopUp: boolean("needs_top_up").default(false),
    buyerStorageCardId: uuid("buyer_storage_card_id").references(() => storageCards.id),
    buyerTransactionId: uuid("buyer_transaction_id").references(
      () => storageCardTransactions.id,
    ),
    rtNumber: text("rt_number"),
    currentCurrencyCode: text("current_currency_code"),
    currentCurrencyId: uuid("current_currency_id"),
    integration1cStatus: text("integration_1c_status"),
    integration1cVersion: integer("integration_1c_version").notNull().default(0),
    document1cNumber: text("document_1c_number"),
    document1cDate: date("document_1c_date"),
  },
  (table) => ({
    refuelingDateIdx: index("refueling_abroad_date_idx").on(
      table.refuelingDate,
    ),
    createdAtIdx: index("refueling_abroad_created_at_idx").on(table.createdAt),
    supplierIdx: index("refueling_abroad_supplier_idx").on(table.supplierId),
    buyerIdx: index("refueling_abroad_buyer_idx").on(table.buyerId),
    basisIdx: index("refueling_abroad_basis_idx").on(table.basisId),
    productTypeIdx: index("refueling_abroad_product_type_idx").on(
      table.productType,
    ),
    storageCardIdx: index("refueling_abroad_storage_card_idx").on(
      table.storageCardId,
    ),
    intermediaryIdx: index("refueling_abroad_intermediary_idx").on(
      table.intermediaryId,
    ),
    currencyIdx: index("refueling_abroad_currency_idx").on(table.currency),
    airportIdx: index("refueling_abroad_airport_idx").on(table.airport),
  }),
);

export const refuelingAbroadRelations = relations(
  refuelingAbroad,
  ({ one, many }) => ({
    supplier: one(suppliers, {
      fields: [refuelingAbroad.supplierId],
      references: [suppliers.id],
    }),
    buyer: one(customers, {
      fields: [refuelingAbroad.buyerId],
      references: [customers.id],
    }),
    basis: one(bases, {
      fields: [refuelingAbroad.basisId],
      references: [bases.id],
    }),
    storageCard: one(storageCards, {
      fields: [refuelingAbroad.storageCardId],
      references: [storageCards.id],
    }),
    transaction: one(storageCardTransactions, {
      fields: [refuelingAbroad.transactionId],
      references: [storageCardTransactions.id],
    }),
    intermediary: one(suppliers, {
      fields: [refuelingAbroad.intermediaryId],
      references: [suppliers.id],
      relationName: "intermediary",
    }),
    exchangeRate: one(exchangeRates, {
      fields: [refuelingAbroad.exchangeRateId],
      references: [exchangeRates.id],
    }),
    purchasePrice: one(prices, {
      fields: [refuelingAbroad.purchasePriceId],
      references: [prices.id],
    }),
    purchaseVatRateRecord: one(vatRates, {
      fields: [refuelingAbroad.purchaseVatRateId],
      references: [vatRates.id],
      relationName: "refuelingAbroadPurchaseVatRate",
    }),
    salePrice: one(prices, {
      fields: [refuelingAbroad.salePriceId],
      references: [prices.id],
    }),
    saleVatRateRecord: one(vatRates, {
      fields: [refuelingAbroad.saleVatRateId],
      references: [vatRates.id],
      relationName: "refuelingAbroadSaleVatRate",
    }),
    createdBy: one(users, {
      fields: [refuelingAbroad.createdById],
      references: [users.id],
    }),
    updatedBy: one(users, {
      fields: [refuelingAbroad.updatedById],
      references: [users.id],
    }),
    intermediaries: many(refuelingAbroadIntermediaries),
    buyerStorageCard: one(storageCards, {
      fields: [refuelingAbroad.buyerStorageCardId],
      references: [storageCards.id],
      relationName: "buyerStorageCard",
    }),
    buyerTransaction: one(storageCardTransactions, {
      fields: [refuelingAbroad.buyerTransactionId],
      references: [storageCardTransactions.id],
      relationName: "buyerTransaction",
    }),
  }),
);

export const insertRefuelingAbroadSchema = createInsertSchema(refuelingAbroad)
  .omit({
    id: true,
    createdAt: true,
    integration1cStatus: true,
    integration1cVersion: true,
    document1cNumber: true,
    document1cDate: true,
  })
  .extend({
    refuelingDate: z.string().nullable().optional(),
    productType: z.string().nullable().optional(),
    nomenclatureId: z.string().uuid().nullable().optional(),
    nomenclatureUnitCode: z.string().nullable().optional(),
    nomenclatureQuantity: z.number().nullable().optional(),
    supplierId: z.string().nullable().optional(),
    buyerId: z.string().nullable().optional(),
    basisId: z.string().nullable().optional(),
    storageCardId: z.string().nullable().optional(),
    intermediaryId: z.string().nullable().optional(),
    intermediaryCommissionFormula: z.string().nullable().optional(),
    intermediaryCommissionUsd: z.number().nullable().optional(),
    intermediaryCommissionRub: z.number().nullable().optional(),
    quantityLiters: z.number().nullable().optional(),
    density: z.number().nullable().optional(),
    quantityTonnes: z.number().nullable().optional(),
    inputMode: z.string().nullable().optional(),
    currency: z.string().default("USD"),
    exchangeRateId: z.string().nullable().optional(),
    exchangeRateValue: z.number().nullable().optional(),
    purchaseExchangeRateId: z.string().nullable().optional(),
    purchaseExchangeRateValue: z.number().nullable().optional(),
    saleExchangeRateId: z.string().nullable().optional(),
    saleExchangeRateValue: z.number().nullable().optional(),
    saleExchangeRateDate: z.string().nullable().optional(),
    purchaseExchangeRateDate: z.string().nullable().optional(),
    purchasePriceUsdPerTonne: z.number().nullable().optional(),
    purchasePriceRubPerTonne: z.number().nullable().optional(),
    purchasePriceId: z.string().nullable().optional(),
    purchasePriceIndex: z.number().nullable().optional(),
    purchaseVatRateId: z.string().uuid().nullable().optional(),
    purchaseVatRate: z.number().nullable().optional(),
    purchaseVatAmountUsd: z.number().nullable().optional(),
    purchaseVatAmountRub: z.number().nullable().optional(),
    salePriceUsdPerTonne: z.number().nullable().optional(),
    salePriceRubPerTonne: z.number().nullable().optional(),
    salePriceId: z.string().nullable().optional(),
    salePriceIndex: z.number().nullable().optional(),
    saleVatRateId: z.string().uuid().nullable().optional(),
    saleVatRate: z.number().nullable().optional(),
    saleVatAmountUsd: z.number().nullable().optional(),
    saleVatAmountRub: z.number().nullable().optional(),
    purchaseAmountUsd: z.number().nullable().optional(),
    purchaseAmountRub: z.number().nullable().optional(),
    saleAmountUsd: z.number().nullable().optional(),
    saleAmountRub: z.number().nullable().optional(),
    profitUsd: z.number().nullable().optional(),
    profitRub: z.number().nullable().optional(),
    bankCommissionUsd: z.number().nullable().optional(),
    bankCommissionRub: z.number().nullable().optional(),
    airport: z.string().nullable().optional(),
    country: z.string().nullable().optional(),
    contractNumber: z.string().nullable().optional(),
    notes: z.string().nullable().optional(),
    isApproxVolume: z.boolean().optional(),
    isDraft: z.boolean().default(false),
    needsTopUp: z.boolean().optional(),
    buyerStorageCardId: z.string().nullable().optional(),
    buyerTransactionId: z.string().nullable().optional(),
    rtNumber: z.string().nullable().optional(),
    currentCurrencyCode: z.string().nullable().optional(),
    currentCurrencyId: z.string().nullable().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (
      !data.isDraft &&
      data.inputMode === "liters" &&
      (data.quantityLiters ?? 0) > 0 &&
      (data.density === null ||
        data.density === undefined ||
        !Number.isFinite(data.density) ||
        data.density <= 0)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Плотность должна быть положительной для пересчёта в тонны",
        path: ["density"],
      });
    }

    if (!data.isDraft) {
      if (!data.refuelingDate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Дата заправки обязательна",
          path: ["refuelingDate"],
        });
      }
      if (!data.productType) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Тип продукта обязателен",
          path: ["productType"],
        });
      }
      if (!data.supplierId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Поставщик обязателен",
          path: ["supplierId"],
        });
      }
      if (!data.buyerId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Покупатель обязателен",
          path: ["buyerId"],
        });
      }
      if (data.quantityTonnes === undefined || data.quantityTonnes === null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Масса обязательна",
          path: ["quantityTonnes"],
        });
      }
    }
  });

export type RefuelingAbroad = typeof refuelingAbroad.$inferSelect;
export type InsertRefuelingAbroad = z.infer<typeof insertRefuelingAbroadSchema>;
