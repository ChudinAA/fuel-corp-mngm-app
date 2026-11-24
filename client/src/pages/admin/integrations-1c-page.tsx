import { useEffect, useMemo, useState } from "react";
import { useInfiniteQuery, useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Separator } from "@/components/ui/separator";
import { Input } from "@/components/ui/input";
import { AlertTriangle, Check, Clipboard, Eye, KeyRound, Loader2, RefreshCw, Search, ShieldCheck, Trash2, X } from "lucide-react";

type IntegrationStatus = {
  activeKey: { id: string; keyPrefix: string; createdAt: string } | null;
  pendingReviewCount: number;
  pendingByType: Record<string, number>;
};

type PendingPage = {
  items: any[];
  pageSize: number;
  totalCount: number;
  hasMore: boolean;
  nextCursor: number | null;
};

type ChangeLogPage = {
  changes: any[];
  totalCount: number;
  pageSize: number;
  hasMore: boolean;
  nextCursor: number | null;
};

type PendingContractResetPreview = {
  available: boolean;
  ready: boolean;
  alreadyReset: boolean;
  expectedCount: number;
  pendingCount: number;
  linkedCounterpartyCount: number;
  missingCounterpartyCount: number;
  requestCounts: Array<{ requestId: string; expectedCount: number; pendingCount: number }>;
  dependencies: { appendices: number; prices: number; delivery: number };
  issues: string[];
};

const contractResetConfirmation = "СБРОСИТЬ 155 ДОГОВОРОВ";

const typeNames: Record<string, string> = {
  supplier: "Поставщик",
  customer: "Покупатель",
  carrier: "Перевозчик",
  counterparty_contracts: "Договор",
  nomenclature: "Номенклатура",
  nomenclature_types: "Вид номенклатуры",
  units_of_measure: "Единица измерения",
  warehouses: "Склад",
  equipment: "Средство заправки",
};

const typePluralNames: Record<string, string> = {
  supplier: "Поставщики",
  customer: "Покупатели",
  carrier: "Перевозчики",
  counterparty_contracts: "Договоры",
  nomenclature: "Номенклатура",
  nomenclature_types: "Виды номенклатуры",
  units_of_measure: "Единицы измерения",
  currencies: "Валюты",
  exchange_rates: "Курсы валют",
  warehouses: "Склады",
  equipment: "Средства заправки",
};

const outcomeNames: Record<string, string> = {
  created: "Создано",
  updated: "Обновлено",
  deleted: "Удалено",
  skipped: "Пропущено",
  error: "Ошибка",
  conflict: "Конфликт",
};

async function checkResponse(response: Response) {
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.message || "Не удалось выполнить действие");
  }
  return response.json();
}

function formatBytes(value: number | null | undefined) {
  return value == null ? "—" : `${value} Б`;
}

function useDebouncedValue<T>(value: T, delay = 250) {
  const [debouncedValue, setDebouncedValue] = useState(value);
  useEffect(() => {
    const timeout = window.setTimeout(() => setDebouncedValue(value), delay);
    return () => window.clearTimeout(timeout);
  }, [value, delay]);
  return debouncedValue;
}

function searchParam(value: string) {
  const normalized = value.trim();
  return normalized ? `&search=${encodeURIComponent(normalized)}` : "";
}

function pendingRecordTitle(item: any) {
  const data = item.incomingData ?? {};
  return item.currentEntity?.name
    ?? data.name
    ?? data.code
    ?? (data.currency_code ? `${data.currency_code}/${data.target_currency_code} · ${data.rate_date}` : null)
    ?? data.contract_name
    ?? data.short_name
    ?? item.external1cId
    ?? "Новая запись";
}

function pendingRecordDetails(item: any) {
  const data = item.incomingData ?? {};
  if (data.inn) return `ИНН: ${data.inn}`;
  if (data.currency_code) return `Курс: ${data.rate} · ${data.rate_date}`;
  if (data.code) return `Код: ${data.code}`;
  if (data.contract_number) return `Договор: ${data.contract_number} · ${data.contract_date ?? ""}`;
  if (data.short_name) return `${data.short_name} · ${data.full_name ?? ""}`;
  if (data.product_type) return `Тип продукта: ${data.product_type}`;
  return item.currentEntity?.fullName ?? "Новая запись из 1С";
}

function RequestLogEntry({ row, onShowDetails }: { row: any; onShowDetails: (row: any) => void }) {
  return (
    <article className="min-w-0 rounded-md border px-3 py-2">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-[11px] text-muted-foreground">{new Date(row.createdAt).toLocaleString("ru-RU")}</span>
        <Badge variant="outline" className="h-5 px-1.5 text-[10px]">{row.method}</Badge>
        <Badge variant={row.statusCode >= 400 ? "destructive" : "secondary"} className="h-5 px-1.5 text-[10px]">{row.statusCode}</Badge>
        <code className="min-w-0 flex-1 break-all text-xs">{row.path}</code>
        <span className="whitespace-nowrap text-[11px] text-muted-foreground">{row.durationMs} мс · {row.itemCount ?? "—"} эл.</span>
      </div>
      <div className="mt-1.5 grid min-w-0 grid-cols-1 gap-x-3 gap-y-1 text-[10px] text-muted-foreground sm:grid-cols-2 lg:grid-cols-4">
        <span className="min-w-0 break-all">IP: <span className="font-mono">{row.clientIp ?? "—"}</span></span>
        <span>Трафик: {formatBytes(row.requestContentLength)} → {formatBytes(row.responseContentLength)}</span>
        <span className="min-w-0 break-all">API-ключ: {row.apiKeyId ? row.apiKeyId.slice(0, 8) : "—"}</span>
        <span className="min-w-0 break-words" title={row.userAgent ?? ""}>Клиент: {row.userAgent ?? "—"}</span>
        <span className="min-w-0 break-all font-mono sm:col-span-2 lg:col-span-3">Request ID: {row.requestId}</span>
        <span className="flex flex-wrap items-center gap-1">
          {row.errorCode && <Badge variant="destructive" className="h-5 px-1.5 text-[10px]">{row.errorCode}</Badge>}
          {row.errorMessage && <span className="break-words">{row.errorMessage}</span>}
          {row.responseSummary && (
            <Button
              variant="ghost"
              size="sm"
              className="h-5 px-1 text-[10px]"
              onClick={() => onShowDetails(row)}
            >
              <Eye className="mr-1 h-3 w-3" />Ответ
            </Button>
          )}
        </span>
      </div>
    </article>
  );
}

export default function Integration1CPage() {
  const { isAdmin } = useAuth();
  const { toast } = useToast();
  const [newKey, setNewKey] = useState<string | null>(null);
  const [pendingDialogOpen, setPendingDialogOpen] = useState(false);
  const [changesDialogOpen, setChangesDialogOpen] = useState(false);
  const [requestLogsDialogOpen, setRequestLogsDialogOpen] = useState(false);
  const [contractResetDialogOpen, setContractResetDialogOpen] = useState(false);
  const [contractResetConfirmationInput, setContractResetConfirmationInput] = useState("");
  const [changesSearchInput, setChangesSearchInput] = useState("");
  const [requestLogsSearchInput, setRequestLogsSearchInput] = useState("");
  const [pendingSearchInput, setPendingSearchInput] = useState("");
  const changesSearch = useDebouncedValue(changesSearchInput);
  const requestLogsSearch = useDebouncedValue(requestLogsSearchInput);
  const pendingSearch = useDebouncedValue(pendingSearchInput);
  const [conflictSelections, setConflictSelections] = useState<Record<string, string>>({});
  const [multiLinkEnabled, setMultiLinkEnabled] = useState<Record<string, boolean>>({});
  const [multiLinkSelections, setMultiLinkSelections] = useState<Record<string, Set<string>>>({});
  const [detailDialog, setDetailDialog] = useState<{ title: string; description: string; data: unknown } | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [excludedIds, setExcludedIds] = useState<Set<number>>(new Set());
  const [allSelected, setAllSelected] = useState(false);
  useEffect(() => {
    setSelectedIds(new Set());
    setExcludedIds(new Set());
    setAllSelected(false);
  }, [pendingSearch]);

  const { data: status, isLoading } = useQuery<IntegrationStatus>({
    queryKey: ["/api/admin/integrations/1c/status"],
    queryFn: async () => checkResponse(await apiRequest("GET", "/api/admin/integrations/1c/status")),
    enabled: isAdmin,
  });
  const { data: contractResetPreview } = useQuery<PendingContractResetPreview>({
    queryKey: ["/api/admin/integrations/1c/pending-contract-reset/preview"],
    queryFn: async () => checkResponse(await apiRequest("GET", "/api/admin/integrations/1c/pending-contract-reset/preview")),
    enabled: isAdmin,
  });
  const { data: pendingPreview } = useQuery<PendingPage>({
    queryKey: ["/api/admin/integrations/1c/pending", "preview"],
    queryFn: async () => checkResponse(await apiRequest("GET", "/api/admin/integrations/1c/pending?limit=5")),
    enabled: isAdmin,
  });
  const { data: conflictsData, isLoading: conflictsLoading } = useQuery<{ conflicts: any[] }>({
    queryKey: ["/api/admin/integrations/1c/conflicts"],
    queryFn: async () => checkResponse(await apiRequest("GET", "/api/admin/integrations/1c/conflicts")),
    enabled: isAdmin,
  });
  const pendingQuery = useInfiniteQuery<PendingPage>({
    queryKey: ["/api/admin/integrations/1c/pending", "pages", pendingSearch],
    initialPageParam: null as number | null,
    queryFn: async ({ pageParam }) => {
      const cursor = pageParam === null ? "" : `&beforeId=${pageParam}`;
      return checkResponse(await apiRequest("GET", `/api/admin/integrations/1c/pending?limit=50${cursor}${searchParam(pendingSearch)}`));
    },
    getNextPageParam: (lastPage) => lastPage.hasMore ? lastPage.nextCursor : undefined,
    enabled: isAdmin && pendingDialogOpen,
  });
  const { data: changesPreview } = useQuery<ChangeLogPage>({
    queryKey: ["/api/admin/integrations/1c/changes", "preview"],
    queryFn: async () => checkResponse(await apiRequest("GET", "/api/admin/integrations/1c/changes?limit=3")),
    enabled: isAdmin,
  });
  const changesQuery = useInfiniteQuery<ChangeLogPage>({
    queryKey: ["/api/admin/integrations/1c/changes", "pages", changesSearch],
    initialPageParam: null as number | null,
    queryFn: async ({ pageParam }) => {
      const cursor = pageParam === null ? "" : `&beforeId=${pageParam}`;
      return checkResponse(await apiRequest("GET", `/api/admin/integrations/1c/changes?limit=50${cursor}${searchParam(changesSearch)}`));
    },
    getNextPageParam: (lastPage) => lastPage.hasMore ? lastPage.nextCursor : undefined,
    enabled: isAdmin && changesDialogOpen,
  });
  const visibleChangeLogs = useMemo(
    () => changesQuery.data?.pages.flatMap((page) => page.changes) ?? [],
    [changesQuery.data],
  );
  const visiblePendingItems = useMemo(
    () => pendingQuery.data?.pages.flatMap((page) => page.items) ?? [],
    [pendingQuery.data],
  );
  const requestLogsPreviewQuery = useQuery<any>({
    queryKey: ["/api/admin/integrations/1c/logs", "preview"],
    queryFn: async () => checkResponse(await apiRequest("GET", "/api/admin/integrations/1c/logs?limit=5")),
    enabled: isAdmin,
  });
  const requestLogsQuery = useInfiniteQuery<any>({
    queryKey: ["/api/admin/integrations/1c/logs", "pages", requestLogsSearch],
    initialPageParam: null as number | null,
    queryFn: async ({ pageParam }) => {
      const cursor = pageParam === null ? "" : `&beforeId=${pageParam}`;
      return checkResponse(await apiRequest("GET", `/api/admin/integrations/1c/logs?limit=50${cursor}${searchParam(requestLogsSearch)}`));
    },
    getNextPageParam: (lastPage: any) => lastPage.hasMoreRequests ? lastPage.nextCursor : undefined,
    enabled: isAdmin && requestLogsDialogOpen,
  });
  const isRefreshingRequestLogs = requestLogsPreviewQuery.isFetching || requestLogsQuery.isFetching;
  const refreshRequestLogs = () => {
    void Promise.all([
      requestLogsPreviewQuery.refetch(),
      queryClient.resetQueries({
        queryKey: ["/api/admin/integrations/1c/logs", "pages"],
      }),
    ]);
  };
  const requestLogs = requestLogsQuery.data?.pages.flatMap((page: any) => page.requests ?? []) ?? [];
  const requestLogPreviews = requestLogsPreviewQuery.data?.requests ?? [];
  const changePreviews = changesPreview?.changes ?? [];
  const filteredPendingCount = pendingQuery.data?.pages[0]?.totalCount
    ?? (pendingSearch.trim() ? 0 : status?.pendingReviewCount ?? 0);
  const pendingSelectionDisabled = pendingSearchInput.trim() !== pendingSearch.trim() || pendingQuery.isFetching;
  const selectedCount = allSelected
    ? Math.max(0, (pendingQuery.data?.pages[0]?.totalCount ?? 0) - excludedIds.size)
    : selectedIds.size;
  const visibleSelected = visiblePendingItems.filter((item) =>
    allSelected ? !excludedIds.has(item.id) : selectedIds.has(item.id),
  ).length;
  const visibleAllSelected = visiblePendingItems.length > 0 && visibleSelected === visiblePendingItems.length;

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["/api/admin/integrations/1c/status"] });
    queryClient.invalidateQueries({ queryKey: ["/api/admin/integrations/1c/pending-contract-reset/preview"] });
    queryClient.invalidateQueries({ queryKey: ["/api/admin/integrations/1c/pending"] });
    queryClient.invalidateQueries({ queryKey: ["/api/admin/integrations/1c/logs"] });
    queryClient.invalidateQueries({ queryKey: ["/api/admin/integrations/1c/changes"] });
    queryClient.invalidateQueries({ queryKey: ["/api/admin/integrations/1c/conflicts"] });
    queryClient.invalidateQueries({ queryKey: ["/api/integrations/1c/mode"] });
  };
  const keyMutation = useMutation({
    mutationFn: async () => checkResponse(await apiRequest("POST", "/api/admin/integrations/1c/api-key")),
    onSuccess: (data) => {
      setNewKey(data.apiKey);
      refresh();
      toast({ title: "Ключ выпущен", description: "Скопируйте его сейчас и передайте ответственному за 1С." });
    },
    onError: (error: Error) => toast({ title: "Не удалось выпустить ключ", description: error.message, variant: "destructive" }),
  });
  const revokeMutation = useMutation({
    mutationFn: async () => checkResponse(await apiRequest("DELETE", "/api/admin/integrations/1c/api-key")),
    onSuccess: () => {
      setNewKey(null);
      refresh();
      toast({ title: "Ключ отозван" });
    },
    onError: (error: Error) => toast({ title: "Не удалось отозвать ключ", description: error.message, variant: "destructive" }),
  });
  const bulkReviewMutation = useMutation({
    mutationFn: async (action: "approve" | "reject") => {
      const body = allSelected
        ? { all: true, excludeIds: [...excludedIds], search: pendingSearch.trim(), action }
        : { ids: [...selectedIds], action };
      return checkResponse(await apiRequest("POST", "/api/admin/integrations/1c/changes/review-bulk", body));
    },
    onSuccess: (data, action) => {
      setSelectedIds(new Set());
      setExcludedIds(new Set());
      setAllSelected(false);
      refresh();
      queryClient.invalidateQueries({ queryKey: ["/api/suppliers"] });
      queryClient.invalidateQueries({ queryKey: ["/api/customers"] });
      queryClient.invalidateQueries({ queryKey: ["/api/logistics/carriers"] });
      toast({
        title: action === "approve" ? "Записи подтверждены" : "Записи отклонены",
        description: `Обработано: ${data.reviewed}`,
      });
    },
    onError: (error: Error) => toast({ title: "Не удалось обработать записи", description: error.message, variant: "destructive" }),
  });
  const contractResetMutation = useMutation({
    mutationFn: async () => checkResponse(await apiRequest(
      "POST",
      "/api/admin/integrations/1c/pending-contract-reset",
      { confirmation: contractResetConfirmationInput },
    )),
    onSuccess: (data) => {
      setContractResetDialogOpen(false);
      setContractResetConfirmationInput("");
      refresh();
      toast({
        title: data.alreadyReset ? "Пакет уже сброшен" : "Пакет договоров сброшен",
        description: data.alreadyReset ? "Повторное действие ничего не удалило." : `Удалено договоров: ${data.deletedCount}. Журналы обмена сохранены.`,
      });
    },
    onError: (error: Error) => {
      refresh();
      toast({ title: "Не удалось сбросить пакет договоров", description: error.message, variant: "destructive" });
    },
  });
  const linkConflictMutation = useMutation({
    mutationFn: async ({ type, id1c, entityId, entityIds }: {
      type: string;
      id1c: string;
      entityId?: string;
      entityIds?: string[];
    }) => {
      return checkResponse(await apiRequest(
        "POST",
        `/api/admin/integrations/1c/conflicts/${encodeURIComponent(type)}/${encodeURIComponent(id1c)}/link`,
        entityIds ? { entityIds } : { entityId },
      ));
    },
    onSuccess: (_data, variables) => {
      setConflictSelections((current) => {
        const next = { ...current };
        delete next[`${variables.type}:${variables.id1c}`];
        return next;
      });
      setMultiLinkEnabled((current) => {
        const next = { ...current };
        delete next[`${variables.type}:${variables.id1c}`];
        return next;
      });
      setMultiLinkSelections((current) => {
        const next = { ...current };
        delete next[`${variables.type}:${variables.id1c}`];
        return next;
      });
      refresh();
      queryClient.invalidateQueries({ queryKey: ["/api/suppliers"] });
      queryClient.invalidateQueries({ queryKey: ["/api/customers"] });
      queryClient.invalidateQueries({ queryKey: ["/api/logistics/carriers"] });
      toast({ title: "Связь с 1С сохранена", description: "Запись не объединялась; повторите синхронизацию из 1С." });
    },
    onError: (error: Error) => toast({ title: "Не удалось связать запись", description: error.message, variant: "destructive" }),
  });

  const copyKey = async () => {
    if (!newKey) return;
    await navigator.clipboard.writeText(newKey);
    toast({ title: "Ключ скопирован" });
  };

  const changeSelection = (id: number, checked: boolean) => {
    if (allSelected) {
      setExcludedIds((current) => {
        const next = new Set(current);
        if (checked) next.delete(id);
        else next.add(id);
        return next;
      });
      return;
    }
    setSelectedIds((current) => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const changePageSelection = (checked: boolean) => {
    if (allSelected) {
      setExcludedIds((current) => {
        const next = new Set(current);
        for (const item of visiblePendingItems) {
          if (checked) next.delete(item.id);
          else next.add(item.id);
        }
        return next;
      });
      return;
    }
    setSelectedIds((current) => {
      const next = new Set(current);
      for (const item of visiblePendingItems) {
        if (checked) next.add(item.id);
        else next.delete(item.id);
      }
      return next;
    });
  };

  const toggleSelectAllPending = () => {
    if (allSelected) {
      setAllSelected(false);
      setExcludedIds(new Set());
      setSelectedIds(new Set());
    } else {
      setAllSelected(true);
      setSelectedIds(new Set());
      setExcludedIds(new Set());
    }
  };

  const reviewSelected = (action: "approve" | "reject") => {
    if (!selectedCount) return;
    if (action === "reject" && !window.confirm(`Отклонить ${selectedCount} записей? Они будут мягко удалены из справочников.`)) return;
    bulkReviewMutation.mutate(action);
  };

  const onPendingDialogChange = (open: boolean) => {
    setPendingDialogOpen(open);
    if (!open) {
      setSelectedIds(new Set());
      setExcludedIds(new Set());
      setAllSelected(false);
      setPendingSearchInput("");
    } else {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/integrations/1c/pending", "pages"] });
    }
  };

  if (!isAdmin) {
    return (
      <Alert variant="destructive">
        <ShieldCheck className="h-4 w-4" />
        <AlertTitle>Доступ только для администратора</AlertTitle>
        <AlertDescription>Управлять интеграцией 1С может администратор или генеральный директор.</AlertDescription>
      </Alert>
    );
  }

  if (isLoading || !status) {
    return <div className="flex items-center gap-2 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Загрузка настроек интеграции…</div>;
  }

  const previews = pendingPreview?.items ?? [];

  return (
    <div className="min-w-0 max-w-full space-y-4 overflow-x-hidden">
      <header className="min-w-0">
        <h1 className="text-2xl font-semibold">Интеграция с 1С</h1>
        <p className="text-sm text-muted-foreground">Ключ API, обмен справочниками и история синхронизаций.</p>
      </header>

      <Card className="min-w-0">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-lg"><KeyRound className="h-5 w-5" />API-ключ</CardTitle>
          <CardDescription className="max-w-4xl text-sm">
            Ключ показывается один раз, в базе хранится только его хеш. Связанные с 1С записи справочников могут менять только администраторы; несвязанные записи остаются доступны по правам справочников.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-md border p-3">
            {status.activeKey ? (
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2"><Badge>Активен</Badge><code className="text-sm">{status.activeKey.keyPrefix}…</code></div>
                <p className="mt-1 text-xs text-muted-foreground">Создан: {new Date(status.activeKey.createdAt).toLocaleString("ru-RU")}</p>
              </div>
            ) : <p className="text-sm text-muted-foreground">Активного API-ключа нет.</p>}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => keyMutation.mutate()} disabled={keyMutation.isPending}>
                {keyMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
                {status.activeKey ? "Перевыпустить" : "Создать ключ"}
              </Button>
              {status.activeKey && (
                <Button size="sm" variant="outline" className="text-destructive" onClick={() => {
                  if (window.confirm("Отозвать активный ключ? Запросы 1С перестанут проходить авторизацию.")) revokeMutation.mutate();
                }} disabled={revokeMutation.isPending}>
                  <Trash2 className="mr-2 h-4 w-4" />Отозвать
                </Button>
              )}
            </div>
          </div>
          {newKey && (
            <Alert className="min-w-0">
              <AlertTriangle className="h-4 w-4" />
              <AlertTitle>Скопируйте секрет сейчас</AlertTitle>
              <AlertDescription className="space-y-3">
                <p>После закрытия этой страницы ключ больше нельзя будет просмотреть.</p>
                <div className="flex min-w-0 flex-wrap gap-2">
                  <code className="min-w-0 flex-1 break-all rounded bg-muted p-2 text-xs">{newKey}</code>
                  <Button variant="outline" size="sm" onClick={copyKey}><Clipboard className="mr-2 h-4 w-4" />Копировать</Button>
                  <Button variant="ghost" size="sm" onClick={() => setNewKey(null)}>Скрыть</Button>
                </div>
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      <Card className="min-w-0">
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 pb-3">
          <div>
            <CardTitle className="text-lg">API справочников</CardTitle>
            <CardDescription className="mt-1 text-sm">Все методы, схемы и порядок обмена собраны в интерактивной документации.</CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <a href="/api/integrations/1c/docs" target="_blank" rel="noreferrer">
              <Button size="sm" variant="outline">Swagger UI</Button>
            </a>
            <a href="/api/integrations/1c/openapi.json" target="_blank" rel="noreferrer">
              <Button size="sm" variant="ghost">OpenAPI JSON</Button>
            </a>
          </div>
        </CardHeader>
      </Card>

      <Card className="min-w-0">
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 pb-3">
          <div className="min-w-0">
            <CardTitle className="flex flex-wrap items-center gap-2 text-lg">
              Новые записи на проверку
              <Badge variant={status.pendingReviewCount ? "secondary" : "outline"}>{status.pendingReviewCount}</Badge>
            </CardTitle>
            <CardDescription className="mt-1 text-sm">
              Проверьте новые записи и при необходимости заполните рабочие поля перед подтверждением.
            </CardDescription>
          </div>
          <Button size="sm" variant="outline" disabled={!status.pendingReviewCount} onClick={() => onPendingDialogChange(true)}>
            <Eye className="mr-2 h-4 w-4" />Открыть список
          </Button>
        </CardHeader>
        <CardContent className="min-w-0">
          {status.pendingReviewCount === 0 ? (
            <p className="text-sm text-muted-foreground">Новых записей на проверку нет.</p>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {Object.entries(status.pendingByType ?? {}).filter(([, count]) => count > 0).map(([type, count]) => (
                  <div key={type} className="flex min-w-0 items-center justify-between rounded-md bg-muted/50 px-3 py-2">
                    <span className="truncate text-sm">{typePluralNames[type] ?? type}</span>
                    <Badge variant="outline">{count}</Badge>
                  </div>
                ))}
              </div>
              {previews.length > 0 && (
                <div className="flex min-w-0 flex-wrap gap-2">
                  {previews.slice(0, 3).map((item) => (
                    <span key={item.id} className="max-w-full truncate rounded-full border px-3 py-1 text-xs" title={pendingRecordTitle(item)}>
                      {pendingRecordTitle(item)}
                    </span>
                  ))}
                  {status.pendingReviewCount > previews.length && (
                    <span className="self-center text-xs text-muted-foreground">и ещё {status.pendingReviewCount - previews.length}</span>
                  )}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {contractResetPreview?.available && (
        <Card className="min-w-0 border-destructive/40">
          <CardHeader className="pb-3">
            <CardTitle className="flex flex-wrap items-center gap-2 text-lg">
              Сброс неподтверждённого пакета договоров
              <Badge variant={contractResetPreview.alreadyReset ? "outline" : "destructive"}>
                {contractResetPreview.alreadyReset ? "Уже сброшен" : `${contractResetPreview.pendingCount} ожидают`}
              </Badge>
            </CardTitle>
            <CardDescription>
              Предварительная проверка двух выбранных пакетов: {contractResetPreview.linkedCounterpartyCount} договоров связаны с контрагентами, {contractResetPreview.missingCounterpartyCount} — нет.
              Связей с приложениями: {contractResetPreview.dependencies.appendices}; ценами: {contractResetPreview.dependencies.prices}; доставкой: {contractResetPreview.dependencies.delivery}.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {contractResetPreview.alreadyReset ? (
              <p className="text-sm text-muted-foreground">Пакет очищен. История запросов и действий сохранена.</p>
            ) : (
              <>
                {contractResetPreview.issues.length > 0 && (
                  <Alert variant="destructive">
                    <AlertTriangle className="h-4 w-4" />
                    <AlertTitle>Сброс недоступен</AlertTitle>
                    <AlertDescription>
                      <ul className="list-disc space-y-1 pl-4">
                        {contractResetPreview.issues.map((issue) => <li key={issue}>{issue}</li>)}
                      </ul>
                    </AlertDescription>
                  </Alert>
                )}
                <Alert>
                  <AlertTriangle className="h-4 w-4" />
                  <AlertDescription>
                    Сброс физически удалит ровно {contractResetPreview.expectedCount} неподтверждённых договоров, в том числе договоры с активными контрагентами, чтобы повторная синхронизация создала их заново. История запросов сохранится. Перед продолжением проверьте, что 1С не отправляет эти пакеты.
                  </AlertDescription>
                </Alert>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-muted-foreground">
                    Проверено: {contractResetPreview.requestCounts.map((batch) => `${batch.pendingCount}/${batch.expectedCount}`).join(" и ")} записей по пакетам.
                  </p>
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    onClick={() => setContractResetDialogOpen(true)}
                    disabled={!contractResetPreview.ready || contractResetMutation.isPending}
                  >
                    <Trash2 className="mr-2 h-4 w-4" />Сбросить пакеты
                  </Button>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      )}

      <Card className="min-w-0">
        <CardHeader className="pb-3">
          <CardTitle className="flex flex-wrap items-center gap-2 text-lg">
            Неоднозначные ИНН
            <Badge variant={conflictsData?.conflicts.length ? "destructive" : "outline"}>
              {conflictsData?.conflicts.length ?? 0}
            </Badge>
          </CardTitle>
          <CardDescription className="text-sm">
            Выберите запись того же справочника с совпадающим ИНН. Данные и связанные операции не объединяются.
          </CardDescription>
        </CardHeader>
        <CardContent className="min-w-0 space-y-3">
          {conflictsLoading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Загрузка конфликтов…</div>
          ) : (conflictsData?.conflicts.length ?? 0) === 0 ? (
            <p className="text-sm text-muted-foreground">Необработанных конфликтов нет.</p>
          ) : conflictsData!.conflicts.map((conflict: any) => {
            const key = `${conflict.entityType}:${conflict.external1cId}`;
            const incoming = conflict.incomingData ?? {};
            const candidates = conflict.candidates ?? [];
            const useMultiLink = multiLinkEnabled[key] ?? false;
            const selectedMultiIds = multiLinkSelections[key] ?? new Set<string>();
            return (
              <article key={key} className="grid min-w-0 gap-3 rounded-md border p-3 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,1fr)_auto] lg:items-center">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline">{typeNames[conflict.entityType] ?? conflict.entityType}</Badge>
                    <span className="break-words font-medium">{incoming.name ?? "Входящая запись из 1С"}</span>
                  </div>
                  <p className="mt-1 break-all text-xs text-muted-foreground">
                    ИНН: {incoming.inn ?? "—"} · Id_1c: {conflict.external1cId}
                  </p>
                </div>
                {candidates.length ? (
                  <div className="min-w-0 space-y-2">
                    <label className="flex cursor-pointer items-center gap-2 text-sm">
                      <Checkbox
                        aria-label={`Связать несколько записей для ${incoming.name ?? conflict.external1cId}`}
                        checked={useMultiLink}
                        onCheckedChange={(checked) => {
                          setMultiLinkEnabled((current) => ({ ...current, [key]: checked === true }));
                          setConflictSelections((current) => {
                            const next = { ...current };
                            delete next[key];
                            return next;
                          });
                          setMultiLinkSelections((current) => ({ ...current, [key]: new Set<string>() }));
                        }}
                      />
                      Связать несколько
                    </label>
                    {useMultiLink ? (
                      <div className="max-h-44 space-y-2 overflow-y-auto rounded-md border p-2">
                        {candidates.map((candidate: any) => {
                          const checked = selectedMultiIds.has(candidate.id);
                          const title = `${candidate.name}${candidate.fullName && candidate.fullName !== candidate.name ? ` · ${candidate.fullName}` : ""} · ${candidate.inn}`;
                          return (
                            <label key={candidate.id} className="flex cursor-pointer items-start gap-2 text-sm">
                              <Checkbox
                                aria-label={`Выбрать запись ${candidate.name}`}
                                checked={checked}
                                onCheckedChange={(value) => {
                                  setMultiLinkSelections((current) => {
                                    const next = new Set(current[key] ?? []);
                                    if (value === true) next.add(candidate.id);
                                    else next.delete(candidate.id);
                                    return { ...current, [key]: next };
                                  });
                                }}
                              />
                              <span className="min-w-0 break-words">{title}</span>
                            </label>
                          );
                        })}
                      </div>
                    ) : (
                  <select
                    className="h-9 min-w-0 rounded-md border bg-background px-3 text-sm"
                    aria-label={`Локальная запись для ${incoming.name ?? conflict.external1cId}`}
                    value={conflictSelections[key] ?? ""}
                    onChange={(event) => setConflictSelections((current) => ({ ...current, [key]: event.target.value }))}
                  >
                    <option value="">Выберите запись ({candidates.length})</option>
                    {candidates.map((candidate: any) => (
                      <option key={candidate.id} value={candidate.id}>
                        {candidate.name}{candidate.fullName && candidate.fullName !== candidate.name ? ` · ${candidate.fullName}` : ""} · {candidate.inn}
                      </option>
                    ))}
                  </select>
                    )}
                    {useMultiLink && (
                      <p className="text-xs text-muted-foreground">
                        Выбрано: {selectedMultiIds.size}. Карточки и связанные операции не объединяются.
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">Нет подходящих активных несвязанных записей.</p>
                )}
                <Button
                  size="sm"
                  disabled={useMultiLink
                    ? selectedMultiIds.size < 2 || ![...selectedMultiIds].every((id) => candidates.some((candidate: any) => candidate.id === id)) || linkConflictMutation.isPending
                    : !conflictSelections[key] || !candidates.some((candidate: any) => candidate.id === conflictSelections[key]) || linkConflictMutation.isPending}
                  onClick={() => linkConflictMutation.mutate({
                    type: conflict.entityType,
                    id1c: conflict.external1cId,
                    ...(useMultiLink
                      ? { entityIds: [...selectedMultiIds] }
                      : { entityId: conflictSelections[key] }),
                  })}
                >
                  {linkConflictMutation.isPending && linkConflictMutation.variables?.type === conflict.entityType && linkConflictMutation.variables?.id1c === conflict.external1cId
                    ? <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    : <Check className="mr-2 h-4 w-4" />}
                  Связать
                </Button>
              </article>
            );
          })}
        </CardContent>
      </Card>

      <Card className="min-w-0">
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 pb-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <CardTitle className="text-lg">Журнал запросов</CardTitle>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="h-8 w-8"
                aria-label="Обновить журнал запросов"
                title="Обновить журнал запросов"
                onClick={refreshRequestLogs}
                disabled={isRefreshingRequestLogs}
              >
                <RefreshCw className={`h-4 w-4 ${isRefreshingRequestLogs ? "animate-spin" : ""}`} />
              </Button>
            </div>
            <CardDescription className="text-sm">
              Последние {requestLogPreviews.length} из {requestLogsPreviewQuery.data?.totalCount ?? 0} запросов · токены и тела запросов не сохраняются.
            </CardDescription>
          </div>
          <Button size="sm" variant="outline" disabled={!requestLogsPreviewQuery.data?.totalCount} onClick={() => setRequestLogsDialogOpen(true)}>
            <Eye className="mr-2 h-4 w-4" />Вся история
          </Button>
        </CardHeader>
        <CardContent className="min-w-0 space-y-2">
          {requestLogsPreviewQuery.isLoading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Загрузка журнала…</div>
          ) : requestLogPreviews.length === 0 ? (
            <p className="text-sm text-muted-foreground">Запросов пока не было.</p>
          ) : requestLogPreviews.map((row: any) => (
            <RequestLogEntry
              key={row.id}
              row={row}
              onShowDetails={(item) => setDetailDialog({ title: "Ответ и результаты", description: `Запрос ${item.requestId}`, data: item.responseSummary })}
            />
          ))}
        </CardContent>
      </Card>

      <Dialog open={requestLogsDialogOpen} onOpenChange={setRequestLogsDialogOpen}>
        <DialogContent className="flex h-[82vh] max-h-[90vh] w-[calc(100vw-1rem)] max-w-5xl flex-col gap-0 overflow-hidden p-0">
          <DialogHeader className="shrink-0 border-b px-5 py-4 pr-12 text-left">
            <DialogTitle>История запросов 1С</DialogTitle>
            <DialogDescription>
              {requestLogsQuery.data?.pages[0]?.totalCount ?? requestLogsPreviewQuery.data?.totalCount ?? 0} запросов · страницы по 50. Токены и тела запросов не сохраняются.
            </DialogDescription>
          </DialogHeader>
          <div className="shrink-0 border-b bg-background px-5 py-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={requestLogsSearchInput}
                onChange={(event) => setRequestLogsSearchInput(event.target.value)}
                placeholder="Поиск по адресу, методу, коду ошибки, Request ID…"
                aria-label="Поиск по журналу запросов"
                className="pl-9"
              />
            </div>
          </div>
          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-5 py-4">
            {requestLogsSearchInput.trim() !== requestLogsSearch.trim() || (requestLogsQuery.isFetching && !requestLogsQuery.isFetchingNextPage) ? (
              <div className="flex min-h-32 items-center justify-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Поиск запросов…</div>
            ) : requestLogs.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">{requestLogsSearch.trim() ? "По запросу ничего не найдено." : "Запросов пока не было."}</p>
            ) : requestLogs.map((row: any) => (
              <RequestLogEntry
                key={row.id}
                row={row}
                onShowDetails={(item) => setDetailDialog({ title: "Ответ и результаты", description: `Запрос ${item.requestId}`, data: item.responseSummary })}
              />
            ))}
            {requestLogsQuery.hasNextPage && (
              <Button variant="outline" className="w-full gap-2" onClick={() => requestLogsQuery.fetchNextPage()} disabled={requestLogsQuery.isFetchingNextPage}>
                {requestLogsQuery.isFetchingNextPage ? <><Loader2 className="h-4 w-4 animate-spin" />Загрузка…</> : "Загрузить ещё 50"}
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <Card className="min-w-0">
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 pb-3">
          <div className="min-w-0">
            <CardTitle className="flex flex-wrap items-center gap-2 text-lg">
              Последние изменения
              <Badge variant={changesPreview?.totalCount ? "secondary" : "outline"}>{changesPreview?.totalCount ?? 0}</Badge>
            </CardTitle>
            <CardDescription className="mt-1 text-sm">Результаты синхронизации и изменения записей из 1С.</CardDescription>
          </div>
          <Button size="sm" variant="outline" disabled={!changesPreview?.totalCount} onClick={() => setChangesDialogOpen(true)}>
            <Eye className="mr-2 h-4 w-4" />Открыть список
          </Button>
        </CardHeader>
        <CardContent className="min-w-0">
          {changePreviews.length === 0 ? (
            <p className="text-sm text-muted-foreground">Изменений пока нет.</p>
          ) : (
            <div className="flex min-w-0 flex-wrap gap-2">
              {changePreviews.map((row: any) => (
                <span key={row.id} className="flex max-w-full items-center gap-2 rounded-full border px-3 py-1 text-xs">
                  <span className="truncate">{typeNames[row.entityType] ?? row.entityType}</span>
                  <Badge variant={row.outcome === "error" || row.outcome === "conflict" ? "destructive" : "secondary"} className="h-5 px-1.5">
                    {outcomeNames[row.outcome] ?? row.outcome}
                  </Badge>
                </span>
              ))}
              {(changesPreview?.totalCount ?? 0) > changePreviews.length && (
                <span className="self-center text-xs text-muted-foreground">и ещё {(changesPreview?.totalCount ?? 0) - changePreviews.length}</span>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={changesDialogOpen} onOpenChange={setChangesDialogOpen}>
        <DialogContent className="flex h-[82vh] max-h-[90vh] w-[calc(100vw-1rem)] max-w-4xl flex-col gap-0 overflow-hidden p-0">
          <DialogHeader className="shrink-0 border-b px-5 py-4 pr-12 text-left">
            <DialogTitle>Последние изменения</DialogTitle>
            <DialogDescription>
              {changesQuery.data?.pages[0]?.totalCount ?? changesPreview?.totalCount ?? 0} результатов · страницы по 50 записей. Поиск проверяет также данные в разделе «Поля».
            </DialogDescription>
          </DialogHeader>
          <div className="shrink-0 border-b bg-background px-5 py-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={changesSearchInput}
                onChange={(event) => setChangesSearchInput(event.target.value)}
                placeholder="Поиск по изменениям, Id_1c, полям и ошибкам…"
                aria-label="Поиск по последним изменениям"
                className="pl-9"
              />
            </div>
          </div>
          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-5 py-4">
            {changesSearchInput.trim() !== changesSearch.trim() || (changesQuery.isFetching && !changesQuery.isFetchingNextPage) ? (
              <div className="flex min-h-32 items-center justify-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Поиск изменений…</div>
            ) : visibleChangeLogs.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">{changesSearch.trim() ? "По запросу ничего не найдено." : "Изменений пока нет."}</p>
            ) : visibleChangeLogs.map((row: any) => (
              <article key={row.id} className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-md border px-3 py-2.5">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <Badge variant="outline">{typeNames[row.entityType] ?? row.entityType}</Badge>
                    <Badge variant={row.outcome === "error" || row.outcome === "conflict" ? "destructive" : "secondary"}>
                      {outcomeNames[row.outcome] ?? row.outcome}
                    </Badge>
                    <span className="text-xs text-muted-foreground">{row.operation}</span>
                    {row.errorCode && <code className="text-xs text-destructive">{row.errorCode}</code>}
                  </div>
                  <p className="break-all text-xs text-muted-foreground">
                    {new Date(row.createdAt).toLocaleString("ru-RU")} · Id_1c: {row.external1cId ?? "—"}
                  </p>
                  <p className="break-all font-mono text-[11px] text-muted-foreground">Request ID: {row.requestId}</p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="shrink-0"
                  onClick={() => setDetailDialog({
                    title: "Поля изменения",
                    description: `${typeNames[row.entityType] ?? row.entityType} · ${row.external1cId ?? "без Id_1c"}`,
                    data: { incoming: row.incomingData, old: row.oldData, new: row.newData, error: row.errorMessage },
                  })}
                >
                  <Eye className="mr-2 h-4 w-4" />Поля
                </Button>
              </article>
            ))}
            {changesQuery.hasNextPage && (
              <Button variant="outline" className="w-full" onClick={() => changesQuery.fetchNextPage()} disabled={changesQuery.isFetchingNextPage}>
                {changesQuery.isFetchingNextPage ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Загрузка…</> : "Загрузить ещё 50"}
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={pendingDialogOpen} onOpenChange={onPendingDialogChange}>
        <DialogContent className="flex h-[82vh] max-h-[90vh] w-[calc(100vw-1rem)] max-w-4xl flex-col gap-0 overflow-hidden p-0">
          <DialogHeader className="shrink-0 border-b px-5 py-4 pr-12 text-left">
            <DialogTitle>Новые записи на проверку</DialogTitle>
            <DialogDescription>
              Найдено {filteredPendingCount} из {status.pendingReviewCount} ожидающих решения. Выбор всех записей действует на найденные.
            </DialogDescription>
          </DialogHeader>
          <div className="shrink-0 border-b bg-background px-5 py-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={pendingSearchInput}
                onChange={(event) => setPendingSearchInput(event.target.value)}
                placeholder="Поиск по названию, ИНН, Id_1c и полям записи…"
                aria-label="Поиск по новым записям на проверку"
                className="pl-9"
              />
            </div>
          </div>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <Checkbox
                  checked={visibleAllSelected}
                  onCheckedChange={(checked) => changePageSelection(checked === true)}
                  aria-label="Выбрать все записи на этой странице"
                  disabled={pendingSelectionDisabled}
                />
                Выбрать страницу ({visiblePendingItems.length})
              </label>
              <Button type="button" variant="ghost" size="sm" className="h-auto p-0 hover:bg-transparent hover:underline" onClick={toggleSelectAllPending} disabled={!filteredPendingCount || pendingSelectionDisabled}>
                {allSelected ? "Снять выбор со всех найденных" : `Выбрать все ${filteredPendingCount} найденных`}
              </Button>
            </div>
            {allSelected && (
              <Alert className="py-2">
                <AlertDescription className="text-xs">
                  Выбраны все найденные записи{excludedIds.size ? `, кроме ${excludedIds.size}` : ""}. Снимите галочки с отдельных строк, чтобы исключить их.
                </AlertDescription>
              </Alert>
            )}
            {pendingSearchInput.trim() !== pendingSearch.trim() || (pendingQuery.isFetching && !pendingQuery.isFetchingNextPage) ? (
              <div className="flex min-h-32 items-center justify-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Поиск записей…</div>
            ) : visiblePendingItems.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">{pendingSearch.trim() ? "По запросу ничего не найдено." : "Новых записей на проверку нет."}</p>
            ) : (
              <div className="space-y-2">
                {visiblePendingItems.map((item) => {
                  const name = pendingRecordTitle(item);
                  const checked = allSelected ? !excludedIds.has(item.id) : selectedIds.has(item.id);
                  return (
                    <label key={item.id} className="flex min-w-0 cursor-pointer items-start gap-3 rounded-md border p-3 hover:bg-muted/40">
                      <Checkbox className="mt-0.5" checked={checked} onCheckedChange={(value) => changeSelection(item.id, value === true)} disabled={pendingSelectionDisabled} />
                      <div className="min-w-0 flex-1">
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <span className="break-words font-medium">{name}</span>
                          <Badge variant="outline">{typeNames[item.entityType] ?? item.entityType}</Badge>
                        </div>
                        <p className="mt-1 break-words text-xs text-muted-foreground">{pendingRecordDetails(item)}</p>
                        <div className="mt-1 flex min-w-0 flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                          <span>{new Date(item.createdAt).toLocaleString("ru-RU")}</span>
                          <span className="break-all">Id_1c: {item.external1cId}</span>
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
            {pendingQuery.hasNextPage && (
              <Button variant="outline" className="w-full" onClick={() => pendingQuery.fetchNextPage()} disabled={pendingQuery.isFetchingNextPage}>
                {pendingQuery.isFetchingNextPage ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Загрузка…</> : "Загрузить ещё 50"}
              </Button>
            )}
          </div>
          <Separator />
          <DialogFooter className="shrink-0 flex-row flex-wrap justify-between gap-2 px-5 py-3">
            <span className="self-center text-sm text-muted-foreground">Выбрано: {selectedCount}</span>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => reviewSelected("reject")} disabled={!selectedCount || pendingSelectionDisabled || bulkReviewMutation.isPending}>
                {bulkReviewMutation.isPending && bulkReviewMutation.variables === "reject" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <X className="mr-2 h-4 w-4" />}
                Отклонить
              </Button>
              <Button size="sm" onClick={() => reviewSelected("approve")} disabled={!selectedCount || pendingSelectionDisabled || bulkReviewMutation.isPending}>
                {bulkReviewMutation.isPending && bulkReviewMutation.variables === "approve" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}
                Подтвердить
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={contractResetDialogOpen} onOpenChange={(open) => {
        setContractResetDialogOpen(open);
        if (!open) setContractResetConfirmationInput("");
      }}>
        <DialogContent>
          <DialogHeader className="text-left">
            <DialogTitle>Сбросить весь пакет договоров?</DialogTitle>
            <DialogDescription>
              Будут физически удалены {contractResetPreview?.expectedCount ?? 155} неподтверждённых договоров из двух проверенных запросов 1С, в том числе записи с действующим контрагентом. Журналы запросов и история сброса останутся. После публикации исправления 1С сможет отправить эти договоры повторно.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <label htmlFor="contract-reset-confirmation" className="text-sm font-medium">
              Для подтверждения введите: {contractResetConfirmation}
            </label>
            <Input
              id="contract-reset-confirmation"
              value={contractResetConfirmationInput}
              onChange={(event) => setContractResetConfirmationInput(event.target.value)}
              autoComplete="off"
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => {
              setContractResetDialogOpen(false);
              setContractResetConfirmationInput("");
            }}>
              Отмена
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => contractResetMutation.mutate()}
              disabled={
                contractResetConfirmationInput !== contractResetConfirmation ||
                !contractResetPreview?.ready ||
                contractResetMutation.isPending
              }
            >
              {contractResetMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Удалить 155 договоров
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(detailDialog)} onOpenChange={(open) => !open && setDetailDialog(null)}>
        <DialogContent className="flex max-h-[85vh] w-[calc(100vw-1rem)] max-w-3xl flex-col overflow-hidden">
          <DialogHeader className="text-left">
            <DialogTitle>{detailDialog?.title}</DialogTitle>
            <DialogDescription className="break-all">{detailDialog?.description}</DialogDescription>
          </DialogHeader>
          <pre className="min-h-0 overflow-auto whitespace-pre-wrap break-all rounded-md bg-muted p-3 text-xs leading-relaxed">
            {JSON.stringify(detailDialog?.data ?? {}, null, 2)}
          </pre>
        </DialogContent>
      </Dialog>
    </div>
  );
}
