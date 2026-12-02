import { Switch, Route, useLocation } from "wouter";
import { queryClient, setGlobalRedirectHandler } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/components/theme-provider";
import { ThemeToggle } from "@/components/theme-toggle";
import { AuthProvider, useAuth } from "@/hooks/use-auth";
import { useWarehouseSSE } from "@/hooks/use-warehouse-sse";
import {
  SidebarProvider,
  SidebarTrigger,
  SidebarInset,
} from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { Loader2, Bell } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "./lib/queryClient";

import AuthPage from "@/pages/auth-page";
import CustomizableDashboard from "@/pages/dashboard/index";
import OptPage from "@/pages/opt-page";
import RefuelingPage from "@/pages/refueling-page";
import EquipmentsPage from "@/pages/warehouses-equipment/equipment-page";
import ExchangeDealsPage from "@/pages/exchange-deals-page";
import ExchangeAdvancesPage from "@/pages/exchange-advances-page";
import ExchangeDirectoriesPage from "@/pages/exchange-directories-page";
import MovementPage from "@/pages/movement-page";
import WarehousesPage from "@/pages/warehouses-page";
import PricesPage from "@/pages/prices-page";
import DeliveryPage from "@/pages/delivery-page";
import CounterpartiesPage from "@/pages/counterparties/index";
import DirectoriesPage from "@/pages/directories-page";
import UsersPage from "@/pages/admin/users-page";
import RolesPage from "@/pages/admin/roles-page";
import OnboardingAdminPage from "@/pages/admin/onboarding-page";
import ActivityPage from "@/pages/activity-page";
import SettingsPage from "@/pages/admin/settings-page";
import Integration1CPage from "@/pages/admin/integrations-1c-page";
import WidgetsPage from "@/pages/admin/widgets-page";
import CashflowPage from "@/pages/finance/cashflow-page";
import PaymentCalendarPage from "@/pages/finance/payment-calendar-page";
import PriceCalculationPage from "@/pages/finance/price-calculation-page";
import DailyReportsPage from "@/pages/reports/daily-reports-page";
import AnalyticsPage from "@/pages/reports/analytics-page";
import RegistriesPage from "@/pages/reports/registries-page";
import PlanningPage from "@/pages/planning/planning-page";
import GovContractsPage from "@/pages/reports/gov-contracts-page";
import BudgetPage from "@/pages/reports/budget-page";
import ManagementReportPage from "@/pages/reports/management-report-page";
import NotFound from "@/pages/not-found";
import StorageCardsPage from "@/pages/storage-cards/storage-cards-page";
import RefuelingAbroadPage from "@/pages/refueling-abroad";
import EquipmentMovementPage from "@/pages/equipment-movement/equipment-movement-page";

import InDevelopmentPage from "@/pages/shared/in-development";
import TransportationPage from "@/pages/transportation/transportation-page";
import LogisticsPlanPage from "@/pages/logistics-plan/logistics-plan-page";
import { AssistantChat } from "@/components/assistant-chat";
import { RoleOnboarding } from "@/components/role-onboarding";
import { ActivityHeartbeat } from "@/components/activity-heartbeat";

function ProtectedRoute({
  component: Component,
  permission,
}: {
  component: React.ComponentType;
  permission?: { module: string; action: string };
}) {
  const { user, isLoading, hasPermission } = useAuth();

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!user) {
    return <AuthPage />;
  }

  if (permission && !hasPermission(permission.module, permission.action)) {
    return (
      <div className="mx-auto max-w-xl rounded-lg border border-border p-6 text-center" role="alert">
        <h1 className="text-lg font-semibold">Нет доступа к странице</h1>
        <p className="mt-2 text-sm text-muted-foreground">Обратитесь к администратору, чтобы изменить права роли.</p>
      </div>
    );
  }

  return <Component />;
}

function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, isLoading, isAdmin, hasPermission } = useAuth();
  const [, setLocation] = useLocation();

  useWarehouseSSE(!!user);
  const { data: integrationStatus } = useQuery<{ pendingReviewCount: number }>({
    queryKey: ["/api/admin/integrations/1c/status"],
    queryFn: async () => {
      const response = await apiRequest("GET", "/api/admin/integrations/1c/status");
      if (!response.ok) throw new Error("Не удалось получить уведомления интеграции");
      return response.json();
    },
    enabled: !!user && isAdmin,
    refetchInterval: 60_000,
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!user) {
    return <AuthPage />;
  }

  const sidebarStyle = {
    "--sidebar-width": "16rem",
    "--sidebar-width-icon": "3rem",
  };

  return (
    <SidebarProvider style={sidebarStyle as React.CSSProperties}>
      <div className="flex h-screen w-full">
        <ActivityHeartbeat />
        <AppSidebar />
        <SidebarInset className="flex flex-col flex-1">
          <header className="flex h-14 items-center justify-between gap-4 border-b px-4 lg:px-6">
            <div className="flex items-center gap-4">
              <SidebarTrigger data-testid="button-sidebar-toggle" data-tour="sidebar-toggle" />
            </div>
            <div className="flex items-center gap-2">
              <AssistantChat
                canAccess={
                  hasPermission("reports", "view")
                  && (
                    hasPermission("opt", "view")
                    || hasPermission("refueling", "view")
                    || hasPermission("finance", "view")
                    || hasPermission("warehouses", "view")
                    || hasPermission("planning-monthly", "view")
                    || hasPermission("budget", "view")
                    || isAdmin
                  )
                }
              />
              <RoleOnboarding />

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="h-9 w-9">
                    <span className="relative">
                      <Bell className="h-4 w-4" />
                      {!!integrationStatus?.pendingReviewCount && isAdmin && (
                        <span className="absolute -right-2 -top-2 min-w-4 rounded-full bg-destructive px-1 text-[10px] leading-4 text-destructive-foreground">
                          {integrationStatus.pendingReviewCount > 99 ? "99+" : integrationStatus.pendingReviewCount}
                        </span>
                      )}
                    </span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {isAdmin && integrationStatus?.pendingReviewCount ? (
                    <DropdownMenuItem onSelect={() => setLocation("/admin/integrations-1c")}>
                      Новые записи из 1С: {integrationStatus.pendingReviewCount}
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem className="text-muted-foreground italic">В разработке</DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>

              <ThemeToggle />
            </div>
          </header>
          <main className="flex-1 overflow-auto p-4 lg:p-6">{children}</main>
        </SidebarInset>
      </div>
    </SidebarProvider>
  );
}

function LikRefuelingPage() {
  return <RefuelingPage equipmentType="lik" />;
}

function Router() {
  const [, setLocation] = useLocation();

  useEffect(() => {
    setGlobalRedirectHandler(() => {
      queryClient.setQueryData(["/api/auth/user"], null);
      setLocation("/auth");
    });
  }, [setLocation]);

  return (
    <Switch>
      <Route path="/auth" component={AuthPage} />

      <Route path="/">
        <AppLayout>
          <ProtectedRoute component={CustomizableDashboard} />
        </AppLayout>
      </Route>

      <Route path="/dashboard">
        <AppLayout>
          <ProtectedRoute component={CustomizableDashboard} />
        </AppLayout>
      </Route>

      <Route path="/activity">
        <AppLayout>
          <ProtectedRoute component={ActivityPage} />
        </AppLayout>
      </Route>

      <Route path="/opt">
        <AppLayout>
          <ProtectedRoute component={OptPage} />
        </AppLayout>
      </Route>

      <Route path="/refueling">
        <AppLayout>
          <ProtectedRoute component={RefuelingPage} />
        </AppLayout>
      </Route>

      <Route path="/exchange">
        <AppLayout>
          <ProtectedRoute component={InDevelopmentPage} />
        </AppLayout>
      </Route>

      <Route path="/exchange-deals">
        <AppLayout>
          <ProtectedRoute component={ExchangeDealsPage} />
        </AppLayout>
      </Route>

      <Route path="/exchange-advances">
        <AppLayout>
          <ProtectedRoute component={ExchangeAdvancesPage} />
        </AppLayout>
      </Route>

      <Route path="/exchange-directories">
        <AppLayout>
          <ProtectedRoute component={ExchangeDirectoriesPage} />
        </AppLayout>
      </Route>

      <Route path="/movement">
        <AppLayout>
          <ProtectedRoute component={MovementPage} />
        </AppLayout>
      </Route>

      <Route path="/warehouses">
        <AppLayout>
          <ProtectedRoute component={WarehousesPage} />
        </AppLayout>
      </Route>

      <Route path="/prices">
        <AppLayout>
          <ProtectedRoute component={PricesPage} />
        </AppLayout>
      </Route>

      <Route path="/delivery">
        <AppLayout>
          <ProtectedRoute component={DeliveryPage} />
        </AppLayout>
      </Route>

      <Route path="/counterparties">
        <AppLayout>
          <ProtectedRoute component={CounterpartiesPage} />
        </AppLayout>
      </Route>

      <Route path="/directories">
        <AppLayout>
          <ProtectedRoute component={DirectoriesPage} />
        </AppLayout>
      </Route>

      <Route path="/abroad">
        <AppLayout>
          <ProtectedRoute component={RefuelingAbroadPage} />
        </AppLayout>
      </Route>

      <Route path="/storage-cards">
        <AppLayout>
          <ProtectedRoute component={StorageCardsPage} />
        </AppLayout>
      </Route>

      <Route path="/finance/cashflow">
        <AppLayout>
          <ProtectedRoute component={CashflowPage} />
        </AppLayout>
      </Route>

      <Route path="/finance/payment-calendar">
        <AppLayout>
          <ProtectedRoute component={PaymentCalendarPage} />
        </AppLayout>
      </Route>

      <Route path="/finance/price-calculation">
        <AppLayout>
          <ProtectedRoute component={PriceCalculationPage} />
        </AppLayout>
      </Route>

      <Route path="/reports/current">
        <AppLayout>
          <ProtectedRoute component={DailyReportsPage} />
        </AppLayout>
      </Route>

      <Route path="/reports/analytics">
        <AppLayout>
          <ProtectedRoute component={AnalyticsPage} />
        </AppLayout>
      </Route>

      <Route path="/reports/registries">
        <AppLayout>
          <ProtectedRoute component={RegistriesPage} />
        </AppLayout>
      </Route>

      <Route path="/planning">
        <AppLayout>
          <ProtectedRoute component={PlanningPage} permission={{ module: "planning-monthly", action: "view" }} />
        </AppLayout>
      </Route>

      <Route path="/reports/gov-contracts">
        <AppLayout>
          <ProtectedRoute component={GovContractsPage} />
        </AppLayout>
      </Route>

      <Route path="/reports/budget">
        <AppLayout>
          <ProtectedRoute component={BudgetPage} permission={{ module: "budget", action: "view" }} />
        </AppLayout>
      </Route>

      <Route path="/reports/management">
        <AppLayout>
          <ProtectedRoute component={ManagementReportPage} />
        </AppLayout>
      </Route>

      <Route path="/admin/users">
        <AppLayout>
          <ProtectedRoute component={UsersPage} />
        </AppLayout>
      </Route>

      <Route path="/admin/roles">
        <AppLayout>
          <ProtectedRoute component={RolesPage} />
        </AppLayout>
      </Route>

      <Route path="/admin/onboarding">
        <AppLayout>
          <ProtectedRoute component={OnboardingAdminPage} />
        </AppLayout>
      </Route>

      <Route path="/admin/widgets">
        <AppLayout>
          <ProtectedRoute component={InDevelopmentPage} />
        </AppLayout>
      </Route>

      <Route path="/admin/settings">
        <AppLayout>
          <ProtectedRoute component={SettingsPage} />
        </AppLayout>
      </Route>

      <Route path="/admin/integrations-1c">
        <AppLayout>
          <ProtectedRoute component={Integration1CPage} />
        </AppLayout>
      </Route>

      <Route path="/abroad">
        <AppLayout>
          <ProtectedRoute component={InDevelopmentPage} />
        </AppLayout>
      </Route>

      <Route path="/rent">
        <AppLayout>
          <ProtectedRoute component={InDevelopmentPage} />
        </AppLayout>
      </Route>

      <Route path="/transportation">
        <AppLayout>
          <ProtectedRoute component={TransportationPage} />
        </AppLayout>
      </Route>

      <Route path="/lik/refueling">
        <AppLayout>
          <ProtectedRoute component={LikRefuelingPage} />
        </AppLayout>
      </Route>

      <Route path="/lik/movement">
        <AppLayout>
          <ProtectedRoute component={EquipmentMovementPage} />
        </AppLayout>
      </Route>

      <Route path="/lik/equipment">
        <AppLayout>
          <ProtectedRoute component={EquipmentsPage} />
        </AppLayout>
      </Route>

      <Route path="/lik">
        <AppLayout>
          <ProtectedRoute component={InDevelopmentPage} />
        </AppLayout>
      </Route>

      <Route path="/logistics-plan">
        <AppLayout>
          <ProtectedRoute component={LogisticsPlanPage} permission={{ module: "planning-logistics", action: "view" }} />
        </AppLayout>
      </Route>

      <Route>
        <AppLayout>
          <NotFound />
        </AppLayout>
      </Route>
    </Switch>
  );
}

function App() {
  useEffect(() => {
    const handleWheel = (e: WheelEvent) => {
      const target = e.target as HTMLElement;
      if (
        target.tagName === "INPUT" &&
        (target as HTMLInputElement).type === "number"
      ) {
        e.preventDefault();
        (target as HTMLInputElement).blur();
      }
    };
    document.addEventListener("wheel", handleWheel, { passive: false });
    return () => document.removeEventListener("wheel", handleWheel);
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <TooltipProvider>
          <AuthProvider>
            <Toaster />
            <Router />
          </AuthProvider>
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
