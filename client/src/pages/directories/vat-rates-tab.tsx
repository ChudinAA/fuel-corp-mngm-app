import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Integration1CSourceBadge } from "@/components/integration-1c/source-badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Loader2, Pencil, Percent, RefreshCw } from "lucide-react";

type VatRate = {
  id: string;
  id1c: string | null;
  name: string;
  rate: string;
  isDefault: boolean;
};

export function VatRatesTab() {
  const { isAdmin, hasPermission } = useAuth();
  const { toast } = useToast();
  const [editing, setEditing] = useState<VatRate | null>(null);
  const [name, setName] = useState("");
  const [rate, setRate] = useState("");
  const canEditDefault = hasPermission("directories", "edit");

  const { data: rates = [], isLoading, isError, refetch } = useQuery<VatRate[]>({
    queryKey: ["/api/vat-rates"],
  });

  const setDefault = useMutation({
    mutationFn: async ({ id, isDefault }: { id: string; isDefault: boolean }) => {
      const response = await apiRequest("PATCH", `/api/vat-rates/${id}/default`, { isDefault });
      if (!response.ok) throw new Error("Не удалось изменить ставку по умолчанию");
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["/api/vat-rates"] });
      toast({ title: "Ставка по умолчанию обновлена" });
    },
    onError: (error: Error) => toast({ title: "Ошибка", description: error.message, variant: "destructive" }),
  });

  const update = useMutation({
    mutationFn: async () => {
      if (!editing) return;
      const response = await apiRequest("PATCH", `/api/vat-rates/${editing.id}`, {
        name: name.trim(),
        rate: Number(rate),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.message || "Не удалось сохранить ставку");
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["/api/vat-rates"] });
      setEditing(null);
      toast({ title: "Ставка НДС обновлена" });
    },
    onError: (error: Error) => toast({ title: "Ошибка", description: error.message, variant: "destructive" }),
  });

  return (
    <section className="space-y-5">
      <header className="flex flex-col gap-3 border-b pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="rounded-md bg-primary/10 p-2 text-primary"><Percent className="h-5 w-5" /></span>
          <div>
            <h2 className="text-lg font-semibold">Ставки НДС</h2>
            <p className="text-sm text-muted-foreground">Данные ставок поступают из 1С. Значение по умолчанию выбирается в приложении.</p>
          </div>
        </div>
        <Button size="sm" variant="outline" onClick={() => void refetch()} disabled={isLoading}>
          <RefreshCw className="mr-2 h-4 w-4" />Обновить
        </Button>
      </header>
      <div className="overflow-hidden rounded-lg border">
        <div className="grid grid-cols-[minmax(0,1fr)_100px_128px_40px] gap-3 bg-muted/50 px-4 py-2.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
          <span>Наименование</span><span className="text-right">Ставка</span><span className="text-center">По умолчанию</span><span />
        </div>
        {isLoading ? <div className="p-5 text-sm text-muted-foreground">Загружаем ставки…</div>
          : isError ? <div className="flex items-center justify-between gap-3 p-5 text-sm text-destructive"><span>Не удалось загрузить ставки НДС</span><Button size="sm" variant="outline" onClick={() => void refetch()}>Повторить</Button></div>
            : rates.length === 0 ? <div className="p-8 text-center text-sm text-muted-foreground">Ставки ещё не поступили из 1С.</div>
              : rates.map((item) => (
                <div key={item.id} data-testid={`vat-rate-row-${item.id}`} className="grid grid-cols-[minmax(0,1fr)_100px_128px_40px] items-center gap-3 border-t px-4 py-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-sm font-medium">{item.name}</span>
                    <Integration1CSourceBadge id1c={item.id1c} />
                  </div>
                  <span className="text-right text-sm tabular-nums">{Number(item.rate)}%</span>
                  <span className="flex justify-center">
                    <Switch
                      aria-label={`Ставка по умолчанию: ${item.name}`}
                      checked={item.isDefault}
                      disabled={!canEditDefault || setDefault.isPending}
                      onCheckedChange={(checked) => setDefault.mutate({ id: item.id, isDefault: checked })}
                    />
                  </span>
                  {isAdmin ? (
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8"
                      aria-label={`Изменить ставку ${item.name}`}
                      onClick={() => { setEditing(item); setName(item.name); setRate(item.rate); }}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                  ) : <span />}
                </div>
              ))}
      </div>
      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Изменить ставку НДС</DialogTitle>
            <DialogDescription>Изменения локально сохранятся до следующей синхронизации, когда данные 1С будут применены снова.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5"><Label htmlFor="vat-rate-name">Наименование</Label><Input id="vat-rate-name" value={name} maxLength={255} onChange={(event) => setName(event.target.value)} /></div>
            <div className="space-y-1.5"><Label htmlFor="vat-rate-percent">Ставка, %</Label><Input id="vat-rate-percent" type="number" min="0" max="100" step="0.01" value={rate} onChange={(event) => setRate(event.target.value)} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>Отмена</Button>
            <Button onClick={() => update.mutate()} disabled={update.isPending || !name.trim() || rate === "" || !Number.isFinite(Number(rate)) || Number(rate) < 0 || Number(rate) > 100}>
              {update.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Сохранить
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
