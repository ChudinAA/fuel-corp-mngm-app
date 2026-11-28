import { jsonb, pgTable, text, timestamp, uuid, integer } from "drizzle-orm/pg-core";
import { roles } from "../../users/entities/roles";

export interface StoredOnboardingStep {
  id: string;
  target: string;
  title: string;
  description: string;
  requiredPermission?: string;
  requiredPermissions?: string[];
}

export const onboardingScenarios = pgTable("onboarding_scenarios", {
  id: uuid("id").defaultRandom().primaryKey(),
  roleId: uuid("role_id").notNull().unique().references(() => roles.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  intro: text("intro").notNull(),
  steps: jsonb("steps").$type<StoredOnboardingStep[]>().notNull().default([]),
  version: integer("version").notNull().default(1),
  updatedAt: timestamp("updated_at", { mode: "string" }).notNull().defaultNow(),
});

export type OnboardingScenarioRecord = typeof onboardingScenarios.$inferSelect;
