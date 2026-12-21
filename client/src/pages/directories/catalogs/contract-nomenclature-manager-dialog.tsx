import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useMinimizableDialog } from "@/hooks/use-minimizable-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DialogDescription,
  DialogHeader,
  DialogTitle,
  MinimizableDialog,
  MinimizableDialogContent,
} from "@/components/ui/dialog";
import { Loader2, Star } from "lucide-react";

type ProductType = "kerosene" | "pvkj" | "service";
type Nomenclature = {
  id: string;
  name: string;
  productType: ProductType | null;
  unitId: string | null;
  unitShortName?: string | null;
};
type Selection = {
  nomenclatureId: string;
  productType: ProductType;
  isDefault: boolean;
  name?: string;
  unitShortName?: string | null;
};
type Contract = {
  id: string;
  contractName: string;
  contractNumber: string | null;
  nomenclatureSelections?: Selection[];
};

const productTypes: Array<{ value: ProductType; label: string }> = [
  { value: "kerosene", label: "Керосин" },
  { value: "pvkj", label: "ПВКЖ" },
  { value: "service", label: "Услуга" },
];

interface ContractNomenclatureManagerDialogProps {
  open: boolean;
  contract: Contract | null;
  onOpenChange: (open: boolean) => void;
}

function stableSelections(items: Selection[]) {
  return [...items]
    .map(({ nomenclatureId, productType, isDefault }) => ({ nomenclatureId, productType, isDefault }))
    .sort((a, b) => `${a.productType}:${a.nomenclatureId}`.localeCompare(`${b.productType}:${b.nomenclatureId}`));
}

export function ContractNomenclatureManagerDialog({
  open,
  contract,
  onOpenChange,
}: ContractNomenclatureManagerDialogProps) {
  const { toast } = useToast();
  const [selections, setSelections] = useState<Selection[]>([]);
  const { data: nomenclature = [], isLoading } = useQuery<Nomenclature[]>({
    queryKey: ["/api/nomenclature"],
    enabled: open,
  });

  useEffect(() => {
    if (open) setSelections(contract?.nomenclatureSelections ?? []);
  }, [open, contract?.id]);

  const save = useMutation({
    mutationFn: async () => {
      if (!contract) throw new Error("Договор не выбран");
      const response = await apiRequest("PUT", `/api/contracts/${contract.id}/nomenclature`, {
        nomenclatureSelections: stableSelections(selections),
      });
      if (!response.ok) {
        let message = "Не удалось сохранить номенклатуру договора";
        try {
          message = (await response.json()).message || message;
        } catch {
          // Keep the user-facing fallback for non-JSON errors.
        }
        throw new Error(message);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/contracts"] });
      queryClient.invalidateQueries({ queryKey: ["/api/contracts/page"] });
      toast({ title: "Номенклатура договора обновлена" });
      onOpenChange(false);
    },
    onError: (error: Error) => toast({
      title: "Ошибка",
      description: error.message,
      variant: "destructive",
    }),
  });

  const toggleSelection = (productType: ProductType, item: Nomenclature, checked: boolean) => {
    setSelections((current) => {
      const next = current.filter((selection) => selection.nomenclatureId !== item.id);
      if (checked) {
        const alreadySelectedForType = current.some((selection) => selection.productType === productType);
        next.push({
          nomenclatureId: item.id,
          productType,
          isDefault: !alreadySelectedForType,
          name: item.name,
          unitShortName: item.unitShortName,
        });
      } else {
        const remaining = next.filter((selection) => selection.productType === productType);
        if (current.some((selection) => selection.nomenclatureId === item.id && selection.isDefault) && remaining.length) {
          remaining[0].isDefault = true;
        }
      }
      return next;
    });
  };

  const setDefault = (productType: ProductType, nomenclatureId: string) => {
    setSelections((current) => current.map((selection) => selection.productType === productType
      ? { ...selection, isDefault: selection.nomenclatureId === nomenclatureId }
      : selection));
  };

  const hasChanges = useMemo(
    () => JSON.stringify(stableSelections(selections))
      !== JSON.stringify(stableSelections(contract?.nomenclatureSelections ?? [])),
    [contract?.nomenclatureSelections, selections],
  );
  const title = contract
    ? `Номенклатура · ${contract.contractNumber ? `№ ${contract.contractNumber}` : contract.contractName}`
    : "Номенклатура договора";
  const { isMinimized, MinimizeButton, MinimizedBar } = useMinimizableDialog({
    title,
    onClose: () => onOpenChange(false),
  });

  return (
    <>
      <MinimizableDialog open={open} isMinimized={isMinimized} onOpenChange={onOpenChange}>
        <MinimizableDialogContent isMinimized={isMinimized} className="max-w-2xl">
          <DialogHeader>
            <div className="flex items-start justify-between gap-3 pr-7">
              <div className="min-w-0">
                <DialogTitle>{title}</DialogTitle>
                <DialogDescription className="mt-1">
                  Быстро добавляйте позиции и выбирайте номенклатуру по умолчанию для каждого типа продукта.
                </DialogDescription>
              </div>
              <div className="-mt-1 shrink-0">{MinimizeButton}</div>
            </div>
          </DialogHeader>
          <div className="max-h-[65vh] space-y-3 overflow-y-auto pr-1">
            {productTypes.map((type) => {
              const selected = selections.filter((item) => item.productType === type.value);
              const available = nomenclature.filter((item) => item.productType === type.value && item.unitId);
              const selectedWithoutAvailableItem = selected
                .filter((selection) => !available.some((item) => item.id === selection.nomenclatureId))
                .map((selection) => ({
                  id: selection.nomenclatureId,
                  name: selection.name || "Номенклатура недоступна",
                  productType: type.value,
                  unitId: null,
                  unitShortName: selection.unitShortName,
                }));
              const options = [...available, ...selectedWithoutAvailableItem];
              return (
                <section key={type.value} className="space-y-2 rounded-md border p-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold">{type.label}</h3>
                    <Badge variant="secondary">{selected.length} поз.</Badge>
                  </div>
                  {isLoading ? <p className="text-xs text-muted-foreground">Загрузка номенклатуры…</p> :
                    options.length === 0 ? <p className="text-xs text-muted-foreground">Нет номенклатуры с единицей измерения.</p> :
                      <div className="space-y-1">
                        {options.map((item) => {
                          const current = selected.find((selection) => selection.nomenclatureId === item.id);
                          return (
                            <div key={item.id} className="flex min-w-0 items-center gap-2 rounded-md px-1 py-1.5 hover:bg-muted/40">
                              <Checkbox
                                checked={!!current}
                                aria-label={`${current ? "Убрать" : "Добавить"} ${item.name}`}
                                onCheckedChange={(checked) => toggleSelection(type.value, item, checked === true)}
                              />
                              <span className="min-w-0 flex-1 break-words text-sm" title={item.name}>
                                {item.name}
                                {item.unitShortName ? <span className="text-muted-foreground"> · {item.unitShortName}</span> : null}
                              </span>
                              {current && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant={current.isDefault ? "secondary" : "ghost"}
                                  className="h-8 shrink-0 gap-1 px-2 text-xs"
                                  aria-pressed={current.isDefault}
                                  onClick={() => setDefault(type.value, item.id)}
                                >
                                  <Star className={`h-3.5 w-3.5 ${current.isDefault ? "fill-current" : ""}`} />
                                  {current.isDefault ? "По умолчанию" : "Сделать основной"}
                                </Button>
                              )}
                            </div>
                          );
                        })}
                      </div>}
                </section>
              );
            })}
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Закрыть</Button>
            <Button
              type="button"
              disabled={!hasChanges || save.isPending || isLoading}
              onClick={() => save.mutate()}
            >
              {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Сохранить
            </Button>
          </div>
        </MinimizableDialogContent>
      </MinimizableDialog>
      {MinimizedBar}
    </>
  );
}
