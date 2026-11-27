import { useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { format, isValid } from "date-fns";
import { ru } from "date-fns/locale";
import { History, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { apiRequest } from "@/lib/queryClient";

type CounterpartyType = "supplier" | "customer" | "carrier";
const HISTORY_PAGE_SIZE = 100;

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

type LinkHistoryPage = {
  history: LinkHistoryEntry[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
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

function HistoryEntries({ entries }: { entries: LinkHistoryEntry[] }) {
  return (
    <ol className="space-y-3">
      {entries.map((entry) => {
        const date = new Date(entry.createdAt);
        return (
          <li
            key={entry.id}
            className="space-y-1 border-t pt-2 first:border-t-0 first:pt-0"
            data-testid="counterparty-link-history-entry"
          >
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
  );
}

export function CounterpartyLinkHistory({
  type,
  entityId,
  enabled,
}: CounterpartyLinkHistoryProps) {
  const [fullHistoryOpen, setFullHistoryOpen] = useState(false);
  const historyUrl = `/api/admin/integrations/1c/counterparty-links/${type}/${entityId}/history`;
  const { data, isLoading, isError, error, refetch } = useQuery<LinkHistoryPage>({
    queryKey: [historyUrl],
    queryFn: async () => {
      const response = await apiRequest("GET", `${historyUrl}?limit=1`);
      return response.json();
    },
    enabled: Boolean(enabled && entityId),
    staleTime: 0,
    refetchOnMount: "always",
  });
  const fullHistoryQuery = useInfiniteQuery<LinkHistoryPage>({
    queryKey: [historyUrl, "full"],
    queryFn: async ({ pageParam = 0 }) => {
      const response = await apiRequest(
        "GET",
        `${historyUrl}?limit=${HISTORY_PAGE_SIZE}&offset=${pageParam}`,
      );
      return response.json();
    },
    initialPageParam: 0,
    getNextPageParam: (lastPage) =>
      lastPage.hasMore ? lastPage.offset + lastPage.history.length : undefined,
    enabled: Boolean(enabled && entityId && fullHistoryOpen),
    staleTime: 0,
    refetchOnMount: "always",
  });
  const fullHistory = fullHistoryQuery.data?.pages.flatMap((page) => page.history) ?? [];
  const totalHistory = fullHistoryQuery.data?.pages[0]?.total ?? data?.total ?? 0;

  return (
    <>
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
          <>
            <HistoryEntries entries={data.history} />
            {data.total > 1 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setFullHistoryOpen(true)}
                data-testid="button-show-full-link-history"
              >
                Показать всю историю
              </Button>
            )}
          </>
        ) : (
          <p className="text-xs text-muted-foreground">Нет истории связей.</p>
        )}
      </section>

      <Dialog open={fullHistoryOpen} onOpenChange={setFullHistoryOpen}>
        <DialogContent className="flex max-h-[85vh] max-w-2xl flex-col">
          <DialogHeader>
            <DialogTitle>Полная история связей с 1С</DialogTitle>
            <DialogDescription>
              {totalHistory > 0
                ? `Показано ${fullHistory.length} из ${totalHistory} событий`
                : "Все изменения привязки контрагента"}
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto pr-2" data-testid="full-link-history-list">
            {fullHistoryQuery.isLoading ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Загрузка истории...
              </p>
            ) : fullHistoryQuery.isError ? (
              <div role="alert" className="space-y-2">
                <p className="text-sm text-destructive">Не удалось загрузить полную историю.</p>
                <Button type="button" variant="outline" size="sm" onClick={() => void fullHistoryQuery.refetch()}>
                  Повторить загрузку
                </Button>
              </div>
            ) : fullHistory.length ? (
              <HistoryEntries entries={fullHistory} />
            ) : (
              <p className="text-sm text-muted-foreground">Нет истории связей.</p>
            )}
          </div>
          {fullHistoryQuery.hasNextPage && (
            <Button
              type="button"
              variant="outline"
              onClick={() => void fullHistoryQuery.fetchNextPage()}
              disabled={fullHistoryQuery.isFetchingNextPage}
              data-testid="button-load-more-link-history"
            >
              {fullHistoryQuery.isFetchingNextPage ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Загрузка...
                </>
              ) : (
                "Загрузить ещё"
              )}
            </Button>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
