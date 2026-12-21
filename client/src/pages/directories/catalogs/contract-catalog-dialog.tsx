import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useMinimizableDialog } from "@/hooks/use-minimizable-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  DialogDescription, DialogHeader, DialogTitle, MinimizableDialog,
  MinimizableDialogContent,
} from "@/components/ui/dialog";
import { Loader2 } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";

type Contract = {
  id: string; contractName: string; contractNumber: string | null; contractDate: string | null;
  supplierId: string | null; buyerId: string | null; carrierId: string | null;
  parentContractId: string | null; counterpartyName: string;
  isDefault?: boolean;
  nomenclatureSelections?: Array<{ nomenclatureId: string; productType: string; isDefault: boolean }>;
  counterpartyType: "supplier" | "buyer" | "carrier";
  counterpartyGroupMemberIds?: string[];
  counterpartyGroupNames?: string[];
};
type Party = { id: string; name: string };
type ContractForm = {
  contractName: string; contractNumber: string; contractDate: string;
  partyType: "supplier" | "buyer" | "carrier"; partyId: string; parentContractId: string;
  isDefault: boolean;
  nomenclatureSelections: Array<{ productType: string; nomenclatureId: string; isDefault: boolean }>;
};

interface ContractCatalogDialogProps {
  open: boolean;
  editItem: Contract | null;
  initialParent?: Contract | null;
  contracts: Contract[];
  suppliers: Party[];
  buyers: Party[];
  carriers: Party[];
  onOpenChange: (open: boolean) => void;
}

const blankForm = (): ContractForm => ({
  contractName: "", contractNumber: "", contractDate: new Date().toISOString().slice(0, 10),
  partyType: "supplier", partyId: "", parentContractId: "", isDefault: false, nomenclatureSelections: [],
});
const parseError = async (response: Response, fallback: string) => {
  try { const body = await response.json(); return body.message || fallback; } catch { return fallback; }
};

export function ContractCatalogDialog({ open, editItem, initialParent, contracts, suppliers, buyers, carriers, onOpenChange }: ContractCatalogDialogProps) {
  const { toast } = useToast();
  const [form, setForm] = useState<ContractForm>(blankForm);
  const { data: nomenclatureList = [] } = useQuery<Array<{
    id: string; name: string; productType: string | null; unitId: string | null; unitShortName?: string | null;
  }>>({ queryKey: ["/api/nomenclature"], enabled: open });
  const parties = form.partyType === "supplier" ? suppliers : form.partyType === "buyer" ? buyers : carriers;
  const parentOptions = useMemo(() => contracts.filter((item) => {
    const partyId = form.partyType === "supplier" ? item.supplierId : form.partyType === "buyer" ? item.buyerId : item.carrierId;
    const samePartyOrGroup = partyId === form.partyId || item.counterpartyGroupMemberIds?.includes(form.partyId);
    return !item.parentContractId && item.id !== editItem?.id && !!form.partyId && samePartyOrGroup;
  }), [contracts, editItem?.id, form.partyType, form.partyId]);

  useEffect(() => {
    if (!open) return;
    setForm(editItem ? {
      contractName: editItem.contractName,
      contractNumber: editItem.contractNumber || "",
      contractDate: editItem.contractDate?.slice(0, 10) || "",
      partyType: editItem.counterpartyType,
      partyId: editItem.supplierId || editItem.buyerId || editItem.carrierId || "",
      parentContractId: editItem.parentContractId || "",
      isDefault: editItem.isDefault === true,
      nomenclatureSelections: (editItem.nomenclatureSelections || []).map((item) => ({
        productType: item.productType,
        nomenclatureId: item.nomenclatureId,
        isDefault: item.isDefault,
      })),
    } : initialParent ? {
      ...blankForm(),
      partyType: initialParent.counterpartyType,
      partyId: initialParent.supplierId || initialParent.buyerId || initialParent.carrierId || "",
      parentContractId: initialParent.id,
    } : blankForm());
  }, [open, editItem?.id, initialParent?.id]);

  const save = useMutation({
    mutationFn: async () => {
      if (!form.partyId) throw new Error("Выберите контрагента");
      if ((initialParent || editItem?.parentContractId) && !form.parentContractId) {
        throw new Error("Приложение должно быть связано с основным договором");
      }
      const payload = {
        contractName: form.contractName.trim(),
        contractNumber: form.contractNumber.trim(),
        contractDate: form.contractDate,
        supplierId: form.partyType === "supplier" ? form.partyId : null,
        buyerId: form.partyType === "buyer" ? form.partyId : null,
        carrierId: form.partyType === "carrier" ? form.partyId : null,
        parentContractId: form.parentContractId || null,
        isDefault: form.isDefault,
        nomenclatureSelections: form.nomenclatureSelections,
      };
      const response = editItem
        ? await apiRequest("PATCH", `/api/contracts/${editItem.id}`, payload)
        : await apiRequest("POST", "/api/contracts", payload);
      if (!response.ok) throw new Error(await parseError(response, "Не удалось сохранить договор"));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/contracts"] });
      queryClient.invalidateQueries({ queryKey: ["/api/contracts/page"] });
      toast({ title: editItem ? "Договор обновлён" : "Договор добавлен" });
      setForm(blankForm());
      onOpenChange(false);
    },
    onError: (error: Error) => toast({ title: "Ошибка", description: error.message, variant: "destructive" }),
  });

  const title = editItem ? "Изменить договор" : "Новый договор";
  const handleOpenChange = (next: boolean) => {
    if (!next) setForm(blankForm());
    onOpenChange(next);
  };
  const { isMinimized, MinimizeButton, MinimizedBar } = useMinimizableDialog({ title, onClose: () => handleOpenChange(false) });
  const productTypes = [
    { value: "kerosene", label: "Керосин" },
    { value: "pvkj", label: "ПВКЖ" },
    { value: "service", label: "Услуга" },
  ];
  const toggleNomenclature = (productType: string, nomenclatureId: string, checked: boolean) => {
    setForm((current) => {
      const selections = current.nomenclatureSelections.filter((item) => item.nomenclatureId !== nomenclatureId);
      if (checked) {
        selections.push({ productType, nomenclatureId, isDefault: false });
        const sameType = selections.filter((item) => item.productType === productType);
        if (sameType.length === 1) sameType[0].isDefault = true;
      }
      const remaining = selections.filter((item) => item.productType === productType);
      if (remaining.length && !remaining.some((item) => item.isDefault)) remaining[0].isDefault = true;
      return { ...current, nomenclatureSelections: selections };
    });
  };
  const setDefaultNomenclature = (productType: string, nomenclatureId: string) => {
    setForm((current) => ({
      ...current,
      nomenclatureSelections: current.nomenclatureSelections.map((item) =>
        item.productType === productType
          ? { ...item, isDefault: item.nomenclatureId === nomenclatureId }
          : item,
      ),
    }));
  };

  return (
    <>
      <MinimizableDialog open={open} isMinimized={isMinimized} onOpenChange={handleOpenChange}>
        <MinimizableDialogContent isMinimized={isMinimized} className="max-w-lg">
          <DialogHeader>
            <div className="flex items-start justify-between gap-2 pr-7">
              <div><DialogTitle>{title}</DialogTitle><DialogDescription className="mt-1">Заполните реквизиты и сторону договора.</DialogDescription></div>
              <div className="-mt-1 shrink-0">{MinimizeButton}</div>
            </div>
          </DialogHeader>
          <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); save.mutate(); }}>
            <div className="space-y-1.5"><Label htmlFor="contract-name">Наименование</Label><Input id="contract-name" autoFocus value={form.contractName} onChange={(event) => setForm({ ...form, contractName: event.target.value })} required maxLength={250} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5"><Label htmlFor="contract-number">Номер</Label><Input id="contract-number" value={form.contractNumber} onChange={(event) => setForm({ ...form, contractNumber: event.target.value })} required maxLength={100} /></div>
              <div className="space-y-1.5"><Label htmlFor="contract-date">Дата</Label><Input id="contract-date" type="date" value={form.contractDate} onChange={(event) => setForm({ ...form, contractDate: event.target.value })} required /></div>
            </div>
            <label className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm">
              <Checkbox checked={form.isDefault} onCheckedChange={(checked) => setForm({ ...form, isDefault: checked === true })} />
              Договор по умолчанию для контрагента
            </label>
            <div className="space-y-3 rounded-md border p-3">
              <div>
                <p className="text-sm font-medium">Номенклатура договора</p>
                <p className="text-xs text-muted-foreground">Выбранные позиции появятся при создании цены по этому договору.</p>
              </div>
              {productTypes.map((type) => {
                const selected = form.nomenclatureSelections.filter((item) => item.productType === type.value);
                const available = nomenclatureList.filter((item) => item.productType === type.value && item.unitId);
                return (
                  <div key={type.value} className="space-y-2 border-t pt-2">
                    <p className="text-sm font-medium">{type.label}</p>
                    {available.length === 0 ? <p className="text-xs text-muted-foreground">Нет номенклатуры с единицей измерения.</p> : (
                      <div className="grid gap-1 sm:grid-cols-2">
                        {available.map((item) => {
                          const checked = selected.some((value) => value.nomenclatureId === item.id);
                          const isDefault = selected.find((value) => value.nomenclatureId === item.id)?.isDefault ?? false;
                          return (
                            <div key={item.id} className="flex min-w-0 items-center gap-2 rounded px-1 py-1">
                              <Checkbox checked={checked} onCheckedChange={(value) => toggleNomenclature(type.value, item.id, value === true)} />
                              <span className="min-w-0 flex-1 truncate text-xs" title={item.name}>{item.name} ({item.unitShortName || "ед."})</span>
                              {checked && (
                                <button type="button" className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] ${isDefault ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground"}`} onClick={() => setDefaultNomenclature(type.value, item.id)}>
                                  {isDefault ? "По умолчанию" : "Сделать основным"}
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5"><Label htmlFor="contract-party-type">Сторона договора</Label><select id="contract-party-type" className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={form.partyType} onChange={(event) => setForm({ ...form, partyType: event.target.value as ContractForm["partyType"], partyId: "", parentContractId: "" })}><option value="supplier">Поставщик</option><option value="buyer">Покупатель</option><option value="carrier">Перевозчик</option></select></div>
              <div className="space-y-1.5"><Label htmlFor="contract-party">Контрагент</Label><select id="contract-party" className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={form.partyId} onChange={(event) => setForm({ ...form, partyId: event.target.value, parentContractId: "" })} required><option value="">Выберите</option>{parties.map((party) => <option key={party.id} value={party.id}>{party.name}</option>)}</select></div>
            </div>
              <div className="space-y-1.5"><Label htmlFor="contract-parent">Связь с договором</Label><select id="contract-parent" required={!!(initialParent || editItem?.parentContractId)} disabled={!!initialParent} className="h-10 w-full rounded-md border bg-background px-3 text-sm disabled:opacity-70" value={form.parentContractId} onChange={(event) => setForm({ ...form, parentContractId: event.target.value })}>{!initialParent && !editItem?.parentContractId && <option value="">Основной договор</option>}{parentOptions.map((item) => <option key={item.id} value={item.id}>№ {item.contractNumber || "не указан"} · {item.contractName}{item.counterpartyGroupNames?.length ? ` · общая группа 1С: ${item.counterpartyGroupNames.join(", ")}` : ""}</option>)}</select><p className="text-xs text-muted-foreground">Для приложения обязательно укажите основной договор.</p></div>
            <div className="flex justify-end gap-2 pt-1"><Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>Отмена</Button><Button type="submit" disabled={save.isPending}>{save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{save.isPending ? "Сохранение…" : editItem ? "Сохранить" : "Создать"}</Button></div>
          </form>
        </MinimizableDialogContent>
      </MinimizableDialog>
      {MinimizedBar}
    </>
  );
}
