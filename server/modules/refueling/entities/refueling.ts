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
import {
  bases,
  equipments,
  equipmentTransactions,
  suppliers,
} from "@shared/schema";
import { customers } from "@shared/schema";
import {
  warehouses,
  warehouseTransactions,
} from "../../warehouses/entities/warehouses";
import { prices } from "../../prices/entities/prices";
import { nomenclature } from "../../catalogs/entities/nomenclature";
import { vatRates } from "../../catalogs/entities/vat-rates";

export const aircraftRefueling = pgTable(
  "aircraft_refueling",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    refuelingDate: timestamp("refueling_date", { mode: "string" }).notNull(),
    productType: text("product_type").notNull(),
    nomenclatureId: uuid("nomenclature_id").references(() => nomenclature.id),
    nomenclatureUnitCode: text("nomenclature_unit_code"),
    nomenclatureQuantity: decimal("nomenclature_quantity", { precision: 22, scale: 6 }),
    aircraftNumber: text("aircraft_number"),
    orderNumber: text("order_number"),
    refuelingOrderId: uuid("refueling_order_id"),
    flightNumber: text("flight_number"),
    supplierId: uuid("supplier_id")
      .notNull()
      .references(() => suppliers.id),
    basis: text("basis"),
    customerBasis: text("customer_basis"),
    basisId: uuid("basis_id").references(() => bases.id),
    customerBasisId: uuid("customer_basis_id").references(() => bases.id),
    buyerId: uuid("buyer_id")
      .notNull()
      .references(() => customers.id),
    warehouseId: uuid("warehouse_id").references(() => warehouses.id),
    transactionId: uuid("transaction_id").references(
      () => warehouseTransactions.id,
    ),
    equipmentId: uuid("equipment_id").references(() => equipments.id),
    equipmentTransactionId: uuid("equipment_transaction_id").references(
      () => equipmentTransactions.id,
    ),
    equipmentType: text("equipment_type").default("common"),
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
    agentFee: decimal("agent_fee", { precision: 15, scale: 6 }),
    agentFeeRatePerTonne: decimal("agent_fee_rate_per_tonne", {
      precision: 22,
      scale: 6,
    }),
    isAgentFeeEnabled: boolean("is_agent_fee_enabled").default(true),
    otherServiceFee: decimal("other_service_fee", { precision: 15, scale: 2 }),
    otherServiceName: text("other_service_name"),
    otherServiceType: text("other_service_type"),
    otherServiceQuantity: decimal("other_service_quantity", { precision: 15, scale: 4 }),
    isOtherServiceEnabled: boolean("is_other_service_enabled").default(true),
    profit: decimal("profit", { precision: 15, scale: 2 }),
    contractNumber: text("contract_number"),
    notes: text("notes"),
    isPriceRecharge: boolean("is_price_recharge").default(false),
    isPvkjRecharge: boolean("is_pvkj_recharge").default(false),
    setSalePriceZero: boolean("set_sale_price_zero").default(false),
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
    integration1cStatus: text("integration_1c_status"),
    integration1cVersion: integer("integration_1c_version").notNull().default(0),
    document1cNumber: text("document_1c_number"),
    document1cDate: date("document_1c_date"),
  },
  (table) => ({
    refuelingDateIdx: index("aircraft_refueling_date_idx").on(
      table.refuelingDate,
    ),
    createdAtIdx: index("aircraft_refueling_created_at_idx").on(
      table.createdAt,
    ),
    supplierBasisIdx: index("aircraft_refueling_supplier_basis_idx").on(
      table.supplierId,
      table.basis,
    ),
    buyerBasisIdx: index("aircraft_refueling_buyer_basis_idx").on(
      table.buyerId,
      table.basis,
    ),
    productTypeIdx: index("aircraft_refueling_product_type_idx").on(
      table.productType,
    ),
    warehouseIdx: index("aircraft_refueling_warehouse_idx").on(
      table.warehouseId,
    ),
    equipmentIdx: index("aircraft_refueling_equipment_idx").on(
      table.equipmentId,
    ),
    refuelingOrderIdx: index("aircraft_refueling_order_idx").on(
      table.refuelingOrderId,
    ),
  }),
);

// ============ RELATIONS ============

export const aircraftRefuelingRelations = relations(
  aircraftRefueling,
  ({ one }) => ({
    supplier: one(suppliers, {
      fields: [aircraftRefueling.supplierId],
      references: [suppliers.id],
    }),
    buyer: one(customers, {
      fields: [aircraftRefueling.buyerId],
      references: [customers.id],
    }),
    warehouse: one(warehouses, {
      fields: [aircraftRefueling.warehouseId],
      references: [warehouses.id],
    }),
    transaction: one(warehouseTransactions, {
      fields: [aircraftRefueling.transactionId],
      references: [warehouseTransactions.id],
    }),
    equipment: one(equipments, {
      fields: [aircraftRefueling.equipmentId],
      references: [equipments.id],
    }),
    equipmentTransaction: one(equipmentTransactions, {
      fields: [aircraftRefueling.equipmentTransactionId],
      references: [equipmentTransactions.id],
    }),
    purchasePrice: one(prices, {
      fields: [aircraftRefueling.purchasePriceId],
      references: [prices.id],
    }),
    purchaseVatRateRecord: one(vatRates, {
      fields: [aircraftRefueling.purchaseVatRateId],
      references: [vatRates.id],
      relationName: "refuelingPurchaseVatRate",
    }),
    salePrice: one(prices, {
      fields: [aircraftRefueling.salePriceId],
      references: [prices.id],
    }),
    saleVatRateRecord: one(vatRates, {
      fields: [aircraftRefueling.saleVatRateId],
      references: [vatRates.id],
      relationName: "refuelingSaleVatRate",
    }),
    basis: one(bases, {
      fields: [aircraftRefueling.basisId],
      references: [bases.id],
    }),
    customerBasis: one(bases, {
      fields: [aircraftRefueling.customerBasisId],
      references: [bases.id],
    }),
    createdBy: one(users, {
      fields: [aircraftRefueling.createdById],
      references: [users.id],
    }),
    updatedBy: one(users, {
      fields: [aircraftRefueling.updatedById],
      references: [users.id],
    }),
  }),
);

// ============ INSERT SCHEMAS ============

export const insertAircraftRefuelingSchema = createInsertSchema(
  aircraftRefueling,
)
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
    agentFee: z.number().nullable().optional(),
    agentFeeRatePerTonne: z.number().nullable().optional(),
    isAgentFeeEnabled: z.boolean().optional(),
    otherServiceFee: z.number().nullable().optional(),
    otherServiceName: z.string().nullable().optional(),
    otherServiceType: z.string().nullable().optional(),
    otherServiceQuantity: z.number().nullable().optional(),
    isOtherServiceEnabled: z.boolean().optional(),
    profit: z.number().nullable().optional(),
    contractNumber: z.string().nullable().optional(),
    notes: z.string().nullable().optional(),
    isPriceRecharge: z.boolean().optional(),
    isPvkjRecharge: z.boolean().optional(),
    setSalePriceZero: z.boolean().optional(),
    isApproxVolume: z.boolean().optional(),
    isPlannedDeal: z.boolean().optional(),
    isDraft: z.boolean().default(false),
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
      if (
        data.quantityTonnes === undefined ||
        data.quantityTonnes === null
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Масса обязательна",
          path: ["quantityTonnes"],
        });
      }
    }
  });

// ============ TYPES ============

export type AircraftRefueling = typeof aircraftRefueling.$inferSelect;
export type InsertAircraftRefueling = z.infer<
  typeof insertAircraftRefuelingSchema
>;

// Product types for refueling
export const PRODUCT_TYPES = [
  { value: "kerosene", label: "Керосин" },
  { value: "pvkj", label: "ПВКЖ" },
  { value: "service", label: "Услуга" },
  { value: "storage", label: "Хранение" },
  { value: "agent", label: "Агентские" },
] as const;
