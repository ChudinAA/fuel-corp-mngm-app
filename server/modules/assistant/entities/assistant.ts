import { index, integer, pgTable, text, timestamp, uuid, date } from "drizzle-orm/pg-core";
import { users } from "../../users/entities/users";

/**
 * Privacy-preserving assistant audit metadata.
 * Questions, prompts, generated answers, and report values are never stored here.
 */
export const assistantRequestLogs = pgTable(
  "assistant_request_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    requestId: uuid("request_id").notNull().unique(),
    userId: uuid("user_id").notNull().references(() => users.id),
    model: text("model").notNull(),
    toolName: text("tool_name"),
    reportModule: text("report_module"),
    rangeStart: date("range_start"),
    rangeEnd: date("range_end"),
    status: text("status").notNull(),
    durationMs: integer("duration_ms"),
    errorCode: text("error_code"),
    createdAt: timestamp("created_at", { mode: "string" }).notNull().defaultNow(),
  },
  (table) => ({
    userCreatedIdx: index("assistant_request_logs_user_created_idx").on(table.userId, table.createdAt),
    statusCreatedIdx: index("assistant_request_logs_status_created_idx").on(table.status, table.createdAt),
  }),
);

export type AssistantRequestLog = typeof assistantRequestLogs.$inferSelect;
