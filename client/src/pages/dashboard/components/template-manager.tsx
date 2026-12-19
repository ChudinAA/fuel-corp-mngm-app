
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useErrorModal } from "@/hooks/use-error-modal";
import { useAuth } from "@/hooks/use-auth";
import { Trash2, Download, Upload, CheckCircle2, Loader2, WandSparkles, LayoutDashboard, BarChart3 } from "lucide-react";
import { CustomWidgetBuilderDialog } from "./custom-widget-builder-dialog";
import { CustomWidgetLibraryDialog } from "./custom-widget-library-dialog";
import { getMatchingRoleTemplateNames } from "./template-display";
import type { WidgetDefinition } from "../types";

interface DashboardTemplate {
  id: string;
  name: string;
  description?: string;
  category: string;
  roleId?: string | null;
  configVersion?: number;
  layout: any[];
  widgets: any[];
  isSystem: boolean;
  canDelete?: boolean;
  isVirtual?: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt?: string;
}

interface ShareRole {
  id: string;
  name: string;
}

interface AvailableWidget {
  widgetKey: string;
  name: string;
}

interface TemplateWidgetPreview {
  id?: string;
  widgetKey?: string;
  metricKey?: string;
  name?: string;
  visualization?: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
}

export function TemplateManager() {
  const [showCustomWidgetBuilder, setShowCustomWidgetBuilder] = useState(false);
  const [showCustomWidgetLibrary, setShowCustomWidgetLibrary] = useState(false);
  const [sharingRoleIds, setSharingRoleIds] = useState<Record<string, string>>({});
  const { toast } = useToast();
  const { showError, ErrorModalComponent } = useErrorModal();
  const { user } = useAuth();
  const queryClient = useQueryClient();

  // Загрузка всех шаблонов
  const { data: templates = [], isLoading } = useQuery<DashboardTemplate[]>({
    queryKey: ["/api/dashboard/templates"],
    queryFn: async () => {
      const res = await fetch("/api/dashboard/templates", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load templates");
      return res.json();
    },
  });
  const { data: roles = [] } = useQuery<ShareRole[]>({
    queryKey: ["/api/dashboard/sharing/roles"],
    queryFn: async () => {
      const res = await fetch("/api/dashboard/sharing/roles", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load roles");
      return res.json();
    },
  });
  const { data: availableWidgets = [] } = useQuery<AvailableWidget[]>({
    queryKey: ["/api/dashboard/widgets/available"],
    queryFn: async () => {
      const res = await fetch("/api/dashboard/widgets/available", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load widget names");
      return res.json();
    },
  });
  const roleNames = new Map(roles.map((role) => [role.id, role.name]));
  const widgetNames = new Map(availableWidgets.map((widget) => [widget.widgetKey, widget.name]));
  const roleTemplates = templates.filter((template) => template.category === "role" && template.roleId);

  // Применить шаблон
  const applyTemplateMutation = useMutation({
    mutationFn: async (templateId: string) => {
      const res = await fetch(`/api/dashboard/templates/${templateId}/apply`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) throw new Error("Failed to apply template");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/dashboard/configuration"] });
      toast({
        title: "Шаблон применён",
        description: "Виджеты созданы в вашей библиотеке и добавлены на личный дашборд.",
      });
    },
    onError: () => {
      showError("Не удалось применить шаблон");
    },
  });

  // Удалить шаблон
  const deleteTemplateMutation = useMutation({
    mutationFn: async (templateId: string) => {
      const res = await fetch(`/api/dashboard/templates/${templateId}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) throw new Error("Failed to delete template");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/dashboard/templates"] });
      toast({ title: "Шаблон удалён" });
    },
  });

  const shareTemplateMutation = useMutation({
    mutationFn: async ({ templateId, roleId }: { templateId: string; roleId: string | null }) => {
      const res = await fetch(`/api/dashboard/templates/${templateId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ roleId }),
      });
      if (!res.ok) throw new Error("Не удалось изменить публикацию шаблона");
      return res.json();
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/dashboard/templates"] }),
    onError: (error) => showError(error instanceof Error ? error.message : "Не удалось изменить публикацию шаблона"),
  });

  // Экспорт конфигурации
  const handleExport = async () => {
    try {
      const res = await fetch("/api/dashboard/export", { credentials: "include" });
      if (!res.ok) throw new Error("Export failed");
      
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `dashboard-config-${Date.now()}.json`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
      
      toast({ title: "Экспорт завершён", description: "Конфигурация сохранена в файл" });
    } catch (error) {
      showError("Ошибка экспорта конфигурации");
    }
  };

  // Импорт конфигурации
  const handleImport = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      const data = JSON.parse(text);

      const res = await fetch("/api/dashboard/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(data),
      });

      if (!res.ok) throw new Error("Import failed");

      queryClient.invalidateQueries({ queryKey: ["/api/dashboard/configuration"] });
      toast({ title: "Импорт завершён", description: "Конфигурация загружена" });
    } catch (error) {
      showError("Ошибка импорта: неверный формат файла");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="text-2xl font-bold">Новые шаблоны дашбордов</h2>
          <p className="text-muted-foreground">
            Системные и ролевые шаблоны используют конструктор быстрых стартов. Применение создаёт личные копии, которые можно редактировать.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setShowCustomWidgetLibrary(true)}>
            Мои виджеты
          </Button>
          <Button variant="outline" onClick={() => setShowCustomWidgetBuilder(true)}>
            <WandSparkles className="mr-2 h-4 w-4" />
            Создать виджет
          </Button>
          <Button variant="outline" onClick={handleExport} title="Экспортировать текущую конфигурацию дашборда в JSON файл">
            <Download className="mr-2 h-4 w-4" />
            Экспорт
          </Button>
          <label title="Импортировать конфигурацию дашборда из JSON файла">
            <Button variant="outline" asChild>
              <span>
                <Upload className="mr-2 h-4 w-4" />
                Импорт
              </span>
            </Button>
            <input type="file" accept=".json" onChange={handleImport} className="hidden" />
          </label>
        </div>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      ) : templates.length > 0 ? (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {templates.map((template) => (
            <Card key={template.id} className="overflow-hidden border-border/80">
              <CardHeader className="bg-muted/25">
                <div className="flex items-start justify-between">
                  <div className="min-w-0">
                    <div className="mb-2 flex items-center gap-2 text-primary">
                      {template.category === "role"
                        ? <LayoutDashboard className="h-4 w-4" />
                        : <BarChart3 className="h-4 w-4" />}
                      <span className="text-xs font-medium uppercase tracking-wide">
                        {template.category === "role"
                          ? "Для вашей роли"
                          : template.roleId
                            ? "Шаблон команды"
                            : template.isVirtual
                              ? "Быстрый старт"
                              : "Личный шаблон"}
                      </span>
                    </div>
                    <CardTitle className="text-lg">{template.name}</CardTitle>
                    <CardDescription className="mt-1">{template.description}</CardDescription>
                  </div>
                  {template.isSystem && (
                    <Badge variant="secondary">{template.isVirtual ? "Новый" : "Системный"}</Badge>
                  )}
                </div>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  <div className="text-sm text-muted-foreground">
                    Новых виджетов: {template.widgets.length}
                  </div>
                  {template.roleId && (
                    <div className="flex flex-wrap gap-2">
                      <Badge variant="outline">
                        {template.category === "role" ? "Для роли" : "Опубликован для роли"}:{" "}
                        {roleNames.get(template.roleId) ?? "Роль удалена"}
                      </Badge>
                      {template.roleId === user?.role?.id && (
                        <Badge variant="default">Текущая роль</Badge>
                      )}
                    </div>
                  )}
                  {template.category === "role" && template.roleId && (
                    <div className="text-xs text-muted-foreground">
                      {(() => {
                        const matchingRoles = getMatchingRoleTemplateNames(template, roleTemplates, roleNames);
                        return matchingRoles.length ? (
                          <details>
                            <summary className="cursor-pointer">
                              Такая конфигурация, как у{" "}
                              {matchingRoles.length === 1
                                ? "другой роли"
                                : `${matchingRoles.length} других ролей`}
                            </summary>
                            <p className="mt-1">{matchingRoles.join(", ")}</p>
                          </details>
                        ) : (
                          <p>Уникальный состав и расположение виджетов</p>
                        );
                      })()}
                    </div>
                  )}
                  {template.widgets.length === 0 && (
                    <p className="text-xs text-muted-foreground">
                      В этом шаблоне нет блоков, доступных вашей роли.
                    </p>
                  )}
                  {template.widgets.length > 0 && (
                    <details className="text-xs text-muted-foreground">
                      <summary className="cursor-pointer">Состав и расположение виджетов</summary>
                      <ul className="mt-2 space-y-1 pl-4">
                        {template.widgets.map((widget: TemplateWidgetPreview, index) => (
                          <li key={widget.id ?? `${widget.widgetKey ?? widget.metricKey}-${index}`}>
                            <span>{widget.name ?? widgetNames.get(widget.widgetKey ?? "") ?? widget.metricKey ?? widget.widgetKey}</span>
                            {widget.visualization && (
                              <Badge variant="outline" className="ml-2 align-middle text-[10px]">
                                {widget.visualization}
                              </Badge>
                            )}
                            {typeof widget.x === "number" && Number.isFinite(widget.x)
                              && typeof widget.y === "number" && Number.isFinite(widget.y)
                              ? ` · строка ${widget.y + 1}, столбец ${widget.x + 1}, размер ${widget.w}×${widget.h}`
                              : ""}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      className="flex-1"
                      onClick={() => applyTemplateMutation.mutate(template.id)}
                      disabled={applyTemplateMutation.isPending || template.widgets.length === 0}
                    >
                      {applyTemplateMutation.isPending ? (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="mr-2 h-4 w-4" />
                      )}
                      Применить на дашборд
                    </Button>
                    {template.canDelete && (
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => deleteTemplateMutation.mutate(template.id)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                  {template.canDelete && !template.isSystem && (
                    <div className="space-y-2 border-t pt-3">
                      <Label htmlFor={`template-share-${template.id}`}>Публикация для роли</Label>
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <Select
                          value={sharingRoleIds[template.id] ?? template.roleId ?? "personal"}
                          onValueChange={(value) => setSharingRoleIds((current) => ({ ...current, [template.id]: value }))}
                        >
                          <SelectTrigger id={`template-share-${template.id}`} aria-label={`Публикация шаблона ${template.name}`}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="personal">Личный шаблон</SelectItem>
                            {roles.map((role) => (
                              <SelectItem key={role.id} value={role.id}>{role.name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Button
                          type="button"
                          variant="outline"
                          disabled={
                            shareTemplateMutation.isPending
                            || (sharingRoleIds[template.id] ?? template.roleId ?? "personal")
                              === (template.roleId ?? "personal")
                          }
                          onClick={() => {
                            const selected = sharingRoleIds[template.id] ?? template.roleId ?? "personal";
                            shareTemplateMutation.mutate({
                              templateId: template.id,
                              roleId: selected === "personal" ? null : selected,
                            });
                          }}
                        >
                          <WandSparkles className="mr-2 h-4 w-4" />
                          {template.roleId ? "Сохранить" : "Опубликовать"}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <Card className="p-12 text-center">
          <p className="text-muted-foreground">
            Нет доступных шаблонов. Создайте свой первый шаблон на вкладке "Главная".
          </p>
        </Card>
      )}
      <ErrorModalComponent />
      <CustomWidgetBuilderDialog
        open={showCustomWidgetBuilder}
        onOpenChange={setShowCustomWidgetBuilder}
        onCreated={(widget: WidgetDefinition) => {
          queryClient.invalidateQueries({ queryKey: ["/api/dashboard/widgets/available"] });
          toast({
            title: "Виджет создан",
            description: `${widget.name} доступен в каталоге блоков. Добавьте его на дашборд, затем сохраните личный шаблон.`,
          });
        }}
      />
      <CustomWidgetLibraryDialog
        open={showCustomWidgetLibrary}
        onOpenChange={setShowCustomWidgetLibrary}
        onCreated={() => undefined}
        onUpdated={() => {
          queryClient.invalidateQueries({ queryKey: ["/api/dashboard/templates"] });
        }}
      />
    </div>
  );
}
