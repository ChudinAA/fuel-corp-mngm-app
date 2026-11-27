import { useQuery } from "@tanstack/react-query";
import { format, isValid } from "date-fns";
import { ru } from "date-fns/locale";
import { History, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

type CounterpartyType = "supplier" | "customer" | "carrier";

type LinkSnapshot = {
  id_1c?: string | null;
  integration_mapping_id?: string | null;
};

type LinkHistoryEntry = {
  id: number;
  external1cId: string;
  oldData: LinkSnapshot | null;
  newData: LinkSnapshot | null;
  createdAt: string;
  adminName: string;
};

interface CounterpartyLinkHistoryProps {
  type: CounterpartyType;
  entityId: string;
  enabled: boolean;
}

function describeConnection(snapshot: LinkSnapshot | null, fallbackId: string) {
  const id = snapshot?.id_1c || (snapshot?.integration_mapping_id ? fallbackId : null);
  if (!id) return "Нет связи";
  return `${snapshot?.integration_mapping_id ? "Общая связь" : "Одиночная связь"} · ${id}`;
}

export function CounterpartyLinkHistory({
  type,
  entityId,
  enabled,
}: CounterpartyLinkHistoryProps) {
  const { data, isLoading, isError, error, refetch } = useQuery<{ history: LinkHistoryEntry[] }>({
    queryKey: [`/api/admin/integrations/1c/counterparty-links/${type}/${entityId}/history`],
    enabled: Boolean(enabled && entityId),
    staleTime: 0,
    refetchOnMount: "always",
  });

  return (
    <section className="space-y-2 rounded-md border p-3" aria-label="История связей с 1С">
      <h3 className="flex items-center gap-2 text-sm font-medium">
        <History className="h-4 w-4 text-muted-foreground" />
        История связей с 1С
      </h3>
      {isLoading ? (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Загрузка истории...
        </p>
      ) : isError ? (
        <div role="alert" className="space-y-2">
          <p className="text-xs text-destructive">История связей временно недоступна.</p>
          <p className="text-xs text-muted-foreground">{error.message}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => void refetch()}>
            Повторить загрузку
          </Button>
        </div>
      ) : data?.history.length ? (
        <ol className="space-y-3">
          {data.history.map((entry) => {
            const date = new Date(entry.createdAt);
            return (
              <li key={entry.id} className="space-y-1 border-t pt-2 first:border-t-0 first:pt-0">
                <p className="text-xs text-muted-foreground">
                  {isValid(date) ? format(date, "dd.MM.yyyy HH:mm", { locale: ru }) : entry.createdAt}
                  {" · "}
                  {entry.adminName}
                </p>
                <p className="break-all text-xs">
                  <span className="font-medium">Было:</span>{" "}
                  {describeConnection(entry.oldData, entry.external1cId)}
                </p>
                <p className="break-all text-xs">
                  <span className="font-medium">Стало:</span>{" "}
                  {describeConnection(entry.newData, entry.external1cId)}
                </p>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="text-xs text-muted-foreground">Нет истории связей.</p>
      )}
    </section>
  );
}
