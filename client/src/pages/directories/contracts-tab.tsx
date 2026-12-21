import { useEffect, useMemo, useState } from "react";
import { useInfiniteQuery, useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Integration1CSourceBadge } from "@/components/integration-1c/source-badge";
import { DeleteConfirmDialog } from "@/components/ui/delete-confirm-dialog";
import { EntityActionsMenu } from "@/components/entity-actions-menu";
import { ContractCatalogDialog } from "./catalogs/contract-catalog-dialog";
import { ContractNomenclatureManagerDialog } from "./catalogs/contract-nomenclature-manager-dialog";
import { ContractNomenclatureTemplateDialog } from "./catalogs/contract-nomenclature-template-dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { FilePlus2, FileText, ListChecks, Loader2, Pencil, Plus, Search, Trash2 } from "lucide-react";

const PAGE_SIZE = 100;

type Contract = {
  id: string;
  id1c?: string | null;
  contractName: string;
  contractNumber: string | null;
  contractDate: string | null;
  supplierId: string | null;
  buyerId: string | null;
  carrierId: string | null;
  counterparty1cId?: string | null;
  isDefault?: boolean;
  parentContractId: string | null;
  counterpartyName: string;
  counterpartyType: "supplier" | "buyer" | "carrier";
  counterpartyGroupNames?: string[];
  contextOnly?: boolean;
  appendixCount?: number;
  nomenclatureSelections?: Array<{
    nomenclatureId: string;
    productType: "kerosene" | "pvkj" | "service";
    isDefault: boolean;
    name: string;
    unitShortName?: string | null;
  }>;
};
type Party = { id: string; name: string };
type ContractPage = {
  data: Contract[];
  total: number;
  offset: number;
  matchingCount: number;
  hasMore: boolean;
};

function hasMissingCounterparty(item: Contract) {
  return !item.supplierId && !item.buyerId && !item.carrierId && !!item.counterparty1cId;
}

export function ContractsTab() {
  const { toast } = useToast();
  const { hasPermission, isAdmin } = useAuth();
  const [search, setSearch] = useState("");
  const [recordType, setRecordType] = useState("all");
  const [partyType, setPartyType] = useState("all");
  const [detailsFilter, setDetailsFilter] = useState("all");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Contract | null>(null);
  const [appendixParent, setAppendixParent] = useState<Contract | null>(null);
  const [deleting, setDeleting] = useState<Contract | null>(null);
  const [managingNomenclature, setManagingNomenclature] = useState<Contract | null>(null);
  const [templateOpen, setTemplateOpen] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 250);
    return () => window.clearTimeout(timer);
  }, [search]);
  const {
    data: pages,
    isLoading,
    isError,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery<ContractPage>({
    queryKey: ["/api/contracts/page", debouncedSearch.trim(), recordType, partyType, detailsFilter],
    queryFn: async ({ pageParam = 0 }) => {
      const params = new URLSearchParams({
        limit: String(PAGE_SIZE),
        offset: String(pageParam),
        search: debouncedSearch.trim(),
        recordType,
        partyType,
        detailsFilter,
      });
      const response = await apiRequest("GET", `/api/contracts/page?${params}`);
      return response.json();
    },
    initialPageParam: 0,
    getNextPageParam: (lastPage) =>
      lastPage.hasMore ? lastPage.offset + lastPage.matchingCount : undefined,
  });
  const pageRows = pages?.pages.flatMap((page) => page.data) ?? [];
  const matching = pages?.pages.flatMap((page) => page.data.filter((item) => !item.contextOnly)) ?? [];
  const contracts = useMemo(() => {
    const byId = new Map<string, Contract>();
    for (const item of pageRows) {
      const previous = byId.get(item.id);
      if (!previous || (previous.contextOnly && !item.contextOnly)) byId.set(item.id, item);
    }
    return Array.from(byId.values());
  }, [pageRows]);
  const totalMatching = pages?.pages[0]?.total ?? 0;
  const loadedCount = pages?.pages.reduce((total, page) => total + page.matchingCount, 0) ?? 0;
  const { data: catalogContracts = [] } = useQuery<Contract[]>({
    queryKey: ["/api/contracts"],
    enabled: dialogOpen,
  });
  const { data: suppliers = [] } = useQuery<Party[]>({ queryKey: ["/api/suppliers"] });
  const { data: buyers = [] } = useQuery<Party[]>({ queryKey: ["/api/customers"] });
  const { data: carriers = [] } = useQuery<Party[]>({ queryKey: ["/api/logistics/carriers"] });
  const partyNames = useMemo(() => new Map([...suppliers, ...buyers, ...carriers].map((party) => [party.id, party.name])), [suppliers, buyers, carriers]);

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const response = await apiRequest("DELETE", `/api/contracts/${id}`);
      if (!response.ok) throw new Error((await response.json()).message || "Не удалось удалить договор");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/contracts"] });
      queryClient.invalidateQueries({ queryKey: ["/api/contracts/page"] });
      toast({ title: "Договор удалён" });
      setDeleting(null);
    },
    onError: (error: Error) => toast({ title: "Ошибка", description: error.message, variant: "destructive" }),
  });

  const defaultMutation = useMutation({
    mutationFn: async ({ item, isDefault }: { item: Contract; isDefault: boolean }) => {
      const response = await apiRequest("PATCH", `/api/contracts/${item.id}`, { isDefault });
      if (!response.ok) {
        let message = "Не удалось изменить договор по умолчанию";
        try { message = (await response.json()).message || message; } catch { /* Use the visible fallback. */ }
        throw new Error(message);
      }
    },
    onSuccess: () => toast({ title: "Договор по умолчанию обновлён" }),
    onError: (error: Error) => toast({ title: "Ошибка", description: error.message, variant: "destructive" }),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/contracts"] });
      queryClient.invalidateQueries({ queryKey: ["/api/contracts/page"] });
    },
  });

  const visibleRows = useMemo(() => {
    const matches = new Map(matching.map((item) => [item.id, item]));
    const byId = new Map(contracts.map((item) => [item.id, item]));
    const groups = new Map<string, { parent: Contract; children: Contract[] }>();
    matching.forEach((item) => {
      const parent = item.parentContractId ? byId.get(item.parentContractId) : item;
      if (!parent) return;
      const group = groups.get(parent.id) || { parent, children: [] };
      if (item.id !== parent.id) group.children.push(item);
      groups.set(parent.id, group);
    });
    return Array.from(groups.values()).flatMap(({ parent, children }) => {
      const parentMatches = matches.has(parent.id);
      const rows = parentMatches ? [parent, ...contracts.filter((item) => item.parentContractId === parent.id && matches.has(item.id))] : [parent, ...children];
      return rows.map((item) => ({ item, contextOnly: !matches.has(item.id) }));
    });
  }, [contracts, matching]);
  const visibleGroups = useMemo(() => {
    const groups = new Map<string, {
      key: string;
      name: string;
      type: Contract["counterpartyType"];
      rows: typeof visibleRows;
    }>();
    for (const row of visibleRows) {
      const item = row.item;
      const ownerId = item.supplierId || item.buyerId || item.carrierId;
      const groupIdentity = ownerId || item.counterparty1cId || item.counterpartyName || item.id;
      const key = `${item.counterpartyType}:${groupIdentity}`;
      const name = item.counterpartyGroupNames?.join(" · ")
        || partyNames.get(ownerId || "")
        || item.counterpartyName
        || "Контрагент не найден";
      const group = groups.get(key) || { key, name, type: item.counterpartyType, rows: [] };
      if (item.counterpartyGroupNames?.length) group.name = item.counterpartyGroupNames.join(" · ");
      group.rows.push(row);
      groups.set(key, group);
    }
    return Array.from(groups.values()).sort((a, b) => a.name.localeCompare(b.name, "ru"));
  }, [partyNames, visibleRows]);
  const canEditContracts = hasPermission("directories", "edit");
  const productTypeLabels: Record<"kerosene" | "pvkj" | "service", string> = {
    kerosene: "Керосин",
    pvkj: "ПВКЖ",
    service: "Услуга",
  };
  const renderNomenclatureSummary = (item: Contract) => {
    const selections = item.nomenclatureSelections ?? [];
    const summary = (["kerosene", "pvkj", "service"] as const).flatMap((productType) => {
      const matching = selections.filter((selection) => selection.productType === productType);
      if (!matching.length) return [];
      const defaultItem = matching.find((selection) => selection.isDefault);
      return [{
        productType,
        count: matching.length,
        defaultName: defaultItem?.name ?? "Не выбрана",
      }];
    });
    const canManage = canEditContracts && (!item.id1c || isAdmin);
    return (
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          {summary.length ? summary.map((entry) => (
            <div key={entry.productType} className="flex min-w-0 items-center gap-1.5">
              <Badge variant="outline" className="shrink-0 text-[10px]">
                {productTypeLabels[entry.productType]} · {entry.count}
              </Badge>
              <span className="line-clamp-1 min-w-0 break-words text-xs text-muted-foreground" title={`По умолчанию: ${entry.defaultName}`}>
                По умолчанию: {entry.defaultName}
              </span>
            </div>
          )) : <span className="text-xs text-muted-foreground">Номенклатура не задана</span>}
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-8 shrink-0 gap-1.5 px-2 text-xs"
          disabled={!canManage}
          aria-label={`Управлять номенклатурой договора ${item.contractName}`}
          title={canManage ? "Управлять номенклатурой договора" : "Недостаточно прав для изменения"}
          onClick={() => setManagingNomenclature(item)}
        >
          <ListChecks className="h-3.5 w-3.5" />
          Управлять
        </Button>
      </div>
    );
  };
  const renderContractRow = ({ item, contextOnly }: { item: Contract; contextOnly: boolean }) => {
    const canChangeDefault = canEditContracts && (!item.id1c || isAdmin);
    const defaultSwitch = (
      <label className="flex items-center justify-center gap-2 text-xs">
        <span className="lg:hidden">По умолчанию</span>
        <Switch
          aria-label={`Договор по умолчанию: ${item.contractName}`}
          checked={!!item.isDefault}
          disabled={!canChangeDefault || defaultMutation.isPending}
          onCheckedChange={(isDefault) => defaultMutation.mutate({ item, isDefault })}
        />
      </label>
    );
    return (
      <div
        key={item.id}
        data-testid={`contract-row-${item.id}`}
        className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-t px-3 py-3 transition-colors hover:bg-muted/30 sm:px-4 lg:grid-cols-[minmax(0,1.35fr)_90px_68px_120px_minmax(220px,1fr)_40px] lg:gap-3 ${item.parentContractId ? "bg-muted/15" : ""} ${contextOnly ? "opacity-70" : ""}`}
      >
        <div className={`min-w-0 ${item.parentContractId ? "pl-5 sm:pl-8" : ""}`}>
          <div className="flex min-w-0 items-center gap-2">
            {item.parentContractId && <span className="shrink-0 text-muted-foreground" aria-hidden="true">↳</span>}
            <p className="truncate font-medium" title={item.contractName}>{item.contractName}</p>
            {item.parentContractId && <Badge variant="secondary" className="hidden shrink-0 sm:inline-flex">Приложение</Badge>}
            <Integration1CSourceBadge id1c={item.id1c} />
          </div>
          <p className="truncate text-sm text-muted-foreground">
            № {item.contractNumber || "не указан"}
            <span className="lg:hidden"> · {item.contractDate?.slice(0, 10) || "—"}</span>
          </p>
          {!item.parentContractId && (
            <p className="text-xs text-muted-foreground lg:hidden">
              {item.appendixCount ?? contracts.filter((contract) => contract.parentContractId === item.id).length} прил.
            </p>
          )}
        </div>
        <span className="hidden text-sm text-muted-foreground lg:block">{item.contractDate?.slice(0, 10) || "—"}</span>
        <span className="hidden text-xs text-muted-foreground lg:block">
          {item.parentContractId ? "" : `${item.appendixCount ?? contracts.filter((contract) => contract.parentContractId === item.id).length} прил.`}
        </span>
        <div className="hidden lg:flex">{defaultSwitch}</div>
        <div className="hidden min-w-0 lg:flex">{renderNomenclatureSummary(item)}</div>
        <div className="flex items-center justify-end gap-1">
          {!item.parentContractId && hasPermission("directories", "create") && (
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-8 w-8"
              aria-label={`Добавить приложение к ${item.contractName}`}
              title="Добавить приложение"
              onClick={() => openAppendix(item)}
            >
              <FilePlus2 className="h-4 w-4" />
            </Button>
          )}
          {(!item.id1c || isAdmin) && (
            <EntityActionsMenu
              triggerClassName="h-8 w-8"
              audit={{ entityType: "counterparty_contracts", entityId: item.id, entityName: item.contractName }}
              actions={[
                { id: "edit", label: "Изменить", icon: Pencil, onClick: () => openEdit(item), permission: { module: "directories", action: "edit" } },
                { id: "delete", label: "Удалить", icon: Trash2, onClick: () => setDeleting(item), variant: "destructive", permission: { module: "directories", action: "delete" } },
              ]}
            />
          )}
        </div>
        <div className="col-span-2 flex min-w-0 items-center justify-between gap-3 lg:hidden">
          {defaultSwitch}
          {renderNomenclatureSummary(item)}
        </div>
      </div>
    );
  };
  const hasActiveFilters = Boolean(debouncedSearch.trim())
    || recordType !== "all"
    || partyType !== "all"
    || detailsFilter !== "all";

  const openCreate = () => { setEditing(null); setDialogOpen(true); };
  const openEdit = (item: Contract) => { setEditing(item); setDialogOpen(true); };
  const openAppendix = (parent: Contract) => { setEditing(null); setAppendixParent(parent); setDialogOpen(true); };

  return (
    <section className="space-y-4">
      <header className="flex flex-col gap-3 border-b pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="rounded-md bg-primary/10 p-2 text-primary"><FileText className="h-5 w-5" /></span>
          <div><h2 className="text-lg font-semibold">Договоры</h2><p className="text-sm text-muted-foreground">Договоры и приложения контрагентов</p></div>
        </div>
        <div className="flex flex-wrap gap-2">
          {isAdmin && <Button size="sm" variant="outline" onClick={() => setTemplateOpen(true)}>Типовые номенклатуры</Button>}
          {hasPermission("directories", "create") && <Button size="sm" onClick={openCreate}><Plus className="mr-2 h-4 w-4" />Новый договор</Button>}
        </div>
      </header>

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <div className="relative min-w-0 flex-1 sm:max-w-sm">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Поиск по договору или контрагенту" className="pl-9" aria-label="Поиск договоров" />
        </div>
        <Select value={recordType} onValueChange={setRecordType}>
          <SelectTrigger className="sm:w-44" data-testid="select-contract-record-type"><SelectValue placeholder="Тип записи" /></SelectTrigger>
          <SelectContent><SelectItem value="all">Договоры и приложения</SelectItem><SelectItem value="contract">Основные договоры</SelectItem><SelectItem value="appendix">Приложения</SelectItem></SelectContent>
        </Select>
        <Select value={partyType} onValueChange={setPartyType}>
          <SelectTrigger className="sm:w-40" data-testid="select-contract-party-type"><SelectValue placeholder="Контрагент" /></SelectTrigger>
          <SelectContent><SelectItem value="all">Все контрагенты</SelectItem><SelectItem value="supplier">Поставщики</SelectItem><SelectItem value="buyer">Покупатели</SelectItem><SelectItem value="carrier">Перевозчики</SelectItem></SelectContent>
        </Select>
        <Select value={detailsFilter} onValueChange={setDetailsFilter}>
          <SelectTrigger className="sm:w-52" data-testid="select-contract-details-filter"><SelectValue placeholder="Реквизиты" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Все реквизиты</SelectItem>
            <SelectItem value="missing-number">Без номера</SelectItem>
            <SelectItem value="missing-date">Без даты</SelectItem>
            <SelectItem value="missing-either">Без номера или даты</SelectItem>
            <SelectItem value="missing-both">Без номера и даты</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="overflow-hidden rounded-lg border">
        <div className="flex items-center justify-between bg-muted/50 px-4 py-2.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
          <span>Договоры и приложения</span>
          <span data-testid="contract-count">Загружено {loadedCount} из {totalMatching}</span>
        </div>
        <div className="hidden grid-cols-[minmax(0,1.35fr)_90px_68px_120px_minmax(220px,1fr)_40px] gap-3 border-t bg-muted/20 px-4 py-2 text-[10px] font-medium uppercase tracking-wide text-muted-foreground lg:grid">
          <span>Договор</span>
          <span>Дата</span>
          <span>Приложения</span>
          <span className="text-center">По умолчанию</span>
          <span>Номенклатура</span>
          <span />
        </div>
        {isLoading ? <div className="space-y-2 p-4">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-12 w-full" />)}</div> :
          isError ? <div className="flex items-center justify-between gap-3 p-5 text-sm text-destructive"><span>Не удалось загрузить договоры</span><Button size="sm" variant="outline" onClick={() => refetch()}>Повторить</Button></div> :
            visibleRows.length === 0 ? <div className="p-10 text-center"><FileText className="mx-auto mb-2 h-7 w-7 text-muted-foreground/60" /><p className="font-medium">{hasActiveFilters ? "Ничего не найдено" : "Договоров пока нет"}</p><p className="mt-1 text-sm text-muted-foreground">{hasActiveFilters ? "Измените поисковый запрос или фильтры." : "Создайте договор или приложение контрагента."}</p></div> :
              visibleGroups.map((group) => {
                const firstItem = group.rows[0]?.item;
                const contractCount = new Set(group.rows.map(({ item }) => item.parentContractId || item.id)).size;
                const countLabel = contractCount === 1 ? "договор" : contractCount < 5 ? "договора" : "договоров";
                const partyTypeLabel = group.type === "supplier" ? "Поставщик" : group.type === "buyer" ? "Покупатель" : "Перевозчик";
                const partyTypeClass = group.type === "supplier"
                  ? "border-amber-600/30 bg-amber-500/10 text-amber-800 dark:text-amber-300"
                  : group.type === "buyer"
                    ? "border-teal-600/30 bg-teal-500/10 text-teal-800 dark:text-teal-300"
                    : "border-sky-600/30 bg-sky-500/10 text-sky-800 dark:text-sky-300";
                const heading = firstItem && hasMissingCounterparty(firstItem)
                  ? `Не найден в приложении · Id_1c: ${firstItem.counterparty1cId}`
                  : group.name;
                return (
                  <section key={group.key} data-testid={`contract-party-group-${group.key}`} className="border-t first:border-t-0">
                    <div className="flex min-w-0 items-center gap-2 bg-muted/20 px-3 py-2 sm:px-4">
                      <Badge variant="outline" className={`shrink-0 text-[10px] ${partyTypeClass}`}>{partyTypeLabel}</Badge>
                      {group.rows.some(({ item }) => item.counterpartyGroupNames?.length) && (
                        <Badge variant="secondary" className="hidden shrink-0 text-[10px] sm:inline-flex">Общая группа 1С</Badge>
                      )}
                      <p className="min-w-0 flex-1 truncate text-sm font-medium" title={heading}>{heading}</p>
                      <Badge variant="secondary" className="shrink-0 text-[10px]">{contractCount} {countLabel}</Badge>
                    </div>
                    {group.rows.map(renderContractRow)}
                  </section>
                );
              })
        }
      </div>
      {hasNextPage && (
        <div className="flex justify-center">
          <Button
            type="button"
            variant="outline"
            onClick={() => void fetchNextPage()}
            disabled={isFetchingNextPage}
            className="w-full max-w-xs gap-2"
            data-testid="button-load-more-contracts"
          >
            {isFetchingNextPage ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Загрузка...
              </>
            ) : (
              "Загрузить еще"
            )}
          </Button>
        </div>
      )}
      <ContractCatalogDialog
        open={dialogOpen}
        editItem={editing}
        initialParent={appendixParent}
        contracts={catalogContracts}
        suppliers={suppliers}
        buyers={buyers}
        carriers={carriers}
        onOpenChange={(open) => { setDialogOpen(open); if (!open) { setEditing(null); setAppendixParent(null); } }}
      />
      <ContractNomenclatureManagerDialog
        open={!!managingNomenclature}
        contract={managingNomenclature}
        onOpenChange={(open) => { if (!open) setManagingNomenclature(null); }}
      />
      <ContractNomenclatureTemplateDialog open={templateOpen} onOpenChange={setTemplateOpen} />
      <DeleteConfirmDialog open={!!deleting} onOpenChange={(open) => !open && setDeleting(null)} onConfirm={() => deleting && remove.mutate(deleting.id)} title="Удалить договор?" description="Удалённую запись можно восстановить через историю аудита." />
    </section>
  );
}
