import { useState, useEffect, useRef, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Pencil,
  Copy,
  Trash2,
  Loader2,
  Search,
  Filter,
  History,
  Plus,
} from "lucide-react";
import { formatCurrency, formatNumber } from "../utils";
import { formatPricePerTonne, formatTonnes } from "@shared/units";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { useErrorModal } from "@/hooks/use-error-modal";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { format } from "date-fns";
import { ru } from "date-fns/locale";
import { cn } from "@/lib/utils";
import { EntityActionsMenu } from "@/components/entity-actions-menu";
import { getProductLabel } from "../../refueling/utils";
import { PRODUCT_TYPE } from "@shared/constants";
import { useRefuelingAbroadTable } from "../hooks/use-refueling-abroad-table";
import { TableColumnFilter } from "@/components/ui/table-column-filter";
import { Input } from "@/components/ui/input";
import { useFilterReferenceData } from "@/hooks/use-filter-reference-data";
import { Skeleton } from "@/components/ui/skeleton";
import { AuditPanel } from "@/components/audit-panel";
import { ExportButton } from "@/components/export/export-button";
import { ProductTypeBadge } from "@/components/product-type-badge";
import { OneCDealStatusBadge } from "@/components/integration-1c/deal-status-badge";

interface RefuelingAbroadTableProps {
  onEdit: (item: any) => void;
  onCopy: (item: any) => void;
  onAdd?: () => void;
}

export function RefuelingAbroadTable({
  onEdit,
  onCopy,
  onAdd,
}: RefuelingAbroadTableProps) {
  const { toast } = useToast();
  const { hasPermission } = useAuth();
  const { showError, ErrorModalComponent } = useErrorModal();
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const {
    refuelingDeals,
    isLoading,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    search,
    setSearch,
    columnFilters,
    setColumnFilters,
    handleDelete,
  } = useRefuelingAbroadTable();

  const [deletedDealsAuditOpen, setDeletedDealsAuditOpen] = useState(false);
  const [searchInput, setSearchInput] = useState(search);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput);
    }, 500);
    return () => clearTimeout(timer);
  }, [searchInput, setSearch]);

  // Справочники — только зарубежные поставщики/покупатели/базисы
  const { abroadSupplierOptions, abroadCustomerOptions, abroadBaseOptions } = useFilterReferenceData({
    abroadSuppliers: true,
    abroadCustomers: true,
    abroadBases: true,
  });

  const formatDate = (dateStr: string) => {
    return format(new Date(dateStr), "dd.MM.yyyy", { locale: ru });
  };

  const isCreatedToday = (createdAt: string | null | undefined): boolean => {
    if (!createdAt) return false;
    const created = new Date(createdAt);
    const now = new Date();
    return (
      created.getFullYear() === now.getFullYear() &&
      created.getMonth() === now.getMonth() &&
      created.getDate() === now.getDate()
    );
  };

  const getUniqueOptions = (key: string) => {
    const deals = refuelingDeals?.data || [];
    const values = new Map<string, string>();
    deals.forEach((deal: any) => {
      if (key === "refuelingDate") {
        const val = formatDate(deal.refuelingDate);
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
    setColumnFilters((prev) => ({
      ...prev,
      [columnId]: values,
    }));
  };

  const getUniqueIntermediaryOptions = () => {
    const deals = refuelingDeals?.data || [];
    const names = new Set<string>();
    deals.forEach((deal: any) => {
      deal.intermediaries?.forEach((rel: any) => {
        const name = rel.intermediary?.name ?? rel.customerIntermediary?.name;
        if (name) names.add(name);
      });
    });
    return Array.from(names).sort().map((name) => ({ label: name, value: name }));
  };

  const getUniqueBankOptions = () => {
    const deals = refuelingDeals?.data || [];
    const names = new Set<string>();
    deals.forEach((deal: any) => {
      deal.bankCommissions?.forEach((bc: any) => {
        if (bc.bankName) names.add(bc.bankName);
      });
    });
    return Array.from(names).sort().map((name) => ({ label: name, value: name }));
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        {[1, 2, 3, 4, 5].map((i) => (
          <Skeleton key={i} className="h-12 w-full" />
        ))}
      </div>
    );
  }

  const items = refuelingDeals?.data || [];

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4">
        {onAdd && hasPermission("abroad", "create") && (
          <Button onClick={onAdd} data-testid="button-add-refueling-abroad">
            <Plus className="mr-2 h-4 w-4" />
            Новая заправка
          </Button>
        )}
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            ref={searchInputRef}
            placeholder="Поиск по поставщику, покупателю..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="pl-9"
            data-testid="input-search-refueling-abroad"
          />
        </div>
        <Button
          variant="outline"
          size="icon"
          onClick={() => setColumnFilters({})}
          disabled={Object.values(columnFilters).every((v) => v.length === 0)}
          title="Сбросить все фильтры"
          className={cn(
            Object.values(columnFilters).some((v) => v.length > 0) &&
              "text-primary border-primary",
          )}
        >
          <Filter className="h-4 w-4" />
        </Button>
        <Button
          variant="outline"
          onClick={() => setDeletedDealsAuditOpen(true)}
          title="Аудит всех заправок"
        >
          <History className="h-4 w-4 mr-2" />
          История изменений
        </Button>
        <ExportButton
          moduleName="refueling-abroad"
          exportFilters={{ search, columnFilters }}
          previewData={items}
        />
      </div>

      <div className="border rounded-lg overflow-auto max-h-[calc(100vh-250px)]">
        <Table>
          <TableHeader className="sticky top-0 z-10 bg-background shadow-sm">
            <TableRow className="hover:bg-transparent">
              <TableHead className="text-[13px] font-semibold p-2 w-[90px]">
                <div className="flex items-center justify-between gap-1">
                  <span>Дата</span>
                  <TableColumnFilter
                    title="Дата"
                    options={getUniqueOptions("refuelingDate")}
                    selectedValues={columnFilters["date"] || []}
                    onUpdate={(values) => handleFilterUpdate("date", values)}
                    dataTestId="filter-date"
                    isDateFilter
                  />
                </div>
              </TableHead>
              {/* <TableHead className="text-[13px] font-semibold p-2">
                <div className="flex items-center justify-between gap-1">
                  <span>Прод.</span>
                  <TableColumnFilter
                    title="Продукт"
                    options={getUniqueOptions("productType")}
                    selectedValues={columnFilters["productType"] || []}
                    onUpdate={(values) =>
                      handleFilterUpdate("productType", values)
                    }
                    dataTestId="filter-product"
                  />
                </div>
              </TableHead> */}
              <TableHead className="text-[13px] font-semibold p-2">
                <div className="flex items-center gap-2">
                  <span>Аэроп. / Борт / № РТ</span>
                  <TableColumnFilter
                    title="Аэроп./Борт/№РТ"
                    options={[]}
                    selectedValues={columnFilters["location"] || []}
                    onUpdate={(values) => handleFilterUpdate("location", values)}
                    onSearch={async (q) => {
                      const res = await fetch(`/api/refueling-abroad/filter-values?column=location&q=${encodeURIComponent(q)}`);
                      return res.json();
                    }}
                    dataTestId="filter-location"
                  />
                </div>
              </TableHead>
              <TableHead className="text-[13px] font-semibold p-2">
                <div className="flex items-center justify-between gap-1">
                  <span>Поставщик</span>
                  <TableColumnFilter
                    title="Поставщик"
                    options={abroadSupplierOptions}
                    selectedValues={columnFilters["supplier"] || []}
                    onUpdate={(values) =>
                      handleFilterUpdate("supplier", values)
                    }
                    dataTestId="filter-supplier"
                  />
                </div>
              </TableHead>
              <TableHead className="text-[13px] font-semibold p-2">
                <div className="flex items-center justify-between gap-1">
                  <span>Покупатель</span>
                  <TableColumnFilter
                    title="Покупатель"
                    options={abroadCustomerOptions}
                    selectedValues={columnFilters["buyer"] || []}
                    onUpdate={(values) => handleFilterUpdate("buyer", values)}
                    dataTestId="filter-buyer"
                  />
                </div>
              </TableHead>
              <TableHead className="text-[13px] font-semibold p-2">
                <div className="flex items-center justify-between gap-1">
                  <span>Базис</span>
                  <TableColumnFilter
                    title="Базис"
                    options={abroadBaseOptions}
                    selectedValues={columnFilters["basis"] || []}
                    onUpdate={(values) => handleFilterUpdate("basis", values)}
                    dataTestId="filter-basis"
                  />
                </div>
              </TableHead>
              <TableHead className="text-center text-[13px] font-semibold p-2">
                <div className="flex items-center justify-center gap-1">
                  <span>Посредники</span>
                  <TableColumnFilter
                    title="Посредник"
                    options={getUniqueIntermediaryOptions()}
                    selectedValues={columnFilters["intermediary"] || []}
                    onUpdate={(values) => handleFilterUpdate("intermediary", values)}
                    onSearch={async (q) => {
                      const res = await fetch(`/api/refueling-abroad/filter-values?column=intermediary&q=${encodeURIComponent(q)}`);
                      return res.json();
                    }}
                    dataTestId="filter-intermediary"
                  />
                </div>
              </TableHead>
              <TableHead className="text-center text-[13px] font-semibold p-2">
                <div className="flex items-center justify-center gap-1">
                  <span>Банк.комисс.</span>
                  <TableColumnFilter
                    title="Банк"
                    options={getUniqueBankOptions()}
                    selectedValues={columnFilters["bank"] || []}
                    onUpdate={(values) => handleFilterUpdate("bank", values)}
                    onSearch={async (q) => {
                      const res = await fetch(`/api/refueling-abroad/filter-values?column=bank&q=${encodeURIComponent(q)}`);
                      return res.json();
                    }}
                    dataTestId="filter-bank"
                  />
                </div>
              </TableHead>
              <TableHead className="text-right text-[13px] font-semibold p-2 w-[100px]">
                Объём / масса (л, т)
              </TableHead>
              <TableHead className="text-right text-[13px] font-semibold p-2 w-[130px]">
                Закупка (USD/т / сумма)
              </TableHead>
              <TableHead className="text-right text-[13px] font-semibold p-2 w-[120px]">
                Курс закупки (₽) / Дата
              </TableHead>
              <TableHead className="text-right text-[13px] font-semibold p-2 w-[130px]">
                Продажа (USD/т / сумма)
              </TableHead>
              <TableHead className="text-right text-[13px] font-semibold p-2 w-[120px]">
                Курс продажи (₽) / Дата
              </TableHead>
              <TableHead className="text-right text-[13px] font-semibold p-2 w-[160px]">
                Комиссия / Посредники / Прибыль
              </TableHead>
              <TableHead className="w-6 p-1"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={14}
                  className="text-center py-12 text-muted-foreground"
                >
                  Нет записей для отображения.
                </TableCell>
              </TableRow>
            ) : (
              (() => {
                const _todayDeals = items.filter((d: any) => isCreatedToday(d.createdAt));
                const _olderDeals = items.filter((d: any) => !isCreatedToday(d.createdAt));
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
                const _renderItem = (item: any, isToday: boolean) => {
                if (!isToday) {
                  const _ds = formatDate(item.refuelingDate);
                  if (_ds !== _lastDateSep) {
                    _lastDateSep = _ds;
                    _rows.push(
                      <TableRow key={`__datesep_${_ds}_${item.id}`} className="bg-muted/20 border-t hover:bg-muted/20">
                        <TableCell colSpan={100} className="py-0.5 px-5">
                          <span className="text-[11px] font-semibold text-muted-foreground">{_ds}</span>
                        </TableCell>
                      </TableRow>
                    );
                  }
                }
                const missingRate = !item.isDraft && (
                  !item.saleExchangeRateValue || !item.purchaseExchangeRateValue
                );
                _rows.push(
                <TableRow
                  key={item.id}
                  className={cn(
                    isToday && !item.isDraft && "bg-emerald-50/30 dark:bg-emerald-950/10",
                    item.isDraft &&
                      "bg-muted/70 opacity-60 border-2 border-orange-200",
                    missingRate &&
                      "border-2 border-pink-300 dark:border-pink-700",
                    item.needsTopUp && !item.isDraft && !missingRate &&
                      "bg-amber-50 dark:bg-amber-950/20 border-l-2 border-l-amber-400",
                  )}
                >
                  <TableCell className="text-[10px] md:text-xs p-1">
                    <div className="flex flex-col gap-0.5">
                      <span>{formatDate(item.refuelingDate)}</span>
                      {item.isDraft && (
                        <Badge
                          variant="secondary"
                          className="w-fit text-[9px] h-4 px-1 bg-yellow-100 text-yellow-800 border-yellow-200"
                        >
                          Черновик
                        </Badge>
                      )}
                      {missingRate && (
                        <Badge
                          variant="secondary"
                          className="w-fit text-[9px] h-4 px-1 bg-pink-100 text-pink-700 border-pink-200 dark:bg-pink-900/30 dark:text-pink-400"
                        >
                          незавершена
                        </Badge>
                      )}
                      <OneCDealStatusBadge
                        status={item.oneCExportStatus}
                        missingEntities={item.oneCMissingEntities}
                        validationIssues={item.oneCValidationIssues}
                        document1c={item.document1c}
                      />
                      {item.needsTopUp && !item.isDraft && (
                        <Badge
                          variant="secondary"
                          className="w-fit text-[9px] h-4 px-1 bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-900/30 dark:text-amber-400"
                        >
                          Пополнение карты
                        </Badge>
                      )}
                    </div>
                  </TableCell>
                  {/* <TableCell className="text-[11px] md:text-sm p-1 md:p-2">
                    <ProductTypeBadge type={item.productType} />
                  </TableCell> */}
                  <TableCell className="p-2">
                    <div className="flex flex-col">
                      <span className="font-mono">{item.airport || "—"}</span>
                      <span className="text-muted-foreground">
                        {item.aircraftNumber || "—"}
                      </span>
                      <span className="text-muted-foreground">
                        {item.rtNumber || "—"}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="p-2">
                    <div className="text-[13px] flex flex-col max-w-[120px]">
                      <span
                        className="truncate font-medium"
                        title={item.supplier?.name}
                      >
                        {item.supplier?.name || "—"}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="p-2">
                    <div className="text-[13px] flex flex-col max-w-[120px]">
                      <span
                        className="truncate font-medium"
                        title={item.buyer?.name}
                      >
                        {item.buyer?.name || "—"}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="p-2">
                    <div className="text-[13px]">
                      {(item as any).basis?.name || "—"}
                    </div>
                  </TableCell>
                  <TableCell className="p-2">
                    <div className="flex flex-col gap-0.5 max-w-[180px]">
                      {item.intermediaries?.map((rel: any) => (
                        <div key={rel.id} className="text-[13px] leading-tight">
                          <span className="font-medium">
                            {rel.intermediary?.name ?? rel.customerIntermediary?.name}
                          </span>
                          <span className="ml-1 text-blue-500">
                            {formatCurrency(rel.commissionUsd, "USD")}
                          </span>
                        </div>
                      ))}
                      {(!item.intermediaries ||
                        item.intermediaries.length === 0) &&
                        "—"}
                    </div>
                  </TableCell>
                  <TableCell className="p-2">
                    <div className="flex flex-col gap-0.5 max-w-[160px]">
                      {item.bankCommissions?.map((bc: any) => {
                        const base = parseFloat(item.purchaseAmountUsd || "0");
                        const pct = parseFloat(bc.percent || "0");
                        const minV = parseFloat(bc.minValue || "0");
                        const computed = (base * pct) / 100;
                        const amount =
                          bc.commissionType === "percent_min" && minV > 0
                            ? Math.max(computed, minV)
                            : computed;
                        return (
                          <div
                            key={bc.id}
                            className="text-[13px] leading-tight"
                          >
                            {bc.bankName && (
                              <span className="font-medium">{bc.bankName}</span>
                            )}
                            <span className="ml-1 text-violet-500">
                              {formatCurrency(amount, "USD")}
                            </span>
                          </div>
                        );
                      })}
                      {(!item.bankCommissions ||
                        item.bankCommissions.length === 0) &&
                        "—"}
                    </div>
                  </TableCell>
                  <TableCell className="text-[12px] p-2 text-right">
                    {(() => {
                      const hasLiterQuantity =
                        Number.parseFloat(item.quantityLiters || "0") > 0;
                      const massTonnes =
                        item.quantityTonnes == null
                          ? null
                          : Number(item.quantityTonnes);
                      return (
                        <div className="flex flex-col font-mono">
                          {hasLiterQuantity && (
                            <span className="text-muted-foreground">
                              {formatNumber(item.quantityLiters)} л
                            </span>
                          )}
                          <span className="font-semibold">
                            {massTonnes === null
                              ? "—"
                              : `${formatTonnes(massTonnes)} т`}
                          </span>
                        </div>
                      );
                    })()}
                  </TableCell>
                  <TableCell className="p-2 text-right">
                    <div className="flex flex-col font-mono">
                      {(() => {
                        const pricePerTonne =
                          item.purchasePriceUsdPerTonne == null
                            ? null
                            : Number(item.purchasePriceUsdPerTonne);
                        return (
                          <span>
                            {pricePerTonne === null
                              ? "—"
                              : `${formatPricePerTonne(pricePerTonne)} $/т`}
                          </span>
                        );
                      })()}
                      <span className="font-medium text-orange-600">
                        <span title={item.purchaseVatAmountUsd != null ? `НДС покупки: ${formatCurrency(item.purchaseVatAmountUsd, "USD")}` : undefined}>
                          {formatCurrency(item.purchaseAmountUsd, "USD")}
                        </span>
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="p-2 text-right">
                    <div className="flex flex-col font-mono text-[12px]">
                      {item.purchaseExchangeRateValue ? (
                        <>
                          <span>{formatNumber(item.purchaseExchangeRateValue)} ₽</span>
                          {item.purchaseExchangeRateDate && (
                            <span className="text-muted-foreground text-[10px]">
                              {item.purchaseExchangeRateDate}
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="p-2 text-right">
                    <div className="flex flex-col font-mono">
                      {(() => {
                        const pricePerTonne =
                          item.salePriceUsdPerTonne == null
                            ? null
                            : Number(item.salePriceUsdPerTonne);
                        return (
                          <span>
                            {pricePerTonne === null
                              ? "—"
                              : `${formatPricePerTonne(pricePerTonne)} $/т`}
                          </span>
                        );
                      })()}
                      <span className="font-medium text-orange-600">
                        <span title={item.saleVatAmountUsd != null ? `НДС продажи: ${formatCurrency(item.saleVatAmountUsd, "USD")}` : undefined}>
                          {formatCurrency(item.saleAmountUsd, "USD")}
                        </span>
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="p-2 text-right">
                    <div className="flex flex-col font-mono text-[12px]">
                      {item.saleExchangeRateValue ? (
                        <>
                          <span>{formatNumber(item.saleExchangeRateValue)} ₽</span>
                          {item.saleExchangeRateDate && (
                            <span className="text-muted-foreground text-[10px]">
                              {item.saleExchangeRateDate}
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="p-2 text-right">
                    <div className="flex flex-col font-mono">
                      {(() => {
                        const totalBankComm = parseFloat(
                          item.bankCommissionUsd || "0",
                        );
                        return (
                          <>
                            {totalBankComm > 0 && (
                              <span className="text-violet-500">
                                {formatCurrency(totalBankComm, "USD")}
                              </span>
                            )}
                            <span className="text-blue-500">
                              {formatCurrency(
                                item.intermediaryCommissionUsd,
                                "USD",
                              )}
                            </span>
                            <span
                              className={cn(
                                "font-semibold",
                                parseFloat(item.profitUsd || "0") < 0
                                  ? "text-destructive"
                                  : "text-green-600",
                              )}
                            >
                              {formatCurrency(item.profitUsd, "USD")}
                            </span>
                          </>
                        );
                      })()}
                    </div>
                  </TableCell>
                  <TableCell className="p-0">
                    <EntityActionsMenu
                      actions={[
                        {
                          id: "copy",
                          label: "Копировать",
                          icon: Copy,
                          onClick: () => onCopy(item),
                          permission: { module: "abroad", action: "create" },
                        },
                        {
                          id: "edit",
                          label: "Редактировать",
                          icon: Pencil,
                          onClick: () => onEdit(item),
                          permission: { module: "abroad", action: "edit" },
                          disabled: item.integration1cStatus === "posted",
                          locked: item.integration1cStatus === "posted",
                        },
                        {
                          id: "delete",
                          label: "Удалить",
                          icon: Trash2,
                          onClick: () => setDeleteId(item.id),
                          variant: "destructive",
                          permission: { module: "abroad", action: "delete" },
                          disabled: item.integration1cStatus === "posted",
                          locked: item.integration1cStatus === "posted",
                        },
                      ]}
                      audit={{
                        entityType: "aircraft_refueling_abroad",
                        entityId: item.id,
                        entityName: `Заправка за рубежом от ${formatDate(item.refuelingDate)}`,
                      }}
                    />
                  </TableCell>
                </TableRow>
                );
                };
                _todayDeals.forEach((d: any) => _renderItem(d, true));
                _olderDeals.forEach((d: any) => _renderItem(d, false));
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
              data-testid="button-load-more-refueling-abroad"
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

      <AlertDialog open={!!deleteId} onOpenChange={() => setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить запись?</AlertDialogTitle>
            <AlertDialogDescription>
              Это действие нельзя отменить. Запись будет удалена из системы.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deleteId) {
                  handleDelete(deleteId);
                  setDeleteId(null);
                }
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Удалить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AuditPanel
        open={deletedDealsAuditOpen}
        onOpenChange={setDeletedDealsAuditOpen}
        entityType="aircraft_refueling_abroad"
        entityId=""
        entityName="Все заправки ВС Зарубеж (включая удаленные)"
      />
      <ErrorModalComponent />
    </div>
  );
}