import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
} from "@dnd-kit/sortable";
import { Loader2, Plus, RotateCcw, Save, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useErrorModal } from "@/hooks/use-error-modal";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { useUserPersistedState } from "@/hooks/use-user-persisted-state";
import { MonthPeriodSelector } from "@/components/month-period-selector";
import { SortableDashboardWidget } from "./components/sortable-dashboard-widget";
import { TemplateManager } from "./components/template-manager";
import { WidgetSelector } from "./components/widget-selector";
import { CustomWidgetBuilderDialog } from "./components/custom-widget-builder-dialog";
import {
  addMonths,
  getCurrentMonthKey,
  getDashboardMonthPeriod,
  isMonthKey,
  normalizeDashboardMonthState,
  type PersistedDashboardMonthState,
} from "./dashboard-period";
import {
  buildDashboardConfiguration,
  orderDashboardWidgets,
  resizeDashboardWidget,
  type DashboardWidgetSize,
} from "./dashboard-layout";
import "./index.css";
import type { DashboardConfiguration, DashboardLayout, DashboardWidget, WidgetDefinition } from "./types";

interface ShareRole {
  id: string;
  name: string;
}

type DashboardViewState = PersistedDashboardMonthState;

type OwnedCustomWidget = WidgetDefinition & {
  canEdit: boolean;
  sharedRoleId?: string | null;
};

function monthKeyToDate(monthKey: string) {
  const [year, month] = monthKey.split("-").map(Number);
  return new Date(year, month - 1, 1);
}

function dateToMonthKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function createDefaultDashboardViewState(): DashboardViewState {
  const dashboardMonth = getCurrentMonthKey();
  return {
    dashboardMonth,
    compareMonth: addMonths(dashboardMonth, -1),
    compareWithMonth: false,
  };
}

function isDashboardViewState(value: unknown): value is DashboardViewState {
  if (!value || typeof value !== "object") return false;
  const state = value as Partial<DashboardViewState>;
  return isMonthKey(state.dashboardMonth)
    && (state.compareMonth === undefined || isMonthKey(state.compareMonth))
    && (state.compareWithMonth === undefined || typeof state.compareWithMonth === "boolean")
    && (state.useCustomPeriod === undefined || typeof state.useCustomPeriod === "boolean")
    && (state.dashboardFrom === undefined || /^\d{4}-\d{2}-\d{2}$/.test(state.dashboardFrom))
    && (state.dashboardTo === undefined || /^\d{4}-\d{2}-\d{2}$/.test(state.dashboardTo))
    && (state.comparePreviousMonth === undefined || typeof state.comparePreviousMonth === "boolean");
}

export default function CustomizableDashboard() {
  const { user } = useAuth();
  const [viewState, setViewState] = useUserPersistedState(
    user?.id,
    "dashboard-view",
    createDefaultDashboardViewState(),
    isDashboardViewState,
  );
  const normalizedViewState = normalizeDashboardMonthState(viewState);
  const dashboardMonth = normalizedViewState.dashboardMonth;
  const compareMonth = normalizedViewState.compareMonth;
  const compareWithMonth = normalizedViewState.compareWithMonth;
  const currentMonth = getCurrentMonthKey();
  const [activeTab, setActiveTabState] = useState<"main" | "templates">("main");
  useEffect(() => {
    const isAlreadyNormalized = viewState.dashboardMonth === normalizedViewState.dashboardMonth
      && viewState.compareMonth === normalizedViewState.compareMonth
      && viewState.compareWithMonth === normalizedViewState.compareWithMonth
      && viewState.useCustomPeriod === undefined
      && viewState.dashboardFrom === undefined
      && viewState.dashboardTo === undefined
      && viewState.comparePreviousMonth === undefined;
    if (!isAlreadyNormalized) setViewState(normalizedViewState);
  }, [normalizedViewState, setViewState, viewState]);

  const setDashboardMonth = (month: string) => {
    if (!isMonthKey(month) || month > currentMonth) return;
    setViewState((current) => {
      const normalized = normalizeDashboardMonthState(current);
      return {
        ...normalized,
        dashboardMonth: month,
        compareMonth: normalized.compareMonth === month
          ? addMonths(month, -1)
          : normalized.compareMonth,
      };
    });
  };
  const setCompareMonth = (month: string) => {
    if (!isMonthKey(month) || month > currentMonth) return;
    setViewState((current) => {
      const normalized = normalizeDashboardMonthState(current);
      return {
        ...normalized,
        compareMonth: month === normalized.dashboardMonth ? addMonths(month, -1) : month,
      };
    });
  };
  const setCompareWithMonth = (enabled: boolean) => {
    setViewState((current) => ({
      ...normalizeDashboardMonthState(current),
      compareWithMonth: enabled,
    }));
  };
  const setActiveTab = (activeTab: string) => {
    if (activeTab !== "main" && activeTab !== "templates") return;
    setActiveTabState(activeTab);
  };
  const [widgets, setWidgets] = useState<DashboardWidget[]>([]);
  const [showWidgetSelector, setShowWidgetSelector] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [showCreateTemplateDialog, setShowCreateTemplateDialog] = useState(false);
  const [showResetDialog, setShowResetDialog] = useState(false);
  const [newTemplateName, setNewTemplateName] = useState("");
  const [newTemplateDescription, setNewTemplateDescription] = useState("");
  const [newTemplateRoleId, setNewTemplateRoleId] = useState("personal");
  const [editingCustomWidget, setEditingCustomWidget] = useState<WidgetDefinition | null>(null);
  const [editingDashboardWidgetId, setEditingDashboardWidgetId] = useState<string | null>(null);
  const [showInlineWidgetEditor, setShowInlineWidgetEditor] = useState(false);
  const { toast } = useToast();
  const { showError, ErrorModalComponent } = useErrorModal();
  const queryClient = useQueryClient();
  const customWidgetsQuery = useQuery<OwnedCustomWidget[]>({
    queryKey: ["/api/dashboard/widgets/custom"],
    queryFn: async () => {
      const response = await fetch("/api/dashboard/widgets/custom", { credentials: "include" });
      if (!response.ok) throw new Error("Не удалось загрузить ваши виджеты.");
      return response.json();
    },
    staleTime: 0,
    refetchOnMount: "always",
  });
  const { data: shareRoles = [] } = useQuery<ShareRole[]>({
    queryKey: ["/api/dashboard/sharing/roles"],
    queryFn: async () => {
      const response = await fetch("/api/dashboard/sharing/roles", { credentials: "include" });
      if (!response.ok) throw new Error("Не удалось загрузить список ролей.");
      return response.json();
    },
  });

  const {
    data: config,
    isLoading: isLoadingConfig,
    isError: isConfigError,
    refetch: refetchConfig,
  } = useQuery<DashboardConfiguration | null>({
    queryKey: ["/api/dashboard/configuration"],
    retry: 1,
  });

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const saveMutation = useMutation({
    mutationFn: async (data: { layout: DashboardLayout[]; widgets: DashboardWidget[] }) => {
      const response = await fetch("/api/dashboard/configuration", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
        credentials: "include",
      });
      if (!response.ok) throw new Error("Не удалось сохранить конфигурацию дашборда.");
      return await response.json() as DashboardConfiguration;
    },
    onSuccess: (savedConfiguration) => {
      queryClient.setQueryData(["/api/dashboard/configuration"], savedConfiguration);
      setWidgets(orderDashboardWidgets(savedConfiguration));
      setIsEditing(false);
      setHasUnsavedChanges(false);
      toast({
        title: "Дашборд сохранён",
        description: "Изменения применены к вашему личному дашборду.",
      });
    },
    onError: () => showError("Не удалось сохранить конфигурацию дашборда."),
  });

  const createTemplateMutation = useMutation({
    mutationFn: async (data: {
      name: string;
      description: string;
      layout: DashboardLayout[];
      widgets: DashboardWidget[];
      roleId: string | null;
    }) => {
      const response = await fetch("/api/dashboard/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          name: data.name,
          description: data.description,
          category: "user",
          roleId: data.roleId,
          layout: data.layout,
          widgets: data.widgets,
        }),
      });
      if (!response.ok) throw new Error("Не удалось создать шаблон.");
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/dashboard/templates"] });
      setShowCreateTemplateDialog(false);
      setNewTemplateName("");
      setNewTemplateDescription("");
      setNewTemplateRoleId("personal");
      toast({ title: "Шаблон создан", description: "Текущий дашборд сохранён как шаблон." });
    },
    onError: () => showError("Не удалось создать шаблон."),
  });

  const resetDashboardMutation = useMutation({
    mutationFn: async () => {
      const response = await fetch("/api/dashboard/reset", {
        method: "POST",
        credentials: "include",
      });
      if (!response.ok) throw new Error("Не удалось восстановить шаблон роли.");
      return await response.json() as DashboardConfiguration;
    },
    onSuccess: (roleConfiguration) => {
      queryClient.setQueryData(["/api/dashboard/configuration"], roleConfiguration);
      setWidgets(orderDashboardWidgets(roleConfiguration));
      setShowResetDialog(false);
      setActiveTab("main");
      setIsEditing(false);
      setHasUnsavedChanges(false);
      toast({
        title: "Шаблон роли восстановлен",
        description: "Личный дашборд заменён шаблоном роли по вашему подтверждению.",
      });
    },
    onError: () => showError("Не удалось восстановить шаблон роли."),
  });

  useEffect(() => {
    if (isLoadingConfig || isEditing) return;
    setWidgets(orderDashboardWidgets(config));
    setHasUnsavedChanges(false);
  }, [config, isEditing, isLoadingConfig]);

  const openCustomWidgetBuilder = () => {
    setEditingCustomWidget(null);
    setEditingDashboardWidgetId(null);
    setShowInlineWidgetEditor(true);
  };

  const cancelEditing = () => {
    setWidgets(orderDashboardWidgets(config));
    setHasUnsavedChanges(false);
    setIsEditing(false);
    setShowWidgetSelector(false);
  };

  const saveDashboard = () => {
    saveMutation.mutate(buildDashboardConfiguration(widgets));
  };

  const openWidgetEditor = (widget: DashboardWidget) => {
    if (widget.widgetKey.startsWith("custom-")) {
      const definition = customWidgetsQuery.data?.find((item) => item.widgetKey === widget.widgetKey);
      if (!definition?.canEdit) {
        showError("У вас нет доступа к редактированию этого пользовательского виджета.");
        return;
      }
      if (isEditing && hasUnsavedChanges) {
        showError("Сначала сохраните или отмените изменения расположения блоков.");
        return;
      }
      setEditingCustomWidget({
        ...definition,
        defaultConfig: widget.config ?? definition.defaultConfig ?? {},
      });
      setEditingDashboardWidgetId(widget.id);
      setShowInlineWidgetEditor(true);
      return;
    }

    showError("У стандартного блока нет индивидуальных настроек. Создайте свой виджет с нужными показателями.");
  };

  const invalidateCustomWidgetCaches = () => {
    void queryClient.invalidateQueries({
      predicate: (query) =>
        typeof query.queryKey[0] === "string"
        && query.queryKey[0].startsWith("/api/dashboard/widget/"),
    });
    void queryClient.invalidateQueries({ queryKey: ["/api/dashboard/custom-widget-data"] });
    void queryClient.invalidateQueries({ queryKey: ["/api/dashboard/widgets/custom"] });
    void queryClient.invalidateQueries({ queryKey: ["/api/dashboard/widgets/available"] });
  };

  const handleCustomWidgetDefinitionUpdated = () => {
    invalidateCustomWidgetCaches();
  };

  const handleInlineWidgetUpdated = (updatedWidget: WidgetDefinition) => {
    const widgetId = editingDashboardWidgetId;
    if (widgetId) {
      const nextWidgets = widgets.map((item) => item.id === widgetId && item.widgetKey === updatedWidget.widgetKey
        ? { ...item, config: updatedWidget.defaultConfig ?? {} }
        : item);
      setWidgets(nextWidgets);
      setHasUnsavedChanges(true);
      setIsEditing(true);
      saveMutation.mutate(buildDashboardConfiguration(nextWidgets));
    }
    setEditingDashboardWidgetId(null);
    invalidateCustomWidgetCaches();
  };

  const getDashboardPeriod = () => {
    return getDashboardMonthPeriod(dashboardMonth, compareWithMonth, compareMonth);
  };

  const removeWidget = (widgetId: string) => {
    setWidgets((current) => current.filter((widget) => widget.id !== widgetId));
    setHasUnsavedChanges(true);
    setIsEditing(true);
  };

  const addWidget = (widgetDefinition: WidgetDefinition) => {
    const widget: DashboardWidget = {
      id: `${widgetDefinition.widgetKey}-${crypto.randomUUID()}`,
      widgetKey: widgetDefinition.widgetKey,
      x: 0,
      y: widgets.reduce((max, item) => Math.max(max, item.y + item.h), 0),
      w: widgetDefinition.defaultWidth,
      h: widgetDefinition.defaultHeight,
      ...(widgetDefinition.isCustom && widgetDefinition.defaultConfig
        ? { config: widgetDefinition.defaultConfig }
        : {}),
    };
    const nextWidgets = [...widgets, widget];
    setWidgets(nextWidgets);
    setShowWidgetSelector(false);
    setHasUnsavedChanges(true);
    setIsEditing(true);
    saveMutation.mutate(buildDashboardConfiguration(nextWidgets));
    toast({ title: "Блок добавлен", description: `${widgetDefinition.name} добавлен и сохранён на дашборде.` });
  };

  const moveWidget = (widgetId: string, direction: -1 | 1) => {
    const fromIndex = widgets.findIndex((widget) => widget.id === widgetId);
    const toIndex = fromIndex + direction;
    if (fromIndex < 0 || toIndex < 0 || toIndex >= widgets.length) return;
    setWidgets((current) => arrayMove(current, fromIndex, toIndex));
    setHasUnsavedChanges(true);
    setIsEditing(true);
  };

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const fromIndex = widgets.findIndex((widget) => widget.id === String(active.id));
    const toIndex = widgets.findIndex((widget) => widget.id === String(over.id));
    if (fromIndex < 0 || toIndex < 0) return;
    setWidgets((current) => arrayMove(current, fromIndex, toIndex));
    setHasUnsavedChanges(true);
    setIsEditing(true);
  };

  const resizeWidget = (widgetId: string, size: DashboardWidgetSize) => {
    setWidgets((current) => current.map((widget) =>
      widget.id === widgetId ? resizeDashboardWidget(widget, size) : widget,
    ));
    setHasUnsavedChanges(true);
    setIsEditing(true);
  };

  const updateWidgetConfig = (widgetId: string, nextConfig: Record<string, unknown>) => {
    setWidgets((current) => current.map((widget) =>
      widget.id === widgetId ? { ...widget, config: nextConfig } : widget,
    ));
    setHasUnsavedChanges(true);
    setIsEditing(true);
  };

  const createTemplate = () => {
    if (!newTemplateName.trim()) {
      showError("Введите название шаблона.");
      return;
    }
    createTemplateMutation.mutate({
      name: newTemplateName.trim(),
      description: newTemplateDescription,
      roleId: newTemplateRoleId === "personal" ? null : newTemplateRoleId,
      ...buildDashboardConfiguration(orderDashboardWidgets(config)),
    });
  };

  if (isLoadingConfig) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
        <span className="ml-2 text-sm text-muted-foreground">Загрузка дашборда…</span>
      </div>
    );
  }

  if (isConfigError) {
    return (
      <Card className="p-8 text-center">
        <p className="mb-4 text-sm text-destructive">Не удалось загрузить ваш дашборд.</p>
        <Button type="button" variant="outline" onClick={() => void refetchConfig()}>Повторить</Button>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-3xl font-bold">Дашборд</h1>
          <p className="text-muted-foreground">Ваши показатели и разделы, выбранные для быстрого доступа.</p>
        </div>
        {activeTab === "main" && (
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" onClick={openCustomWidgetBuilder}>
              <Plus className="mr-2 h-4 w-4" />
              Создать новый виджет
            </Button>
            <Button type="button" onClick={() => setShowWidgetSelector(true)}>
              <Plus className="mr-2 h-4 w-4" />
              Все виджеты
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setShowResetDialog(true)}>
              <RotateCcw className="mr-1.5 h-4 w-4" />
              Шаблон роли
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={!widgets.length}
              onClick={() => setShowCreateTemplateDialog(true)}
            >
              <Save className="mr-1.5 h-4 w-4" />
              Сохранить шаблон
            </Button>
            {hasUnsavedChanges && (
              <>
                <Badge variant="secondary">Есть несохранённые изменения</Badge>
                <Button type="button" variant="outline" onClick={cancelEditing} disabled={saveMutation.isPending}>
                  <X className="mr-2 h-4 w-4" />
                  Отменить
                </Button>
                <Button type="button" onClick={saveDashboard} disabled={saveMutation.isPending}>
                  {saveMutation.isPending
                    ? <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    : <Save className="mr-2 h-4 w-4" />}
                  Сохранить
                </Button>
              </>
            )}
          </div>
        )}
      </div>

      {activeTab === "main" && (
        <div className="flex flex-wrap items-center gap-3 rounded-md border bg-card px-3 py-2">
          <MonthPeriodSelector
            selectedMonth={monthKeyToDate(dashboardMonth)}
            onSelect={(from) => setDashboardMonth(dateToMonthKey(from))}
            testIdPrefix="dashboard"
            compact
            maxMonth={monthKeyToDate(currentMonth)}
            quickMonthCount={6}
            quickMonthsReference={monthKeyToDate(currentMonth)}
          />
          <span className="h-5 border-l" aria-hidden="true" />
          <Button
            type="button"
            variant={compareWithMonth ? "secondary" : "outline"}
            size="sm"
            className="h-8 px-2 text-xs"
            aria-pressed={compareWithMonth}
            onClick={() => setCompareWithMonth(!compareWithMonth)}
          >
            Сравнить
          </Button>
          {compareWithMonth && (
            <MonthPeriodSelector
              selectedMonth={monthKeyToDate(compareMonth)}
              onSelect={(from) => setCompareMonth(dateToMonthKey(from))}
              testIdPrefix="dashboard-compare"
              compact
              maxMonth={monthKeyToDate(currentMonth)}
              quickMonthCount={6}
              quickMonthsReference={monthKeyToDate(addMonths(dashboardMonth, -1))}
            />
          )}
        </div>
      )}

      <Tabs
        value={activeTab}
        onValueChange={setActiveTab}
        className="w-full"
      >
        <TabsList>
          <TabsTrigger value="main">Мой дашборд</TabsTrigger>
          <TabsTrigger value="templates" disabled={hasUnsavedChanges}>Шаблоны</TabsTrigger>
        </TabsList>

        <TabsContent value="main" className="mt-6">
          <div className="dashboard-container min-h-[300px]">
            {widgets.length > 0 ? (
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={handleDragEnd}
              >
                <SortableContext items={widgets.map((widget) => widget.id)} strategy={rectSortingStrategy}>
                  <div className="dashboard-widget-grid">
                    {widgets.map((widget, index) => (
                      <SortableDashboardWidget
                        key={widget.id}
                        widget={widget}
                        index={index}
                        total={widgets.length}
                        isEditing={isEditing}
                        onRemove={removeWidget}
                        onMove={moveWidget}
                        onResize={resizeWidget}
                        onConfigChange={updateWidgetConfig}
                        onEdit={openWidgetEditor}
                        dashboardPeriod={getDashboardPeriod()}
                      />
                    ))}
                  </div>
                </SortableContext>
              </DndContext>
            ) : (
              <Card className="p-8 text-center md:p-12">
                <p className="mb-2 text-lg font-medium">На дашборде пока нет блоков</p>
                <p className="mx-auto mb-4 max-w-xl text-sm text-muted-foreground">
                  Доступные блоки зависят от ваших прав. Выберите показатели и разделы для быстрого доступа, а позже их можно будет изменить.
                </p>
                <Button type="button" onClick={() => setShowWidgetSelector(true)}>
                  <Plus className="mr-2 h-4 w-4" />
                  Все виджеты
                </Button>
              </Card>
            )}
          </div>

          <WidgetSelector
            open={showWidgetSelector}
            onOpenChange={setShowWidgetSelector}
            onAddWidget={addWidget}
            onCreated={addWidget}
            onUpdated={handleCustomWidgetDefinitionUpdated}
            currentWidgets={widgets.map((widget) => widget.widgetKey)}
            dashboardPeriod={getDashboardPeriod()}
          />
        </TabsContent>

        <TabsContent value="templates" className="mt-6">
          <TemplateManager />
        </TabsContent>
      </Tabs>

      <CustomWidgetBuilderDialog
        open={showInlineWidgetEditor}
        onOpenChange={(open) => {
          setShowInlineWidgetEditor(open);
          if (!open) {
            setEditingCustomWidget(null);
            setEditingDashboardWidgetId(null);
          }
        }}
        widget={editingCustomWidget}
        dashboardPeriod={getDashboardPeriod()}
        onCreated={addWidget}
        onUpdated={handleInlineWidgetUpdated}
      />

      <Dialog open={showCreateTemplateDialog} onOpenChange={setShowCreateTemplateDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Сохранить шаблон</DialogTitle>
            <DialogDescription>
              Создаст шаблон на основе текущего дашборда. Выберите, останется ли он личным или будет опубликован для роли.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label htmlFor="template-name">Название шаблона</Label>
              <Input
                id="template-name"
                value={newTemplateName}
                onChange={(event) => setNewTemplateName(event.target.value)}
                placeholder="Мой дашборд"
              />
            </div>
            <div>
              <Label htmlFor="template-description">Описание (необязательно)</Label>
              <Textarea
                id="template-description"
                value={newTemplateDescription}
                onChange={(event) => setNewTemplateDescription(event.target.value)}
                placeholder="Краткое описание шаблона…"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="template-role">Доступ</Label>
              <Select value={newTemplateRoleId} onValueChange={setNewTemplateRoleId}>
                <SelectTrigger id="template-role" aria-label="Кому доступен шаблон">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="personal">Только для меня</SelectItem>
                  {shareRoles.map((role) => (
                    <SelectItem key={role.id} value={role.id}>{role.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setShowCreateTemplateDialog(false)}>
              Отмена
            </Button>
            <Button type="button" onClick={createTemplate} disabled={createTemplateMutation.isPending}>
              {createTemplateMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Создать шаблон
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showResetDialog} onOpenChange={setShowResetDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Заменить личный дашборд шаблоном роли?</DialogTitle>
            <DialogDescription>
              Текущие блоки, их размеры и фильтры будут заменены. Это действие выполняется только после подтверждения.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setShowResetDialog(false)}>
              Отмена
            </Button>
            <Button
              type="button"
              onClick={() => resetDashboardMutation.mutate()}
              disabled={resetDashboardMutation.isPending}
            >
              {resetDashboardMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Заменить дашборд
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ErrorModalComponent />
    </div>
  );
}
