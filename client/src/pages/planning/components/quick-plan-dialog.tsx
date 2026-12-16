import { useState, useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { format, addDays, differenceInDays } from "date-fns";
import { ru } from "date-fns/locale";
import { Plus, Trash2, Loader2, Tag } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Combobox } from "@/components/ui/combobox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { cn } from "@/lib/utils";

interface FiveDayPeriod {
  start: string;
  end: string;
}

interface PlanningResourceWithSupplier {
  id: string;
  supplierId: string;
  supplierName: string;
  basisId?: string | null;
  basisName?: string | null;
}

interface BasisOption {
  id: string;
  name: string;
}

const NO_DATE = "__none__";
const NO_BASIS = "__none__";

interface QuickEntry {
  id: string;
  date: string; // NO_DATE or specific date
  volume: string;
  counterpartyId: string;
  basisId: string; // NO_BASIS or actual basisId
  notes: string;
}

function makeid() {
  return Math.random().toString(36).slice(2, 9);
}

function periodDays(period: FiveDayPeriod): string[] {
  const days: string[] = [];
  const start = new Date(period.start + "T00:00:00");
  const end = new Date(period.end + "T00:00:00");
  const count = differenceInDays(end, start) + 1;
  for (let i = 0; i < count; i++) {
    days.push(format(addDays(start, i), "yyyy-MM-dd"));
  }
  return days;
}

/** Middle day of the period (rounded down) */
function periodMiddleDate(period: FiveDayPeriod): string {
  const start = new Date(period.start + "T00:00:00");
  const end = new Date(period.end + "T00:00:00");
  const diff = differenceInDays(end, start);
  return format(addDays(start, Math.floor(diff / 2)), "yyyy-MM-dd");
}

function fmtPeriodLabel(p: FiveDayPeriod): string {
  const s = new Date(p.start + "T00:00:00");
  const e = new Date(p.end + "T00:00:00");
  const sDay = format(s, "dd");
  const eDay = format(e, "dd");
  const sMonth = format(s, "MMM", { locale: ru });
  const eMonth = format(e, "MMM", { locale: ru });
  if (sMonth === eMonth) {
    return `${sDay}–${eDay} ${sMonth}`;
  }
  return `${sDay} ${sMonth} – ${eDay} ${eMonth}`;
}

function makeEmptyEntry(): QuickEntry {
  return { id: makeid(), date: NO_DATE, volume: "", counterpartyId: "", basisId: NO_BASIS, notes: "" };
}

export function QuickPlanDialog({
  open,
  onOpenChange,
  period,
  defaultType,
  warehouseId,
  onSubmitEntry,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  period: FiveDayPeriod;
  defaultType: "income" | "expense";
  warehouseId: string;
  onSubmitEntry: (values: any) => Promise<void>;
}) {
  const { toast } = useToast();
  const [type, setType] = useState<"income" | "expense">(defaultType);
  const [entries, setEntries] = useState<QuickEntry[]>([makeEmptyEntry()]);
  const [saving, setSaving] = useState(false);

  const days = periodDays(period);
  const defaultDate = periodMiddleDate(period);

  useEffect(() => {
    if (open) {
      setType(defaultType);
      setEntries([makeEmptyEntry()]);
    }
  }, [open, defaultType]);

  // ─── Data fetches ─────────────────────────────────────────────────────────

  const { data: planningResources = [] } = useQuery<PlanningResourceWithSupplier[]>({
    queryKey: ["/api/planning/resources"],
    queryFn: async () => (await apiRequest("GET", "/api/planning/resources")).json(),
    enabled: open && type === "income",
  });

  const { data: customers = [] } = useQuery<{ id: string; name: string; baseIds?: string[] }[]>({
    queryKey: ["/api/customers"],
    queryFn: async () => (await apiRequest("GET", "/api/customers")).json(),
    enabled: open && type === "expense",
  });

  // Suppliers with their attached bases (for income basis selection)
  const { data: suppliersWithBases = [] } = useQuery<{ id: string; name: string; baseIds?: string[] }[]>({
    queryKey: ["/api/suppliers"],
    queryFn: async () => (await apiRequest("GET", "/api/suppliers")).json(),
    enabled: open && type === "income",
  });

  const { data: allBases = [] } = useQuery<BasisOption[]>({
    queryKey: ["/api/bases"],
    queryFn: async () => (await apiRequest("GET", "/api/bases")).json(),
    enabled: open, // needed for both income (fallback) and expense
  });

  // ─── Derived options ──────────────────────────────────────────────────────

  /** Deduplicated suppliers for income */
  const supplierOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const r of planningResources) {
      if (!seen.has(r.supplierId)) seen.set(r.supplierId, r.supplierName);
    }
    return Array.from(seen.entries()).map(([value, label]) => ({ value, label }));
  }, [planningResources]);

  /** All bases as generic options */
  const allBasisOptions = useMemo(
    () => allBases.map((b) => ({ value: b.id, label: b.name })),
    [allBases],
  );

  /** Bases available for a given supplierId (income) — mirrors OPT logic using supplier.baseIds */
  function basesForSupplier(supplierId: string) {
    const supplier = suppliersWithBases.find((s) => s.id === supplierId);
    const supplierBaseIds = supplier?.baseIds ?? [];
    if (supplierBaseIds.length > 0) {
      const attached = allBases
        .filter((b) => supplierBaseIds.includes(b.id))
        .map((b) => ({ value: b.id, label: b.name }));
      if (attached.length > 0) return attached;
    }
    // Fall back to all bases if supplier has no attached bases
    return allBasisOptions;
  }

  /** Bases for a given customer (expense) — prefers customer's attached bases, falls back to all */
  function basesForCustomer(customerId: string) {
    const customer = customers.find((c) => c.id === customerId);
    const customerBaseIds = customer?.baseIds ?? [];
    if (customerBaseIds.length > 0) {
      const attached = allBases
        .filter((b) => customerBaseIds.includes(b.id))
        .map((b) => ({ value: b.id, label: b.name }));
      if (attached.length > 0) return attached;
    }
    return allBasisOptions;
  }

  const customerOptions = useMemo(
    () => customers.map((c) => ({ value: c.id, label: c.name })),
    [customers],
  );

  // ─── Row helpers ──────────────────────────────────────────────────────────

  const updateEntry = (id: string, field: keyof QuickEntry, value: string) => {
    setEntries((prev) =>
      prev.map((e) => {
        if (e.id !== id) return e;
        if (field === "counterpartyId") {
          // Auto-select the first available basis for the new counterparty
          const bases = isIncome ? basesForSupplier(value) : basesForCustomer(value);
          const autoBasid = value !== "" && bases.length > 0 ? bases[0].value : NO_BASIS;
          return { ...e, counterpartyId: value, basisId: autoBasid };
        }
        return { ...e, [field]: value };
      }),
    );
  };

  const addRow = () => setEntries((prev) => [...prev, makeEmptyEntry()]);

  const removeRow = (id: string) => setEntries((prev) => prev.filter((e) => e.id !== id));

  // ─── Submit ───────────────────────────────────────────────────────────────

  const handleSubmit = async () => {
    const valid = entries.filter((e) => e.volume.trim() !== "");
    if (valid.length === 0) {
      toast({ title: "Введите объём хотя бы для одной строки", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      for (const e of valid) {
        const resolvedDate =
          e.date && e.date !== NO_DATE ? e.date : defaultDate;
        await onSubmitEntry({
          date: resolvedDate,
          type,
          productType: "kerosene",
          counterpartyId: e.counterpartyId || undefined,
          basisId: e.basisId && e.basisId !== NO_BASIS ? e.basisId : undefined,
          volumeTonnes: e.volume,
          notes: e.notes || undefined,
          isManualBalance: false,
          balanceAfterTonnes: null,
        });
      }
      toast({
        title:
          valid.length === 1
            ? "Запись добавлена"
            : `Добавлено записей: ${valid.length}`,
      });
      onOpenChange(false);
    } catch (err: any) {
      toast({
        title: "Ошибка",
        description: err?.message || "Не удалось сохранить",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const isIncome = type === "income";
  const validCount = entries.filter((e) => e.volume.trim() !== "").length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl" data-testid="dialog-quick-plan">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 flex-wrap">
            <span>Быстрое добавление</span>
            <Badge variant="outline" className="font-normal text-sm text-blue-600 border-blue-200">
              {fmtPeriodLabel(period)}
            </Badge>
          </DialogTitle>
        </DialogHeader>

        <p className="text-sm text-muted-foreground">Продукт для плановых записей: Керосин</p>

        {/* Type toggle */}
        <div className="flex gap-2">
          <Button
            type="button"
            variant={isIncome ? "default" : "outline"}
            size="sm"
            onClick={() => {
              setType("income");
              setEntries((prev) => prev.map((e) => ({ ...e, counterpartyId: "", basisId: NO_BASIS })));
            }}
            data-testid="button-type-income"
          >
            Приход (поступление)
          </Button>
          <Button
            type="button"
            variant={!isIncome ? "default" : "outline"}
            size="sm"
            onClick={() => {
              setType("expense");
              setEntries((prev) => prev.map((e) => ({ ...e, counterpartyId: "", basisId: NO_BASIS })));
            }}
            data-testid="button-type-expense"
          >
            Расход (отгрузка)
          </Button>
        </div>

        {/* Entries list */}
        <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
          {entries.map((entry, idx) => {
            const incomeBasisOptions = isIncome && entry.counterpartyId
              ? basesForSupplier(entry.counterpartyId)
              : [];
            const expenseBasisOptions = !isIncome && entry.counterpartyId
              ? basesForCustomer(entry.counterpartyId)
              : allBasisOptions;
            // Show basis field whenever a counterparty is selected
            const showBasisField = entry.counterpartyId !== "";

            return (
              <div
                key={entry.id}
                className="rounded-md border bg-muted/30 p-3 space-y-2"
                data-testid={`quick-entry-row-${idx}`}
              >
                <div className="grid grid-cols-[1fr_1fr_auto] gap-2 items-end">
                  {/* Date */}
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">
                      День пятидневки
                      <span className="text-[10px] ml-1 text-muted-foreground/60">
                        (по умолч. середина)
                      </span>
                    </Label>
                    <Select
                      value={entry.date}
                      onValueChange={(v) => updateEntry(entry.id, "date", v)}
                    >
                      <SelectTrigger
                        className="h-9 text-sm"
                        data-testid={`select-date-${idx}`}
                      >
                        <SelectValue placeholder="Середина пятидневки" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NO_DATE}>
                          Середина пятидневки ({format(new Date(defaultDate + "T00:00:00"), "dd.MM", { locale: ru })})
                        </SelectItem>
                        {days.map((d) => (
                          <SelectItem key={d} value={d}>
                            {format(new Date(d + "T00:00:00"), "dd MMMM (EEEE)", {
                              locale: ru,
                            })}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Volume */}
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">
                      Объём (т) <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      type="number"
                      step="0.00001"
                      min="0"
                      placeholder="0"
                      value={entry.volume}
                      onChange={(e) => updateEntry(entry.id, "volume", e.target.value)}
                      className={cn(
                        "h-9 text-sm",
                        !entry.volume && "border-muted-foreground/30",
                      )}
                      data-testid={`input-volume-${idx}`}
                    />
                  </div>

                  {/* Delete button */}
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    onClick={() => removeRow(entry.id)}
                    disabled={entries.length === 1}
                    className="text-muted-foreground hover:text-destructive"
                    data-testid={`button-remove-row-${idx}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>

                {/* Counterparty (optional) */}
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">
                    {isIncome ? "Поставщик" : "Клиент"}{" "}
                    <span className="text-muted-foreground/60">(необязательно)</span>
                  </Label>
                  <Combobox
                    options={[
                      { value: "", label: isIncome ? "— Поставщик не указан —" : "— Клиент не указан —" },
                      ...(isIncome ? supplierOptions : customerOptions),
                    ]}
                    value={entry.counterpartyId}
                    onValueChange={(v) => updateEntry(entry.id, "counterpartyId", v)}
                    placeholder={
                      isIncome
                        ? "Выберите поставщика (опционально)"
                        : "Выберите клиента (опционально)"
                    }
                    dataTestId={`combobox-counterparty-${idx}`}
                  />
                </div>

                {/* Basis (appears after counterparty selected) */}
                {showBasisField && (
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground flex items-center gap-1">
                      <Tag className="h-3 w-3" />
                      Базис{" "}
                      <span className="text-muted-foreground/60">(необязательно)</span>
                    </Label>
                    <Combobox
                      options={[
                        { value: NO_BASIS, label: "— Базис не указан —" },
                        ...(isIncome ? incomeBasisOptions : expenseBasisOptions),
                      ]}
                      value={entry.basisId}
                      onValueChange={(v) => updateEntry(entry.id, "basisId", v)}
                      placeholder="Выберите базис"
                      dataTestId={`combobox-basis-${idx}`}
                    />
                  </div>
                )}

                {/* Notes (optional) */}
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">
                    Примечание{" "}
                    <span className="text-muted-foreground/60">(необязательно)</span>
                  </Label>
                  <Textarea
                    value={entry.notes}
                    onChange={(e) => updateEntry(entry.id, "notes", e.target.value)}
                    placeholder="Доп. информация..."
                    rows={1}
                    className="text-sm resize-none"
                    data-testid={`textarea-notes-${idx}`}
                  />
                </div>
              </div>
            );
          })}
        </div>

        {/* Add row — highlighted */}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={addRow}
          className="w-full border-dashed border-2 border-blue-400 text-blue-600 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-500 dark:border-blue-500 dark:text-blue-400 dark:hover:bg-blue-950/30 dark:hover:border-blue-400 font-medium transition-colors"
          data-testid="button-add-quick-row"
        >
          <Plus className="h-4 w-4 mr-1.5" />
          Добавить строку
        </Button>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Отмена
          </Button>
          <Button
            type="button"
            onClick={handleSubmit}
            disabled={saving || validCount === 0}
            data-testid="button-save-quick-plan"
          >
            {saving ? (
              <>
                <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                Сохранение...
              </>
            ) : validCount > 1 ? (
              `Сохранить (${validCount} записи)`
            ) : (
              "Сохранить"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
