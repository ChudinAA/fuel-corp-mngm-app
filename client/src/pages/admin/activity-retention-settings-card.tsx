import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Clock3, Loader2, Save } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

type ActivityRetentionSettings = {
  retentionDays: number | null;
  enabled: boolean;
  lastRun: { at: string; deletedCount: number } | null;
};

const MIN_RETENTION_DAYS = 1;
const MAX_RETENTION_DAYS = 3650;

export function ActivityRetentionSettingsCard() {
  const { hasPermission } = useAuth();
  const { toast } = useToast();
  const canView = hasPermission("settings", "view");
  const canEdit = hasPermission("settings", "edit");
  const [retentionDays, setRetentionDays] = useState("");
  const [enabled, setEnabled] = useState(false);

  const settingsQuery = useQuery<ActivityRetentionSettings>({
    queryKey: ["/api/settings/activity-retention"],
    enabled: canView,
  });

  useEffect(() => {
    if (!settingsQuery.data) return;
    setRetentionDays(settingsQuery.data.retentionDays?.toString() ?? "");
    setEnabled(settingsQuery.data.enabled);
  }, [settingsQuery.data]);

  const parsedDays = retentionDays.trim() === "" ? null : Number(retentionDays);
  const hasValidDays = parsedDays !== null &&
    Number.isInteger(parsedDays) &&
    parsedDays >= MIN_RETENTION_DAYS &&
    parsedDays <= MAX_RETENTION_DAYS;

  const saveMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("PUT", "/api/settings/activity-retention", {
        retentionDays: hasValidDays ? parsedDays : null,
        enabled,
      });
      return response.json() as Promise<ActivityRetentionSettings>;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["/api/settings/activity-retention"] });
      toast({ title: "Политика хранения сохранена" });
    },
    onError: (error: Error) => {
      toast({ title: "Не удалось сохранить политику", description: error.message, variant: "destructive" });
    },
  });

  if (!canView) return null;

  const canSave = canEdit && (!enabled || hasValidDays) &&
    (retentionDays.trim() === "" || hasValidDays);
  const lastRun = settingsQuery.data?.lastRun;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Clock3 className="h-5 w-5" />
          Хранение данных активности
        </CardTitle>
        <CardDescription>
          Автоматически удаляются только завершённые интервалы, срок хранения которых истёк.
          Открытые интервалы не затрагиваются.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {settingsQuery.isLoading ? (
          <p className="text-sm text-muted-foreground">Загрузка политики хранения…</p>
        ) : settingsQuery.isError ? (
          <p className="text-sm text-destructive">Не удалось загрузить политику хранения.</p>
        ) : (
          <>
            <div className="space-y-2">
              <Label htmlFor="activity-retention-days">Срок хранения, дней</Label>
              <Input
                id="activity-retention-days"
                type="number"
                min={MIN_RETENTION_DAYS}
                max={MAX_RETENTION_DAYS}
                step={1}
                inputMode="numeric"
                value={retentionDays}
                disabled={!canEdit || saveMutation.isPending}
                onChange={(event) => setRetentionDays(event.target.value)}
                aria-describedby="activity-retention-help"
                data-testid="input-activity-retention-days"
              />
              <p id="activity-retention-help" className="text-sm text-muted-foreground">
                Допустимый диапазон: от {MIN_RETENTION_DAYS} до {MAX_RETENTION_DAYS} дней.
                До выбора срока очистка выключена.
              </p>
              {retentionDays.trim() !== "" && !hasValidDays && (
                <p className="text-sm text-destructive">Укажите целое число от 1 до 3650.</p>
              )}
            </div>

            <div className="flex items-center justify-between gap-4 rounded-md border p-3">
              <div>
                <p className="font-medium">Автоматическая очистка</p>
                <p className="text-sm text-muted-foreground">
                  За один проход удаляется не более 500 интервалов.
                </p>
              </div>
              <Switch
                checked={enabled}
                onCheckedChange={setEnabled}
                disabled={!canEdit || saveMutation.isPending || (!enabled && !hasValidDays)}
                aria-label="Включить автоматическую очистку"
                data-testid="switch-activity-retention-enabled"
              />
            </div>

            {lastRun && (
              <p className="text-sm text-muted-foreground" data-testid="activity-retention-last-run">
                Последняя очистка: {new Date(lastRun.at).toLocaleString()} — удалено интервалов: {lastRun.deletedCount}.
              </p>
            )}

            {canEdit && (
              <div className="flex justify-end">
                <Button
                  type="button"
                  onClick={() => saveMutation.mutate()}
                  disabled={!canSave || saveMutation.isPending}
                  data-testid="button-save-activity-retention"
                >
                  {saveMutation.isPending ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="mr-2 h-4 w-4" />
                  )}
                  Сохранить
                </Button>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
