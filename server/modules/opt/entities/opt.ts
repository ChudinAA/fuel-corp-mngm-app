import { sql, relations } from "drizzle-orm";
import {
  pgTable,
  text,
  varchar,
  integer,
  decimal,
  date,
  boolean,
  timestamp,
  jsonb,
  serial,
  uuid,
  index,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { users } from "../../users/entities/users";
import { bases, suppliers } from "@shared/schema";
import { customers } from "@shared/schema";
import {
  warehouses,
  warehouseTransactions,
} from "../../warehouses/entities/warehouses";
import {
  logisticsCarriers,
  logisticsDeliveryLocations,
} from "../../logistics/entities/logistics";
import { prices } from "../../prices/entities/prices";
import { PRODUCT_TYPE } from "@shared/constants";
import { nomenclature } from "../../catalogs/entities/nomenclature";
import { vatRates } from "../../catalogs/entities/vat-rates";

export const opt = pgTable(
  "opt",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    supplierId: uuid("supplier_id")
      .notNull()
      .references(() => suppliers.id),
    buyerId: uuid("buyer_id")
      .notNull()
      .references(() => customers.id),
    warehouseId: uuid("warehouse_id").references(() => warehouses.id),
    transactionId: uuid("transaction_id").references(
      () => warehouseTransactions.id,
    ),
    dealDate: timestamp("deal_date", { mode: "string" }).notNull(),
    basis: text("basis"),
    customerBasis: text("customer_basis"),
    basisId: uuid("basis_id").references(() => bases.id),
    customerBasisId: uuid("customer_basis_id").references(() => bases.id),
    productType: text("product_type").default(PRODUCT_TYPE.KEROSENE),
    nomenclatureId: uuid("nomenclature_id").references(() => nomenclature.id),
    nomenclatureUnitCode: text("nomenclature_unit_code"),
    nomenclatureQuantity: decimal("nomenclature_quantity", { precision: 22, scale: 6 }),
    quantityLiters: decimal("quantity_liters", { precision: 15, scale: 2 }),
    density: decimal("density", { precision: 6, scale: 4 }),
    quantityTonnes: decimal("quantity_tonnes", {
      precision: 18,
      scale: 5,
    }),
    inputMode: text("input_mode"),
    purchasePricePerTonne: decimal("purchase_price_per_tonne", {
      precision: 22,
      scale: 6,
    }),
    purchasePriceId: uuid("purchase_price_id").references(() => prices.id),
    purchasePriceIndex: integer("purchase_price_index").default(0),
    purchaseVatRateId: uuid("purchase_vat_rate_id").references(() => vatRates.id),
    purchaseVatRate: decimal("purchase_vat_rate", { precision: 8, scale: 4 }),
    purchaseVatAmount: decimal("purchase_vat_amount", { precision: 15, scale: 2 }),
    salePricePerTonne: decimal("sale_price_per_tonne", {
      precision: 22,
      scale: 6,
    }),
    salePriceId: uuid("sale_price_id").references(() => prices.id),
    salePriceIndex: integer("sale_price_index").default(0),
    saleVatRateId: uuid("sale_vat_rate_id").references(() => vatRates.id),
    saleVatRate: decimal("sale_vat_rate", { precision: 8, scale: 4 }),
    saleVatAmount: decimal("sale_vat_amount", { precision: 15, scale: 2 }),
    purchaseAmount: decimal("purchase_amount", { precision: 15, scale: 2 }),
    saleAmount: decimal("sale_amount", { precision: 15, scale: 2 }),
    carrierId: uuid("carrier_id").references(() => logisticsCarriers.id),
    deliveryLocationId: uuid("delivery_location_id").references(
      () => logisticsDeliveryLocations.id,
    ),
    deliveryTariffPerTonne: decimal("delivery_tariff_per_tonne", {
      precision: 22,
      scale: 6,
    }),
    deliveryCost: decimal("delivery_cost", { precision: 15, scale: 2 }),
    profit: decimal("profit", { precision: 15, scale: 2 }),
    contractNumber: text("contract_number"),
    notes: text("notes"),
    isApproxVolume: boolean("is_approx_volume").default(false),
    isPlannedDeal: boolean("is_planned_deal").default(false),
    purchasePriceModified: boolean("purchase_price_modified").default(false),
    createdAt: timestamp("created_at", { mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { mode: "string" }),
    createdById: uuid("created_by_id").references(() => users.id),
    updatedById: uuid("updated_by_id").references(() => users.id),
    deletedAt: timestamp("deleted_at", { mode: "string" }),
    deletedById: uuid("deleted_by_id").references(() => users.id),
    isDraft: boolean("is_draft").default(false).notNull(),
    isNoDeliveryRequired: boolean("is_no_delivery_required").default(false).notNull(),
    integration1cStatus: text("integration_1c_status"),
    integration1cVersion: integer("integration_1c_version").notNull().default(0),
    document1cNumber: text("document_1c_number"),
    document1cDate: date("document_1c_date"),
  },
  (table) => ({
    dealDateIdx: index("opt_deal_date_idx").on(table.dealDate),
    createdAtIdx: index("opt_created_at_idx").on(table.createdAt),
    supplierBasisIdx: index("opt_supplier_basis_idx").on(
      table.supplierId,
      table.basis,
    ),
    buyerBasisIdx: index("opt_buyer_basis_idx").on(table.buyerId, table.basis),
    warehouseIdx: index("opt_warehouse_idx").on(table.warehouseId),
  }),
);

// ============ RELATIONS ============

export const optRelations = relations(opt, ({ one }) => ({
  supplier: one(suppliers, {
    fields: [opt.supplierId],
    references: [suppliers.id],
  }),
  buyer: one(customers, { fields: [opt.buyerId], references: [customers.id] }),
  warehouse: one(warehouses, {
    fields: [opt.warehouseId],
    references: [warehouses.id],
  }),
  transaction: one(warehouseTransactions, {
    fields: [opt.transactionId],
    references: [warehouseTransactions.id],
  }),
  carrier: one(logisticsCarriers, {
    fields: [opt.carrierId],
    references: [logisticsCarriers.id],
  }),
  deliveryLocation: one(logisticsDeliveryLocations, {
    fields: [opt.deliveryLocationId],
    references: [logisticsDeliveryLocations.id],
  }),
  purchasePrice: one(prices, {
    fields: [opt.purchasePriceId],
    references: [prices.id],
  }),
  purchaseVatRateRecord: one(vatRates, {
    fields: [opt.purchaseVatRateId],
    references: [vatRates.id],
    relationName: "optPurchaseVatRate",
  }),
  salePrice: one(prices, {
    fields: [opt.salePriceId],
    references: [prices.id],
  }),
  saleVatRateRecord: one(vatRates, {
    fields: [opt.saleVatRateId],
    references: [vatRates.id],
    relationName: "optSaleVatRate",
  }),
  basis: one(bases, { fields: [opt.basisId], references: [bases.id] }),
  customerBasis: one(bases, {
    fields: [opt.customerBasisId],
    references: [bases.id],
  }),
  createdBy: one(users, { fields: [opt.createdById], references: [users.id] }),
  updatedBy: one(users, { fields: [opt.updatedById], references: [users.id] }),
}));

// ============ INSERT SCHEMAS ============

const optInputSchema = z
  .object({
    supplierId: z.string().nullable().optional(),
    buyerId: z.string().nullable().optional(),
    warehouseId: z.string().nullable().optional(),
    basis: z.string().nullable().optional(),
    customerBasis: z.string().nullable().optional(),
    basisId: z.string().nullable().optional(),
    customerBasisId: z.string().nullable().optional(),
    dealDate: z.string().nullable().optional(),
    productType: z.string().nullable().optional(),
    nomenclatureId: z.string().uuid().nullable().optional(),
    nomenclatureUnitCode: z.string().nullable().optional(),
    nomenclatureQuantity: z.number().nullable().optional(),
    quantityLiters: z.number().nullable().optional(),
    density: z.number().nullable().optional(),
    quantityTonnes: z.number().nullable().optional(),
    inputMode: z.string().nullable().optional(),
    purchasePricePerTonne: z.number().nullable().optional(),
    purchasePriceId: z.string().nullable().optional(),
    purchasePriceIndex: z.number().nullable().optional(),
    purchaseVatRateId: z.string().uuid().nullable().optional(),
    purchaseVatRate: z.number().nullable().optional(),
    purchaseVatAmount: z.number().nullable().optional(),
    salePricePerTonne: z.number().nullable().optional(),
    salePriceId: z.string().nullable().optional(),
    salePriceIndex: z.number().nullable().optional(),
    saleVatRateId: z.string().uuid().nullable().optional(),
    saleVatRate: z.number().nullable().optional(),
    saleVatAmount: z.number().nullable().optional(),
    purchaseAmount: z.number().nullable().optional(),
    saleAmount: z.number().nullable().optional(),
    carrierId: z.string().nullable().optional(),
    deliveryLocationId: z.string().nullable().optional(),
    deliveryTariffPerTonne: z.number().nullable().optional(),
    deliveryCost: z.number().nullable().optional(),
    profit: z.number().nullable().optional(),
    contractNumber: z.string().nullable().optional(),
    notes: z.string().nullable().optional(),
    isApproxVolume: z.boolean().optional(),
    isPlannedDeal: z.boolean().optional(),
    isDraft: z.boolean().default(false),
    isNoDeliveryRequired: z.boolean().optional(),
    createdById: z.string().nullable().optional(),
    updatedById: z.string().nullable().optional(),
  })
  .strict();

export const insertOptSchema = optInputSchema.superRefine((data, ctx) => {
    if (!data.isDraft) {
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
      if (!data.productType) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Тип продукта обязателен",
          path: ["productType"],
        });
      }
      if (!data.dealDate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Дата сделки обязательна",
          path: ["dealDate"],
        });
      }
      if (data.quantityTonnes === undefined || data.quantityTonnes === null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Количество (т) обязательно",
          path: ["quantityTonnes"],
        });
      }
    }
  });

export const updateOptSchema = optInputSchema.partial().strict();

// ============ TYPES ============

export type Opt = typeof opt.$inferSelect;
export type InsertOpt = z.infer<typeof insertOptSchema>;
