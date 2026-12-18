import { sql, relations } from "drizzle-orm";
import {
  pgTable,
  text,
  integer,
  decimal,
  boolean,
  timestamp,
  uuid,
  index,
} from "drizzle-orm/pg-core";
import { z } from "zod";
import { users } from "../../users/entities/users";
import { nomenclature } from "../../catalogs/entities/nomenclature";
import { bases, suppliers, customers } from "@shared/schema";
import {
  logisticsCarriers,
  logisticsDeliveryLocations,
} from "../../logistics/entities/logistics";
import { prices } from "../../prices/entities/prices";
import { PRODUCT_TYPE } from "@shared/constants";
import { vatRates } from "../../catalogs/entities/vat-rates";

export const transportation = pgTable(
  "transportation",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    supplierId: uuid("supplier_id")
      .references(() => suppliers.id),
    buyerId: uuid("buyer_id")
      .notNull()
      .references(() => customers.id),
    dealDate: timestamp("deal_date", { mode: "string" }).notNull(),
    basis: text("basis"),
    customerBasis: text("customer_basis"),
    basisId: uuid("basis_id").references(() => bases.id),
    customerBasisId: uuid("customer_basis_id").references(() => bases.id),
    productType: text("product_type").default(PRODUCT_TYPE.KEROSENE),
    nomenclatureId: uuid("nomenclature_id").references(() => nomenclature.id),
    quantityLiters: decimal("quantity_liters", { precision: 15, scale: 2 }),
    density: decimal("density", { precision: 6, scale: 4 }),
    quantityTonnes: decimal("quantity_tonnes", { precision: 18, scale: 5 }),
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
    notes: text("notes"),
    isDraft: boolean("is_draft").default(false).notNull(),
    createdAt: timestamp("created_at", { mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { mode: "string" }),
    createdById: uuid("created_by_id").references(() => users.id),
    updatedById: uuid("updated_by_id").references(() => users.id),
    deletedAt: timestamp("deleted_at", { mode: "string" }),
    deletedById: uuid("deleted_by_id").references(() => users.id),
  },
  (table) => ({
    dealDateIdx: index("transportation_deal_date_idx").on(table.dealDate),
    createdAtIdx: index("transportation_created_at_idx").on(table.createdAt),
    supplierBasisIdx: index("transportation_supplier_basis_idx").on(
      table.supplierId,
      table.basisId,
    ),
  }),
);

export const transportationRelations = relations(transportation, ({ one }) => ({
  supplier: one(suppliers, {
    fields: [transportation.supplierId],
    references: [suppliers.id],
  }),
  buyer: one(customers, {
    fields: [transportation.buyerId],
    references: [customers.id],
  }),
  carrier: one(logisticsCarriers, {
    fields: [transportation.carrierId],
    references: [logisticsCarriers.id],
  }),
  deliveryLocation: one(logisticsDeliveryLocations, {
    fields: [transportation.deliveryLocationId],
    references: [logisticsDeliveryLocations.id],
  }),
  purchasePrice: one(prices, {
    fields: [transportation.purchasePriceId],
    references: [prices.id],
    relationName: "transportationPurchasePrice",
  }),
  salePrice: one(prices, {
    fields: [transportation.salePriceId],
    references: [prices.id],
    relationName: "transportationSalePrice",
  }),
  purchaseVatRateRecord: one(vatRates, {
    fields: [transportation.purchaseVatRateId],
    references: [vatRates.id],
    relationName: "transportationPurchaseVatRate",
  }),
  saleVatRateRecord: one(vatRates, {
    fields: [transportation.saleVatRateId],
    references: [vatRates.id],
    relationName: "transportationSaleVatRate",
  }),
  basis: one(bases, {
    fields: [transportation.basisId],
    references: [bases.id],
    relationName: "transportationBasis",
  }),
  customerBasis: one(bases, {
    fields: [transportation.customerBasisId],
    references: [bases.id],
    relationName: "transportationCustomerBasis",
  }),
  createdBy: one(users, {
    fields: [transportation.createdById],
    references: [users.id],
  }),
  updatedBy: one(users, {
    fields: [transportation.updatedById],
    references: [users.id],
  }),
}));

export const insertTransportationSchema = z
  .object({
    supplierId: z.string().nullable().optional(),
    buyerId: z.string().nullable().optional(),
    basis: z.string().nullable().optional(),
    customerBasis: z.string().nullable().optional(),
    basisId: z.string().nullable().optional(),
    customerBasisId: z.string().nullable().optional(),
    dealDate: z.string().nullable().optional(),
    productType: z.string().nullable().optional(),
    nomenclatureId: z.string().uuid().nullable().optional(),
    quantityLiters: z.number().nullable().optional(),
    density: z.number().nullable().optional(),
    quantityTonnes: z.number().nullable().optional(),
    inputMode: z.enum(["tonnes", "liters"]).nullable().optional(),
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
    notes: z.string().nullable().optional(),
    isDraft: z.boolean().default(false),
    createdById: z.string().nullable().optional(),
    updatedById: z.string().nullable().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (!data.isDraft) {
      if (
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
      const quantityTonnes = data.quantityTonnes;
      if (quantityTonnes === null || quantityTonnes === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Масса обязательна",
          path: ["quantityTonnes"],
        });
      } else if (!Number.isFinite(quantityTonnes) || quantityTonnes <= 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Масса должна быть больше нуля",
          path: ["quantityTonnes"],
        });
      }
    }
  });

export type Transportation = typeof transportation.$inferSelect;
export type InsertTransportation = z.infer<typeof insertTransportationSchema>;
