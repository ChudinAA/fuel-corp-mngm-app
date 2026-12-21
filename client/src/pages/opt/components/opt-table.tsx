import { useState, useEffect, useRef, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { ru } from "date-fns/locale";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { DeleteConfirmDialog } from "@/components/ui/delete-confirm-dialog";
import { StatCell } from "@/components/ui/stat-cell";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Pencil,
  Trash2,
  Search,
  Filter,
  Warehouse,
  FileText,
  History,
  Copy,
  Loader2,
  TriangleAlert,
  Plus,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Tooltip,
  TooltipProvider,
  TooltipTrigger,
  TooltipContent,
} from "@/components/ui/tooltip";
import {
  formatNumberForTable,
  formatCurrencyForTable,
  getProductLabel,
} from "../utils";
import { useOptTable } from "../hooks/use-opt-table";
import {
  EntityActionsMenu,
  EntityAction,
} from "@/components/entity-actions-menu";
import { AuditPanel } from "@/components/audit-panel";
import { ExportButton } from "@/components/export/export-button";
import { Badge } from "@/components/ui/badge";
import { TableColumnFilter } from "@/components/ui/table-column-filter";
import { PRODUCT_TYPE } from "@shared/constants";
import { ProductTypeBadge } from "@/components/product-type-badge";
import { useFilterReferenceData } from "@/hooks/use-filter-reference-data";
import {
  formatPricePerTonne,
  formatTonnes,
} from "@shared/units";
import { OneCDealStatusBadge } from "@/components/integration-1c/deal-status-badge";

interface OptTableProps {
  onEdit: (opt: any) => void;
  onCopy: (opt: any) => void;
  onDelete?: () => void;
  onAdd?: () => void;
}

interface OptDealActionsProps {
  deal: any;
  onEdit: () => void;
  onCopy: () => void;
  onDelete: () => void;
  onShowNotes?: () => void;
}

function effectivePricePerTonne(
  amount: string | number | null | undefined,
  pricePerTonne: string | number | null | undefined,
  quantityTonnes: string | number | null | undefined,
): number | null {
  const amountValue = amount === null || amount === undefined ? null : Number(amount);
  const quantityValue =
    quantityTonnes === null || quantityTonnes === undefined ? null : Number(quantityTonnes);
  if (
    amountValue !== null &&
    Number.isFinite(amountValue) &&
    quantityValue !== null &&
    Number.isFinite(quantityValue) &&
    quantityValue > 0
  ) {
    return amountValue / quantityValue;
  }

  const rate =
    pricePerTonne === null || pricePerTonne === undefined
      ? null
      : Number(pricePerTonne);
  return rate !== null && Number.isFinite(rate)
    ? rate
    : null;
}

function OptDealActions({
  deal,
  onEdit,
  onCopy,
  onDelete,
  onShowNotes,
}: OptDealActionsProps) {
  const actions: EntityAction[] = [
    ...(deal.notes && onShowNotes
      ? [
          {
            id: "notes",
            label: "Примечания",
            icon: FileText,
            onClick: onShowNotes,
          },
        ]
      : []),
    {
      id: "copy",
      label: "Создать копию",
      icon: Copy,
      onClick: onCopy,
      permission: { module: "opt", action: "create" },
    },
    {
      id: "edit",
      label: "Редактировать",
      icon: Pencil,
      onClick: onEdit,
      permission: { module: "opt", action: "edit" },
      disabled: deal.integration1cStatus === "posted",
      locked: deal.integration1cStatus === "posted",
    },
    {
      id: "delete",
      label: "Удалить",
      icon: Trash2,
      onClick: onDelete,
      variant: "destructive" as const,
      permission: { module: "opt", action: "delete" },
      disabled: deal.integration1cStatus === "posted",
      locked: deal.integration1cStatus === "posted",
      separatorAfter: true,
    },
  ];

  return (
    <EntityActionsMenu
      actions={actions}
      audit={{
        entityType: "opt",
        entityId: deal.id,
        entityName: `Сделка от ${new Date(deal.dealDate).toLocaleDateString("ru-RU")}`,
      }}
    />
  );
}

function isCreatedToday(createdAt: string | null | undefined): boolean {
  if (!createdAt) return false;
  const now = new Date();
  const d = new Date(createdAt);
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

export function OptTable({ onEdit, onCopy, onDelete, onAdd }: OptTableProps) {
  const { hasPermission } = useAuth();
  const {
    search,
    setSearch,
    pageSize,
    optDeals,
    isLoading,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    columnFilters,
    setColumnFilters,
    deleteMutation,
    handleDelete,
  } = useOptTable() as any;

  const deals = useMemo(
    () => optDeals?.pages.flatMap((page: any) => page.data) || [],
    [optDeals],
  );

  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [dealToDelete, setDealToDelete] = useState<any>(null);
  const [notesDialogOpen, setNotesDialogOpen] = useState(false);
  const [selectedDealNotes, setSelectedDealNotes] = useState<string>("");
  const [searchInput, setSearchInput] = useState(search);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const cursorPositionRef = useRef<number>(0);
  const [deletedDealsAuditOpen, setDeletedDealsAuditOpen] = useState(false);
  const [lastCreatedDealId, setLastCreatedDealId] = useState<string | null>(null);

  useEffect(() => {
    const lsKey = "lastCreatedDeal_opt";
    let clearTimer: ReturnType<typeof setTimeout> | null = null;

    const checkAndApply = () => {
      try {
        const raw = localStorage.getItem(lsKey);
        if (!raw) { setLastCreatedDealId(null); return; }
        const { id, timestamp } = JSON.parse(raw);
        const elapsed = Date.now() - timestamp;
        const fiveMin = 2 * 60 * 1000;
        if (elapsed < fiveMin) {
          setLastCreatedDealId(id);
          if (clearTimer) clearTimeout(clearTimer);
          const remaining = fiveMin - elapsed;
          clearTimer = setTimeout(() => { setLastCreatedDealId(null); localStorage.removeItem(lsKey); }, remaining);
        } else {
          localStorage.removeItem(lsKey);
          setLastCreatedDealId(null);
        }
      } catch { setLastCreatedDealId(null); }
    };

    const onDealCreated = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail?.type === "opt") checkAndApply();
    };

    checkAndApply();
    window.addEventListener("dealCreated", onDealCreated);
    return () => {
      window.removeEventListener("dealCreated", onDealCreated);
      if (clearTimer) clearTimeout(clearTimer);
    };
  }, []);

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput);
    }, 500);

    return () => clearTimeout(timer);
  }, [searchInput, setSearch]);

  // Restore focus and cursor position after data update
  useEffect(() => {
    if (searchInputRef.current && searchInput) {
      const input = searchInputRef.current;
      input.focus();
      input.setSelectionRange(
        cursorPositionRef.current,
        cursorPositionRef.current,
      );
    }
  }, [optDeals]);

  const formatDate = (dateStr: string) => {
    return format(new Date(dateStr), "dd.MM.yyyy", { locale: ru });
  };

  const formatDateForAudit = (dateStr: string) => {
    return format(new Date(dateStr), "dd.MM.yyyy HH:mm:ss", { locale: ru });
  };

  // Справочники — кэшированные данные для фильтров
  const { data: allCustomers = [] } = useQuery<any[]>({ queryKey: ["/api/customers"], staleTime: 5 * 60 * 1000 });
  const { data: allCarriers = [] } = useQuery<any[]>({ queryKey: ["/api/logistics/carriers"], staleTime: 5 * 60 * 1000 });
  const { data: allDeliveryLocations = [] } = useQuery<any[]>({ queryKey: ["/api/logistics/delivery-locations"], staleTime: 5 * 60 * 1000 });

  // Только поставщики с оптовыми базисами (для фильтра "Поставщик" в ОПТ)
  const { wholesaleSupplierOptions } = useFilterReferenceData({ wholesaleSuppliers: true });

  const customerOptions = useMemo(() =>
    allCustomers.map((c: any) => ({ label: c.name, value: c.name })).sort((a: any, b: any) => a.label.localeCompare(b.label)), [allCustomers]);
  const carrierOptions = useMemo(() =>
    allCarriers.map((c: any) => ({ label: c.name, value: c.name })).sort((a: any, b: any) => a.label.localeCompare(b.label)), [allCarriers]);
  const locationOptions = useMemo(() =>
    allDeliveryLocations.map((l: any) => ({ label: l.name, value: l.name })).sort((a: any, b: any) => a.label.localeCompare(b.label)), [allDeliveryLocations]);

  if (isLoading) {
    return (
      <div className="space-y-4">
        {[1, 2, 3, 4, 5].map((i) => (
          <Skeleton key={i} className="h-12 w-full" />
        ))}
      </div>
    );
  }

  // Генерируем опции для фильтров на основе данных (для дат и продуктов — из загруженных данных)
  const getUniqueOptions = (key: string) => {
    const values = new Map<string, string>();
    deals.forEach((deal: any) => {
      if (key === "dealDate") {
        const val = formatDate(deal.dealDate);
        values.set(val, val);
      } else if (key === "productType") {
        const label = getProductLabel(deal.productType);
        values.set(label, deal.productType);
      } else if (key.includes(".")) {
        const val = key.split(".").reduce((obj, k) => obj?.[k], deal);
        const label = typeof val === "object" ? val?.name : val;
        if (label) values.set(label, label);
      } else {
        const val = deal[key];
        const label = typeof val === "object" ? val?.name : val;
        if (label) values.set(label, label);
      }
    });
    return Array.from(values.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([label, value]) => ({ label, value }));
  };

  const handleFilterUpdate = (columnId: string, values: string[]) => {
    setColumnFilters((prev: any) => ({
      ...prev,
      [columnId]: values,
    }));
  };

  const dealsToDisplay = deals;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 flex-wrap">
        {onAdd && hasPermission("opt", "create") && (
          <Button onClick={onAdd} data-testid="button-add-opt">
            <Plus className="mr-2 h-4 w-4" />
            Новая сделка
          </Button>
        )}
        <div className="relative flex-1 min-w-[160px] max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            ref={searchInputRef}
            placeholder="Поиск по поставщику, покупателю..."
            value={searchInput}
            onChange={(e) => {
              setSearchInput(e.target.value);
              cursorPositionRef.current = e.target.selectionStart || 0;
            }}
            className="pl-9"
            data-testid="input-search-opt"
          />
        </div>
        <Button
          variant="outline"
          size="icon"
          onClick={() => setColumnFilters({})}
          disabled={Object.values(columnFilters).every(
            (v: any) => v.length === 0,
          )}
          title="Сбросить все фильтры"
          className={cn(
            Object.values(columnFilters).some((v: any) => v.length > 0) &&
              "text-primary border-primary",
          )}
        >
          <Filter className="h-4 w-4" />
        </Button>
        <Button
          variant="outline"
          onClick={() => setDeletedDealsAuditOpen(true)}
          title="Аудит всех сделок"
        >
          <History className="h-4 w-4 mr-2" />
          История
        </Button>
        <ExportButton
          moduleName="opt"
          exportFilters={{ search, columnFilters }}
          previewData={deals}
        />
      </div>

      <div className="border rounded-lg overflow-auto max-h-[calc(100vh-250px)]">
        <Table>
          <TableHeader className="sticky top-0 z-10 bg-background shadow-sm">
            <TableRow>
              <TableHead className="text-xs font-semibold p-1 w-[80px]">
                <div className="flex items-center justify-between gap-1">
                  <span>Дата</span>
                  <TableColumnFilter
                    title="Дата"
                    options={getUniqueOptions("dealDate")}
                    selectedValues={columnFilters["date"] || []}
                    onUpdate={(values) => handleFilterUpdate("date", values)}
                    dataTestId="filter-date"
                    isDateFilter
                  />
                </div>
              </TableHead>
              <TableHead className="text-xs font-semibold p-1 bg-background">
                <div className="flex items-center justify-between gap-1">
                  <span>Прод.</span>
                  <TableColumnFilter
                    title="Продукт"
                    options={[
                      { label: getProductLabel(PRODUCT_TYPE.KEROSENE), value: PRODUCT_TYPE.KEROSENE },
                      { label: getProductLabel(PRODUCT_TYPE.PVKJ), value: PRODUCT_TYPE.PVKJ },
                    ]}
                    selectedValues={columnFilters["productType"] || []}
                    onUpdate={(values) =>
                      handleFilterUpdate("productType", values)
                    }
                    dataTestId="filter-product"
                  />
                </div>
              </TableHead>
              <TableHead className="text-xs font-semibold p-1">
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate max-w-[70px]">
                    Поставщик
                  </span>
                  <TableColumnFilter
                    title="Поставщик"
                    options={wholesaleSupplierOptions}
                    selectedValues={columnFilters["supplier"] || []}
                    onUpdate={(values) =>
                      handleFilterUpdate("supplier", values)
                    }
                    dataTestId="filter-supplier"
                  />
                </div>
              </TableHead>
              <TableHead className="text-xs font-semibold p-1">
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate max-w-[70px]">
                    Покупатель
                  </span>
                  <TableColumnFilter
                    title="Покупатель"
                    options={customerOptions}
                    selectedValues={columnFilters["buyer"] || []}
                    onUpdate={(values) => handleFilterUpdate("buyer", values)}
                    dataTestId="filter-buyer"
                  />
                </div>
              </TableHead>
              <TableHead className="text-center text-xs font-semibold p-1 w-[70px]">
                Масса, т
              </TableHead>
              <TableHead className="text-right text-xs font-semibold p-1 w-[90px]">
                Цена пок. ₽/т
              </TableHead>
              <TableHead className="text-right text-xs font-semibold p-1 w-[75px]">
                Покупка
              </TableHead>
              <TableHead className="text-right text-xs font-semibold p-1 w-[90px]">
                Цена пр. ₽/т
              </TableHead>
              <TableHead className="text-right text-xs font-semibold p-1 w-[75px]">
                Продажа
              </TableHead>
              <TableHead className="text-xs font-semibold p-1">
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate max-w-[65px]">
                    Место
                  </span>
                  <TableColumnFilter
                    title="Место доставки"
                    options={locationOptions}
                    selectedValues={columnFilters["deliveryLocation"] || []}
                    onUpdate={(values) =>
                      handleFilterUpdate("deliveryLocation", values)
                    }
                    dataTestId="filter-location"
                  />
                </div>
              </TableHead>
              <TableHead className="text-xs font-semibold p-1">
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate max-w-[65px]">
                    Перевозчик
                  </span>
                  <TableColumnFilter
                    title="Перевозчик"
                    options={carrierOptions}
                    selectedValues={columnFilters["carrier"] || []}
                    onUpdate={(values) => handleFilterUpdate("carrier", values)}
                    dataTestId="filter-carrier"
                  />
                </div>
              </TableHead>
              <TableHead className="text-right text-xs font-semibold p-1 w-[75px]">
                Доставка
              </TableHead>
              <TableHead className="text-right text-xs font-semibold p-1 w-[75px]">
                Прибыль
              </TableHead>
              <TableHead className="w-[10px] p-1 sticky right-0 bg-background z-10"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {dealsToDisplay.length > 0 && (
              <TableRow className="bg-muted/30 hover:bg-muted/40 border-b-2">
                <TableCell className="py-1 px-1" colSpan={4} />
                <TableCell className="py-1 px-1">
                  <StatCell
                    values={dealsToDisplay.map((d: any) =>
                      Number(d.quantityTonnes || 0),
                    )}
                    formatFn={(v) => formatTonnes(Number(v) || 0)}
                  />
                </TableCell>
                <TableCell className="py-1 px-1" />
                <TableCell className="py-1 px-1">
                  <StatCell
                    values={dealsToDisplay.map((d: any) => d.purchaseAmount)}
                    formatFn={(v) => formatCurrencyForTable(v)}
                  />
                </TableCell>
                <TableCell className="py-1 px-1" />
                <TableCell className="py-1 px-1">
                  <StatCell
                    values={dealsToDisplay.map((d: any) => d.saleAmount)}
                    formatFn={(v) => formatCurrencyForTable(v)}
                  />
                </TableCell>
                <TableCell className="py-1 px-1" colSpan={2} />
                <TableCell className="py-1 px-1">
                  <StatCell
                    values={dealsToDisplay.map((d: any) => d.deliveryCost)}
                    formatFn={(v) => formatCurrencyForTable(v)}
                  />
                </TableCell>
                <TableCell className="py-1 px-1">
                  <StatCell
                    values={dealsToDisplay.map((d: any) => d.profit)}
                    formatFn={(v) => formatCurrencyForTable(v)}
                  />
                </TableCell>
                <TableCell className="py-1 px-1 sticky right-0 bg-muted/30" />
              </TableRow>
            )}
            {dealsToDisplay.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={14}
                  className="text-center py-8 text-muted-foreground text-xs"
                >
                  Нет данных для отображения
                </TableCell>
              </TableRow>
            ) : (
              (() => {
                const _todayDeals = dealsToDisplay.filter((d: any) => isCreatedToday(d.createdAt));
                const _olderDeals = dealsToDisplay.filter((d: any) => !isCreatedToday(d.createdAt));
                const _rows: any[] = [];
                if (_todayDeals.length > 0) {
                  _rows.push(
                    <TableRow key="__today_hdr" className="bg-emerald-50/70 dark:bg-emerald-950/20 border-y border-emerald-200/60 dark:border-emerald-800/40 hover:bg-emerald-50/70 dark:hover:bg-emerald-950/20">
                      <TableCell colSpan={100} className="py-1.5 px-3">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                          <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">Созданные сегодня</span>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                }
                let _lastDateSep = '';
                const _renderDeal = (deal: any, isToday: boolean) => {
                  if (!isToday) {
                    const _ds = formatDate(deal.dealDate);
                    if (_ds !== _lastDateSep) {
                      _lastDateSep = _ds;
                      _rows.push(
                        <TableRow key={`__datesep_${_ds}_${deal.id}`} className="bg-muted/20 border-t hover:bg-muted/20">
                          <TableCell colSpan={100} className="py-0.5 px-5">
                            <span className="text-[11px] font-semibold text-muted-foreground">{_ds}</span>
                          </TableCell>
                        </TableRow>
                      );
                    }
                  }
                  _rows.push((
                    <TableRow
                      key={deal.id}
                      className={cn(
                        isToday && !deal.isDraft && "bg-emerald-50/30 dark:bg-emerald-950/10",
                        deal.isDraft && "bg-muted/70 opacity-60 border-2 border-orange-200",
                        !deal.isDraft && lastCreatedDealId === deal.id && "new-deal-flash",
                      )}
                    >
                  <TableCell className="text-[10px] py-1.5 px-1">
                    <div className="flex flex-col gap-0.5">
                      <span>{formatDate(deal.dealDate)}</span>
                      {deal.isDraft && (
                        <Badge
                          variant="secondary"
                          className="w-fit text-[9px] h-4 px-1 bg-yellow-100 text-yellow-800 border-yellow-200"
                        >
                          Черновик
                        </Badge>
                      )}
                      <OneCDealStatusBadge
                        status={deal.oneCExportStatus}
                        missingEntities={deal.oneCMissingEntities}
                        validationIssues={deal.oneCValidationIssues}
                        document1c={deal.document1c}
                      />
                      {!deal.isDraft && deal.isPlannedDeal && (
                        <Badge
                          variant="secondary"
                          className="w-fit text-[9px] h-4 px-1 bg-blue-100 text-blue-700 border-blue-200"
                        >
                          Планируемая
                        </Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="py-1.5 px-1">
                    <ProductTypeBadge type={deal.productType} />
                  </TableCell>
                  <TableCell className="text-xs py-1.5 px-1">
                    <TooltipProvider>
                      <div className="flex items-center gap-1">
                        <span className="truncate max-w-[90px] block">
                          {deal.supplier?.name || "Не указан"}
                        </span>
                        {deal.supplier?.isWarehouse && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Warehouse className="h-3 w-3 text-sky-400 flex-shrink-0 cursor-help" />
                            </TooltipTrigger>
                            <TooltipContent>
                              <p>Склад</p>
                            </TooltipContent>
                          </Tooltip>
                        )}
                      </div>
                    </TooltipProvider>
                  </TableCell>
                  <TableCell className="text-xs py-1.5 px-1">
                    <span className="truncate max-w-[90px] block">
                      {deal.buyer?.name || "Не указан"}
                    </span>
                  </TableCell>
                  <TableCell className="text-right font-medium text-xs py-1.5 px-1">
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className={cn(deal.isApproxVolume && "approx-volume-animated cursor-help")}>
                            {formatTonnes(
                              Number(deal.quantityTonnes || 0),
                            )}
                          </span>
                        </TooltipTrigger>
                        {deal.isApproxVolume && (
                          <TooltipContent>
                            <p>Примерный объем (требует уточнения)</p>
                          </TooltipContent>
                        )}
                      </Tooltip>
                    </TooltipProvider>
                  </TableCell>
                  <TableCell className="text-right text-xs py-1.5 px-1">
                    <div className="flex items-center justify-end gap-1">
                      {effectivePricePerTonne(
                        deal.purchaseAmount,
                        deal.purchasePricePerTonne,
                        deal.quantityTonnes,
                      ) !== null
                        ? formatPricePerTonne(
                            effectivePricePerTonne(
                              deal.purchaseAmount,
                              deal.purchasePricePerTonne,
                              deal.quantityTonnes,
                            )!,
                          )
                        : "-"}
                      {deal.purchasePriceModified && (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <TriangleAlert className="h-3 w-3 text-orange-500 flex-shrink-0 cursor-help" />
                          </TooltipTrigger>
                          <TooltipContent>
                            <p>Цена закупки была автоматически пересчитана</p>
                          </TooltipContent>
                        </Tooltip>
                      )}
                    </div>
                  </TableCell>
                  <TableCell
                    className="text-right text-xs py-1.5 px-1"
                    title={deal.purchaseVatAmount != null ? `НДС покупки: ${formatCurrencyForTable(deal.purchaseVatAmount)}` : undefined}
                  >
                    {formatCurrencyForTable(deal.purchaseAmount)}
                  </TableCell>
                  <TableCell className="text-right text-xs py-1.5 px-1">
                    {effectivePricePerTonne(
                      deal.saleAmount,
                      deal.salePricePerTonne,
                      deal.quantityTonnes,
                    ) !== null
                      ? formatPricePerTonne(
                          effectivePricePerTonne(
                            deal.saleAmount,
                            deal.salePricePerTonne,
                            deal.quantityTonnes,
                          )!,
                        )
                      : "-"}
                  </TableCell>
                  <TableCell
                    className="text-right text-xs py-1.5 px-1"
                    title={deal.saleVatAmount != null ? `НДС продажи: ${formatCurrencyForTable(deal.saleVatAmount)}` : undefined}
                  >
                    {formatCurrencyForTable(deal.saleAmount)}
                  </TableCell>
                  <TableCell className="text-xs py-1.5 px-1">
                    <span className="truncate max-w-[80px] block">
                      {deal.deliveryLocation?.name || "—"}
                    </span>
                  </TableCell>
                  <TableCell className="text-xs py-1.5 px-1">
                    <span className="truncate max-w-[80px] block">
                      {deal.carrier?.name || "—"}
                    </span>
                  </TableCell>
                  <TableCell className="text-right text-xs py-1.5 px-1">
                    {deal.deliveryCost
                      ? formatCurrencyForTable(deal.deliveryCost)
                      : "—"}
                  </TableCell>
                  <TableCell className={`text-right font-medium text-xs py-1.5 px-1 ${deal.profit !== null && parseFloat(deal.profit) < 0 ? "text-destructive" : "text-green-600"}`}>
                    {formatCurrencyForTable(deal.profit)}
                  </TableCell>
                  <TableCell className="p-1 sticky right-0 bg-background">
                    <OptDealActions
                      deal={deal}
                      onEdit={() => onEdit(deal)}
                      onCopy={() => onCopy(deal)}
                      onDelete={() => {
                        setDealToDelete(deal);
                        setDeleteDialogOpen(true);
                      }}
                      onShowNotes={
                        deal.notes
                          ? () => {
                              setSelectedDealNotes(deal.notes || "");
                              setNotesDialogOpen(true);
                            }
                          : undefined
                      }
                    />
                  </TableCell>
                </TableRow>
                  ));
                };
                _todayDeals.forEach((d: any) => _renderDeal(d, true));
                _olderDeals.forEach((d: any) => _renderDeal(d, false));
                return _rows;
              })()
            )}
          </TableBody>
        </Table>

        {hasNextPage && (
          <div className="flex justify-center pt-4">
            <Button
              variant="outline"
              onClick={() => fetchNextPage()}
              disabled={isFetchingNextPage}
              className="w-full max-w-xs gap-2"
              data-testid="button-load-more-opt"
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
      </div>

      <DeleteConfirmDialog
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
        onConfirm={() => {
          if (dealToDelete) {
            handleDelete(dealToDelete.id);
            onDelete?.();
          }
          setDeleteDialogOpen(false);
          setDealToDelete(null);
        }}
        title="Удалить сделку?"
        description="Вы уверены, что хотите удалить эту оптовую сделку? Это действие нельзя отменить."
      />

      <Dialog open={notesDialogOpen} onOpenChange={setNotesDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Примечания к сделке</DialogTitle>
            <DialogDescription>
              {selectedDealNotes ? selectedDealNotes : "Нет примечаний"}
            </DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>

      <AuditPanel
        open={deletedDealsAuditOpen}
        onOpenChange={setDeletedDealsAuditOpen}
        entityType="opt"
        entityId=""
        entityName="Все сделки ОПТ (включая удаленные)"
      />
    </div>
  );
}
