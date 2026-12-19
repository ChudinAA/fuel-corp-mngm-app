import type { Express, Request, Response } from "express";
import { storage } from "../../../storage/index";
import { requireAuth, requirePermission } from "../../../middleware/middleware";
import {
  dashboardConfigurationInputSchema,
  dashboardSummaryFilterSchema,
  filterDashboardConfiguration,
  hasWidgetPermissions,
  widgetRequiredPermissions,
} from "../dashboard-contract";
import {
  CUSTOM_WIDGET_METRICS,
  customWidgetConfigSchema,
  customWidgetDefinitionInputSchema,
  customWidgetPreviewInputSchema,
  customWidgetSupportsBreakdown,
  getCustomWidgetConfigValidationMessage,
  getCustomWidgetId,
  getCustomWidgetKey,
  getCustomWidgetMetric,
} from "../custom-widget-contract";
import {
  getCounterpartyMarginOptions,
  getFleetFilterOptions,
  getPriceBuilderCounterpartyOptions,
} from "../custom-widget-data";
import {
  getRoleDefaultRecipes,
  getVirtualDashboardTemplate,
  getVirtualDashboardTemplates,
  type VirtualDashboardTemplate,
} from "../dashboard-template-presets";

async function dashboardAccess(userId: string) {
  const user = await storage.users.getUser(userId);
  if (!user?.roleId) return null;
  const role = await storage.roles.getRole(user.roleId);
  if (!role) return null;
  const isSuperuser = role.name === "Админ" || role.name === "Ген.дир";
  const permissions = role.permissions ?? [];
  const builtInWidgets = await storage.dashboard.getAvailableWidgets(permissions, isSuperuser);
  const customWidgets = (await storage.dashboard.getCustomWidgetDefinitionsForRole(userId, role.id))
    .flatMap((widget) => {
      const metric = getCustomWidgetMetric(widget.metricKey);
      if (!metric || !hasWidgetPermissions([...metric.requiredPermissions], permissions, isSuperuser)) {
        return [];
      }
      return [{
        id: widget.id,
        widgetKey: getCustomWidgetKey(widget.id, widget.widgetKeyModule),
        name: widget.name,
        description: widget.description,
        category: "custom",
        defaultWidth: 6,
        defaultHeight: 3,
        minWidth: 3,
        minHeight: 2,
        requiredPermissions: [...metric.requiredPermissions],
        configSchema: null,
        isActive: true,
        createdAt: widget.createdAt,
        isCustom: true,
        metricKey: widget.metricKey,
        visualization: widget.visualization,
        defaultConfig: widget.defaultConfig,
        sharedRoleId: widget.sharedRoleId,
      }];
    });
  const widgets = [...builtInWidgets, ...customWidgets];
  return {
    roleId: role.id,
    roleName: role.name,
    permissions,
    isSuperuser,
    widgets,
    widgetKeys: new Set(widgets.map((widget) => widget.widgetKey)),
  };
}

async function buildRoleDefaultConfiguration(
  userId: string,
  access: NonNullable<Awaited<ReturnType<typeof dashboardAccess>>>,
): Promise<{
  id: string;
  userId: string;
  isDefault: true;
  configVersion: number;
  layout: Array<{ i: string; x: number; y: number; w: number; h: number }>;
  widgets: Array<{
    id: string;
    widgetKey: string;
    x: number;
    y: number;
    w: number;
    h: number;
    config: Record<string, unknown>;
  }>;
  createdAt: string;
}> {
  const recipes = getRoleDefaultRecipes(access);
  const definitions = await storage.dashboard.getCustomWidgetDefinitions(userId);
  const widgets: Array<{
    id: string;
    widgetKey: string;
    x: number;
    y: number;
    w: number;
    h: number;
    config: Record<string, unknown>;
  }> = [];
  const layout: Array<{ i: string; x: number; y: number; w: number; h: number }> = [];
  for (const recipe of recipes) {
    const sourceKey = `role-default:v1:${access.roleId}:${recipe.key}`;
    let definition = definitions.find((widget: { defaultConfig?: Record<string, unknown> }) =>
      widget.defaultConfig?.templateSourceKey === sourceKey,
    );
    if (!definition) {
      const metric = getCustomWidgetMetric(recipe.metricKey);
      if (!metric) continue;
      definition = await storage.dashboard.createCustomWidgetDefinition(userId, {
        name: recipe.name,
        description: recipe.description,
        metricKey: recipe.metricKey,
        visualization: recipe.visualization,
        defaultConfig: {
          ...recipe.defaultConfig,
          templateSourceKey: sourceKey,
        },
      });
      definitions.push(definition);
    }
    const id = `role-default-${recipe.key}`;
    const x = 0;
    const y = widgets.length * 3;
    const w = 6;
    const h = 3;
    const widgetKey = getCustomWidgetKey(definition.id, definition.widgetKeyModule);
    access.widgetKeys.add(widgetKey);
    const widget = {
      id,
      widgetKey,
      x,
      y,
      w,
      h,
      config: recipe.defaultConfig,
    };
    widgets.push(widget);
    layout.push({ i: id, x, y, w, h });
  }
  return {
    id: `role-default-${access.roleId}`,
    userId,
    isDefault: true,
    configVersion: 2,
    layout,
    widgets,
    createdAt: new Date().toISOString(),
  };
}

async function applyVirtualDashboardTemplate(
  userId: string,
  template: VirtualDashboardTemplate,
  access: NonNullable<Awaited<ReturnType<typeof dashboardAccess>>>,
) {
  const definitions = await storage.dashboard.getCustomWidgetDefinitions(userId);
  const widgets: Array<{
    id: string;
    widgetKey: string;
    x: number;
    y: number;
    w: number;
    h: number;
    config: Record<string, unknown>;
  }> = [];
  const layout: Array<{ i: string; x: number; y: number; w: number; h: number }> = [];
  for (const recipe of template.recipes) {
    const metric = getCustomWidgetMetric(recipe.metricKey);
    if (!metric || !hasWidgetPermissions([...metric.requiredPermissions], access.permissions, access.isSuperuser)) {
      continue;
    }
    const sourceKey = `template:v1:${template.id}:${recipe.key}`;
    let definition = definitions.find((widget: { defaultConfig?: Record<string, unknown> }) =>
      widget.defaultConfig?.templateSourceKey === sourceKey,
    );
    if (!definition) {
      definition = await storage.dashboard.createCustomWidgetDefinition(userId, {
        name: recipe.name,
        description: recipe.description,
        metricKey: recipe.metricKey,
        visualization: recipe.visualization,
        defaultConfig: {
          ...recipe.defaultConfig,
          templateSourceKey: sourceKey,
        },
      });
      definitions.push(definition);
    }
    const id = `template-${recipe.key}`;
    const x = 0;
    const y = widgets.length * 3;
    const w = 6;
    const h = 3;
    const widgetKey = getCustomWidgetKey(definition.id, definition.widgetKeyModule);
    access.widgetKeys.add(widgetKey);
    widgets.push({ id, widgetKey, x, y, w, h, config: recipe.defaultConfig });
    layout.push({ i: id, x, y, w, h });
  }
  const parsed = dashboardConfigurationInputSchema.safeParse({ layout, widgets });
  if (!parsed.success) throw new Error("Шаблон содержит некорректную конфигурацию");
  const saved = await storage.dashboard.saveDashboardConfiguration(userId, parsed.data.layout, parsed.data.widgets);
  return sanitizeConfig(saved, access.widgetKeys);
}

function requireLegacyDashboardPermissions(...required: string[]) {
  return async (req: Request, res: Response, next: (error?: unknown) => void) => {
    const userId = req.session.userId;
    if (!userId) return res.status(401).json({ message: "Необходима авторизация" });
    const access = await dashboardAccess(userId);
    if (!access) return res.status(403).json({ message: "Нет назначенной роли" });
    if (
      access.isSuperuser
      || required.every((permission) => access.permissions.includes(permission))
    ) {
      return next();
    }
    return res.status(403).json({ message: "Недостаточно прав для сводки" });
  };
}

function sanitizeConfig<T extends { widgets: Array<{ id: string; widgetKey: string }>; layout: Array<{ i: string }> }>(
  config: T | null,
  allowedWidgetKeys: Set<string>,
): T | null {
  return config ? filterDashboardConfiguration(config, allowedWidgetKeys) : null;
}

function getSummaryPeriod(input: { range?: string; from?: string; to?: string }) {
  if (input.from && input.to) return { startDate: input.from, endDate: input.to };
  const end = new Date();
  const endDate = end.toISOString().slice(0, 10);
  const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()));
  if (input.range === "week") start.setUTCDate(start.getUTCDate() - 6);
  else if (input.range === "quarter") start.setUTCDate(start.getUTCDate() - 89);
  else start.setUTCDate(1);
  return { startDate: start.toISOString().slice(0, 10), endDate };
}

function getPreviousSummaryPeriod(period: { startDate: string; endDate: string }) {
  const start = Date.parse(`${period.startDate}T00:00:00.000Z`);
  const end = Date.parse(`${period.endDate}T00:00:00.000Z`);
  const dayMs = 86_400_000;
  const durationDays = Math.round((end - start) / dayMs) + 1;
  const previousEnd = new Date(start - dayMs);
  const previousStart = new Date(start - durationDays * dayMs);
  return {
    startDate: previousStart.toISOString().slice(0, 10),
    endDate: previousEnd.toISOString().slice(0, 10),
  };
}

function getSummaryMetricChange(current: number, previous: number) {
  return {
    absolute: current - previous,
    percentage: previous === 0
      ? null
      : Number((((current - previous) / Math.abs(previous)) * 100).toFixed(2)),
  };
}

export function registerDashboardRoutes(app: Express) {
  app.get("/api/dashboard/sharing/roles", requireAuth, async (req, res) => {
    try {
      const access = await dashboardAccess(req.session.userId!);
      if (!access) return res.status(403).json({ message: "Нет назначенной роли" });
      const roles = await storage.roles.getAllRoles();
      res.json(roles.map(({ id, name }) => ({ id, name })));
    } catch (error) {
      console.error("Error loading dashboard sharing roles:", error);
      res.status(500).json({ message: "Не удалось загрузить список ролей" });
    }
  });

  // Старые endpoints (для совместимости)
  app.get("/api/dashboard/stats", requireAuth, requireLegacyDashboardPermissions("opt.view", "refueling.view", "movement.view"), async (req, res) => {
    const stats = await storage.dashboard.getDashboardStats();
    res.json(stats);
  });

  app.get("/api/dashboard/recent-operations", requireAuth, requireLegacyDashboardPermissions("opt.view", "refueling.view", "movement.view"), async (req, res) => {
    const operations = await storage.dashboard.getRecentOperations();
    res.json(operations);
  });

  app.get("/api/dashboard/warehouse-stats", requireAuth, requireLegacyDashboardPermissions("warehouses.view"), async (req, res) => {
    const stats = await storage.warehouses.getWarehouseStatsForDashboard();
    res.json(stats);
  });

  app.get("/api/dashboard/week-stats", requireAuth, requireLegacyDashboardPermissions("opt.view", "refueling.view"), async (req, res) => {
    const stats = await storage.dashboard.getWeekStats();
    res.json(stats);
  });

  // ============ НОВЫЕ ENDPOINTS ДЛЯ ВИДЖЕТОВ ============

  // Получить доступные виджеты для пользователя
  app.get("/api/dashboard/widgets/available", requireAuth, async (req, res) => {
    try {
      const userId = req.session.userId;
      if (!userId) return res.status(401).json({ message: "Не авторизован" });
      const access = await dashboardAccess(userId);
      if (!access) {
        return res.status(403).json({ message: "No role assigned" });
      }

      // Keep fixed legacy renderers available to existing saved dashboards,
      // but only expose configurable widgets in the add-widget catalog.
      res.json(access.widgets.filter((widget) => "isCustom" in widget && widget.isCustom));
    } catch (error) {
      console.error("Error fetching available widgets:", error);
      res.status(500).json({ message: "Failed to fetch available widgets" });
    }
  });

  app.get("/api/dashboard/widgets/custom/catalog", requireAuth, async (req, res) => {
    try {
      const access = await dashboardAccess(req.session.userId!);
      if (!access) return res.status(403).json({ message: "Нет назначенной роли" });
      res.json(CUSTOM_WIDGET_METRICS
        .filter((metric) => hasWidgetPermissions(
          [...metric.requiredPermissions],
          access.permissions,
          access.isSuperuser,
        ))
        .map(({ key, label, module, unit, periodType, breakdowns, ...rest }) => ({
          key, label, module, unit, periodType, breakdowns,
          ...("fields" in rest ? { fields: rest.fields } : {}),
        })));
    } catch (error) {
      console.error("Error loading custom widget catalog:", error);
      res.status(500).json({ message: "Не удалось загрузить каталог показателей" });
    }
  });

  app.get("/api/dashboard/widgets/custom/prices-counterparties", requireAuth, async (req, res) => {
    try {
      const access = await dashboardAccess(req.session.userId!);
      if (!access) return res.status(403).json({ message: "Нет назначенной роли" });
      if (!hasWidgetPermissions(["prices.view"], access.permissions, access.isSuperuser)) {
        return res.status(403).json({ message: "Недостаточно прав для цен" });
      }
      res.json(await getPriceBuilderCounterpartyOptions());
    } catch (error) {
      console.error("Error loading price builder counterparties:", error);
      res.status(500).json({ message: "Не удалось загрузить контрагентов для графика цен" });
    }
  });

  app.get("/api/dashboard/widgets/custom/warehouses", requireAuth, async (req, res) => {
    try {
      const userId = req.session.userId!;
      const access = await dashboardAccess(userId);
      if (!access) return res.status(403).json({ message: "Нет назначенной роли" });
      if (!hasWidgetPermissions(["warehouses.view"], access.permissions, access.isSuperuser)) {
        return res.status(403).json({ message: "Недостаточно прав для складов" });
      }

      const allowedLikIds = await storage.warehouses.getUserAllowedLikWarehouseIds(userId);
      const availableWarehouses = (await storage.warehouses.getAllWarehouses())
        .filter((warehouse) => warehouse.isActive
          && (warehouse.equipmentType !== "lik"
            || allowedLikIds === null
            || allowedLikIds.includes(warehouse.id)))
        .map(({ id, name, equipmentType }) => ({ id, name, equipmentType }));
      res.json(availableWarehouses);
    } catch (error) {
      console.error("Error loading custom widget warehouse options:", error);
      res.status(500).json({ message: "Не удалось загрузить доступные склады" });
    }
  });

  app.get("/api/dashboard/widgets/custom/bases", requireAuth, async (req, res) => {
    try {
      const userId = req.session.userId!;
      const access = await dashboardAccess(userId);
      if (!access) return res.status(403).json({ message: "Нет назначенной роли" });
      if (!hasWidgetPermissions(["planning-monthly.view", "warehouses.view"], access.permissions, access.isSuperuser)) {
        return res.status(403).json({ message: "Недостаточно прав для аэропортов планирования" });
      }
      const allowedLikIds = await storage.warehouses.getUserAllowedLikWarehouseIds(userId);
      const accessibleBaseIds = new Set((await storage.warehouses.getAllWarehouses())
        .filter((warehouse) => warehouse.isActive
          && (warehouse.equipmentType !== "lik"
            || allowedLikIds === null
            || allowedLikIds.includes(warehouse.id)))
        .flatMap((warehouse) => warehouse.baseIds ?? []));
      const availableBases = (await storage.bases.getAllBases())
        .filter((basis) => basis.isActive && accessibleBaseIds.has(basis.id))
        .map(({ id, name }) => ({ id, name }));
      res.json(availableBases);
    } catch (error) {
      console.error("Error loading custom widget basis options:", error);
      res.status(500).json({ message: "Не удалось загрузить доступные аэропорты" });
    }
  });

  app.get("/api/dashboard/widgets/custom/fleet-options", requireAuth, async (req, res) => {
    try {
      const access = await dashboardAccess(req.session.userId!);
      if (!access) return res.status(403).json({ message: "Нет назначенной роли" });
      if (!hasWidgetPermissions(["transportation.view"], access.permissions, access.isSuperuser)) {
        return res.status(403).json({ message: "Недостаточно прав для автопарка" });
      }
      res.json(await getFleetFilterOptions());
    } catch (error) {
      console.error("Error loading fleet widget options:", error);
      res.status(500).json({ message: "Не удалось загрузить перевозчиков и машины" });
    }
  });

  app.get("/api/dashboard/widgets/custom/counterparty-margin-options", requireAuth, async (req, res) => {
    try {
      const access = await dashboardAccess(req.session.userId!);
      if (!access) return res.status(403).json({ message: "Нет назначенной роли" });
      if (!hasWidgetPermissions(
        ["opt.view", "refueling.view", "counterparties.view"],
        access.permissions,
        access.isSuperuser,
      )) {
        return res.status(403).json({ message: "Недостаточно прав для маржи контрагентов" });
      }
      res.json(await getCounterpartyMarginOptions());
    } catch (error) {
      console.error("Error loading counterparty margin options:", error);
      res.status(500).json({ message: "Не удалось загрузить контрагентов для показателя маржи" });
    }
  });

  app.get("/api/dashboard/widgets/custom", requireAuth, async (req, res) => {
    try {
      const userId = req.session.userId!;
      const access = await dashboardAccess(userId);
      if (!access) return res.status(403).json({ message: "Нет назначенной роли" });
      const widgets = await storage.dashboard.getCustomWidgetDefinitions(userId);
      const definitions = widgets.flatMap((widget) => {
        const metric = getCustomWidgetMetric(widget.metricKey);
        if (!metric) {
          return [];
        }
        return [{
          ...widget,
          widgetKey: getCustomWidgetKey(widget.id, widget.widgetKeyModule),
          category: "custom",
          defaultWidth: 6,
          defaultHeight: 3,
          minWidth: 3,
          minHeight: 2,
          requiredPermissions: [...metric.requiredPermissions],
          isActive: true,
          isCustom: true,
          metricLabel: metric.label,
          unit: metric.unit,
          canEdit: hasWidgetPermissions([...metric.requiredPermissions], access.permissions, access.isSuperuser),
        }];
      });
      res.json(await Promise.all(definitions.map(async (widget) => ({
        ...widget,
        usage: await storage.dashboard.getCustomWidgetUsage(userId, widget.id),
      }))));
    } catch (error) {
      console.error("Error loading custom dashboard widgets:", error);
      res.status(500).json({ message: "Не удалось загрузить ваши виджеты" });
    }
  });

  app.post("/api/dashboard/widgets/custom/preview", requireAuth, async (req, res) => {
    try {
      const access = await dashboardAccess(req.session.userId!);
      if (!access) return res.status(403).json({ message: "Нет назначенной роли" });
      const parsed = customWidgetPreviewInputSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? "Некорректная настройка виджета" });
      const metric = getCustomWidgetMetric(parsed.data.metricKey);
      if (!metric) return res.status(400).json({ message: "Выбранный показатель не поддерживается" });
      if (!customWidgetSupportsBreakdown(metric, parsed.data.config.breakdownBy)) {
        return res.status(400).json({ message: "Для этого показателя недоступна выбранная группировка" });
      }
      const configError = getCustomWidgetConfigValidationMessage(
        metric,
        parsed.data.visualization,
        parsed.data.config,
      );
      if (configError) return res.status(400).json({ message: configError });
      if (!hasWidgetPermissions([...metric.requiredPermissions], access.permissions, access.isSuperuser)) {
        return res.status(403).json({ message: "Недостаточно прав для этого показателя" });
      }
      const result = await storage.dashboard.getCustomWidgetData({
        name: metric.label,
        description: `Предпросмотр за выбранный период`,
        metricKey: metric.key,
        visualization: parsed.data.visualization,
      }, parsed.data.config, req.session.userId);
      res.json(result);
    } catch (error) {
      console.error("Error previewing custom dashboard widget:", error);
      res.status(500).json({ message: "Не удалось загрузить предпросмотр виджета" });
    }
  });

  app.post("/api/dashboard/widgets/custom", requireAuth, async (req, res) => {
    try {
      const userId = req.session.userId!;
      const access = await dashboardAccess(userId);
      if (!access) return res.status(403).json({ message: "Нет назначенной роли" });
      const parsed = customWidgetDefinitionInputSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? "Некорректная настройка виджета" });
      if (parsed.data.defaultConfig.templateSourceKey) {
        return res.status(400).json({ message: "Служебная метка шаблона задаётся только сервером" });
      }
      const metric = getCustomWidgetMetric(parsed.data.metricKey);
      if (!metric) return res.status(400).json({ message: "Выбранный показатель не поддерживается" });
      if (!customWidgetSupportsBreakdown(metric, parsed.data.defaultConfig.breakdownBy)) {
        return res.status(400).json({ message: "Для этого показателя недоступна выбранная группировка" });
      }
      const configError = getCustomWidgetConfigValidationMessage(
        metric,
        parsed.data.visualization,
        parsed.data.defaultConfig,
      );
      if (configError) return res.status(400).json({ message: configError });
      if (!hasWidgetPermissions([...metric.requiredPermissions], access.permissions, access.isSuperuser)) {
        return res.status(403).json({ message: "Недостаточно прав для этого показателя" });
      }

      const widget = await storage.dashboard.createCustomWidgetDefinition(userId, parsed.data);
      res.status(201).json({
        ...widget,
        widgetKey: getCustomWidgetKey(widget.id, widget.widgetKeyModule),
        category: "custom",
        defaultWidth: 6,
        defaultHeight: 3,
        minWidth: 3,
        minHeight: 2,
        requiredPermissions: [...metric.requiredPermissions],
        isActive: true,
        isCustom: true,
        metricLabel: metric.label,
        unit: metric.unit,
      });
    } catch (error) {
      console.error("Error creating custom dashboard widget:", error);
      res.status(500).json({ message: "Не удалось создать виджет" });
    }
  });

  app.patch("/api/dashboard/widgets/custom/:id", requireAuth, async (req, res) => {
    try {
      const userId = req.session.userId!;
      const access = await dashboardAccess(userId);
      if (!access) return res.status(403).json({ message: "Нет назначенной роли" });
      const existing = await storage.dashboard.getCustomWidgetDefinition(userId, req.params.id);
      if (!existing) return res.status(404).json({ message: "Виджет не найден" });
      const parsed = customWidgetDefinitionInputSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? "Некорректная настройка виджета" });
      const existingSourceKey = typeof existing.defaultConfig?.templateSourceKey === "string"
        ? existing.defaultConfig.templateSourceKey
        : undefined;
      if (parsed.data.defaultConfig.templateSourceKey && !existingSourceKey) {
        return res.status(400).json({ message: "Служебная метка шаблона задаётся только сервером" });
      }
      const metric = getCustomWidgetMetric(parsed.data.metricKey);
      if (!metric) return res.status(400).json({ message: "Выбранный показатель не поддерживается" });
      if (!customWidgetSupportsBreakdown(metric, parsed.data.defaultConfig.breakdownBy)) {
        return res.status(400).json({ message: "Для этого показателя недоступна выбранная группировка" });
      }
      const configError = getCustomWidgetConfigValidationMessage(
        metric,
        parsed.data.visualization,
        parsed.data.defaultConfig,
      );
      if (configError) return res.status(400).json({ message: configError });
      if (!hasWidgetPermissions([...metric.requiredPermissions], access.permissions, access.isSuperuser)) {
        return res.status(403).json({ message: "Недостаточно прав для этого показателя" });
      }

      const widget = await storage.dashboard.updateCustomWidgetDefinition(userId, existing.id, {
        ...parsed.data,
        defaultConfig: {
          ...parsed.data.defaultConfig,
          ...(existingSourceKey ? { templateSourceKey: existingSourceKey } : {}),
        },
      });
      if (!widget) return res.status(404).json({ message: "Виджет не найден" });
      res.json({
        ...widget,
        widgetKey: getCustomWidgetKey(widget.id, widget.widgetKeyModule),
        category: "custom",
        defaultWidth: 6,
        defaultHeight: 3,
        minWidth: 3,
        minHeight: 2,
        requiredPermissions: [...metric.requiredPermissions],
        isActive: true,
        isCustom: true,
        metricLabel: metric.label,
        unit: metric.unit,
      });
    } catch (error) {
      console.error("Error updating custom dashboard widget:", error);
      res.status(500).json({ message: "Не удалось сохранить виджет" });
    }
  });

  app.patch("/api/dashboard/widgets/custom/:id/sharing", requireAuth, async (req, res) => {
    try {
      const userId = req.session.userId!;
      const access = await dashboardAccess(userId);
      if (!access) return res.status(403).json({ message: "Нет назначенной роли" });
      const existing = await storage.dashboard.getCustomWidgetDefinition(userId, req.params.id);
      if (!existing) return res.status(404).json({ message: "Виджет не найден" });
      const roleId = req.body?.roleId;
      if (roleId !== null && (typeof roleId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(roleId))) {
        return res.status(400).json({ message: "Укажите корректную роль или отзовите публикацию" });
      }
      if (roleId !== null && !await storage.roles.getRole(roleId)) {
        return res.status(400).json({ message: "Выбранная роль не найдена" });
      }
      const metric = getCustomWidgetMetric(existing.metricKey);
      if (roleId && (!metric || !hasWidgetPermissions([...metric.requiredPermissions], access.permissions, access.isSuperuser))) {
        return res.status(403).json({ message: "Недостаточно прав для публикации этого показателя" });
      }
      const widget = await storage.dashboard.shareCustomWidgetToRole(userId, existing.id, roleId);
      if (!widget) return res.status(404).json({ message: "Виджет не найден" });
      res.json({ success: true, sharedRoleId: widget.sharedRoleId });
    } catch (error) {
      console.error("Error updating custom widget sharing:", error);
      res.status(500).json({ message: "Не удалось изменить публикацию виджета" });
    }
  });

  app.delete("/api/dashboard/widgets/custom/:id", requireAuth, async (req, res) => {
    try {
      const userId = req.session.userId!;
      const existing = await storage.dashboard.getCustomWidgetDefinition(userId, req.params.id);
      if (!existing) return res.status(404).json({ message: "Виджет не найден" });
      const usage = await storage.dashboard.getCustomWidgetUsage(userId, existing.id);
      if (usage.length) {
        return res.status(409).json({
          message: `Сначала уберите виджет из: ${usage.map((location) => location.name).join(", ")}`,
          usage,
        });
      }
      const deleted = await storage.dashboard.deleteCustomWidgetDefinition(userId, existing.id);
      if (!deleted) return res.status(404).json({ message: "Виджет не найден" });
      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting custom dashboard widget:", error);
      res.status(500).json({ message: "Не удалось удалить виджет" });
    }
  });

  // Получить конфигурацию дашборда пользователя
  app.get("/api/dashboard/configuration", requireAuth, async (req, res) => {
    try {
      const userId = req.session.userId;
      if (!userId) {
        return res.status(401).json({ message: "Не авторизован" });
      }

      const access = await dashboardAccess(userId);
      if (!access) return res.status(403).json({ message: "Нет назначенной роли" });
      const config = await storage.dashboard.getUserDashboard(userId);
      if (config) {
        return res.json(sanitizeConfig(config, access.widgetKeys));
      }

      return res.json(await buildRoleDefaultConfiguration(userId, access));
    } catch (error) {
      console.error("Error fetching dashboard configuration:", error);
      res.status(500).json({ message: "Ошибка получения конфигурации" });
    }
  });

  app.post("/api/dashboard/reset", requireAuth, async (req, res) => {
    try {
      const userId = req.session.userId;
      if (!userId) return res.status(401).json({ message: "Не авторизован" });
      const access = await dashboardAccess(userId);
      if (!access) return res.status(403).json({ message: "Нет назначенной роли" });

      const defaultConfig = await buildRoleDefaultConfiguration(userId, access);
      const parsed = dashboardConfigurationInputSchema.safeParse({
        layout: defaultConfig.layout,
        widgets: defaultConfig.widgets,
      });
      if (!parsed.success) {
        return res.status(409).json({ message: "Шаблон роли содержит некорректные настройки" });
      }

      const config = await storage.dashboard.saveDashboardConfiguration(
        userId,
        parsed.data.layout,
        parsed.data.widgets,
      );
      res.json(sanitizeConfig(config, access.widgetKeys));
    } catch (error) {
      console.error("Error resetting dashboard:", error);
      res.status(500).json({ message: "Не удалось восстановить шаблон роли" });
    }
  });

  // Сохранить конфигурацию дашборда
  app.post("/api/dashboard/configuration", requireAuth, async (req, res) => {
    try {
      const userId = req.session.userId;
      if (!userId) {
        return res.status(401).json({ message: "Не авторизован" });
      }

      const parsed = dashboardConfigurationInputSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? "Неверные данные" });
      const access = await dashboardAccess(userId);
      if (!access) return res.status(403).json({ message: "Нет назначенной роли" });
      if (parsed.data.widgets.some((widget) => !access.widgetKeys.has(widget.widgetKey))) {
        return res.status(403).json({ message: "Конфигурация содержит недоступный виджет" });
      }

      const config = await storage.dashboard.saveDashboardConfiguration(
        userId,
        parsed.data.layout,
        parsed.data.widgets,
      );
      res.json(config);
    } catch (error) {
      console.error("Error saving dashboard configuration:", error);
      res.status(500).json({ message: "Ошибка сохранения конфигурации" });
    }
  });

  // Получить данные для конкретного виджета
  app.get("/api/dashboard/widget/:widgetKey", requireAuth, async (req, res) => {
    try {
      const userId = req.session.userId;
      if (!userId) return res.status(401).json({ message: "Не авторизован" });
      const access = await dashboardAccess(userId);
      if (!access) return res.status(403).json({ message: "Нет назначенной роли" });
      const customWidgetId = getCustomWidgetId(req.params.widgetKey);
      if (customWidgetId) {
        const customWidget = await storage.dashboard.getAccessibleCustomWidgetDefinition(
          userId,
          access.roleId,
          customWidgetId,
        );
        if (!customWidget) return res.status(404).json({ message: "Виджет не найден" });
        const storedMetric = getCustomWidgetMetric(customWidget.metricKey);
        if (!storedMetric) return res.status(404).json({ message: "Показатель виджета больше не поддерживается" });
        const parsedConfig = customWidgetConfigSchema.safeParse({
          ...customWidget.defaultConfig,
          ...req.query,
        });
        if (!parsedConfig.success) {
          return res.status(400).json({ message: parsedConfig.error.issues[0]?.message ?? "Недопустимый фильтр" });
        }
        const requestedMetricKey = storedMetric.periodType === "records"
          ? parsedConfig.data.recordMetricKey ?? storedMetric.key
          : storedMetric.key;
        const metric = getCustomWidgetMetric(requestedMetricKey);
        if (!metric
          || (storedMetric.periodType === "records" && metric.periodType !== "records")
          || (storedMetric.periodType !== "records" && metric.key !== storedMetric.key)) {
          return res.status(400).json({ message: "Для этого виджета нельзя выбрать указанный раздел записей" });
        }
        if (!hasWidgetPermissions([...metric.requiredPermissions], access.permissions, access.isSuperuser)) {
          return res.status(403).json({ message: "Недостаточно прав для этого раздела записей" });
        }
        if (!customWidgetSupportsBreakdown(metric, parsedConfig.data.breakdownBy)) {
          return res.status(400).json({ message: "Для этого показателя недоступна выбранная группировка" });
        }
        const configError = getCustomWidgetConfigValidationMessage(
          metric,
          customWidget.visualization as "kpi" | "line" | "bar" | "pie" | "table",
          parsedConfig.data,
        );
        if (configError) return res.status(400).json({ message: configError });
        const data = await storage.dashboard.getCustomWidgetData(
          { ...customWidget, metricKey: metric.key },
          parsedConfig.data,
          userId,
        );
        return res.json(data);
      }

      const widget = await storage.dashboard.getWidgetDefinitionByKey(req.params.widgetKey);
      if (!widget) return res.status(404).json({ message: "Виджет не найден" });
      if (!hasWidgetPermissions(
        widgetRequiredPermissions(widget.widgetKey, widget.requiredPermissions),
        access.permissions,
        access.isSuperuser,
      )) {
        return res.status(403).json({ message: "Недостаточно прав для этого виджета" });
      }

      let data;
      if (req.params.widgetKey === "opt_summary" || req.params.widgetKey === "refueling_summary") {
        const filters = dashboardSummaryFilterSchema.safeParse(req.query);
        if (!filters.success) {
          return res.status(400).json({ message: filters.error.issues[0]?.message ?? "Недопустимый фильтр" });
        }
        const { startDate, endDate } = getSummaryPeriod(filters.data);
        const previousPeriod = filters.data.compareFrom && filters.data.compareTo
          ? { startDate: filters.data.compareFrom, endDate: filters.data.compareTo }
          : getPreviousSummaryPeriod({ startDate, endDate });
        const module = req.params.widgetKey === "opt_summary" ? "opt" : "refueling";
        const [currentSummary, previousSummary] = await Promise.all([
          storage.analytics.getAssistantAnalyticsSummary(
            startDate,
            endDate,
            module,
            filters.data.basisId,
          ),
          storage.analytics.getAssistantAnalyticsSummary(
            previousPeriod.startDate,
            previousPeriod.endDate,
            module,
            filters.data.basisId,
          ),
        ]);
        const totalRevenue = currentSummary.totalRevenue ?? 0;
        const totalProfit = currentSummary.totalProfit ?? 0;
        const totalVolumeTonnes = currentSummary.totalVolumeTonnes ?? 0;
        const previousRevenue = previousSummary.totalRevenue ?? 0;
        const previousProfit = previousSummary.totalProfit ?? 0;
        const previousVolumeTonnes = previousSummary.totalVolumeTonnes ?? 0;
        data = {
          ...currentSummary,
          previousPeriod: {
            ...previousPeriod,
            operationCount: previousSummary.operationCount ?? 0,
            totalRevenue: previousRevenue,
            totalProfit: previousProfit,
            totalVolumeTonnes: previousVolumeTonnes,
          },
          changes: {
            totalRevenue: getSummaryMetricChange(totalRevenue, previousRevenue),
            totalProfit: getSummaryMetricChange(totalProfit, previousProfit),
            totalVolumeTonnes: getSummaryMetricChange(totalVolumeTonnes, previousVolumeTonnes),
          },
        };
      } else if (["opt_stats", "refueling_stats", "profit_month", "recent_operations"].includes(req.params.widgetKey)) {
        const filters = dashboardSummaryFilterSchema.safeParse(req.query);
        if (!filters.success) {
          return res.status(400).json({ message: filters.error.issues[0]?.message ?? "Недопустимый фильтр" });
        }
        const { startDate, endDate } = getSummaryPeriod(filters.data);
        data = await storage.dashboard.getWidgetData(req.params.widgetKey, {
          range: "custom",
          from: startDate,
          to: endDate,
        });
      } else {
        data = await storage.dashboard.getWidgetData(req.params.widgetKey);
      }

      if (data === null) {
        return res.status(404).json({ message: "Виджет не найден" });
      }

      res.json(data);
    } catch (error) {
      console.error("Error fetching widget data:", error);
      res.status(500).json({ message: "Ошибка получения данных виджета" });
    }
  });

  app.get("/api/dashboard/widget/:widgetKey/filters", requireAuth, async (req, res) => {
    try {
      const userId = req.session.userId;
      if (!userId) return res.status(401).json({ message: "Не авторизован" });
      const module = req.params.widgetKey === "opt_summary"
        ? "opt"
        : req.params.widgetKey === "refueling_summary"
          ? "refueling"
          : null;
      if (!module) return res.status(404).json({ message: "Фильтры виджета не найдены" });

      const widget = await storage.dashboard.getWidgetDefinitionByKey(req.params.widgetKey);
      if (!widget) return res.status(404).json({ message: "Виджет не найден" });
      const access = await dashboardAccess(userId);
      if (!access) return res.status(403).json({ message: "Нет назначенной роли" });
      if (!hasWidgetPermissions(
        widgetRequiredPermissions(widget.widgetKey, widget.requiredPermissions),
        access.permissions,
        access.isSuperuser,
      )) {
        return res.status(403).json({ message: "Недостаточно прав для фильтров этого виджета" });
      }

      res.json(await storage.analytics.getDashboardSummaryBases(module));
    } catch (error) {
      console.error("Error fetching dashboard widget filters:", error);
      res.status(500).json({ message: "Не удалось загрузить фильтры" });
    }
  });

  // Template routes
  app.get("/api/dashboard/templates", requireAuth, async (req, res) => {
    try {
      const category = req.query.category as string | undefined;
      const userId = req.session.userId!;
      const access = await dashboardAccess(userId);
      if (!access) return res.status(403).json({ message: "Нет назначенной роли" });
      const storedTemplates = await storage.dashboard.getTemplates("user");
      const virtualTemplates = getVirtualDashboardTemplates(access);
      const templates = [
        ...storedTemplates
          .filter((template) => template.createdBy === userId || template.roleId === access.roleId)
          .filter((template) => !category || category === "user")
          .filter((template) => template.category === "user")
          .map((template) => ({
            ...template,
            canDelete: template.createdBy === userId,
            ...filterDashboardConfiguration(template, access.widgetKeys),
          })),
        ...virtualTemplates.filter((template) => !category || template.category === category),
      ];
      res.json(templates);
    } catch (error) {
      console.error("Error fetching templates:", error);
      res.status(500).json({ message: "Failed to fetch templates" });
    }
  });

  app.get("/api/dashboard/templates/:id", requireAuth, async (req, res) => {
    try {
      const access = await dashboardAccess(req.session.userId!);
      if (!access) return res.status(403).json({ message: "Нет назначенной роли" });
      const virtualTemplate = getVirtualDashboardTemplate(req.params.id, access);
      if (virtualTemplate) return res.json(virtualTemplate);
      const template = await storage.dashboard.getTemplate(req.params.id);
      if (!template
        || !template.isActive
        || template.category !== "user"
        || (template.createdBy !== req.session.userId && template.roleId !== access.roleId)) {
        return res.status(404).json({ message: "Template not found" });
      }
      res.json({
        ...template,
        canDelete: template.createdBy === req.session.userId,
        ...filterDashboardConfiguration(template, access.widgetKeys),
      });
    } catch (error) {
      console.error("Error fetching template:", error);
      res.status(500).json({ message: "Failed to fetch template" });
    }
  });

  app.post("/api/dashboard/templates", requireAuth, async (req, res) => {
    try {
      const userId = req.session.userId!;
      const access = await dashboardAccess(userId);
      if (!access) return res.status(403).json({ message: "Нет назначенной роли" });
      const parsed = dashboardConfigurationInputSchema.safeParse({
        layout: req.body.layout,
        widgets: req.body.widgets,
      });
      if (!parsed.success) return res.status(400).json({ message: "Некорректная конфигурация шаблона" });
      if (parsed.data.widgets.some((widget) => !access.widgetKeys.has(widget.widgetKey))) {
        return res.status(403).json({ message: "Шаблон содержит недоступный виджет" });
      }
      const name = typeof req.body.name === "string" ? req.body.name.trim().slice(0, 120) : "";
      if (!name) return res.status(400).json({ message: "Укажите название шаблона" });
      const roleId = req.body.roleId ?? null;
      if (roleId !== null && (typeof roleId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(roleId))) {
        return res.status(400).json({ message: "Укажите корректную роль" });
      }
      if (roleId && !await storage.roles.getRole(roleId)) {
        return res.status(400).json({ message: "Выбранная роль не найдена" });
      }
      const template = await storage.dashboard.createTemplate({
        name,
        description: typeof req.body.description === "string" ? req.body.description.trim().slice(0, 1000) : null,
        category: "user",
        roleId,
        layout: parsed.data.layout,
        widgets: parsed.data.widgets,
        isSystem: false,
        isActive: true,
        createdBy: userId,
      });
      if (!template.name) return res.status(400).json({ message: "Укажите название шаблона" });
      res.json(template);
    } catch (error) {
      console.error("Error creating template:", error);
      res.status(500).json({ message: "Failed to create template" });
    }
  });

  app.patch("/api/dashboard/templates/:id", requireAuth, async (req, res) => {
    try {
      const existing = await storage.dashboard.getTemplate(req.params.id);
      if (!existing || existing.isSystem || existing.createdBy !== req.session.userId) {
        return res.status(404).json({ message: "Template not found" });
      }
      const access = await dashboardAccess(req.session.userId!);
      if (!access) return res.status(403).json({ message: "Нет назначенной роли" });
      let config: { layout: any[]; widgets: any[] } | undefined;
      if (req.body.layout !== undefined || req.body.widgets !== undefined) {
        const parsed = dashboardConfigurationInputSchema.safeParse({
          layout: req.body.layout,
          widgets: req.body.widgets,
        });
        if (!parsed.success || parsed.data.widgets.some((widget) => !access.widgetKeys.has(widget.widgetKey))) {
          return res.status(400).json({ message: "Некорректная конфигурация шаблона" });
        }
        config = parsed.data;
      }
      let roleId = existing.roleId;
      if (Object.hasOwn(req.body, "roleId")) {
        roleId = req.body.roleId;
        if (roleId !== null && (typeof roleId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(roleId))) {
          return res.status(400).json({ message: "Укажите корректную роль" });
        }
        if (roleId && !await storage.roles.getRole(roleId)) {
          return res.status(400).json({ message: "Выбранная роль не найдена" });
        }
      }
      const template = await storage.dashboard.updateTemplate(
        req.params.id,
        {
          name: typeof req.body.name === "string" ? req.body.name.trim().slice(0, 120) : existing.name,
          description: typeof req.body.description === "string" ? req.body.description.trim().slice(0, 1000) : existing.description,
          roleId,
          ...(config ?? {}),
        },
      );
      res.json(template);
    } catch (error) {
      console.error("Error updating template:", error);
      res.status(500).json({ message: "Failed to update template" });
    }
  });

  app.delete("/api/dashboard/templates/:id", requireAuth, async (req, res) => {
    try {
      const existing = await storage.dashboard.getTemplate(req.params.id);
      if (!existing || existing.isSystem || existing.createdBy !== req.session.userId) {
        return res.status(404).json({ message: "Template not found" });
      }
      await storage.dashboard.deleteTemplate(req.params.id);
      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting template:", error);
      res.status(500).json({ message: "Failed to delete template" });
    }
  });

  app.post(
    "/api/dashboard/templates/:id/apply",
    requireAuth,
    async (req, res) => {
      try {
        const access = await dashboardAccess(req.session.userId!);
        if (!access) return res.status(403).json({ message: "Нет назначенной роли" });
        const virtualTemplate = getVirtualDashboardTemplate(req.params.id, access);
        if (virtualTemplate) {
          return res.json(await applyVirtualDashboardTemplate(req.session.userId!, virtualTemplate, access));
        }
        const existing = await storage.dashboard.getTemplate(req.params.id);
        if (!existing
          || !existing.isActive
          || existing.category !== "user"
          || (existing.createdBy !== req.session.userId && existing.roleId !== access.roleId)) {
          return res.status(404).json({ message: "Template not found" });
        }
        const sanitized = filterDashboardConfiguration(existing, access.widgetKeys);
        const parsed = dashboardConfigurationInputSchema.safeParse({
          layout: sanitized.layout,
          widgets: sanitized.widgets,
        });
        if (!parsed.success) return res.status(400).json({ message: "Шаблон содержит некорректную конфигурацию" });
        const config = await storage.dashboard.saveDashboardConfiguration(
          req.session.userId!,
          parsed.data.layout,
          parsed.data.widgets,
        );
        res.json(sanitizeConfig(config, access.widgetKeys));
      } catch (error) {
        console.error("Error applying template:", error);
        res.status(500).json({ message: "Failed to apply template" });
      }
    },
  );

  // Export/Import configuration
  app.get("/api/dashboard/export", requireAuth, async (req, res) => {
    try {
      const config = await storage.dashboard.getUserDashboard(
        req.session.userId!,
      );
      if (!config) {
        return res.status(404).json({ message: "Dashboard configuration not found" });
      }

      const access = await dashboardAccess(req.session.userId!);
      if (!access) return res.status(403).json({ message: "Нет назначенной роли" });
      const safeConfig = sanitizeConfig(config, access.widgetKeys)!;
      const exportData = {
        version: "1.2",
        exportedAt: new Date().toISOString(),
        configuration: {
          layout: safeConfig.layout,
          widgets: safeConfig.widgets,
        },
      };

      res.setHeader("Content-Type", "application/json");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="dashboard-config-${Date.now()}.json"`,
      );
      res.json(exportData);
    } catch (error) {
      console.error("Error exporting configuration:", error);
      res.status(500).json({ message: "Failed to export configuration" });
    }
  });

  app.post("/api/dashboard/import", requireAuth, async (req, res) => {
    try {
      const version = req.body?.version;
      if (version !== undefined && version !== "1.1" && version !== "1.2") {
        return res.status(400).json({ message: "Версия файла конфигурации не поддерживается" });
      }
      const configuration = req.body?.configuration;

      const parsed = dashboardConfigurationInputSchema.safeParse(configuration);
      if (!parsed.success) return res.status(400).json({ message: "Invalid configuration format" });
      const access = await dashboardAccess(req.session.userId!);
      if (!access) return res.status(403).json({ message: "Нет назначенной роли" });
      if (parsed.data.widgets.some((widget) => !access.widgetKeys.has(widget.widgetKey))) {
        return res.status(403).json({ message: "Импорт содержит недоступный виджет" });
      }

      const config = await storage.dashboard.saveDashboardConfiguration(
        req.session.userId!,
        parsed.data.layout,
        parsed.data.widgets,
      );

      res.json(config);
    } catch (error) {
      console.error("Error importing configuration:", error);
      res.status(500).json({ message: "Failed to import configuration" });
    }
  });

  // Admin: Widget definitions management
  app.get("/api/admin/widgets", requireAuth, requirePermission("widgets", "view"), async (req, res) => {
    try {
      const widgets = await storage.dashboard.getAllWidgetDefinitions();
      res.json(widgets);
    } catch (error) {
      console.error("Error fetching widget definitions:", error);
      res.status(500).json({ message: "Failed to fetch widgets" });
    }
  });

  app.post("/api/admin/widgets", requireAuth, requirePermission("widgets", "edit"), async (req, res) => {
    try {
      const widget = await storage.dashboard.createWidgetDefinition(req.body);
      res.json(widget);
    } catch (error) {
      console.error("Error creating widget:", error);
      res.status(500).json({ message: "Failed to create widget" });
    }
  });

  app.patch("/api/admin/widgets/:id", requireAuth, requirePermission("widgets", "edit"), async (req, res) => {
    try {
      const widget = await storage.dashboard.updateWidgetDefinition(
        req.params.id,
        req.body,
      );
      res.json(widget);
    } catch (error) {
      console.error("Error updating widget:", error);
      res.status(500).json({ message: "Failed to update widget" });
    }
  });
}
