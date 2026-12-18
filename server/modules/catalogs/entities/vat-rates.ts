import { sql } from "drizzle-orm";
import {
  boolean,
  decimal,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { users } from "../../users/entities/users";

export const vatRates = pgTable(
  "vat_rates",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    id1c: uuid("id_1c"),
    integrationStatus: text("integration_status"),
    name: text("name").notNull(),
    rate: decimal("rate", { precision: 8, scale: 4 }).notNull(),
    isDefault: boolean("is_default").notNull().default(false),
    createdAt: timestamp("created_at", { mode: "string" }).defaultNow(),
    updatedAt: timestamp("updated_at", { mode: "string" }),
    createdById: uuid("created_by_id").references(() => users.id),
    updatedById: uuid("updated_by_id").references(() => users.id),
    deletedAt: timestamp("deleted_at", { mode: "string" }),
    deletedById: uuid("deleted_by_id").references(() => users.id),
  },
  (table) => ({
    id1cUnique: uniqueIndex("vat_rates_id_1c_unique")
      .on(table.id1c)
      .where(sql`${table.id1c} IS NOT NULL`),
    nameIdx: index("vat_rates_name_idx").on(table.name),
    oneDefaultIdx: uniqueIndex("vat_rates_one_default_idx")
      .on(table.isDefault)
      .where(sql`${table.isDefault} = true AND ${table.deletedAt} IS NULL`),
  }),
);

export const insertVatRateSchema = createInsertSchema(vatRates)
  .omit({
    id: true,
    createdAt: true,
    updatedAt: true,
    deletedAt: true,
    deletedById: true,
  })
  .extend({
    name: z.string().trim().min(1).max(255),
    rate: z.union([
      z.number().finite().min(0).max(100),
      z.string().trim().refine(
        (value) => Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 100,
        "Ставка НДС должна быть от 0 до 100",
      ),
    ]),
  });

export type VatRate = typeof vatRates.$inferSelect;
export type InsertVatRate = z.infer<typeof insertVatRateSchema>;
