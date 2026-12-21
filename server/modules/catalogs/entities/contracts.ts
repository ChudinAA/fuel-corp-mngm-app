import { relations, sql } from "drizzle-orm";
import { pgTable, uuid, text, date, timestamp, boolean, index, uniqueIndex, check, foreignKey } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { users } from "../../users/entities/users";
import { suppliers } from "../../suppliers/entities/suppliers";
import { customers } from "../../customers/entities/customers";
import { logisticsCarriers } from "../../logistics/entities/logistics";
import { nomenclature } from "./nomenclature";

export const counterpartyContracts = pgTable(
  "counterparty_contracts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    id1c: uuid("id_1c"),
    counterparty1cId: uuid("counterparty_id_1c"),
    counterpartyType: text("counterparty_type"),
    parent1cId: uuid("parent_id_1c"),
    integrationStatus: text("integration_status"),
    contractName: text("contract_name").notNull(),
    contractNumber: text("contract_number"),
    contractDate: date("contract_date"),
    isDefault: boolean("is_default").notNull().default(false),
    supplierId: uuid("supplier_id").references(() => suppliers.id),
    buyerId: uuid("buyer_id").references(() => customers.id),
    carrierId: uuid("carrier_id").references(() => logisticsCarriers.id),
    parentContractId: uuid("parent_contract_id"),
    createdAt: timestamp("created_at", { mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { mode: "string" }),
    createdById: uuid("created_by_id").references(() => users.id),
    updatedById: uuid("updated_by_id").references(() => users.id),
    deletedAt: timestamp("deleted_at", { mode: "string" }),
    deletedById: uuid("deleted_by_id").references(() => users.id),
  },
  (table) => ({
    supplierIdx: index("counterparty_contracts_supplier_idx").on(table.supplierId),
    buyerIdx: index("counterparty_contracts_buyer_idx").on(table.buyerId),
    carrierIdx: index("counterparty_contracts_carrier_idx").on(table.carrierId),
    parentIdx: index("counterparty_contracts_parent_idx").on(table.parentContractId),
    oneDefaultSupplierIdx: uniqueIndex("counterparty_contracts_one_default_supplier_idx")
      .on(table.supplierId)
      .where(sql`${table.isDefault} = true AND ${table.deletedAt} IS NULL AND ${table.supplierId} IS NOT NULL`),
    oneDefaultBuyerIdx: uniqueIndex("counterparty_contracts_one_default_buyer_idx")
      .on(table.buyerId)
      .where(sql`${table.isDefault} = true AND ${table.deletedAt} IS NULL AND ${table.buyerId} IS NOT NULL`),
    oneDefaultCarrierIdx: uniqueIndex("counterparty_contracts_one_default_carrier_idx")
      .on(table.carrierId)
      .where(sql`${table.isDefault} = true AND ${table.deletedAt} IS NULL AND ${table.carrierId} IS NOT NULL`),
    parentFk: foreignKey({
      columns: [table.parentContractId],
      foreignColumns: [table.id],
      name: "counterparty_contracts_parent_fk",
    }),
    counterpartyCheck: check(
      "counterparty_contracts_one_counterparty_or_pending_check",
      sql`num_nonnulls(${table.supplierId}, ${table.buyerId}, ${table.carrierId}) = 1 OR (
        num_nonnulls(${table.supplierId}, ${table.buyerId}, ${table.carrierId}) = 0
        AND ${table.counterparty1cId} IS NOT NULL
        AND ${table.counterpartyType} IS NOT NULL
      )`,
    ),
    counterparty1cPairCheck: check(
      "counterparty_contracts_counterparty_1c_pair_check",
      sql`(${table.counterparty1cId} IS NULL) = (${table.counterpartyType} IS NULL)`,
    ),
    counterparty1cTypeCheck: check(
      "counterparty_contracts_counterparty_1c_type_check",
      sql`${table.counterpartyType} IS NULL OR ${table.counterpartyType} IN ('supplier', 'customer', 'carrier')`,
    ),
    id1cUnique: uniqueIndex("counterparty_contracts_id_1c_unique").on(table.id1c).where(sql`${table.id1c} IS NOT NULL`),
  }),
);

export const counterpartyContractsRelations = relations(counterpartyContracts, ({ one, many }) => ({
  supplier: one(suppliers, { fields: [counterpartyContracts.supplierId], references: [suppliers.id] }),
  buyer: one(customers, { fields: [counterpartyContracts.buyerId], references: [customers.id] }),
  carrier: one(logisticsCarriers, { fields: [counterpartyContracts.carrierId], references: [logisticsCarriers.id] }),
  parent: one(counterpartyContracts, {
    fields: [counterpartyContracts.parentContractId],
    references: [counterpartyContracts.id],
    relationName: "contractAppendices",
  }),
  appendices: many(counterpartyContracts, { relationName: "contractAppendices" }),
  createdBy: one(users, { fields: [counterpartyContracts.createdById], references: [users.id] }),
  updatedBy: one(users, { fields: [counterpartyContracts.updatedById], references: [users.id] }),
}));

export const contractNomenclature = pgTable(
  "contract_nomenclature",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    contractId: uuid("contract_id").notNull().references(() => counterpartyContracts.id, { onDelete: "cascade" }),
    nomenclatureId: uuid("nomenclature_id").notNull().references(() => nomenclature.id),
    productType: text("product_type").notNull(),
    isDefault: boolean("is_default").notNull().default(false),
    createdAt: timestamp("created_at", { mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { mode: "string" }),
    createdById: uuid("created_by_id").references(() => users.id),
    updatedById: uuid("updated_by_id").references(() => users.id),
  },
  (table) => ({
    contractProductIdx: index("contract_nomenclature_contract_idx").on(table.contractId, table.productType),
    contractItemUnique: uniqueIndex("contract_nomenclature_contract_item_unique").on(
      table.contractId,
      table.productType,
      table.nomenclatureId,
    ),
    productTypeCheck: check(
      "contract_nomenclature_product_type_check",
      sql`${table.productType} IN ('kerosene', 'pvkj', 'service')`,
    ),
    oneDefaultPerTypeIdx: uniqueIndex("contract_nomenclature_one_default_per_type_idx")
      .on(table.contractId, table.productType)
      .where(sql`${table.isDefault} = true`),
  }),
);

export const contractNomenclatureRelations = relations(contractNomenclature, ({ one }) => ({
  contract: one(counterpartyContracts, {
    fields: [contractNomenclature.contractId],
    references: [counterpartyContracts.id],
  }),
  nomenclature: one(nomenclature, {
    fields: [contractNomenclature.nomenclatureId],
    references: [nomenclature.id],
  }),
  createdBy: one(users, { fields: [contractNomenclature.createdById], references: [users.id] }),
  updatedBy: one(users, { fields: [contractNomenclature.updatedById], references: [users.id] }),
}));

export const counterpartyContractBaseSchema = createInsertSchema(counterpartyContracts)
  .omit({ id: true, createdAt: true, updatedAt: true, deletedAt: true, deletedById: true })
  .extend({
    supplierId: z.string().uuid().nullable().optional(),
    buyerId: z.string().uuid().nullable().optional(),
    carrierId: z.string().uuid().nullable().optional(),
    id1c: z.string().uuid().nullable().optional(),
    counterparty1cId: z.string().uuid().nullable().optional(),
    counterpartyType: z.enum(["supplier", "customer", "carrier"]).nullable().optional(),
    parent1cId: z.string().uuid().nullable().optional(),
    integrationStatus: z.string().nullable().optional(),
    parentContractId: z.string().uuid().nullable().optional(),
    isDefault: z.boolean().optional(),
    contractNumber: z.string().trim().min(1, "Укажите номер договора").max(120),
    contractDate: z.string().min(1, "Укажите дату договора"),
  });

export const insertCounterpartyContractSchema = counterpartyContractBaseSchema.superRefine((data, ctx) => {
    const count = [data.supplierId, data.buyerId, data.carrierId].filter(Boolean).length;
    if (count !== 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Выберите ровно одного контрагента",
        path: ["supplierId"],
      });
    }
  });

export type CounterpartyContract = typeof counterpartyContracts.$inferSelect;
export type InsertCounterpartyContract = z.infer<typeof insertCounterpartyContractSchema>;
