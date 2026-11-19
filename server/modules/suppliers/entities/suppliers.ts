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
import { storageCards, users } from "@shared/schema";
import { warehouses } from "@shared/schema";
import { aircraftRefueling } from "@shared/schema";
import { movement } from "@shared/schema";
import { bases } from "@shared/schema";
import { opt } from "@shared/schema";
import { counterparty1cMappings } from "../../integrations/entities/integration";

export const suppliers = pgTable(
  "suppliers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name").notNull(),
    fullName: text("full_name"),
    inn: text("inn"),
    external1cId: text("id_1c"),
    integrationMappingId: uuid("integration_mapping_id").references(() => counterparty1cMappings.id, { onDelete: "restrict" }),
    integrationStatus: text("integration_status"),
    integrationPendingReview: boolean("integration_pending_review").notNull().default(false),
    supplyNomenclature: text("supply_nomenclature"),
    iata: text("iata"),
    description: text("description"),
    storageCardId: uuid("storage_card_id"),
    isWarehouse: boolean("is_warehouse").default(false),
    warehouseId: uuid("warehouse_id").references(() => warehouses.id),
    storageCost: decimal("storage_cost", { precision: 15, scale: 6 }),
    hasSpecialConditions: boolean("has_special_conditions").default(false),
    specialConditions: text("special_conditions"),
    specialConditionsExpiresAt: date("special_conditions_expires_at"),
    isIntermediary: boolean("is_intermediary").default(false),
    isForeign: boolean("is_foreign").default(false),
    withVAT: boolean("with_vat").default(false),
    isActive: boolean("is_active").default(true),
    createdAt: timestamp("created_at", { mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { mode: "string" }),
    createdById: uuid("created_by_id").references(() => users.id),
    updatedById: uuid("updated_by_id").references(() => users.id),
    deletedAt: timestamp("deleted_at", { mode: "string" }),
    deletedById: uuid("deleted_by_id").references(() => users.id),
  },
  (table) => ({
    nameIdx: index("suppliers_name_idx").on(table.name),
    isActiveIdx: index("suppliers_is_active_idx").on(table.isActive),
    isWarehouseIdx: index("suppliers_is_warehouse_idx").on(table.isWarehouse),
    isIntermediaryIdx: index("suppliers_is_intermediary_idx").on(
      table.isIntermediary,
    ),
    isForeignIdx: index("suppliers_is_foreign_idx").on(table.isForeign),
    external1cIdUnique: uniqueIndex("suppliers_id_1c_unique").on(table.external1cId).where(sql`${table.external1cId} IS NOT NULL`),
    integrationMappingIdx: index("suppliers_integration_mapping_idx").on(table.integrationMappingId),
  }),
);

// Junction table for supplier-base many-to-many relationship
export const supplierBases = pgTable(
  "supplier_bases",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    supplierId: uuid("supplier_id")
      .notNull()
      .references(() => suppliers.id, { onDelete: "cascade" }),
    baseId: uuid("base_id")
      .notNull()
      .references(() => bases.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { mode: "string" }).defaultNow(),
  },
  (table) => ({
    // Composite unique constraint to prevent duplicate supplier-base pairs
    uniqueSupplierBase: index("unique_supplier_base_idx").on(
      table.supplierId,
      table.baseId,
    ),
  }),
);

// ============ RELATIONS ============

export const suppliersRelations = relations(suppliers, ({ many, one }) => ({
  warehouse: one(warehouses, {
    fields: [suppliers.warehouseId],
    references: [warehouses.id],
  }),
  storageCard: one(storageCards, {
    fields: [suppliers.storageCardId],
    references: [storageCards.id],
  }),
  supplierBases: many(supplierBases),
  optDeals: many(opt),
  refuelings: many(aircraftRefueling),
  movements: many(movement),
}));

export const supplierBasesRelations = relations(supplierBases, ({ one }) => ({
  supplier: one(suppliers, {
    fields: [supplierBases.supplierId],
    references: [suppliers.id],
  }),
  base: one(bases, { fields: [supplierBases.baseId], references: [bases.id] }),
}));

// ============ INSERT SCHEMAS ============

export const insertSupplierSchema = createInsertSchema(suppliers)
  .omit({ id: true, integrationMappingId: true })
  .extend({
    baseIds: z.array(z.string().uuid()).optional(),
  });

// ============ TYPES ============

export type Supplier = typeof suppliers.$inferSelect & {
  baseIds?: string[];
  basisPrices?: Array<{
    basisId: string;
    servicePricePerTonne?: string | null;
    pvkjPricePerTonne?: string | null;
    agentFeePerTonne?: string | null;
    otherServiceType?: string | null;
    otherServiceValue?: string | null;
    otherServiceName?: string | null;
    otherServiceQuantity?: string | null;
  }>;
};

export type InsertSupplier = z.infer<typeof insertSupplierSchema>;

export type SupplierBase = typeof supplierBases.$inferSelect;
