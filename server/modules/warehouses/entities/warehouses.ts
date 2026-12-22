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
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { users } from "../../users/entities/users";
import { suppliers } from "../../suppliers/entities/suppliers";
import { opt } from "../../opt/entities/opt";
import { aircraftRefueling } from "../../refueling/entities/refueling";
import { movement } from "../../movement/entities/movement";
import { exchangeDeals } from "../../exchange-deals/entities/exchange-deals";
import { bases } from "../../bases/entities/bases";
import { warehouseServices } from "./warehouse-services";
import { vatRates } from "../../catalogs/entities/vat-rates";
import { nomenclature } from "../../catalogs/entities/nomenclature";

export const warehouses = pgTable(
  "warehouses",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    id1c: uuid("id_1c"),
    integrationStatus: text("integration_status"),
    name: text("name").notNull(),
    webName: text("web_name"),
    supplierId: uuid("supplier_id"), // Link to auto-created supplier
    warehouseType: text("warehouse_type"),
    responsiblePersonName: text("responsible_person_name"),
    responsiblePersonPosition: text("responsible_person_position"),
    supplier1cConflictId: uuid("supplier_1c_conflict_id"),
    currentBalanceTonnes: decimal("current_balance_tonnes", {
      precision: 18,
      scale: 5,
    }).notNull(),
    averageCostPerTonne: decimal("average_cost_per_tonne", {
      precision: 18,
      scale: 6,
    }),
    averageVatPerTonne: decimal("average_vat_per_tonne", { precision: 22, scale: 6 }).notNull().default("0"),
    vatRateId: uuid("vat_rate_id").references(() => vatRates.id),
    vatRate: decimal("vat_rate", { precision: 8, scale: 4 }),
    vatRateAssigned: boolean("vat_rate_assigned").notNull().default(false),
    equipmentType: text("equipment_type").default("common").notNull(),
    pvkjBalanceTonnes: decimal("pvkj_balance_tonnes", {
      precision: 18,
      scale: 5,
    }).notNull(),
    pvkjAverageCostPerTonne: decimal("pvkj_average_cost_per_tonne", {
      precision: 18,
      scale: 6,
    }),
    pvkjAverageVatPerTonne: decimal("pvkj_average_vat_per_tonne", { precision: 22, scale: 6 }).notNull().default("0"),
    storageCost: decimal("storage_cost", { precision: 15, scale: 6 }),
    isExport: boolean("is_export").default(false),
    isRecalculating: boolean("is_recalculating").default(false),
    isActive: boolean("is_active").default(true),
    isPinned: boolean("is_pinned").default(false),
    limitVolumeTonnes: decimal("limit_volume_tonnes", {
      precision: 18,
      scale: 5,
    }),
    limitProductType: text("limit_product_type"),
    limitExpiresAt: date("limit_expires_at"),
    createdAt: timestamp("created_at", { mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { mode: "string" }),
    createdById: uuid("created_by_id").references(() => users.id),
    updatedById: uuid("updated_by_id").references(() => users.id),
    deletedAt: timestamp("deleted_at", { mode: "string" }),
    deletedById: uuid("deleted_by_id").references(() => users.id),
  },
  (table) => ({
    nameIdx: index("warehouses_name_idx").on(table.name),
    isActiveIdx: index("warehouses_is_active_idx").on(table.isActive),
    supplierIdx: index("warehouses_supplier_idx").on(table.supplierId),
    id1cUnique: uniqueIndex("warehouses_id_1c_unique")
      .on(table.id1c)
      .where(sql`${table.id1c} IS NOT NULL`),
  }),
);

// Junction table for warehouse-base many-to-many relationship
export const warehouseBases = pgTable(
  "warehouse_bases",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    warehouseId: uuid("warehouse_id")
      .notNull()
      .references(() => warehouses.id, { onDelete: "cascade" }),
    baseId: uuid("base_id")
      .notNull()
      .references(() => bases.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { mode: "string" }).defaultNow(),
  },
  (table) => ({
    // Composite unique constraint to prevent duplicate warehouse-base pairs
    uniqueWarehouseBase: index("unique_warehouse_base_idx").on(
      table.warehouseId,
      table.baseId,
    ),
  }),
);

export const warehouseTransactions = pgTable(
  "warehouse_transactions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    warehouseId: uuid("warehouse_id")
      .notNull()
      .references(() => warehouses.id),
    transactionType: text("transaction_type").notNull(),
    productType: text("product_type").default("kerosene"),
    quantityTonnes: decimal("quantity_tonnes", {
      precision: 18,
      scale: 5,
    }).notNull(),
    sourceType: text("source_type"),
    sourceId: uuid("source_id"),
    balanceBeforeTonnes: decimal("balance_before_tonnes", {
      precision: 18,
      scale: 5,
    }),
    balanceAfterTonnes: decimal("balance_after_tonnes", {
      precision: 18,
      scale: 5,
    }),
    averageCostBeforePerTonne: decimal("average_cost_before_per_tonne", {
      precision: 18,
      scale: 6,
    }),
    averageCostAfterPerTonne: decimal("average_cost_after_per_tonne", {
      precision: 18,
      scale: 6,
    }),
    sum: decimal("sum", { precision: 15, scale: 2 }),
    pricePerTonne: decimal("price_per_tonne", {
      precision: 18,
      scale: 6,
    }),
    nomenclatureId: uuid("nomenclature_id").references(() => nomenclature.id),
    vatRateId: uuid("vat_rate_id").references(() => vatRates.id),
    vatRate: decimal("vat_rate", { precision: 8, scale: 4 }),
    vatPerTonne: decimal("vat_per_tonne", { precision: 22, scale: 6 }),
    averageVatPerTonneBefore: decimal("average_vat_per_tonne_before", { precision: 22, scale: 6 }),
    averageVatPerTonneAfter: decimal("average_vat_per_tonne_after", { precision: 22, scale: 6 }),
    transactionDate: timestamp("transaction_date", { mode: "string" }),
    createdAt: timestamp("created_at", { mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { mode: "string" }),
    createdById: uuid("created_by_id").references(() => users.id),
    updatedById: uuid("updated_by_id").references(() => users.id),
    deletedAt: timestamp("deleted_at", { mode: "string" }),
    deletedById: uuid("deleted_by_id").references(() => users.id),
  },
  (table) => ({
    warehouseIdIdx: index("warehouse_transactions_warehouse_id_idx").on(
      table.warehouseId,
    ),
    createdAtIdx: index("warehouse_transactions_created_at_idx").on(
      table.createdAt,
    ),
    sourceIdx: index("warehouse_transactions_source_idx").on(
      table.sourceType,
      table.sourceId,
    ),
    warehouseProductIdx: index(
      "warehouse_transactions_warehouse_product_idx",
    ).on(table.warehouseId, table.productType),
    warehouseDateIdx: index("warehouse_transactions_warehouse_date_idx").on(
      table.warehouseId,
      table.createdAt,
    ),
    nomenclatureIdx: index("warehouse_transactions_nomenclature_idx").on(table.nomenclatureId),
  }),
);

export const warehousesRelations = relations(warehouses, ({ many, one }) => ({
  transactions: many(warehouseTransactions),
  vatRate: one(vatRates, {
    fields: [warehouses.vatRateId],
    references: [vatRates.id],
  }),
  supplier: one(suppliers, {
    fields: [warehouses.supplierId],
    references: [suppliers.id],
  }),
  warehouseBases: many(warehouseBases),
  warehouseServices: many(warehouseServices),
  optDeals: many(opt),
  refuelings: many(aircraftRefueling),
  movementsFrom: many(movement, { relationName: "fromWarehouse" }),
  movementsTo: many(movement, { relationName: "toWarehouse" }),
  exchangeDeals: many(exchangeDeals),
  createdBy: one(users, {
    fields: [warehouses.createdById],
    references: [users.id],
    relationName: "warehouseCreatedBy",
  }),
  updatedBy: one(users, {
    fields: [warehouses.updatedById],
    references: [users.id],
    relationName: "warehouseUpdatedBy",
  }),
}));

export const warehouseBasesRelations = relations(warehouseBases, ({ one }) => ({
  warehouse: one(warehouses, {
    fields: [warehouseBases.warehouseId],
    references: [warehouses.id],
  }),
  base: one(bases, { fields: [warehouseBases.baseId], references: [bases.id] }),
}));

export const warehouseTransactionsRelations = relations(
  warehouseTransactions,
  ({ one }) => ({
    warehouse: one(warehouses, {
      fields: [warehouseTransactions.warehouseId],
      references: [warehouses.id],
    }),
    nomenclature: one(nomenclature, {
      fields: [warehouseTransactions.nomenclatureId],
      references: [nomenclature.id],
    }),
    vatRate: one(vatRates, {
      fields: [warehouseTransactions.vatRateId],
      references: [vatRates.id],
    }),
    createdBy: one(users, {
      fields: [warehouseTransactions.createdById],
      references: [users.id],
      relationName: "warehouseTransactionCreatedBy",
    }),
    updatedBy: one(users, {
      fields: [warehouseTransactions.updatedById],
      references: [users.id],
      relationName: "warehouseTransactionUpdatedBy",
    }),
  }),
);

// Junction table: which LIK warehouses each user can access
// If a user has NO rows here, they have full access (admins/managers).
// If a user HAS rows here, they only see those warehouses.
export const userWarehouseAccess = pgTable(
  "user_warehouse_access",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    warehouseId: uuid("warehouse_id")
      .notNull()
      .references(() => warehouses.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { mode: "string" }).defaultNow(),
    createdById: uuid("created_by_id").references(() => users.id),
  },
  (table) => ({
    userWarehouseIdx: index("user_warehouse_access_user_warehouse_idx").on(
      table.userId,
      table.warehouseId,
    ),
    userIdx: index("user_warehouse_access_user_idx").on(table.userId),
    warehouseIdx: index("user_warehouse_access_warehouse_idx").on(table.warehouseId),
  }),
);

export const userWarehouseAccessRelations = relations(
  userWarehouseAccess,
  ({ one }) => ({
    user: one(users, {
      fields: [userWarehouseAccess.userId],
      references: [users.id],
    }),
    warehouse: one(warehouses, {
      fields: [userWarehouseAccess.warehouseId],
      references: [warehouses.id],
    }),
  }),
);

export type UserWarehouseAccess = typeof userWarehouseAccess.$inferSelect;
export const insertUserWarehouseAccessSchema = createInsertSchema(
  userWarehouseAccess,
).omit({ id: true, createdAt: true });
export type InsertUserWarehouseAccess = z.infer<typeof insertUserWarehouseAccessSchema>;

// ============ INSERT SCHEMAS ============

export const insertWarehouseSchema = z.object({
  name: z.string().min(1),
  webName: z.string().nullable().optional(),
  id1c: z.string().uuid().nullable().optional(),
  warehouseType: z.enum([
    "supplier_warehouse",
    "custodian_warehouse",
    "stationary_warehouse",
  ]).nullable().optional(),
  responsiblePersonName: z.string().nullable().optional(),
  responsiblePersonPosition: z.string().nullable().optional(),
  supplier1cConflictId: z.string().uuid().nullable().optional(),
  vatRateId: z.string().uuid().nullable().optional(),
  supplierId: z.string().uuid().optional().nullable(),
  currentBalanceTonnes: z.string().optional(),
  averageCostPerTonne: z.string().optional().nullable(),
  equipmentType: z.string().optional().default("common"),
  storageCost: z.string().optional().nullable(),
  pvkjBalanceTonnes: z.string().optional(),
  pvkjAverageCostPerTonne: z.string().optional().nullable(),
  isExport: z.boolean().optional().default(false),
  isActive: z.boolean().optional(),
  isPinned: z.boolean().optional().default(false),
  limitVolumeTonnes: z.string().optional().nullable(),
  limitProductType: z.string().optional().nullable(),
  limitExpiresAt: z.string().optional().nullable(),
  createdById: z.string().uuid(),
  baseIds: z.array(z.string().uuid()).optional(),
  services: z.array(z.object({
    serviceName: z.string().optional().nullable(),
    serviceType: z.string(),
    serviceValue: z.string(),
  })).optional(),
}).strict();

export const insertWarehouseTransactionSchema = createInsertSchema(
  warehouseTransactions,
).omit({ id: true }).strict();

// ============ TYPES ============

export type Warehouse = typeof warehouses.$inferSelect & {
  baseIds?: string[];
  services?: Array<{ id: string; serviceName?: string | null; serviceType: string; serviceValue: string }>;
};
export type InsertWarehouse = z.infer<typeof insertWarehouseSchema>;

export type WarehouseTransaction = typeof warehouseTransactions.$inferSelect;
export type InsertWarehouseTransaction = z.infer<
  typeof insertWarehouseTransactionSchema
>;

export type WarehouseBase = typeof warehouseBases.$inferSelect;

// ============ RECALCULATION QUEUE ============

export const recalculationQueue = pgTable(
  "recalculation_queue",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    warehouseId: uuid("warehouse_id")
      .notNull()
      .references(() => warehouses.id),
    productType: text("product_type").notNull().default("kerosene"),
    afterDate: timestamp("after_date", { mode: "string" }).notNull(),
    excludeTransactionId: uuid("exclude_transaction_id"),
    status: text("status").notNull().default("pending"),
    priority: integer("priority").default(0),
    attempts: integer("attempts").default(0),
    errorMessage: text("error_message"),
    processingStartedAt: timestamp("processing_started_at", { mode: "string" }),
    processedAt: timestamp("processed_at", { mode: "string" }),
    createdAt: timestamp("created_at", { mode: "string" }).defaultNow(),
    createdById: uuid("created_by_id").references(() => users.id),
  },
  (table) => ({
    warehouseProductIdx: index("recalculation_queue_warehouse_product_idx").on(
      table.warehouseId,
      table.productType,
    ),
    statusIdx: index("recalculation_queue_status_idx").on(table.status),
    priorityIdx: index("recalculation_queue_priority_idx").on(
      table.priority,
      table.createdAt,
    ),
  }),
);

export const recalculationQueueRelations = relations(
  recalculationQueue,
  ({ one }) => ({
    warehouse: one(warehouses, {
      fields: [recalculationQueue.warehouseId],
      references: [warehouses.id],
    }),
    createdBy: one(users, {
      fields: [recalculationQueue.createdById],
      references: [users.id],
    }),
  }),
);

export const insertRecalculationQueueSchema = createInsertSchema(
  recalculationQueue,
).omit({ id: true, createdAt: true });

export type RecalculationQueueItem = typeof recalculationQueue.$inferSelect;
export type InsertRecalculationQueueItem = z.infer<
  typeof insertRecalculationQueueSchema
>;
