import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2 } from "lucide-react";

type Nomenclature = {
  id: string;
  name: string;
  productType: string | null;
  unitId: string | null;
  unitShortName?: string | null;
};
type Selection = { productType: string; nomenclatureId: string; isDefault: boolean };

const productTypes = [
  { value: "kerosene", label: "Керосин" },
  { value: "pvkj", label: "ПВКЖ" },
  { value: "service", label: "Услуга" },
];

interface ContractNomenclatureTemplateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ContractNomenclatureTemplateDialog({ open, onOpenChange }: ContractNomenclatureTemplateDialogProps) {
  const { toast } = useToast();
  const [group, setGroup] = useState("nonforeign");
  const [selections, setSelections] = useState<Selection[]>([]);
  const { data: nomenclature = [] } = useQuery<Nomenclature[]>({
    queryKey: ["/api/nomenclature"],
    enabled: open,
  });
  const apply = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("PUT", "/api/contracts/apply-nomenclature-template", {
        isForeign: group === "foreign",
        nomenclatureSelections: selections,
      });
      if (!response.ok) throw new Error((await response.json()).message || "Не удалось применить шаблон");
      return response.json() as Promise<{ updatedContracts: number; unclassifiedContracts: number }>;
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["/api/contracts"] });
      queryClient.invalidateQueries({ queryKey: ["/api/contracts/page"] });
      toast({
        title: "Шаблон применён",
        description: [
          `Обновлено договоров: ${result.updatedContracts}.`,
          result.unclassifiedContracts
            ? `Пропущено договоров без сопоставленного поставщика или покупателя: ${result.unclassifiedContracts}.`
            : "",
        ].filter(Boolean).join(" "),
      });
      setSelections([]);
      onOpenChange(false);
    },
    onError: (error: Error) => toast({ title: "Ошибка", description: error.message, variant: "destructive" }),
  });

  const toggle = (productType: string, nomenclatureId: string, checked: boolean) => {
    setSelections((current) => {
      const next = current.filter((item) => item.nomenclatureId !== nomenclatureId);
      if (checked) {
        next.push({ productType, nomenclatureId, isDefault: false });
        const inType = next.filter((item) => item.productType === productType);
        if (inType.length === 1) inType[0].isDefault = true;
      }
      const inType = next.filter((item) => item.productType === productType);
      if (inType.length && !inType.some((item) => item.isDefault)) inType[0].isDefault = true;
      return next;
    });
  };

  const makeDefault = (productType: string, nomenclatureId: string) => {
    setSelections((current) => current.map((item) => item.productType === productType
      ? { ...item, isDefault: item.nomenclatureId === nomenclatureId }
      : item));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Типовые номенклатуры договоров</DialogTitle>
          <DialogDescription>
            Применение заменит текущие списки у активных договоров поставщиков и покупателей выбранной категории.
            Перевозчики входят в «Не зарубеж». Договоры 1С без сопоставленного поставщика или покупателя будут пропущены.
            После применения пользователи смогут редактировать договоры отдельно.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-sm font-medium">Контрагенты</label>
            <Select value={group} onValueChange={setGroup}>
              <SelectTrigger data-testid="select-contract-template-foreign"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="foreign">Зарубеж</SelectItem>
                <SelectItem value="nonforeign">Не зарубеж</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {productTypes.map((type) => {
            const selected = selections.filter((item) => item.productType === type.value);
            const options = nomenclature.filter((item) => item.productType === type.value && item.unitId);
            return (
              <section key={type.value} className="space-y-2 rounded-md border p-3">
                <h3 className="text-sm font-semibold">{type.label}</h3>
                {options.length === 0 ? <p className="text-xs text-muted-foreground">Нет доступной номенклатуры с единицей измерения.</p> : (
                  <div className="grid gap-1 sm:grid-cols-2">
                    {options.map((item) => {
                      const current = selected.find((selection) => selection.nomenclatureId === item.id);
                      return (
                        <div key={item.id} className="flex min-w-0 items-center gap-2 rounded px-1 py-1">
                          <Checkbox checked={!!current} onCheckedChange={(checked) => toggle(type.value, item.id, checked === true)} />
                          <span className="min-w-0 flex-1 truncate text-xs" title={item.name}>{item.name} ({item.unitShortName || "ед."})</span>
                          {current && <button type="button" className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] ${current.isDefault ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground"}`} onClick={() => makeDefault(type.value, item.id)}>{current.isDefault ? "По умолчанию" : "Сделать основной"}</button>}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Отмена</Button>
            <Button type="button" disabled={apply.isPending} onClick={() => apply.mutate()}>
              {apply.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Применить к договорам
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
