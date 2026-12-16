import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Pencil, Plus, Share2, Trash2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DeleteConfirmDialog } from "@/components/ui/delete-confirm-dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useErrorModal } from "@/hooks/use-error-modal";
import type { DashboardPeriod, WidgetDefinition } from "../types";
import { CustomWidgetBuilderDialog } from "./custom-widget-builder-dialog";

interface CustomWidgetUsage {
  type: "dashboard" | "template" | "sharing";
  name: string;
}

type ManagedWidget = WidgetDefinition & {
  usage: CustomWidgetUsage[];
  metricLabel?: string;
  unit?: string;
  canEdit: boolean;
  sharedRoleId?: string | null;
};

interface ShareRole {
  id: string;
  name: string;
}

interface CustomWidgetLibraryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  embedded?: boolean;
  onCreated: (widget: WidgetDefinition) => void;
  onUpdated?: (widget: WidgetDefinition) => void;
  onAddToDashboard?: (widget: WidgetDefinition) => void;
  currentWidgetKeys?: string[];
  dashboardPeriod?: DashboardPeriod;
}

async function readResponse<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.message || "Не удалось выполнить запрос.");
  return body as T;
}

export function CustomWidgetLibraryDialog({
  open,
  onOpenChange,
  embedded = false,
  onCreated,
  onUpdated,
  onAddToDashboard,
  currentWidgetKeys = [],
  dashboardPeriod,
}: CustomWidgetLibraryDialogProps) {
  const [editingWidget, setEditingWidget] = useState<WidgetDefinition | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [deletingWidget, setDeletingWidget] = useState<ManagedWidget | null>(null);
  const [sharingRoleIds, setSharingRoleIds] = useState<Record<string, string>>({});
  const queryClient = useQueryClient();
  const { showError, ErrorModalComponent } = useErrorModal();
  const widgetsQuery = useQuery<ManagedWidget[]>({
    queryKey: ["/api/dashboard/widgets/custom"],
    queryFn: async () => readResponse(await fetch("/api/dashboard/widgets/custom", { credentials: "include" })),
    enabled: open,
    staleTime: 0,
    refetchOnMount: "always",
  });
  const rolesQuery = useQuery<ShareRole[]>({
    queryKey: ["/api/dashboard/sharing/roles"],
    queryFn: async () => readResponse(await fetch("/api/dashboard/sharing/roles", { credentials: "include" })),
    enabled: open,
  });

  const invalidateDashboardWidgetData = () => {
    void queryClient.invalidateQueries({
      predicate: (query) =>
        typeof query.queryKey[0] === "string"
        && query.queryKey[0].startsWith("/api/dashboard/widget/"),
    });
  };
  const invalidateRelatedData = () => {
    void queryClient.invalidateQueries({ queryKey: ["/api/dashboard/widgets/custom"] });
    void queryClient.invalidateQueries({ queryKey: ["/api/dashboard/widgets/available"] });
    void queryClient.invalidateQueries({ queryKey: ["/api/dashboard/configuration"] });
    void queryClient.invalidateQueries({ queryKey: ["/api/dashboard/templates"] });
    void queryClient.invalidateQueries({ queryKey: ["/api/dashboard/custom-widget-data"] });
    invalidateDashboardWidgetData();
  };

  const deleteMutation = useMutation({
    mutationFn: async (widgetId: string) => readResponse<{ success: boolean }>(
      await fetch(`/api/dashboard/widgets/custom/${widgetId}`, {
        method: "DELETE",
        credentials: "include",
      }),
    ),
    onSuccess: () => {
      invalidateRelatedData();
    },
    onError: (error) => showError(error instanceof Error ? error.message : "Не удалось удалить виджет."),
  });

  const shareMutation = useMutation({
    mutationFn: async ({ widgetId, roleId }: { widgetId: string; roleId: string | null }) =>
      readResponse(await fetch(`/api/dashboard/widgets/custom/${widgetId}/sharing`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ roleId }),
      })),
    onSuccess: () => {
      invalidateRelatedData();
    },
    onError: (error) => showError(error instanceof Error ? error.message : "Не удалось изменить публикацию виджета."),
  });

  const handleUpdated = (widget: WidgetDefinition) => {
    invalidateRelatedData();
    onUpdated?.(widget);
    setEditingWidget(null);
  };

  const panel = (
    <>
          {embedded ? (
            <div>
              <h3 className="text-base font-semibold">Мои виджеты</h3>
              <p className="text-sm text-muted-foreground">
                Добавляйте, изменяйте и публикуйте свои блоки. Используемые виджеты нельзя удалить до снятия с дашборда и шаблонов.
              </p>
            </div>
          ) : (
            <DialogHeader>
              <DialogTitle>Мои виджеты</DialogTitle>
              <DialogDescription>
                Редактируйте свои блоки. Чтобы удалить используемый виджет, сначала уберите его с дашборда или из шаблонов.
              </DialogDescription>
            </DialogHeader>
          )}

          {widgetsQuery.isLoading ? (
            <div className="flex justify-center py-10">
              <Loader2 className="h-6 w-6 animate-spin text-primary" aria-label="Загрузка виджетов" />
            </div>
          ) : widgetsQuery.isError ? (
            <div className="space-y-3 py-6 text-center">
              <p className="text-sm text-destructive">Не удалось загрузить ваши виджеты.</p>
              <Button type="button" variant="outline" onClick={() => void widgetsQuery.refetch()}>Повторить</Button>
            </div>
          ) : widgetsQuery.data?.length ? (
            <div className="space-y-3">
              {widgetsQuery.data.map((widget) => (
                <Card key={widget.id}>
                  <CardHeader className="pb-3">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <CardTitle className="text-base">{widget.name}</CardTitle>
                        {widget.description && <CardDescription className="mt-1">{widget.description}</CardDescription>}
                        <div className="mt-2 flex flex-wrap gap-2">
                          {widget.metricLabel && <Badge variant="secondary">{widget.metricLabel}</Badge>}
                          {widget.visualization && <Badge variant="outline">{widget.visualization}</Badge>}
                        </div>
                      </div>
                      <div className="flex shrink-0 gap-2">
                        {onAddToDashboard && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={!widget.canEdit || currentWidgetKeys.includes(widget.widgetKey)}
                            onClick={() => {
                              onAddToDashboard(widget);
                              onOpenChange(false);
                            }}
                          >
                            <Plus className="mr-2 h-4 w-4" />
                            {currentWidgetKeys.includes(widget.widgetKey) ? "Уже добавлен" : "Добавить"}
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={!widget.canEdit}
                          onClick={() => {
                            setEditingWidget(widget);
                            setEditorOpen(true);
                          }}
                          title={!widget.canEdit ? "Нет доступа к показателю этого виджета" : undefined}
                        >
                          <Pencil className="mr-2 h-4 w-4" />
                          Изменить
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          disabled={widget.usage.length > 0 || deleteMutation.isPending}
                          onClick={() => setDeletingWidget(widget)}
                          aria-label={`Удалить виджет ${widget.name}`}
                          title={widget.usage.length ? "Сначала уберите виджет из мест использования" : "Удалить виджет"}
                        >
                          {deleteMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                        </Button>
                      </div>
                    </div>
                  </CardHeader>
                  {widget.usage.length > 0 && (
                    <CardContent className="pt-0">
                      <Alert>
                        <AlertDescription>
                          Нельзя удалить: блок используется в {widget.usage.map((location) => location.name).join(", ")}.
                          Уберите его из этих мест и обновите список.
                        </AlertDescription>
                      </Alert>
                    </CardContent>
                  )}
                  {!widget.canEdit && (
                    <CardContent className="pt-0">
                      <Alert>
                        <AlertDescription>
                          Сейчас у вас нет доступа к показателю этого виджета. Редактирование недоступно.
                        </AlertDescription>
                      </Alert>
                    </CardContent>
                  )}
                  <CardContent className="border-t pt-4">
                    <div className="space-y-2">
                      <Label htmlFor={`widget-share-${widget.id}`}>Доступ для роли</Label>
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <Select
                          value={sharingRoleIds[widget.id] ?? widget.sharedRoleId ?? "personal"}
                          onValueChange={(value) => setSharingRoleIds((current) => ({ ...current, [widget.id]: value }))}
                        >
                          <SelectTrigger id={`widget-share-${widget.id}`} aria-label={`Доступ для виджета ${widget.name}`}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="personal">Только для меня</SelectItem>
                            {rolesQuery.data?.map((role) => (
                              <SelectItem key={role.id} value={role.id}>{role.name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Button
                          type="button"
                          variant="outline"
                          disabled={
                            shareMutation.isPending
                            || (sharingRoleIds[widget.id] ?? widget.sharedRoleId ?? "personal")
                              === (widget.sharedRoleId ?? "personal")
                          }
                          onClick={() => {
                            const selected = sharingRoleIds[widget.id] ?? widget.sharedRoleId ?? "personal";
                            shareMutation.mutate({ widgetId: widget.id, roleId: selected === "personal" ? null : selected });
                          }}
                        >
                          {shareMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Share2 className="mr-2 h-4 w-4" />}
                          {widget.sharedRoleId ? "Сохранить доступ" : "Опубликовать"}
                        </Button>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Каждый сотрудник увидит данные только при наличии нужных прав.
                      </p>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          ) : (
            <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
              У вас пока нет созданных виджетов.
            </div>
          )}
    </>
  );

  return (
    <>
      {embedded ? (
        <div className="max-h-[58vh] space-y-4 overflow-y-auto pr-1">{panel}</div>
      ) : (
        <Dialog open={open} onOpenChange={onOpenChange}>
          <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">{panel}</DialogContent>
        </Dialog>
      )}
      <CustomWidgetBuilderDialog
        open={editorOpen}
        onOpenChange={(nextOpen) => {
          setEditorOpen(nextOpen);
          if (!nextOpen) setEditingWidget(null);
        }}
        widget={editingWidget}
        dashboardPeriod={dashboardPeriod}
        onCreated={onCreated}
        onUpdated={handleUpdated}
      />
      <DeleteConfirmDialog
        open={Boolean(deletingWidget)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setDeletingWidget(null);
        }}
        title="Удалить виджет?"
        itemName={deletingWidget?.name}
        onConfirm={() => {
          if (deletingWidget) deleteMutation.mutate(deletingWidget.id);
          setDeletingWidget(null);
        }}
      />
      <ErrorModalComponent />
    </>
  );
}
