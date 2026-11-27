import { Combobox } from "@/components/ui/combobox";
import { useState, useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useForm, useFieldArray } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useErrorModal } from "@/hooks/use-error-modal";
import { useMinimizableDialog } from "@/hooks/use-minimizable-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  Dialog,
  MinimizableDialog,
  DialogContent,
  MinimizableDialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Plus, Loader2, X, Warehouse } from "lucide-react";
import type { Supplier, Base } from "@shared/schema";
import type { Warehouse as WarehouseType } from "@shared/schema";
import { BaseTypeBadge } from "@/components/base-type-badge";
import { CounterpartyLinkHistory } from "@/components/integration-1c/counterparty-link-history";
import { useAuth } from "@/hooks/use-auth";
import { AddBaseDialog } from "../directories/bases-dialog";
import { DateInput } from "@/components/ui/date-input";
import { format, parseISO } from "date-fns";
import { ru } from "date-fns/locale";
import {
  formTonnesRateToNumber,
  storedBasisRateToFormTonnes,
} from "../shared/utils/basis-price-units";

const supplierFormSchema = z.object({
  name: z.string().min(1, "Укажите название"),
  fullName: z.string().optional(),
  iata: z.string().optional(),
  inn: z.string().optional(),
  id1c: z.string().optional().refine((value) => !value?.trim() || z.string().uuid().safeParse(value.trim()).success, "ID 1С должен быть UUID"),
  description: z.string().optional(),
  baseIds: z
    .array(z.string().min(1, "Выберите базис"))
    .min(1, "Добавьте хотя бы один базис"),
  warehouseLinkMode: z.enum(["none", "existing", "create"]).default("none"),
  linkedWarehouseId: z.string().optional(),
  newWarehouseName: z.string().optional(),
  newWarehouseStorageCost: z.string().optional(),
  hasSpecialConditions: z.boolean().default(false),
  specialConditions: z.string().optional(),
  specialConditionsExpiresAt: z.date().optional().nullable(),
  isIntermediary: z.boolean().default(false),
  isForeign: z.boolean().default(false),
  withVAT: z.boolean().default(false),
  isActive: z.boolean().default(true),
});
const supplierEditFormSchema = supplierFormSchema.extend({
  baseIds: z.array(z.string()),
});

type BasisPriceEntry = {
  servicePrice: string;
  pvkjPrice: string;
  agentFee: string;
  otherServiceType: string;
  otherServiceValue: string;
  otherServiceName: string;
  otherServiceQuantity: string;
};

type SupplierFormData = z.infer<typeof supplierFormSchema>;

interface AddSupplierDialogProps {
  bases: Base[];
  editItem?: Supplier | null;
  showCreateTrigger?: boolean;
  onEditComplete?: () => void;
  isInline?: boolean;
  inlineOpen?: boolean;
  onInlineOpenChange?: (open: boolean) => void;
  onCreated?: (id: string) => void;
}

export function AddSupplierDialog({
  bases,
  editItem,
  showCreateTrigger = true,
  onEditComplete,
  isInline = false,
  inlineOpen = false,
  onInlineOpenChange,
  onCreated,
}: AddSupplierDialogProps) {
  const { hasPermission, isAdmin } = useAuth();
  const { toast } = useToast();
  const { showError, ErrorModalComponent } = useErrorModal();
  const [localOpen, setLocalOpen] = useState(false);
  const [addBaseOpen, setAddBaseOpen] = useState(false);
  const defaultBasisPriceEntry = (): BasisPriceEntry => ({ servicePrice: "", pvkjPrice: "", agentFee: "", otherServiceType: "", otherServiceValue: "", otherServiceName: "", otherServiceQuantity: "" });
  const [basisPricesMap, setBasisPricesMap] = useState<Record<string, BasisPriceEntry>>({});
  const [newlyAddedBasisIndex, setNewlyAddedBasisIndex] = useState<number | null>(null);
  const newBasisRef = useRef<HTMLDivElement | null>(null);

  const open = isInline ? inlineOpen : localOpen;
  const setOpen = isInline ? onInlineOpenChange || setLocalOpen : setLocalOpen;

  const { data: allWarehouses = [] } = useQuery<WarehouseType[]>({
    queryKey: ["/api/warehouses"],
    enabled: open,
  });

  const form = useForm<SupplierFormData>({
    resolver: zodResolver(editItem ? supplierEditFormSchema : supplierFormSchema),
    defaultValues: {
      name: "",
      fullName: "",
      iata: "",
      inn: "",
      id1c: "",
      description: "",
      baseIds: [""],
      warehouseLinkMode: "none",
      linkedWarehouseId: "",
      newWarehouseName: "",
      newWarehouseStorageCost: "",
      hasSpecialConditions: false,
      specialConditions: "",
      specialConditionsExpiresAt: null,
      isIntermediary: false,
      isForeign: false,
      withVAT: false,
      isActive: true,
    },
  });

  const { fields, append, remove } = (useFieldArray as any)({
    control: form.control,
    name: "baseIds" as any,
  });

  useEffect(() => {
    if (fields.length === 0) {
      append("" as never);
    }
  }, [fields.length, append]);

  useEffect(() => {
    if (newlyAddedBasisIndex !== null && newBasisRef.current) {
      newBasisRef.current.scrollIntoView({ behavior: "smooth", block: "nearest" });
      const timer = setTimeout(() => setNewlyAddedBasisIndex(null), 3000);
      return () => clearTimeout(timer);
    }
  }, [newlyAddedBasisIndex, fields.length]);

  const warehouseLinkMode = form.watch("warehouseLinkMode");
  const isForeign = form.watch("isForeign");
  const hasSpecialConditions = form.watch("hasSpecialConditions");
  const watchedBaseIds = form.watch("baseIds");

  // Filter warehouses: unlinked ones + currently linked one (for edit)
  const freeWarehouses = allWarehouses.filter(
    (w) => !w.supplierId || (editItem && w.supplierId === editItem.id)
  );

  const createMutation = useMutation({
    mutationFn: async ({ values: data, confirmGroupUpdate }: { values: SupplierFormData; confirmGroupUpdate: boolean }) => {
      const endpoint = editItem
        ? `/api/suppliers/${editItem.id}`
        : "/api/suppliers";
      const filteredBaseIds = data.baseIds.filter(
        (id) => id && id.trim() !== "",
      );
      const basisPricesArray = filteredBaseIds.map((basisId) => {
        const entry = basisPricesMap[basisId] || defaultBasisPriceEntry();
        return {
          basisId,
          servicePricePerTonne: formTonnesRateToNumber(entry.servicePrice),
          pvkjPricePerTonne: formTonnesRateToNumber(entry.pvkjPrice),
          agentFeePerTonne: formTonnesRateToNumber(entry.agentFee),
          otherServiceType: entry.otherServiceType || null,
          otherServiceValue: entry.otherServiceValue ? entry.otherServiceValue : null,
          otherServiceName: entry.otherServiceName || null,
          otherServiceQuantity: entry.otherServiceQuantity ? entry.otherServiceQuantity : null,
        };
      });

      // Build warehouse action
      let warehouseAction: string | undefined;
      let warehouseIdParam: string | undefined;
      let newWarehouseData: any;

      if (data.warehouseLinkMode === "existing" && data.linkedWarehouseId) {
        // Check if we're re-linking to the same warehouse (no action needed) vs a new one
        const currentWarehouseId = (editItem as any)?.warehouseId;
        if (data.linkedWarehouseId !== currentWarehouseId) {
          warehouseAction = "link";
          warehouseIdParam = data.linkedWarehouseId;
        }
      } else if (data.warehouseLinkMode === "create") {
        warehouseAction = "create";
        newWarehouseData = {
          name: data.newWarehouseName || data.name,
          baseIds: filteredBaseIds,
          storageCost: data.newWarehouseStorageCost || null,
        };
      } else if (data.warehouseLinkMode === "none") {
        // If previously had a warehouse, unlink it
        if ((editItem as any)?.warehouseId) {
          warehouseAction = "unlink";
        }
      }

      const payload = {
        name: data.name,
        fullName: data.fullName || null,
        iata: data.iata || null,
        inn: data.inn || null,
        description: data.description,
        baseIds: filteredBaseIds.length > 0 ? filteredBaseIds : null,
        basisPrices: basisPricesArray,
        isWarehouse: data.warehouseLinkMode !== "none",
        hasSpecialConditions: data.hasSpecialConditions,
        specialConditions: data.hasSpecialConditions ? (data.specialConditions || null) : null,
        specialConditionsExpiresAt: data.hasSpecialConditions && data.specialConditionsExpiresAt
          ? format(data.specialConditionsExpiresAt, "yyyy-MM-dd")
          : null,
        isIntermediary: data.isIntermediary,
        isForeign: data.isForeign,
        withVAT: data.isForeign ? data.withVAT : false,
        isActive: data.isActive,
        ...(warehouseAction && { warehouseAction }),
        ...(warehouseIdParam && { warehouseId: warehouseIdParam }),
        ...(newWarehouseData && { newWarehouseData }),
      };

      const res = await apiRequest(
        editItem ? "PATCH" : "POST",
        endpoint,
        payload,
      );
      const entity = await res.json();
      const currentId = ((editItem as any)?.integration1cId ?? editItem?.external1cId ?? "").trim();
      const requestedId = data.id1c?.trim() ?? "";
      let linkError: string | null = null;
      if (isAdmin && (editItem ? requestedId !== currentId : Boolean(requestedId))) {
        try {
          await apiRequest("POST", `/api/admin/integrations/1c/counterparty-links/supplier/${entity.id}`, {
            id1c: requestedId || null,
            confirmGroupUpdate,
          });
        } catch (error) {
          linkError = error instanceof Error ? error.message : "Не удалось сохранить ID 1С";
        }
      }
      return { ...entity, linkError };
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/suppliers"] });
      if (editItem && isAdmin) {
        queryClient.invalidateQueries({
          queryKey: [`/api/admin/integrations/1c/counterparty-links/supplier/${editItem.id}/history`],
        });
      }
      queryClient.invalidateQueries({ queryKey: ["/api/warehouses"] });
      queryClient.invalidateQueries({ queryKey: ["/api/storage-cards/advances"] });
      toast({
        title: editItem ? "Поставщик обновлен" : "Поставщик добавлен",
        description: data?.linkError
          ? `Карточка сохранена, но ID 1С не изменён: ${data.linkError}`
          : editItem
            ? "Изменения сохранены"
            : "Новый поставщик сохранен в справочнике",
      });
      form.reset({
        name: "",
        fullName: "",
        iata: "",
        inn: "",
        id1c: "",
        description: "",
        baseIds: [""],
        warehouseLinkMode: "none",
        linkedWarehouseId: "",
        newWarehouseName: "",
        newWarehouseStorageCost: "",
        hasSpecialConditions: false,
        specialConditions: "",
        specialConditionsExpiresAt: null,
        isIntermediary: false,
        isForeign: false,
        withVAT: false,
        isActive: true,
      });
      setBasisPricesMap({});
      setOpen(false);
      if (onCreated && data?.id) {
        onCreated(data.id);
      }
      if (onEditComplete) {
        onEditComplete();
      }
    },
    onError: (error: Error) => {
      showError(error.message);
    },
  });

  useEffect(() => {
    if (editItem) {
      setOpen(true);
      const baseIdsArray =
        editItem.baseIds && editItem.baseIds.length > 0
          ? editItem.baseIds
          : [""];

      const existingWarehouseId = (editItem as any).warehouseId;
      form.reset({
        name: editItem.name,
        fullName: editItem.fullName || "",
        iata: editItem.iata || "",
        inn: (editItem as any).inn || "",
        id1c: (editItem as any).integration1cId ?? editItem.external1cId ?? "",
        description: editItem.description || "",
        baseIds: baseIdsArray,
        warehouseLinkMode: existingWarehouseId ? "existing" : "none",
        linkedWarehouseId: existingWarehouseId || "",
        newWarehouseName: editItem.name,
        newWarehouseStorageCost: "",
        hasSpecialConditions: editItem.hasSpecialConditions || false,
        specialConditions: editItem.specialConditions || "",
        specialConditionsExpiresAt: editItem.specialConditionsExpiresAt
          ? parseISO(editItem.specialConditionsExpiresAt)
          : null,
        isIntermediary: editItem.isIntermediary || false,
        isForeign: editItem.isForeign || false,
        withVAT: editItem.withVAT || false,
        isActive: editItem.isActive ?? false,
      });
      const pricesMap: Record<string, BasisPriceEntry> = {};
      if (editItem.basisPrices && Array.isArray(editItem.basisPrices)) {
        editItem.basisPrices.forEach((bp: { basisId: string; servicePricePerTonne?: string | null; pvkjPricePerTonne?: string | null; agentFeePerTonne?: string | null; otherServiceType?: string | null; otherServiceValue?: string | null }) => {
          pricesMap[bp.basisId] = {
            servicePrice: storedBasisRateToFormTonnes(bp.servicePricePerTonne),
            pvkjPrice: storedBasisRateToFormTonnes(bp.pvkjPricePerTonne),
            agentFee: storedBasisRateToFormTonnes(bp.agentFeePerTonne),
            otherServiceType: bp.otherServiceType || "",
            otherServiceValue: bp.otherServiceValue || "",
            otherServiceName: (bp as any).otherServiceName || "",
            otherServiceQuantity: (bp as any).otherServiceQuantity || "",
          };
        });
      }
      setBasisPricesMap(pricesMap);
    }
  }, [editItem, form]);

  // When supplier name changes, update the default new warehouse name
  const watchedName = form.watch("name");
  useEffect(() => {
    if (!editItem) {
      form.setValue("newWarehouseName", watchedName);
    }
  }, [watchedName, editItem, form]);

  const handleOpenChange = (isOpen: boolean) => {
    setOpen(isOpen);
    if (!isOpen) {
      form.reset({
        name: "",
        fullName: "",
        iata: "",
        inn: "",
        id1c: "",
        description: "",
        baseIds: [""],
        warehouseLinkMode: "none",
        linkedWarehouseId: "",
        newWarehouseName: "",
        newWarehouseStorageCost: "",
        hasSpecialConditions: false,
        specialConditions: "",
        specialConditionsExpiresAt: null,
        isIntermediary: false,
        isForeign: false,
        withVAT: false,
        isActive: true,
      });
      setBasisPricesMap({});
      if (onEditComplete) {
        onEditComplete();
      }
    }
  };

  const suppTitle = editItem ? "Редактирование поставщика" : "Новый поставщик";
  const { isMinimized, MinimizeButton, MinimizedBar } = useMinimizableDialog({ title: suppTitle, onClose: () => handleOpenChange(false) });

  return (
    <>
    <MinimizableDialog isMinimized={isMinimized} open={open} onOpenChange={handleOpenChange}>
      {!isInline && showCreateTrigger && (
        <DialogTrigger asChild>
          <Button size="sm" data-testid="button-add-supplier">
            <Plus className="mr-2 h-4 w-4" />
            Добавить
          </Button>
        </DialogTrigger>
      )}
      <MinimizableDialogContent isMinimized={isMinimized} className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-start justify-between gap-2">
            <DialogTitle>{suppTitle}</DialogTitle>
            <div className="shrink-0 mt-[-4px]">{MinimizeButton}</div>
          </div>
          <DialogDescription>
            {editItem
              ? "Изменение записи в справочнике"
              : "Добавление нового поставщика"}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              e.stopPropagation();
              form.handleSubmit((data) => {
                const currentId = ((editItem as any)?.integration1cId ?? editItem?.external1cId ?? "").trim();
                const requestedId = data.id1c?.trim() ?? "";
                const confirmGroupUpdate = Boolean(isAdmin && editItem?.integrationMappingId && requestedId && requestedId !== currentId);
                if (confirmGroupUpdate && !window.confirm("Этот ID используется всей общей группой. Изменить его для всех связанных карточек?")) return;
                createMutation.mutate({ values: data, confirmGroupUpdate });
              })(e);
            }}
            className="space-y-4"
          >
            <div className="flex gap-3">
              <div className="flex-[3]">
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Название</FormLabel>
                      <FormControl>
                        <Input
                          placeholder="Сокращенное название"
                          data-testid="input-supplier-name"
                          disabled={Boolean(editItem?.external1cId || editItem?.integrationMappingId) && !isAdmin}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
              <div className="flex-1">
                <FormField
                  control={form.control}
                  name="iata"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Код IATA</FormLabel>
                      <FormControl>
                        <Input
                          placeholder="IATA"
                          data-testid="input-supplier-iata"
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </div>

            <FormField
              control={form.control}
              name="fullName"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Полное название</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="Полное название"
                      data-testid="input-supplier-fullname"
                      disabled={Boolean(editItem?.external1cId || editItem?.integrationMappingId) && !isAdmin}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="inn"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>ИНН</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="ИНН организации"
                      data-testid="input-supplier-inn"
                      disabled={Boolean(editItem?.external1cId || editItem?.integrationMappingId) && !isAdmin}
                      {...field}
                      value={field.value ?? ""}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {isAdmin && (
              <FormField
                control={form.control}
                name="id1c"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>ID 1С</FormLabel>
                    <FormControl>
                      <Input placeholder="UUID объекта в 1С" data-testid="input-supplier-id-1c" {...field} />
                    </FormControl>
                    <FormMessage />
                    {Boolean(editItem?.integrationMappingId) && (
                      <p className="text-xs text-muted-foreground">Это общая связь: изменение ID затронет все карточки группы.</p>
                    )}
                  </FormItem>
                )}
              />
            )}
            {isAdmin && editItem && (
              <CounterpartyLinkHistory
                type="supplier"
                entityId={editItem.id}
                enabled={open}
              />
            )}

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <FormLabel>Базисы</FormLabel>
                <div className="flex items-center gap-2">
                  {hasPermission("directories", "create") && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setAddBaseOpen(true)}
                      data-testid="button-add-base-inline"
                    >
                      <Plus className="h-4 w-4 mr-1" />
                      Создать новый
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const newIndex = fields.length;
                      append("");
                      setNewlyAddedBasisIndex(newIndex);
                    }}
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
              </div>
              {fields.map((field: any, index: number) => {
                const currentBasisId = form.watch(`baseIds.${index}`) || "";
                const basisPrices = basisPricesMap[currentBasisId] || defaultBasisPriceEntry();
                return (
                <div
                  key={field.id}
                  ref={index === newlyAddedBasisIndex ? newBasisRef : undefined}
                  className={cn(
                    "border rounded-md p-3 space-y-2 transition-all duration-300",
                    index === newlyAddedBasisIndex && "ring-2 ring-primary border-primary bg-primary/5",
                  )}
                >
                  <div className="flex gap-2 items-center">
                    <div className="flex-1 min-w-0">
                      <Combobox
                        options={(bases || []).map((b) => ({
                          value: b.id,
                          label: b.name,
                          render: (
                            <div className="flex items-center gap-2">
                              {b.name}
                              <BaseTypeBadge type={b.baseType} />
                            </div>
                          ),
                        }))}
                        value={currentBasisId}
                        onValueChange={(value) =>
                          form.setValue(`baseIds.${index}`, value)
                        }
                        placeholder="Выберите базис"
                        className="w-full"
                        dataTestId={`select-base-${index}`}
                      />
                      {form.formState.errors.baseIds?.[index] && (
                        <p className="text-sm text-destructive mt-1">
                          {form.formState.errors.baseIds[index]?.message}
                        </p>
                      )}
                    </div>
                    {fields.length > 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => remove(index)}
                        className="shrink-0"
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                  {currentBasisId && (
                    <div className="space-y-2">
                      <div className="grid grid-cols-3 gap-2">
                        <div className="space-y-1">
                          <label className="text-xs text-muted-foreground">Услуга (₽/т)</label>
                          <Input
                            placeholder="0.00"
                            type="number"
                            min="0"
                            step="0.01"
                            value={basisPrices.servicePrice}
                            onChange={(e) => setBasisPricesMap(prev => ({
                              ...prev,
                              [currentBasisId]: { ...basisPrices, servicePrice: e.target.value }
                            }))}
                            data-testid={`input-service-price-${index}`}
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs text-muted-foreground">ПВКЖ (₽/т)</label>
                          <Input
                            placeholder="0.00"
                            type="number"
                            min="0"
                            step="0.01"
                            value={basisPrices.pvkjPrice}
                            onChange={(e) => setBasisPricesMap(prev => ({
                              ...prev,
                              [currentBasisId]: { ...basisPrices, pvkjPrice: e.target.value }
                            }))}
                            data-testid={`input-pvkj-price-${index}`}
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs text-muted-foreground">Агентские (₽/т)</label>
                          <Input
                            placeholder="0.00"
                            type="number"
                            min="0"
                            step="0.01"
                            value={basisPrices.agentFee}
                            onChange={(e) => setBasisPricesMap(prev => ({
                              ...prev,
                              [currentBasisId]: { ...basisPrices, agentFee: e.target.value }
                            }))}
                            data-testid={`input-agent-fee-${index}`}
                          />
                        </div>
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs text-muted-foreground">Прочие услуги</label>
                        <div className="flex gap-2 flex-wrap">
                          <Input
                            placeholder="Название услуги"
                            value={basisPrices.otherServiceName}
                            onChange={(e) => setBasisPricesMap(prev => ({
                              ...prev,
                              [currentBasisId]: { ...basisPrices, otherServiceName: e.target.value }
                            }))}
                            className="w-40"
                            data-testid={`input-other-service-name-${index}`}
                          />
                          <Select
                            value={basisPrices.otherServiceType || ""}
                            onValueChange={(val) => setBasisPricesMap(prev => ({
                              ...prev,
                              [currentBasisId]: { ...basisPrices, otherServiceType: val, otherServiceValue: "", otherServiceQuantity: "" }
                            }))}
                          >
                            <SelectTrigger className="w-44" data-testid={`select-other-service-type-${index}`}>
                              <SelectValue placeholder="Тип (не указан)" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="royalty_per_ton">Роялти с тонны</SelectItem>
                              <SelectItem value="percent_of_amount">Процент от суммы</SelectItem>
                              <SelectItem value="fixed">Фиксированная сумма</SelectItem>
                            </SelectContent>
                          </Select>
                          {basisPrices.otherServiceType && (
                            <Input
                              placeholder={
                                basisPrices.otherServiceType === "royalty_per_ton"
                                  ? "₽ / тонну"
                                  : basisPrices.otherServiceType === "percent_of_amount"
                                  ? "% от суммы"
                                  : "Фикс. сумма (₽)"
                              }
                              type="number"
                              min="0"
                              step="0.01"
                              value={basisPrices.otherServiceValue}
                              onChange={(e) => setBasisPricesMap(prev => ({
                                ...prev,
                                [currentBasisId]: { ...basisPrices, otherServiceValue: e.target.value }
                              }))}
                              className="w-32"
                              data-testid={`input-other-service-value-${index}`}
                            />
                          )}
                          {basisPrices.otherServiceType === "fixed" && (
                            <Input
                              placeholder="Кол-во (шт)"
                              type="number"
                              min="1"
                              step="1"
                              value={basisPrices.otherServiceQuantity}
                              onChange={(e) => setBasisPricesMap(prev => ({
                                ...prev,
                                [currentBasisId]: { ...basisPrices, otherServiceQuantity: e.target.value }
                              }))}
                              className="w-28"
                              data-testid={`input-other-service-quantity-${index}`}
                            />
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
                );
              })}
              {form.formState.errors.baseIds &&
                !Array.isArray(form.formState.errors.baseIds) && (
                  <p className="text-sm text-destructive">
                    {form.formState.errors.baseIds.message}
                  </p>
                )}
            </div>

            <div className="flex gap-4 items-center">
              <FormField
                control={form.control}
                name="isIntermediary"
                render={({ field }) => (
                  <FormItem className="flex items-center gap-2 space-y-0">
                    <FormControl>
                      <Switch
                        checked={field.value}
                        onCheckedChange={field.onChange}
                        data-testid="switch-is-intermediary"
                      />
                    </FormControl>
                    <FormLabel className="font-normal cursor-pointer text-sm">
                      Посредник
                    </FormLabel>
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="isForeign"
                render={({ field }) => (
                  <FormItem className="flex items-center gap-2 space-y-0">
                    <FormControl>
                      <Switch
                        checked={field.value}
                        onCheckedChange={field.onChange}
                        data-testid="switch-is-foreign"
                      />
                    </FormControl>
                    <FormLabel className="font-normal cursor-pointer text-sm">
                      Зарубеж
                    </FormLabel>
                  </FormItem>
                )}
              />
              {isForeign && (
                <FormField
                  control={form.control}
                  name="withVAT"
                  render={({ field }) => (
                    <FormItem className="flex items-center gap-2 space-y-0">
                      <FormControl>
                        <Switch
                          checked={field.value}
                          onCheckedChange={field.onChange}
                          data-testid="switch-with-vat"
                        />
                      </FormControl>
                      <FormLabel className="font-normal cursor-pointer text-sm">
                        с/без НДС
                      </FormLabel>
                    </FormItem>
                  )}
                />
              )}
            </div>

            {/* Warehouse linking section */}
            <div className="space-y-3 border rounded-md p-3">
              <div className="flex items-center gap-2">
                <Warehouse className="h-4 w-4 text-muted-foreground" />
                <span className="text-sm font-medium">Связанный склад</span>
              </div>
              <FormField
                control={form.control}
                name="warehouseLinkMode"
                render={({ field }) => (
                  <FormItem>
                    <Select
                      value={field.value}
                      onValueChange={(val) => {
                        field.onChange(val);
                        if (val === "create") {
                          const currentName = form.getValues("name");
                          form.setValue("newWarehouseName", currentName || "");
                        }
                      }}
                    >
                      <FormControl>
                        <SelectTrigger data-testid="select-warehouse-link-mode">
                          <SelectValue placeholder="Выберите режим" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="none">Без склада</SelectItem>
                        <SelectItem value="existing">Привязать существующий склад</SelectItem>
                        <SelectItem value="create">Создать новый склад</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {warehouseLinkMode === "existing" && (
                <FormField
                  control={form.control}
                  name="linkedWarehouseId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-sm">Склад</FormLabel>
                      <FormControl>
                        <Combobox
                          options={freeWarehouses.map((w) => ({
                            value: w.id,
                            label: w.name,
                          }))}
                          value={field.value || ""}
                          onValueChange={field.onChange}
                          placeholder="Выберите склад"
                          className="w-full"
                          dataTestId="select-linked-warehouse"
                        />
                      </FormControl>
                      <FormMessage />
                      {freeWarehouses.length === 0 && (
                        <p className="text-xs text-muted-foreground mt-1">
                          Нет свободных складов (все привязаны к другим поставщикам)
                        </p>
                      )}
                    </FormItem>
                  )}
                />
              )}

              {warehouseLinkMode === "create" && (
                <div className="space-y-3 bg-muted/30 rounded-md p-3">
                  <p className="text-xs text-muted-foreground font-medium">Данные нового склада</p>
                  <FormField
                    control={form.control}
                    name="newWarehouseName"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-sm">Название склада</FormLabel>
                        <FormControl>
                          <Input
                            placeholder="Название склада"
                            data-testid="input-new-warehouse-name"
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="newWarehouseStorageCost"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-sm">Стоимость хранения (₽/т)</FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            min="0"
                            step="0.000001"
                            placeholder="0.000000"
                            data-testid="input-new-warehouse-storage-cost"
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <p className="text-xs text-muted-foreground">
                    Базисы нового склада будут совпадать с базисами поставщика.
                    Все остальные настройки можно изменить после создания.
                  </p>
                </div>
              )}
            </div>

            <div className="space-y-3">
              <FormField
                control={form.control}
                name="hasSpecialConditions"
                render={({ field }) => (
                  <FormItem className="flex items-center gap-2 space-y-0">
                    <FormControl>
                      <Switch
                        checked={field.value}
                        onCheckedChange={field.onChange}
                        data-testid="switch-supplier-special-conditions"
                      />
                    </FormControl>
                    <FormLabel className="font-normal cursor-pointer text-sm">
                      Особые условия
                    </FormLabel>
                  </FormItem>
                )}
              />

              {hasSpecialConditions && (
                <div className="space-y-3 rounded-md border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-600 p-3">
                  <FormField
                    control={form.control}
                    name="specialConditions"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-sm">Текст особых условий</FormLabel>
                        <FormControl>
                          <Textarea
                            placeholder="Введите особые условия или важную информацию по контрагенту..."
                            className="resize-none"
                            rows={3}
                            data-testid="input-supplier-special-conditions"
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="specialConditionsExpiresAt"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-sm">Действует до (необязательно)</FormLabel>
                        <FormControl>
                          <DateInput
                            value={field.value ?? undefined}
                            onChange={(d) => field.onChange(d ?? null)}
                            data-testid="input-supplier-special-conditions-expires"
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              )}
            </div>

            <FormField
              control={form.control}
              name="description"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Описание</FormLabel>
                  <FormControl>
                    <Textarea
                      placeholder="Дополнительная информация..."
                      className="resize-none"
                      data-testid="input-supplier-description"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="flex justify-end gap-4 pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => handleOpenChange(false)}
              >
                Отмена
              </Button>
              <Button
                type="submit"
                disabled={createMutation.isPending}
                data-testid="button-save-supplier"
                onClick={(e) => e.stopPropagation()}
              >
                {createMutation.isPending ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Сохранение...
                  </>
                ) : editItem ? (
                  "Сохранить"
                ) : (
                  "Создать"
                )}
              </Button>
            </div>
          </form>
        </Form>

        <AddBaseDialog
          isInline
          inlineOpen={addBaseOpen}
          onInlineOpenChange={setAddBaseOpen}
        />
      </MinimizableDialogContent>
    <ErrorModalComponent />
    </MinimizableDialog>
    {MinimizedBar}
    </>
  );
}
