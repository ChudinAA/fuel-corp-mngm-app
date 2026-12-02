import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { AlertTriangle, Eye, Loader2, Trash2 } from "lucide-react";

type WarehouseConflict = {
  id: string;
  id1c: string | null;
  name: string;
  warehouseType: string | null;
  supplierId: string | null;
  supplierName: string | null;
  supplier1cConflictId: string;
  deletedAt: string | null;
};

async function checkResponse(response: Response) {
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.message || "Не удалось выполнить действие");
  }
  return response.json();
}

export function WarehouseConflictsManager() {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const { data, isLoading, error } = useQuery<{ conflicts: WarehouseConflict[] }>({
    queryKey: ["/api/admin/integrations/1c/warehouse-conflicts"],
    queryFn: async () => checkResponse(await apiRequest("GET", "/api/admin/integrations/1c/warehouse-conflicts")),
  });

  const clearMutation = useMutation({
    mutationFn: async (warehouseId: string) => checkResponse(await apiRequest(
      "DELETE",
      `/api/admin/integrations/1c/warehouse-conflicts/${warehouseId}`,
    )),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["/api/admin/integrations/1c/warehouse-conflicts"] });
      void queryClient.invalidateQueries({ queryKey: ["/api/warehouses"] });
      toast({ title: "Конфликт связи очищен", description: "Склад и его текущий поставщик сохранены." });
    },
    onError: (mutationError: Error) => toast({
      title: "Не удалось очистить конфликт",
      description: mutationError.message,
      variant: "destructive",
    }),
  });

  const conflicts = data?.conflicts ?? [];
  return (
    <>
      <Card className="min-w-0">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 pb-3">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-2 text-lg">
              <AlertTriangle className="h-5 w-5" />Конфликты связей складов
              <Badge variant={conflicts.length ? "destructive" : "outline"}>{isLoading ? "…" : conflicts.length}</Badge>
            </CardTitle>
            <CardDescription className="mt-1">
              Ошибочные ID контрагентов из 1С можно очистить, не меняя склад или его поставщика.
            </CardDescription>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setOpen(true)}
            data-testid="button-open-warehouse-conflicts-dialog"
          >
            <Eye className="mr-2 h-4 w-4" />Открыть детализацию
          </Button>
        </CardHeader>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex h-[82vh] max-h-[90vh] w-[calc(100vw-1rem)] max-w-4xl flex-col gap-0 overflow-hidden p-0">
          <DialogHeader className="shrink-0 border-b px-5 py-4 pr-12 text-left">
            <DialogTitle>Конфликты связей складов</DialogTitle>
            <DialogDescription>
              Очистка удаляет только ошибочный ID связи с 1С. Склад и текущий поставщик не изменяются.
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
            {isLoading ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Загрузка конфликтов…</div>
            ) : error ? (
              <p role="alert" className="text-sm text-destructive">{error.message}</p>
            ) : conflicts.length === 0 ? (
              <p className="text-sm text-muted-foreground">Необработанных конфликтов связей складов нет.</p>
            ) : conflicts.map((conflict) => (
              <article key={conflict.id} className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-md border p-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="break-words font-medium">{conflict.name}</span>
                    {conflict.deletedAt && <Badge variant="outline">Удалён в приложении</Badge>}
                    {conflict.warehouseType && <Badge variant="outline">{conflict.warehouseType}</Badge>}
                  </div>
                  <p className="break-all text-xs text-muted-foreground">ID склада в 1С: {conflict.id1c ?? "—"}</p>
                  <p className="break-words text-xs text-muted-foreground">
                    Текущий поставщик: {conflict.supplierName ?? "не указан"} · ID конфликта:{" "}
                    <code className="select-all">{conflict.supplier1cConflictId}</code>
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="shrink-0 text-destructive"
                  disabled={clearMutation.isPending}
                  aria-label={`Очистить ошибочный ID для склада ${conflict.name}`}
                  onClick={() => {
                    if (!window.confirm(`Очистить только ошибочный ID связи для склада «${conflict.name}»? Склад и текущий поставщик останутся без изменений.`)) return;
                    clearMutation.mutate(conflict.id);
                  }}
                >
                  {clearMutation.isPending && clearMutation.variables === conflict.id
                    ? <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    : <Trash2 className="mr-2 h-4 w-4" />}
                  Очистить ID
                </Button>
              </article>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
