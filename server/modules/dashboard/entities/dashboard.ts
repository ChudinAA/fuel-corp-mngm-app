import { pgTable, uuid, text, jsonb, timestamp, boolean, integer } from "drizzle-orm/pg-core";
import { users } from "../../users/entities/users";
import { roles } from "../../users/entities/roles";
import type { CustomWidgetModule } from "../custom-widget-contract";

// Таблица определений виджетов
export const widgetDefinitions = pgTable("widget_definitions", {
  id: uuid("id").defaultRandom().primaryKey(),
  widgetKey: text("widget_key").notNull().unique(),
  name: text("name").notNull(),
  description: text("description"),
  category: text("category").notNull(),
  defaultWidth: integer("default_width").notNull().default(4),
  defaultHeight: integer("default_height").notNull().default(2),
  minWidth: integer("min_width").notNull().default(2),
  minHeight: integer("min_height").notNull().default(1),
  requiredPermissions: jsonb("required_permissions").$type<string[]>(),
  configSchema: jsonb("config_schema"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { mode: "string" }).defaultNow(),
  updatedAt: timestamp("updated_at", { mode: "string" }),
});

// Таблица конфигураций дашбордов
export const dashboardConfigurations = pgTable("dashboard_configurations", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  isDefault: boolean("is_default").default(false),
  configVersion: integer("config_version").notNull().default(2),
  layout: jsonb("layout").$type<any[]>().notNull().default([]),
  widgets: jsonb("widgets").$type<any[]>().notNull().default([]),
  createdAt: timestamp("created_at", { mode: "string" }).defaultNow(),
  updatedAt: timestamp("updated_at", { mode: "string" }),
});

// Таблица шаблонов дашбордов
export const dashboardTemplates = pgTable("dashboard_templates", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  description: text("description"),
  category: text("category").notNull(), // 'system', 'user', 'role'
  roleId: uuid("role_id").references(() => roles.id, { onDelete: "cascade" }),
  configVersion: integer("config_version").notNull().default(2),
  layout: jsonb("layout").notNull().$type<any[]>(),
  widgets: jsonb("widgets").notNull().$type<any[]>(),
  isSystem: boolean("is_system").default(false),
  isActive: boolean("is_active").default(true),
  createdAt: timestamp("created_at", { mode: "string" }).defaultNow(),
  updatedAt: timestamp("updated_at", { mode: "string" }),
  createdBy: uuid("created_by").references(() => users.id),
});

// Personal, reusable widget definitions. Metric access is derived from the
// server-owned metric registry rather than stored as user-editable permissions.
export const dashboardCustomWidgets = pgTable("dashboard_custom_widgets", {
  id: uuid("id").defaultRandom().primaryKey(),
  ownerId: uuid("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  sharedRoleId: uuid("shared_role_id").references(() => roles.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  description: text("description"),
  metricKey: text("metric_key").notNull(),
  widgetKeyModule: text("widget_key_module").$type<CustomWidgetModule>().notNull(),
  visualization: text("visualization").notNull(),
  defaultConfig: jsonb("default_config").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp("created_at", { mode: "string" }).defaultNow(),
  updatedAt: timestamp("updated_at", { mode: "string" }),
});