import type { Express } from "express";
import { createServer, type Server } from "http";
import { registerAuthRoutes } from "./modules/users/routes/auth";
import { registerAdminRoutes } from "./modules/users/routes/admin";
import { registerPricesRoutes } from "./modules/prices/routes/prices";
import { registerDeliveryRoutes } from "./modules/delivery/routes/delivery";
import { seedDefaultRoles } from "./modules/users/routes/utils";
import { registerSuppliersRoutes } from "./modules/suppliers/routes/suppliers";
import { registerBasesRoutes } from "./modules/bases/routes/bases";
import { registerCustomersRoutes } from "./modules/customers/routes/customers";
import { registerLogisticsRoutes } from "./modules/logistics/routes/logistics";
import { registerWarehousesOperationsRoutes } from "./modules/warehouses/routes/warehouses";
import { registerMovementRoutes } from "./modules/movement/routes/movement";
import { registerOptRoutes } from "./modules/opt/routes/opt";
import { registerRefuelingOperationsRoutes } from "./modules/refueling/routes/refueling";
import { registerDashboardRoutes } from "./modules/dashboard/routes/dashboard";
import { enrichAuditContext } from "./modules/audit/middleware/audit-middleware";
import { registerAuditRoutes } from "./modules/audit/routes/audit";
import { registerCashflowRoutes } from "./modules/finance/routes/cashflow";
import { registerPaymentCalendarRoutes } from "./modules/finance/routes/payment-calendar";
import { registerPriceCalculationRoutes } from "./modules/finance/routes/price-calculation";
import { registerReportsRoutes } from "./modules/reports/routes/reports";
import { registerAnalyticsRoutes } from "./modules/analytics/routes/analytics";
import { registerRegistriesRoutes } from "./modules/registries/routes/registries";
import { registerPlanningRoutes } from "./modules/planning/routes/planning";
import { registerGovernmentContractRoutes } from "./modules/gov-contracts/routes/gov-contracts";
import { registerBudgetRoutes } from "./modules/budget/routes/budget";
import { registerManagementReportRoutes } from "./modules/management-report/routes/management-report";
import { registerExportRoutes } from "./modules/export/routes/export";
import { registerExchangeRatesRoutes } from "./modules/exchange-rates/routes/exchange-rates";
import { registerStorageCardsRoutes } from "./modules/storage-cards/routes/storage-cards";
import { registerRefuelingAbroadRoutes } from "./modules/refueling-abroad/routes/refueling-abroad";
import { registerCurrenciesRoutes } from "./modules/currencies/routes/currencies";
import { registerEquipmentRoutes } from "./modules/warehouses-equipment/routes/equipment";
import { registerEquipmentMovementRoutes } from "./modules/equipment-movement/routes/equipment-movement";
import { registerTransportationRoutes } from "./modules/transportation/routes/transportation";
import { registerSettingsRoutes } from "./modules/settings/routes/settings";
import { registerAviationRoutes } from "./modules/aviation/routes/aviation-routes";
import { registerRailwayRoutes } from "./modules/railway/routes/railway";
import { registerExchangeDealsRoutes } from "./modules/exchange-deals/routes/exchange-deals";
import { registerExchangeAdvancesRoutes } from "./modules/exchange-advances/routes/exchange-advances";
import { registerLogisticsPlanRoutes } from "./modules/logistics-plan/routes/logistics-plan";
import { registerCatalogRoutes } from "./modules/catalogs/routes/catalogs";
import { registerIntegrationRoutes } from "./modules/integrations/routes/integrations";
import { registerAssistantRoutes } from "./modules/assistant/routes/assistant";
import { registerOnboardingRoutes } from "./modules/onboarding/routes/onboarding";
import { registerActivityRoutes } from "./modules/activity/routes/activity";
import { SSEService } from "./services/sse-service";

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {
  // Trust proxy - required for Replit deployment and reverse proxies
  app.set("trust proxy", 1);

  // Health check endpoint (used by Docker HEALTHCHECK and load balancers)
  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", timestamp: new Date().toISOString() });
  });

  await seedDefaultRoles();

  // SSE Endpoint
  app.get("/api/events", (req, res) => {
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders();
    SSEService.register(res);
  });


  // Apply audit context enrichment globally
  app.use(enrichAuditContext);

  // Register all route modules
  registerAuthRoutes(app);
  registerAdminRoutes(app);
  registerSuppliersRoutes(app);
  registerBasesRoutes(app);
  registerCustomersRoutes(app);
  registerLogisticsRoutes(app);
  registerPricesRoutes(app);
  registerDeliveryRoutes(app);
  registerWarehousesOperationsRoutes(app);
  registerMovementRoutes(app);
  registerAuditRoutes(app);
  registerOptRoutes(app);
  registerRefuelingOperationsRoutes(app);
  registerDashboardRoutes(app);
  registerCashflowRoutes(app);
  registerPaymentCalendarRoutes(app);
  registerPriceCalculationRoutes(app);
  registerReportsRoutes(app);
  registerAnalyticsRoutes(app);
  registerRegistriesRoutes(app);
  registerPlanningRoutes(app);
  registerGovernmentContractRoutes(app);
  registerBudgetRoutes(app);
  registerManagementReportRoutes(app);
  registerExportRoutes(app);
  registerExchangeRatesRoutes(app);
  registerStorageCardsRoutes(app);
  registerRefuelingAbroadRoutes(app);
  registerCurrenciesRoutes(app);
  registerEquipmentRoutes(app);
  registerEquipmentMovementRoutes(app);
  registerTransportationRoutes(app);
  registerSettingsRoutes(app);
  registerAviationRoutes(app);
  registerRailwayRoutes(app);
  registerExchangeDealsRoutes(app);
  registerExchangeAdvancesRoutes(app);
  registerLogisticsPlanRoutes(app);
  registerCatalogRoutes(app);
  registerIntegrationRoutes(app);
  registerAssistantRoutes(app);
  registerOnboardingRoutes(app);
  registerActivityRoutes(app);

  return httpServer;
}