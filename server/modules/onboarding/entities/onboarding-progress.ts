import { index, integer, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "../../users/entities/users";

export const onboardingProgress = pgTable(
  "onboarding_progress",
  {
    userId: uuid("user_id").notNull().references(() => users.id),
    tourKey: text("tour_key").notNull(),
    version: integer("version").notNull(),
    accessSignature: text("access_signature").notNull().default("legacy"),
    status: text("status").notNull(),
    currentStepId: text("current_step_id"),
    startedAt: timestamp("started_at", { mode: "string" }),
    completedAt: timestamp("completed_at", { mode: "string" }),
    skippedAt: timestamp("skipped_at", { mode: "string" }),
    createdAt: timestamp("created_at", { mode: "string" }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { mode: "string" }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({
      name: "onboarding_progress_pk",
      columns: [table.userId, table.tourKey, table.version, table.accessSignature],
    }),
    index("onboarding_progress_user_updated_idx").on(table.userId, table.updatedAt),
  ],
);

export type OnboardingProgress = typeof onboardingProgress.$inferSelect;
