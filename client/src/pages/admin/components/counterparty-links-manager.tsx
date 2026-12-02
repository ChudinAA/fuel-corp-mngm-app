import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Eye, Loader2, Link2, Plus, Save, Trash2 } from "lucide-react";

type LinkEntity = { id: string; name: string; fullName?: string | null; inn?: string | null };
type LinkGroup = {
  mappingId: string;
  type: "supplier" | "customer" | "carrier";
  id1c: string;
  members: LinkEntity[];
  candidates: LinkEntity[];
};

const typeNames = {
  supplier: "Поставщик",
  customer: "Покупатель",
  carrier: "Перевозчик",
};

async function checkResponse(response: Response) {
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.message || "Не удалось изменить связь");
  }
  return response.json();
}

export function CounterpartyLinksManager() {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [idDrafts, setIdDrafts] = useState<Record<string, string>>({});
  const [candidateIds, setCandidateIds] = useState<Record<string, string>>({});
  const { data, isLoading, error } = useQuery<{ groups: LinkGroup[] }>({
    queryKey: ["/api/admin/integrations/1c/counterparty-links"],
    queryFn: async () => checkResponse(await apiRequest("GET", "/api/admin/integrations/1c/counterparty-links")),
    staleTime: 0,
    refetchOnMount: "always",
  });

  const action = useMutation({
    mutationFn: async ({ method, path, body }: { method: "POST" | "PUT"; path: string; body: unknown }) =>
      checkResponse(await apiRequest(method, path, body)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["/api/admin/integrations/1c/counterparty-links"] });
      void queryClient.invalidateQueries({ queryKey: ["/api/suppliers"] });
      void queryClient.invalidateQueries({ queryKey: ["/api/customers"] });
      void queryClient.invalidateQueries({ queryKey: ["/api/logistics/carriers"] });
      toast({ title: "Связь с 1С обновлена" });
    },
    onError: (mutationError: Error) => toast({ title: "Не удалось изменить связь", description: mutationError.message, variant: "destructive" }),
  });

  const groups = data?.groups ?? [];
  return (
    <>
      <Card className="min-w-0">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 pb-3">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-2 text-lg">
              <Link2 className="h-5 w-5" />Общие связи контрагентов
              <Badge variant={groups.length ? "secondary" : "outline"}>{isLoading ? "…" : groups.length}</Badge>
            </CardTitle>
            <CardDescription className="mt-1">
              Управление составом групп и ID связи; карточки и связанные операции не объединяются.
            </CardDescription>
          </div>
          <Button size="sm" variant="outline" onClick={() => setOpen(true)} data-testid="button-open-counterparty-links-dialog">
            <Eye className="mr-2 h-4 w-4" />Открыть детализацию
          </Button>
        </CardHeader>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex max-h-[90vh] w-[calc(100vw-1rem)] max-w-5xl flex-col gap-0 overflow-hidden p-0">
          <DialogHeader className="shrink-0 border-b px-5 py-4 pr-12 text-left">
            <DialogTitle>Общие связи контрагентов</DialogTitle>
            <DialogDescription>
              Изменяйте состав существующих групп. Карточки, сделки и операции не объединяются; добавить можно только запись с совпадающим ИНН.
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
            {isLoading ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Загрузка связей…</div>
            ) : error ? (
              <p role="alert" className="text-sm text-destructive">{error.message}</p>
            ) : groups.length === 0 ? (
              <p className="text-sm text-muted-foreground">Общих связей пока нет. Одиночные связи остаются в карточках контрагентов.</p>
            ) : groups.map((group) => {
          const draft = idDrafts[group.mappingId] ?? group.id1c;
          const candidateId = candidateIds[group.mappingId] ?? "";
          const basePath = `/api/admin/integrations/1c/counterparty-links/${group.type}/${group.mappingId}`;
          const isPending = action.isPending && action.variables?.path.startsWith(basePath);
          return (
            <article key={group.mappingId} className="space-y-3 rounded-md border p-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <div className="min-w-0 flex-1">
                  <div className="mb-1 flex items-center gap-2">
                    <Badge variant="outline">{typeNames[group.type]}</Badge>
                    <span className="text-sm font-medium">ID группы</span>
                  </div>
                  <Input
                    aria-label={`ID 1С группы ${group.id1c}`}
                    value={draft}
                    onChange={(event) => setIdDrafts((current) => ({ ...current, [group.mappingId]: event.target.value }))}
                  />
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={draft.trim() === group.id1c || action.isPending}
                  onClick={() => {
                    if (!window.confirm("Изменить ID 1С для всех карточек этой группы?")) return;
                    action.mutate({ method: "PUT", path: basePath, body: { id1c: draft.trim() } });
                  }}
                >
                  {isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                  Сохранить ID
                </Button>
              </div>
              <div className="space-y-2">
                {group.members.map((member) => (
                  <div key={member.id} className="flex min-w-0 items-center justify-between gap-3 rounded bg-muted/40 px-3 py-2">
                    <div className="min-w-0">
                      <p className="break-words text-sm font-medium">{member.name}</p>
                      <p className="text-xs text-muted-foreground">ИНН: {member.inn ?? "—"}</p>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="shrink-0 text-destructive"
                      disabled={group.members.length === 1 || action.isPending}
                      aria-label={`Отвязать ${member.name}`}
                      title={group.members.length === 1 ? "Нельзя оставить общую связь без участников" : "Отвязать карточку"}
                      onClick={() => {
                        if (!window.confirm(`Отвязать «${member.name}» от общей связи? Карточка и её данные сохранятся.`)) return;
                        action.mutate({ method: "POST", path: `${basePath}/members`, body: { action: "remove", entityId: member.id } });
                      }}
                    >
                      <Trash2 className="mr-1 h-4 w-4" />Отвязать
                    </Button>
                  </div>
                ))}
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <select
                  className="h-9 min-w-0 flex-1 rounded-md border bg-background px-3 text-sm"
                  aria-label={`Добавить карточку в группу ${group.id1c}`}
                  value={candidateId}
                  onChange={(event) => setCandidateIds((current) => ({ ...current, [group.mappingId]: event.target.value }))}
                >
                  <option value="">Добавить активную карточку с тем же ИНН</option>
                  {group.candidates.map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>
                      {candidate.name}{candidate.fullName && candidate.fullName !== candidate.name ? ` · ${candidate.fullName}` : ""} · ${candidate.inn}
                    </option>
                  ))}
                </select>
                <Button
                  size="sm"
                  disabled={!candidateId || action.isPending}
                  onClick={() => action.mutate({ method: "POST", path: `${basePath}/members`, body: { action: "add", entityId: candidateId } })}
                >
                  {isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
                  Добавить
                </Button>
              </div>
            </article>
            );
          })}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
