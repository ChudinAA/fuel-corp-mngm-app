import { useState } from "react";
import { useLocation, Link } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from "@/components/ui/sidebar";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  ShoppingCart,
  Plane,
  ArrowLeftRight,
  Warehouse,
  DollarSign,
  Truck,
  BookOpen,
  BookOpenCheck,
  Clock3,
  CreditCard,
  LayoutDashboard,
  Settings,
  Users,
  Shield,
  LogOut,
  ChevronUp,
  TrendingUp,
  Calendar,
  Calculator,
  ChevronRight,
  Layers,
  Database,
  Coins,
  UserCog,
  BarChart3,
  FileText,
  FileCheck,
  Briefcase,
  Table2,
  Fullscreen,
  ChartSpline,
  Calendar1,
  ChartCandlestick,
  CalendarPlus,
  Wallet,
  Globe,
  Key,
  TruckIcon,
  Building2,
  CarFrontIcon,
  WalletCards,
  Train,
} from "lucide-react";

const getOperationsMenuItems = (hasPermission: (p: string) => boolean) =>
  [
    {
      title: "ОПТ",
      url: "/opt",
      icon: ShoppingCart,
      permission: "opt.view",
    },
    {
      title: "Заправка ВС",
      url: "/refueling",
      icon: Plane,
      permission: "refueling.view",
    },
    {
      title: "Перемещение",
      url: "/movement",
      icon: ArrowLeftRight,
      permission: "movement.view",
    },
    {
      title: "Аренда СЗ",
      url: "/rent",
      icon: CarFrontIcon,
      permission: "rent.view",
    },
    {
      title: "Перевозка",
      url: "/transportation",
      icon: TruckIcon,
      permission: "transportation.view",
    },
  ].filter((item) => !item.permission || hasPermission(item.permission));

const getLikMenuItems = (hasPermission: (p: string) => boolean) =>
  [
    {
      title: "Заправка ВС ОП",
      url: "/lik/refueling",
      icon: Plane,
      permission: "lik-refueling.view",
    },
    {
      title: "Перемещение ОП",
      url: "/lik/movement",
      icon: ArrowLeftRight,
      permission: "lik-movement.view",
    },
    {
      title: "Средства Заправки",
      url: "/lik/equipment",
      icon: Truck,
      permission: "equipment.view",
    },
  ].filter((item) => !item.permission || hasPermission(item.permission));

const gеtAbroadMenuItems = (hasPermission: (p: string) => boolean) =>
  [
    {
      title: "Заправка ВС Зарубеж",
      url: "/abroad",
      icon: Plane,
      permission: "abroad.view",
    },
    {
      title: "Авансы",
      url: "/storage-cards",
      icon: WalletCards,
      permission: "storage-cards.view",
    },
  ].filter((item) => !item.permission || hasPermission(item.permission));

const getExchangeMenuItems = (hasPermission: (p: string) => boolean) =>
  [
    {
      title: "Сделки Биржи",
      url: "/exchange-deals",
      icon: ChartCandlestick,
      permission: "exchange-deals.view",
    },
    {
      title: "Авансы Биржи",
      url: "/exchange-advances",
      icon: WalletCards,
      permission: "exchange-advances.view",
    },
    {
      title: "Справочники Биржи",
      url: "/exchange-directories",
      icon: BookOpen,
      permission: "exchange.view",
    },
  ].filter((item) => !item.permission || hasPermission(item.permission));

const getDataMenuItems = (hasPermission: (p: string) => boolean) =>
  [
    {
      title: "Склады",
      url: "/warehouses",
      icon: Warehouse,
      permission: "warehouses.view",
    },
    {
      title: "Цены",
      url: "/prices",
      icon: DollarSign,
      permission: "prices.view",
    },
    {
      title: "Контрагенты",
      url: "/counterparties",
      icon: Users,
      permission: "counterparties.view",
    },
    {
      title: "Доставка",
      url: "/delivery",
      icon: Truck,
      permission: "delivery.view",
    },
    {
      title: "Справочники",
      url: "/directories",
      icon: BookOpen,
      permission: "directories.view",
    },
  ].filter((item) => !item.permission || hasPermission(item.permission));

const getFinanceMenuItems = (hasPermission: (p: string) => boolean) =>
  [
    {
      title: "Кешфлоу",
      url: "/finance/cashflow",
      icon: TrendingUp,
      permission: "finance.view",
    },
    {
      title: "Платежный календарь",
      url: "/finance/payment-calendar",
      icon: CalendarPlus,
      permission: "finance.view",
    },
    {
      title: "Расчет цены",
      url: "/finance/price-calculation",
      icon: Calculator,
      permission: "finance.view",
    },
  ].filter((item) => !item.permission || hasPermission(item.permission));

// New function to get reports menu items
const getReportsMenuItems = (hasPermission: (p: string) => boolean) =>
  [
    {
      title: "Текущие отчеты",
      url: "/reports/current",
      icon: FileText,
      permission: "reports.view",
    },
    {
      title: "Аналитические отчеты",
      url: "/reports/analytics",
      icon: FileCheck,
      permission: "reports.view",
    },
    {
      title: "Реестры",
      url: "/reports/registries",
      icon: Table2,
      permission: "reports.view",
    },
    {
      title: "Госконтракты",
      url: "/reports/gov-contracts",
      icon: Briefcase,
      permission: "reports.view",
    },
    {
      title: "Управленческий отчет",
      url: "/reports/management",
      icon: ChartSpline,
      permission: "reports.view",
    },
  ].filter((item) => !item.permission || hasPermission(item.permission));

// New function to get planning menu items
const getPlanningMenuItems = (hasPermission: (p: string) => boolean) =>
  [
    {
      title: "Планирование ежем.",
      url: "/planning",
      icon: Calendar1,
      permission: "planning.view",
    },
    {
      title: "БДР",
      url: "/reports/budget",
      icon: Wallet,
      permission: "planning.view",
    },
    {
      title: "План Логистики",
      url: "/logistics-plan",
      icon: Truck,
      permission: "planning.view",
    },
  ].filter((item) => !item.permission || hasPermission(item.permission));

const getAdminMenuItems = (hasPermission: (p: string) => boolean) =>
  [
    {
      title: "Пользователи",
      url: "/admin/users",
      icon: Users,
      permission: "users.view",
    },
    {
      title: "Роли",
      url: "/admin/roles",
      icon: Shield,
      permission: "roles.view",
    },
    {
      title: "Обучение",
      url: "/admin/onboarding",
      icon: BookOpenCheck,
      permission: "admin.view",
    },
    {
      title: "Виджеты",
      url: "/admin/widgets",
      icon: Fullscreen,
      permission: "widgets.view",
    },
    {
      title: "Настройки",
      url: "/admin/settings",
      icon: Settings,
      permission: "settings.view",
    },
    {
      title: "Интеграция 1С",
      url: "/admin/integrations-1c",
      icon: Key,
      permission: "admin.view",
    },
  ].filter((item) => !item.permission || hasPermission(item.permission));

export function AppSidebar() {
  const [location] = useLocation();
  const { user, logoutMutation, hasPermission } = useAuth();

  const getInitials = (firstName: string, lastName: string) => {
    return `${firstName.charAt(0)}${lastName.charAt(0)}`.toUpperCase();
  };

  const isActive = (url: string) => {
    if (url === "/") return location === "/";
    return location.startsWith(url);
  };

  const hasPerm = (p: string) => {
    const parts = p.split(".");
    if (parts.length !== 2) return false;
    return hasPermission(parts[0], parts[1]);
  };

  const operationsMenuItems = getOperationsMenuItems(hasPerm as any);
  const likMenuItems = getLikMenuItems(hasPerm as any);
  const abroadMenuItems = gеtAbroadMenuItems(hasPerm as any);
  const exchangeMenuItems = getExchangeMenuItems(hasPerm as any);
  const dataMenuItems = getDataMenuItems(hasPerm as any);
  const financeMenuItems = getFinanceMenuItems(hasPerm as any);
  const reportsMenuItems = getReportsMenuItems(hasPerm as any);
  const planningMenuItems = getPlanningMenuItems(hasPerm as any);
  const adminMenuItems = getAdminMenuItems(hasPerm as any);

  return (
    <Sidebar>
      <SidebarHeader className="border-b border-sidebar-border px-4 py-4">
        <Link href="/" className="flex items-center gap-2">
          <div className="flex items-center justify-center w-8 h-8 rounded-md bg-primary text-primary-foreground">
            <Plane className="h-5 w-5" />
          </div>
          <span className="text-lg font-semibold">АвиаСервис</span>
        </Link>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  asChild
                  isActive={location === "/" || location === "/dashboard"}
                >
                  <Link href="/" data-tour="dashboard-link">
                    <LayoutDashboard className="h-4 w-4" />
                    <span>Дашборд</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton asChild isActive={location.startsWith("/activity")}>
                  <Link href="/activity" data-tour="activity-link">
                    <Clock3 className="h-4 w-4" />
                    <span>Моё время</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {operationsMenuItems.length > 0 && (
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                <Collapsible asChild defaultOpen className="group/collapsible">
                  <SidebarMenuItem>
                    <CollapsibleTrigger asChild>
                      <SidebarMenuButton tooltip="Операции" data-tour="group-operations">
                        <Layers className="h-4 w-4" />
                        <span>Операции</span>
                        <ChevronRight className="ml-auto h-4 w-4 transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90" />
                      </SidebarMenuButton>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <SidebarMenuSub>
                        {operationsMenuItems.map((item) => (
                          <SidebarMenuSubItem key={item.title}>
                            <SidebarMenuSubButton
                              asChild
                              isActive={isActive(item.url)}
                              data-testid={`nav-${item.url.replace(/\//g, "-").slice(1)}`}
                            >
                              <Link href={item.url}>
                                <item.icon className="h-4 w-4" />
                                <span>{item.title}</span>
                              </Link>
                            </SidebarMenuSubButton>
                          </SidebarMenuSubItem>
                        ))}
                      </SidebarMenuSub>
                    </CollapsibleContent>
                  </SidebarMenuItem>
                </Collapsible>
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}

        {likMenuItems.length > 0 && (
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                <Collapsible asChild defaultOpen className="group/collapsible">
                  <SidebarMenuItem>
                    <CollapsibleTrigger asChild>
                      <SidebarMenuButton tooltip="ОП" data-tour="group-lik">
                        <Building2 className="h-4 w-4" />
                        <span>Обособлен. подраздел.</span>
                        <ChevronRight className="ml-auto h-4 w-4 transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90" />
                      </SidebarMenuButton>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <SidebarMenuSub>
                        {likMenuItems.map((item) => (
                          <SidebarMenuSubItem key={item.title}>
                            <SidebarMenuSubButton
                              asChild
                              isActive={isActive(item.url)}
                              data-testid={`nav-${item.url.replace(/\//g, "-").slice(1)}`}
                            >
                              <Link href={item.url}>
                                <item.icon className="h-4 w-4" />
                                <span>{item.title}</span>
                              </Link>
                            </SidebarMenuSubButton>
                          </SidebarMenuSubItem>
                        ))}
                      </SidebarMenuSub>
                    </CollapsibleContent>
                  </SidebarMenuItem>
                </Collapsible>
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}

        {abroadMenuItems.length > 0 && (
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                <Collapsible asChild defaultOpen className="group/collapsible">
                  <SidebarMenuItem>
                    <CollapsibleTrigger asChild>
                      <SidebarMenuButton tooltip="Зарубеж" data-tour="group-abroad">
                        <Globe className="h-4 w-4" />
                        <span>Зарубеж</span>
                        <ChevronRight className="ml-auto h-4 w-4 transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90" />
                      </SidebarMenuButton>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <SidebarMenuSub>
                        {abroadMenuItems.map((item) => (
                          <SidebarMenuSubItem key={item.title}>
                            <SidebarMenuSubButton
                              asChild
                              isActive={isActive(item.url)}
                              data-testid={`nav-${item.url.replace(/\//g, "-").slice(1)}`}
                            >
                              <Link href={item.url}>
                                <item.icon className="h-4 w-4" />
                                <span>{item.title}</span>
                              </Link>
                            </SidebarMenuSubButton>
                          </SidebarMenuSubItem>
                        ))}
                      </SidebarMenuSub>
                    </CollapsibleContent>
                  </SidebarMenuItem>
                </Collapsible>
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}

        {exchangeMenuItems.length > 0 && (
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                <Collapsible asChild defaultOpen className="group/collapsible">
                  <SidebarMenuItem>
                    <CollapsibleTrigger asChild>
                      <SidebarMenuButton tooltip="Биржа" data-tour="group-exchange">
                        <Train className="h-4 w-4" />
                        <span>Биржа</span>
                        <ChevronRight className="ml-auto h-4 w-4 transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90" />
                      </SidebarMenuButton>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <SidebarMenuSub>
                        {exchangeMenuItems.map((item) => (
                          <SidebarMenuSubItem key={item.title}>
                            <SidebarMenuSubButton
                              asChild
                              isActive={isActive(item.url)}
                              data-testid={`nav-${item.url.replace(/\//g, "-").slice(1)}`}
                            >
                              <Link href={item.url}>
                                <item.icon className="h-4 w-4" />
                                <span>{item.title}</span>
                              </Link>
                            </SidebarMenuSubButton>
                          </SidebarMenuSubItem>
                        ))}
                      </SidebarMenuSub>
                    </CollapsibleContent>
                  </SidebarMenuItem>
                </Collapsible>
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}

        {dataMenuItems.length > 0 && (
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                <Collapsible asChild defaultOpen className="group/collapsible">
                  <SidebarMenuItem>
                    <CollapsibleTrigger asChild>
                      <SidebarMenuButton tooltip="Данные" data-tour="group-data">
                        <Database className="h-4 w-4" />
                        <span>Данные</span>
                        <ChevronRight className="ml-auto h-4 w-4 transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90" />
                      </SidebarMenuButton>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <SidebarMenuSub>
                        {dataMenuItems.map((item) => (
                          <SidebarMenuSubItem key={item.title}>
                            <SidebarMenuSubButton
                              asChild
                              isActive={isActive(item.url)}
                              data-testid={`nav-${item.url.replace(/\//g, "-").slice(1)}`}
                            >
                              <Link href={item.url}>
                                <item.icon className="h-4 w-4" />
                                <span>{item.title}</span>
                              </Link>
                            </SidebarMenuSubButton>
                          </SidebarMenuSubItem>
                        ))}
                      </SidebarMenuSub>
                    </CollapsibleContent>
                  </SidebarMenuItem>
                </Collapsible>
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}

        {financeMenuItems.length > 0 && (
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                <Collapsible asChild defaultOpen className="group/collapsible">
                  <SidebarMenuItem>
                    <CollapsibleTrigger asChild>
                      <SidebarMenuButton tooltip="Финансы" data-tour="group-finance">
                        <Coins className="h-4 w-4" />
                        <span>Финансы</span>
                        <ChevronRight className="ml-auto h-4 w-4 transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90" />
                      </SidebarMenuButton>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <SidebarMenuSub>
                        {financeMenuItems.map((item) => (
                          <SidebarMenuSubItem key={item.title}>
                            <SidebarMenuSubButton
                              asChild
                              isActive={isActive(item.url)}
                              data-testid={`nav-${item.url.replace(/\//g, "-").slice(1)}`}
                            >
                              <Link href={item.url}>
                                <item.icon className="h-4 w-4" />
                                <span>{item.title}</span>
                              </Link>
                            </SidebarMenuSubButton>
                          </SidebarMenuSubItem>
                        ))}
                      </SidebarMenuSub>
                    </CollapsibleContent>
                  </SidebarMenuItem>
                </Collapsible>
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}

        {/* Reports section */}
        {reportsMenuItems.length > 0 && (
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                <Collapsible asChild defaultOpen className="group/collapsible">
                  <SidebarMenuItem>
                    <CollapsibleTrigger asChild>
                      <SidebarMenuButton tooltip="Отчеты" data-tour="group-reports">
                        <BarChart3 className="h-4 w-4" />
                        <span>Отчеты</span>
                        <ChevronRight className="ml-auto h-4 w-4 transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90" />
                      </SidebarMenuButton>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <SidebarMenuSub>
                        {reportsMenuItems.map((item) => (
                          <SidebarMenuSubItem key={item.title}>
                            <SidebarMenuSubButton
                              asChild
                              isActive={isActive(item.url)}
                              data-testid={`nav-${item.url.replace(/\//g, "-").slice(1)}`}
                            >
                              <Link href={item.url}>
                                <item.icon className="h-4 w-4" />
                                <span>{item.title}</span>
                              </Link>
                            </SidebarMenuSubButton>
                          </SidebarMenuSubItem>
                        ))}
                      </SidebarMenuSub>
                    </CollapsibleContent>
                  </SidebarMenuItem>
                </Collapsible>
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}

        {/* Planning section */}
        {planningMenuItems.length > 0 && (
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                <Collapsible asChild defaultOpen className="group/collapsible">
                  <SidebarMenuItem>
                    <CollapsibleTrigger asChild>
                      <SidebarMenuButton tooltip="Планирование" data-tour="group-planning">
                        <Calendar className="h-4 w-4" />
                        <span>Планирование</span>
                        <ChevronRight className="ml-auto h-4 w-4 transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90" />
                      </SidebarMenuButton>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <SidebarMenuSub>
                        {planningMenuItems.map((item) => (
                          <SidebarMenuSubItem key={item.title}>
                            <SidebarMenuSubButton
                              asChild
                              isActive={isActive(item.url)}
                              data-testid={`nav-${item.url.replace(/\//g, "-").slice(1)}`}
                            >
                              <Link href={item.url}>
                                <item.icon className="h-4 w-4" />
                                <span>{item.title}</span>
                              </Link>
                            </SidebarMenuSubButton>
                          </SidebarMenuSubItem>
                        ))}
                      </SidebarMenuSub>
                    </CollapsibleContent>
                  </SidebarMenuItem>
                </Collapsible>
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}

        {adminMenuItems.length > 0 && (
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                <Collapsible asChild defaultOpen className="group/collapsible">
                  <SidebarMenuItem>
                    <CollapsibleTrigger asChild>
                      <SidebarMenuButton tooltip="Администрирование" data-tour="group-admin">
                        <UserCog className="h-4 w-4" />
                        <span>Администрирование</span>
                        <ChevronRight className="ml-auto h-4 w-4 transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90" />
                      </SidebarMenuButton>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <SidebarMenuSub>
                        {adminMenuItems.map((item) => (
                          <SidebarMenuSubItem key={item.title}>
                            <SidebarMenuSubButton
                              asChild
                              isActive={isActive(item.url)}
                              data-testid={`nav-${item.url.replace(/\//g, "-").slice(1)}`}
                            >
                              <Link href={item.url}>
                                <item.icon className="h-4 w-4" />
                                <span>{item.title}</span>
                              </Link>
                            </SidebarMenuSubButton>
                          </SidebarMenuSubItem>
                        ))}
                      </SidebarMenuSub>
                    </CollapsibleContent>
                  </SidebarMenuItem>
                </Collapsible>
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}
      </SidebarContent>

      <SidebarFooter className="border-t border-sidebar-border">
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  className="w-full justify-start gap-2 px-2 h-auto py-2"
                  data-testid="button-user-menu"
                >
                  <Avatar className="h-6 w-6">
                    <AvatarFallback className="text-xs bg-primary text-primary-foreground">
                      {user ? getInitials(user.firstName, user.lastName) : "??"}
                    </AvatarFallback>
                  </Avatar>
                  <div className="flex-1 text-left truncate">
                    <span className="text-sm font-medium">
                      {user ? `${user.firstName} ${user.lastName}` : "Гость"}
                    </span>
                  </div>
                  <ChevronUp className="h-4 w-4 ml-auto" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                side="top"
                className="w-56"
                align="end"
                sideOffset={4}
              >
                <div className="px-2 py-1.5">
                  <p className="text-sm font-medium">
                    {user ? `${user.firstName} ${user.lastName}` : "Гость"}
                  </p>
                  <p className="text-xs text-muted-foreground">{user?.email}</p>
                </div>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <Link href="/admin/settings" className="cursor-pointer">
                    <Settings className="mr-2 h-4 w-4" />
                    Настройки
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => logoutMutation.mutate()}
                  className="text-destructive focus:text-destructive cursor-pointer"
                  data-testid="button-logout"
                >
                  <LogOut className="mr-2 h-4 w-4" />
                  Выйти
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}
