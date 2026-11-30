import { index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "../../users/entities/users";

export const userActivityIntervals = pgTable(
  "user_activity_intervals",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    clientId: text("client_id").notNull(),
    startedAt: timestamp("started_at", { mode: "string" }).notNull(),
    lastHeartbeatAt: timestamp("last_heartbeat_at", { mode: "string" }).notNull(),
    endedAt: timestamp("ended_at", { mode: "string" }),
    endReason: text("end_reason"),
    createdAt: timestamp("created_at", { mode: "string" }).notNull().defaultNow(),
  },
  (table) => [
    index("user_activity_user_started_idx").on(table.userId, table.startedAt),
    index("user_activity_open_client_idx").on(table.userId, table.clientId, table.endedAt),
    index("user_activity_ended_at_retention_idx").on(table.endedAt),
  ],
);

export type UserActivityInterval = typeof userActivityIntervals.$inferSelect;
