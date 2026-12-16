import { eq, sql, and, isNull, or, type SQLWrapper } from "drizzle-orm";
import { db } from "server/db";
import {
  opt,
  aircraftRefueling,
  warehouses,
  movement,
  suppliers,
  customers,
} from "@shared/schema";
import {
  widgetDefinitions,
  dashboardConfigurations,
  dashboardTemplates,
  dashboardCustomWidgets,
} from "../entities/dashboard";
import { IDashboardStorage, WidgetDefinition, DashboardConfiguration, DashboardLayout, DashboardWidget } from "./types";
import { MOVEMENT_TYPE, SOURCE_TYPE } from "@shared/constants";
import { formatTonnes } from "@shared/units";
import { optMassTonnesSql } from "../../opt/opt-mass-sql";
import {
  hasWidgetPermissions,
  isSupportedBuiltinWidgetKey,
  widgetRequiredPermissions,
} from "../dashboard-contract";
import { getCustomWidgetKey, getCustomWidgetMetric } from "../custom-widget-contract";
import { queryCustomWidgetMetric } from "../custom-widget-data";

type DashboardWidgetPeriod = { from?: string; to?: string };

function widgetPeriodConditions(column: SQLWrapper, period?: DashboardWidgetPeriod) {
  return [
    period?.from ? sql`${column} >= ${period.from}::date` : undefined,
    period?.to ? sql`${column} < (${period.to}::date + interval '1 day')` : undefined,
  ];
}

export class DashboardStorage implements IDashboardStorage {
  private readonly dashboardConfigVersion = 2;
  async getDashboardStats(): Promise<{
    optDealsToday: number;
    refuelingToday: number;
    warehouseAlerts: number;
    totalProfitMonth: number;
    pendingDeliveries: number;
  }> {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayStr = today.toISOString().split("T")[0];

    // Начало текущего месяца
    const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
    const monthStartStr = monthStart.toISOString().split("T")[0];

    // Оптовые сделки сегодня
    const [optTodayResult] = await db
      .select({ count: sql<number>`count(*)` })
      .from(opt)
      .where(and(eq(opt.createdAt, todayStr), isNull(opt.deletedAt)));
    const optDealsToday = Number(optTodayResult?.count || 0);

    // Заправки ВС сегодня
    const [refuelingTodayResult] = await db
      .select({ count: sql<number>`count(*)` })
      .from(aircraftRefueling)
      .where(and(eq(aircraftRefueling.refuelingDate, todayStr), isNull(aircraftRefueling.deletedAt)));
    const refuelingToday = Number(refuelingTodayResult?.count || 0);

    // Keep the legacy response field, but disable the alert calculation:
    // storageCost is a price per tonne, not a physical capacity.
    const warehouseAlerts = 0;

    // Прибыль за месяц - суммируем поле profit из opt и aircraftRefueling
    const [optProfitResult] = await db
      .select({ total: sql<number>`sum(CAST(${opt.profit} AS DECIMAL))` })
      .from(opt)
      .where(and(sql`${opt.createdAt} >= ${monthStartStr}`, isNull(opt.deletedAt)));

    const [refuelingProfitResult] = await db
      .select({
        total: sql<number>`sum(CAST(${aircraftRefueling.profit} AS DECIMAL))`,
      })
      .from(aircraftRefueling)
      .where(and(sql`${aircraftRefueling.refuelingDate} >= ${monthStartStr}`, isNull(aircraftRefueling.deletedAt)));

    const totalProfitMonth =
      Number(optProfitResult?.total || 0) +
      Number(refuelingProfitResult?.total || 0);

    // Количество перемещений в статусе ожидания (используем движения за последние 7 дней)
    const sevenDaysAgo = new Date(today);
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    const sevenDaysAgoStr = sevenDaysAgo.toISOString().split("T")[0];

    const [movementsResult] = await db
      .select({ count: sql<number>`count(*)` })
      .from(movement)
      .where(and(
        sql`${movement.movementDate} >= ${sevenDaysAgoStr}`,
        isNull(movement.deletedAt)
      ));
    const pendingDeliveries = Number(movementsResult?.count || 0);

    // Общий объем продаж за месяц
    return {
      optDealsToday,
      refuelingToday,
      warehouseAlerts,
      totalProfitMonth,
      pendingDeliveries,
    };
  }

  async getRecentOperations(period?: DashboardWidgetPeriod): Promise<any[]> {
    const operations: any[] = [];

    // Получаем последние оптовые сделки
    const optDeals = await db
      .select()
      .from(opt)
      .where(and(isNull(opt.deletedAt), ...widgetPeriodConditions(opt.dealDate, period)))
      .orderBy(sql`${opt.createdAt} DESC`)
      .limit(3);

    for (const deal of optDeals) {
      const [supplier] = await db
        .select()
        .from(suppliers)
        .where(and(
          eq(suppliers.id, deal.supplierId),
          isNull(suppliers.deletedAt)
        ))
        .limit(1);
      const [buyer] = await db
        .select()
        .from(customers)
        .where(and(
          eq(customers.id, deal.buyerId),
          isNull(customers.deletedAt)
        ))
        .limit(1);

      operations.push({
        type: SOURCE_TYPE.OPT,
        description: `${supplier?.name || deal.supplierId} → ${
          buyer?.name || deal.buyerId
        }: ${formatTonnes(Number(deal.quantityTonnes || 0))} т`,
        time: deal.createdAt,
        status: "success",
      });
    }

    // Получаем последние заправки
    const refuelings = await db
      .select()
      .from(aircraftRefueling)
      .where(and(
        isNull(aircraftRefueling.deletedAt),
        ...widgetPeriodConditions(aircraftRefueling.refuelingDate, period),
      ))
      .orderBy(sql`${aircraftRefueling.createdAt} DESC`)
      .limit(2);

    for (const refueling of refuelings) {
      operations.push({
        type: SOURCE_TYPE.REFUELING,
        description: `${refueling.basis || "База"}: ${
          refueling.aircraftNumber || "ВС"
        }, ${formatTonnes(Number(refueling.quantityTonnes || "0"))} т`,
        time: refueling.createdAt,
        status: "success",
      });
    }

    // Получаем последние перемещения
    const movements = await db
      .select()
      .from(movement)
      .where(and(isNull(movement.deletedAt), ...widgetPeriodConditions(movement.movementDate, period)))
      .orderBy(sql`${movement.createdAt} DESC`)
      .limit(2);

    for (const mov of movements) {
      let fromName = "Источник";
      let toName = "Назначение";

      if (mov.toWarehouseId) {
        const [toWarehouse] = await db
          .select()
          .from(warehouses)
          .where(and(
            eq(warehouses.id, mov.toWarehouseId),
            isNull(warehouses.deletedAt)
          ))
          .limit(1);
        toName = toWarehouse?.name || mov.toWarehouseId;
      }

      if (mov.movementType === MOVEMENT_TYPE.SUPPLY && mov.supplierId) {
        const [supplier] = await db
          .select()
          .from(suppliers)
          .where(and(
            eq(suppliers.id, mov.supplierId),
            isNull(suppliers.deletedAt)
          ))
          .limit(1);
        fromName = supplier?.name || mov.supplierId;
      } else if (mov.fromWarehouseId) {
        const [fromWarehouse] = await db
          .select()
          .from(warehouses)
          .where(and(
            eq(warehouses.id, mov.fromWarehouseId),
            isNull(warehouses.deletedAt)
          ))
          .limit(1);
        fromName = fromWarehouse?.name || mov.fromWarehouseId;
      }

      operations.push({
        type: SOURCE_TYPE.MOVEMENT,
        description: `${fromName} → ${toName}: ${formatTonnes(Number(mov.quantityTonnes || "0"))} т`,
        time: mov.createdAt,
        status:
          mov.movementType === MOVEMENT_TYPE.SUPPLY ? "success" : "pending",
      });
    }

    // Сортируем по времени
    operations.sort(
      (a, b) => new Date(b.time).getTime() - new Date(a.time).getTime()
    );

    return operations.slice(0, 5);
  }

  async getWeekStats(): Promise<{
    optDealsWeek: number;
    refuelingsWeek: number;
    volumeSoldWeekTonnes: number;
    profitWeek: number;
  }> {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const weekAgo = new Date(today);
    weekAgo.setDate(weekAgo.getDate() - 7);
    const weekAgoStr = weekAgo.toISOString().split("T")[0];

    // Оптовые сделки за неделю
    const [optWeekResult] = await db
      .select({ count: sql<number>`count(*)` })
      .from(opt)
      .where(and(
        sql`${opt.createdAt} >= ${weekAgoStr}`,
        isNull(opt.deletedAt)
      ));
    const optDealsWeek = Number(optWeekResult?.count || 0);

    // Заправки за неделю
    const [refuelingsWeekResult] = await db
      .select({ count: sql<number>`count(*)` })
      .from(aircraftRefueling)
      .where(and(
        sql`${aircraftRefueling.refuelingDate} >= ${weekAgoStr}`,
        isNull(aircraftRefueling.deletedAt)
      ));
    const refuelingsWeek = Number(refuelingsWeekResult?.count || 0);

    // Объем продаж за неделю
    const [volumeWeekResult] = await db
      .select({
        totalTonnes: sql<number>`COALESCE(SUM(${optMassTonnesSql()}), 0)`,
      })
      .from(opt)
      .where(and(
        sql`${opt.createdAt} >= ${weekAgoStr}`,
        isNull(opt.deletedAt)
      ));
    const volumeSoldWeekTonnes = Number(volumeWeekResult?.totalTonnes || 0);

    // Прибыль за неделю
    const [optProfitWeek] = await db
      .select({ total: sql<number>`sum(CAST(${opt.profit} AS DECIMAL))` })
      .from(opt)
      .where(and(
        sql`${opt.createdAt} >= ${weekAgoStr}`,
        isNull(opt.deletedAt)
      ));

    const [refuelingProfitWeek] = await db
      .select({
        total: sql<number>`sum(CAST(${aircraftRefueling.profit} AS DECIMAL))`,
      })
      .from(aircraftRefueling)
      .where(and(
        sql`${aircraftRefueling.refuelingDate} >= ${weekAgoStr}`,
        isNull(aircraftRefueling.deletedAt)
      ));

    const profitWeek =
      Number(optProfitWeek?.total || 0) +
      Number(refuelingProfitWeek?.total || 0);

    return {
      optDealsWeek,
      refuelingsWeek,
      volumeSoldWeekTonnes,
      profitWeek,
    };
  }

  // ============ НОВЫЕ МЕТОДЫ ДЛЯ ВИДЖЕТОВ ============

  async getAvailableWidgets(userPermissions: string[], isSuperuser = false): Promise<WidgetDefinition[]> {
    const allWidgets = await db.select().from(widgetDefinitions).where(eq(widgetDefinitions.isActive, true));

    // Фильтрация виджетов по правам пользователя
    return allWidgets.filter(widget => {
      if (!isSupportedBuiltinWidgetKey(widget.widgetKey)) return false;
      return hasWidgetPermissions(
        widgetRequiredPermissions(widget.widgetKey, widget.requiredPermissions),
        userPermissions,
        isSuperuser,
      );
    });
  }

  async getWidgetDefinitionByKey(widgetKey: string) {
    const [widget] = await db.select().from(widgetDefinitions)
      .where(and(
        eq(widgetDefinitions.widgetKey, widgetKey),
        eq(widgetDefinitions.isActive, true),
      ))
      .limit(1);
    return widget;
  }

  async getCustomWidgetDefinitions(ownerId: string) {
    return db.select().from(dashboardCustomWidgets)
      .where(eq(dashboardCustomWidgets.ownerId, ownerId));
  }

  async getCustomWidgetDefinitionsForRole(userId: string, roleId: string) {
    return db.select().from(dashboardCustomWidgets)
      .where(or(
        eq(dashboardCustomWidgets.ownerId, userId),
        eq(dashboardCustomWidgets.sharedRoleId, roleId),
      ));
  }

  async getCustomWidgetDefinition(ownerId: string, widgetId: string) {
    const [widget] = await db.select().from(dashboardCustomWidgets)
      .where(and(
        eq(dashboardCustomWidgets.id, widgetId),
        eq(dashboardCustomWidgets.ownerId, ownerId),
      ))
      .limit(1);
    return widget;
  }

  async getAccessibleCustomWidgetDefinition(userId: string, roleId: string, widgetId: string) {
    const [widget] = await db.select().from(dashboardCustomWidgets)
      .where(and(
        eq(dashboardCustomWidgets.id, widgetId),
        or(
          eq(dashboardCustomWidgets.ownerId, userId),
          eq(dashboardCustomWidgets.sharedRoleId, roleId),
        ),
      ))
      .limit(1);
    return widget;
  }

  async createCustomWidgetDefinition(ownerId: string, data: {
    name: string;
    description?: string | null;
    metricKey: string;
    visualization: string;
    defaultConfig: Record<string, unknown>;
  }) {
    const metric = getCustomWidgetMetric(data.metricKey);
    if (!metric) throw new Error("Unsupported custom widget metric");
    const [widget] = await db.insert(dashboardCustomWidgets)
      .values({ ...data, ownerId, widgetKeyModule: metric.module })
      .returning();
    return widget;
  }

  async shareCustomWidgetToRole(ownerId: string, widgetId: string, roleId: string | null) {
    const [widget] = await db.update(dashboardCustomWidgets)
      .set({ sharedRoleId: roleId, updatedAt: new Date().toISOString() })
      .where(and(
        eq(dashboardCustomWidgets.id, widgetId),
        eq(dashboardCustomWidgets.ownerId, ownerId),
      ))
      .returning();
    return widget;
  }

  async updateCustomWidgetDefinition(ownerId: string, widgetId: string, data: {
    name: string;
    description?: string | null;
    metricKey: string;
    visualization: string;
    defaultConfig: Record<string, unknown>;
  }) {
    const [widget] = await db.update(dashboardCustomWidgets)
      .set({ ...data, updatedAt: new Date().toISOString() })
      .where(and(
        eq(dashboardCustomWidgets.id, widgetId),
        eq(dashboardCustomWidgets.ownerId, ownerId),
      ))
      .returning();
    return widget;
  }

  async getCustomWidgetUsage(ownerId: string, widgetId: string) {
    const widget = await this.getCustomWidgetDefinition(ownerId, widgetId);
    if (!widget) return [];
    const metric = getCustomWidgetMetric(widget.metricKey);
    if (!metric) return [];
    const widgetKey = getCustomWidgetKey(widgetId, widget.widgetKeyModule);
    const usage: Array<{ type: "dashboard" | "template" | "sharing"; name: string }> = [];
    if (widget.sharedRoleId) {
      usage.push({ type: "sharing", name: "Публикация для команды" });
    }
    const dashboards = await db.select({ widgets: dashboardConfigurations.widgets })
      .from(dashboardConfigurations)
      .where(eq(dashboardConfigurations.userId, ownerId));
    if (dashboards.some((dashboard) =>
      dashboard.widgets.some((item: { widgetKey?: string }) => item.widgetKey === widgetKey),
    )) {
      usage.push({ type: "dashboard", name: "Личный дашборд" });
    }

    const templates = await db.select({ id: dashboardTemplates.id, name: dashboardTemplates.name, widgets: dashboardTemplates.widgets })
      .from(dashboardTemplates)
      .where(and(
        eq(dashboardTemplates.category, "user"),
        eq(dashboardTemplates.createdBy, ownerId),
      ));
    for (const template of templates) {
      if (template.widgets.some((item: { widgetKey?: string }) => item.widgetKey === widgetKey)) {
        usage.push({ type: "template", name: template.name });
      }
    }
    return usage;
  }

  async customWidgetIsInUse(ownerId: string, widgetId: string) {
    return (await this.getCustomWidgetUsage(ownerId, widgetId)).length > 0;
  }

  async deleteCustomWidgetDefinition(ownerId: string, widgetId: string) {
    const [deleted] = await db.delete(dashboardCustomWidgets)
      .where(and(
        eq(dashboardCustomWidgets.id, widgetId),
        eq(dashboardCustomWidgets.ownerId, ownerId),
      ))
      .returning({ id: dashboardCustomWidgets.id });
    return Boolean(deleted);
  }

  async getCustomWidgetData(
    widget: { name: string; description?: string | null; metricKey: string; visualization: string },
    config: {
      range?: "week" | "month" | "quarter" | "custom";
      rowLimit?: number;
      visibleFields?: string[];
      from?: string;
      to?: string;
      historyFrom?: string;
      historyTo?: string;
      compareFrom?: string;
      compareTo?: string;
      basisId?: string;
      basisIds?: string[];
      groupBy?: "day" | "week" | "month";
      breakdownBy?: "time" | "basis" | "warehouse" | "seller" | "status" | "carrier" | "counterparty";
      warehouseIds?: string[];
      productTypes?: Array<"kerosene" | "pvkj">;
      stockSeriesMode?: "total" | "warehouse_product";
    },
    userId?: string,
  ) {
    const result = await queryCustomWidgetMetric(widget.metricKey, config, userId);
    const aggregate = (series: Array<{
      value: number;
      numerator?: number;
      denominator?: number;
      isPrimary?: boolean;
    }>) => {
      const primarySeries = series.some((item) => item.isPrimary)
        ? series.filter((item) => item.isPrimary)
        : series;
      if (result.metric.periodType === "monthly_snapshot") {
        return primarySeries.at(-1)?.value ?? 0;
      }
      if (result.metric.unit === "%") {
        const numerator = primarySeries.reduce((total, item) => total + (item.numerator ?? 0), 0);
        const denominator = primarySeries.reduce((total, item) => total + (item.denominator ?? 0), 0);
        return denominator ? numerator / denominator * 100 : 0;
      }
      return primarySeries.reduce((total, item) => total + item.value, 0);
    };
    const value = aggregate(result.series);
    let previousPeriod = "previousPeriod" in result ? result.previousPeriod : undefined;
    let comparisonSeries: typeof result.series | undefined;
    if (config.compareFrom && config.compareTo
      && result.metric.periodType !== "snapshot"
      && result.metric.periodType !== "records") {
      const comparisonConfig = result.metric.periodType === "monthly_snapshot"
        ? {
          ...config,
          historyFrom: `${config.compareFrom.slice(0, 7)}-01`,
          historyTo: config.compareTo,
          from: undefined,
          to: undefined,
          compareFrom: undefined,
          compareTo: undefined,
        }
        : {
          ...config,
          from: config.compareFrom,
          to: config.compareTo,
          compareFrom: undefined,
          compareTo: undefined,
        };
      const comparison = await queryCustomWidgetMetric(widget.metricKey, comparisonConfig, userId);
      if (widget.metricKey === "planning.plan_fact_by_basis"
        || widget.metricKey === "planning.plan_fact_by_warehouse") {
        comparisonSeries = comparison.series;
      }
      previousPeriod = {
        startDate: comparison.startDate,
        endDate: comparison.endDate,
        value: aggregate(comparison.series),
        operationCount: 0,
      };
    }
    return {
      title: widget.name,
      description: widget.description,
      visualization: widget.visualization,
      metricLabel: result.metric.label,
      metricKey: result.metric.key,
      unit: result.metric.unit,
      startDate: result.startDate,
      endDate: result.endDate,
      value,
      series: result.series,
      ...(comparisonSeries ? { comparisonSeries } : {}),
      ...("stockProductTypes" in result ? {
        stockProductTypes: result.stockProductTypes,
        planningScope: result.planningScope,
        warehouseProductSeries: result.warehouseProductSeries,
        warehouseEconomySeries: result.warehouseEconomySeries,
      } : {}),
      ...("columns" in result ? { columns: result.columns, records: result.records } : {}),
      ...(previousPeriod ? {
        previousPeriod,
        changes: {
          value: {
            absolute: value - previousPeriod.value,
            percentage: previousPeriod.value === 0
              ? null
              : Number((((value - previousPeriod.value) / Math.abs(previousPeriod.value)) * 100).toFixed(2)),
          },
        },
      } : {}),
    };
  }

  // Admin: Widget definitions management
  async getAllWidgetDefinitions() {
    return await db.select().from(widgetDefinitions);
  }

  async createWidgetDefinition(data: any) {
    const [widget] = await db.insert(widgetDefinitions)
      .values(data)
      .returning();
    return widget;
  }

  async updateWidgetDefinition(id: string, data: any) {
    const [widget] = await db.update(widgetDefinitions)
      .set({ ...data, updatedAt: new Date().toISOString() })
      .where(eq(widgetDefinitions.id, id))
      .returning();
    return widget;
  }

  // Template management
  async getTemplates(category?: string) {
    if (category) {
      return await db.select().from(dashboardTemplates)
        .where(and(
          eq(dashboardTemplates.category, category),
          eq(dashboardTemplates.isActive, true)
        ));
    }
    return await db.select().from(dashboardTemplates)
      .where(eq(dashboardTemplates.isActive, true));
  }

  async getTemplate(id: string) {
    const [template] = await db.select().from(dashboardTemplates)
      .where(eq(dashboardTemplates.id, id));
    return template;
  }

  async createTemplate(data: any) {
    const [template] = await db.insert(dashboardTemplates)
      .values(data)
      .returning();
    return template;
  }

  async updateTemplate(id: string, data: any) {
    const [template] = await db.update(dashboardTemplates)
      .set({ ...data, updatedAt: new Date().toISOString() })
      .where(eq(dashboardTemplates.id, id))
      .returning();
    return template;
  }

  async deleteTemplate(id: string) {
    await db.delete(dashboardTemplates)
      .where(eq(dashboardTemplates.id, id));
  }

  async applyTemplate(userId: string, templateId: string) {
    const template = await this.getTemplate(templateId);
    if (!template) {
      throw new Error("Template not found");
    }

    return this.saveDashboardConfiguration(userId, template.layout, template.widgets);
  }


  async getUserDashboard(userId: string): Promise<DashboardConfiguration | null> {
    const [config] = await db
      .select()
        .from(dashboardConfigurations)
      .where(eq(dashboardConfigurations.userId, userId))
      .limit(1);

    return config || null;
  }

  async saveDashboardConfiguration(
    userId: string, 
    layout: DashboardLayout[], 
    widgets: DashboardWidget[]
  ): Promise<DashboardConfiguration> {
    const existing = await this.getUserDashboard(userId);

    if (existing) {
      // Обновляем существующую конфигурацию
      const [updated] = await db
        .update(dashboardConfigurations)
        .set({
          layout,
          widgets,
          configVersion: this.dashboardConfigVersion,
          updatedAt: new Date().toISOString(),
        })
        .where(eq(dashboardConfigurations.id, existing.id))
        .returning();

      return updated;
    } else {
      // Создаём новую конфигурацию
      const [created] = await db
        .insert(dashboardConfigurations)
        .values({
          userId,
          layout,
          widgets,
          configVersion: this.dashboardConfigVersion,
          isDefault: true,
        })
        .returning();

      return created;
    }
  }

  async getWidgetData(widgetKey: string, config?: any): Promise<any> {
    switch (widgetKey) {
      case 'opt_stats':
        return this.getOptStatsWidget(config);
      case 'refueling_stats':
        return this.getRefuelingStatsWidget(config);
      case 'profit_month':
        return this.getProfitMonthWidget(config);
      case 'warehouse_alerts':
        return this.getWarehouseAlertsWidget();
      case 'recent_operations':
        return this.getRecentOperations(config);
      case 'warehouse_balances':
        return this.getWarehouseBalancesWidget();
      case 'week_stats':
        return this.getWeekStats();
      default:
        return null;
    }
  }

  // Вспомогательные методы для виджетов
  private async getOptStatsWidget(period?: DashboardWidgetPeriod) {
    const today = new Date().toISOString().slice(0, 10);
    const from = period?.from ?? today;
    const to = period?.to ?? today;

    const [result] = await db
      .select({ count: sql<number>`count(*)` })
      .from(opt)
      .where(and(
        isNull(opt.deletedAt),
        ...widgetPeriodConditions(opt.dealDate, { from, to }),
      ));

    return { value: Number(result?.count || 0), startDate: from, endDate: to };
  }

  private async getRefuelingStatsWidget(period?: DashboardWidgetPeriod) {
    const today = new Date().toISOString().slice(0, 10);
    const from = period?.from ?? today;
    const to = period?.to ?? today;

    const [result] = await db
      .select({ count: sql<number>`count(*)` })
      .from(aircraftRefueling)
      .where(and(
        isNull(aircraftRefueling.deletedAt),
        ...widgetPeriodConditions(aircraftRefueling.refuelingDate, { from, to }),
      ));

    return { value: Number(result?.count || 0), startDate: from, endDate: to };
  }

  private async getProfitMonthWidget(period?: DashboardWidgetPeriod) {
    const today = new Date().toISOString().slice(0, 10);
    const monthStart = `${today.slice(0, 7)}-01`;
    const from = period?.from ?? monthStart;
    const to = period?.to ?? today;

    const [optProfit] = await db
      .select({ total: sql<number>`sum(CAST(${opt.profit} AS DECIMAL))` })
      .from(opt)
      .where(and(
        isNull(opt.deletedAt),
        ...widgetPeriodConditions(opt.dealDate, { from, to }),
      ));

    const [refuelingProfit] = await db
      .select({ total: sql<number>`sum(CAST(${aircraftRefueling.profit} AS DECIMAL))` })
      .from(aircraftRefueling)
      .where(and(
        isNull(aircraftRefueling.deletedAt),
        ...widgetPeriodConditions(aircraftRefueling.refuelingDate, { from, to }),
      ));

    const total = Number(optProfit?.total || 0) + Number(refuelingProfit?.total || 0);

    return { value: total, startDate: from, endDate: to };
  }

  private async getWarehouseAlertsWidget() {
    return { value: 0, enabled: false };
  }

  private async getWarehouseBalancesWidget() {
    const warehousesList = await db
      .select()
      .from(warehouses)
      .where(isNull(warehouses.deletedAt))
      .limit(5);

    return warehousesList.map(wh => ({
      name: wh.name,
      currentTonnes: Number(wh.currentBalanceTonnes),
    }));
  }
}