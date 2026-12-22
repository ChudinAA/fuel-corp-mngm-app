
import React, { useState } from "react";
import { Combobox } from "@/components/ui/combobox";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useForm, useFieldArray } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Dialog, MinimizableDialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, MinimizableDialogContent } from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Plus, Loader2, X, Building2, Globe2, Users } from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useErrorModal } from "@/hooks/use-error-modal";
import { useMinimizableDialog } from "@/hooks/use-minimizable-dialog";
import type { Base, Supplier } from "@shared/schema";
import { EQUIPMENT_TYPE, WAREHOUSE_1C_TYPE, WAREHOUSE_1C_TYPE_LABEL } from "@shared/constants";
import { newWarehouseFormSchema } from "../schemas";
import type {
  NewWarehouseFormValues,
  WarehouseWithTonnes,
} from "../types";
import { BaseTypeBadge } from "@/components/base-type-badge";
import { useAuth } from "@/hooks/use-auth";
import { AddBaseDialog } from "@/pages/directories/bases-dialog";

interface AddWarehouseDialogProps {
  warehouseToEdit: WarehouseWithTonnes | null;
  onSave: () => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

const SERVICE_TYPE_OPTIONS = [
  { value: "royalty_per_ton", label: "Роялти с тонны" },
  { value: "percent_of_amount", label: "Процент от суммы" },
  { value: "fixed", label: "Фиксированная сумма" },
];

const SERVICE_TYPE_PLACEHOLDER: Record<string, string> = {
  royalty_per_ton: "₽ / тонну",
  percent_of_amount: "% от суммы",
  fixed: "Фикс. сумма (₽)",
};

export function AddWarehouseDialog({ 
  warehouseToEdit, 
  onSave, 
  open: externalOpen, 
  onOpenChange: externalOnOpenChange 
}: AddWarehouseDialogProps) {

  const { hasPermission, isAdmin } = useAuth();
  const { toast } = useToast();
  const { showError, ErrorModalComponent } = useErrorModal();
  const [internalOpen, setInternalOpen] = useState(false);
  const [addBaseOpen, setAddBaseOpen] = useState(false);

  const open = externalOpen !== undefined ? externalOpen : internalOpen;
  const setOpen = externalOnOpenChange || setInternalOpen;

  const isEditing = !!warehouseToEdit;

  const { data: bases } = useQuery<Base[]>({
    queryKey: ["/api/bases"],
  });

  const { data: allSuppliers = [] } = useQuery<Supplier[]>({
    queryKey: ["/api/suppliers"],
    enabled: open,
  });
  const { data: vatRates = [] } = useQuery<Array<{ id: string; name: string; rate: string }>>({
    queryKey: ["/api/vat-rates"],
    enabled: open && isAdmin,
  });

  const allBases = (bases?.map((b) => ({ id: b.id, name: b.name, baseType: b.baseType })) || [])
    .sort((a: any, b: any) => a.name.localeCompare(b.name));

  // Filter suppliers: unlinked ones + currently linked one (for edit)
  const freeSuppliers = allSuppliers.filter(
    (s) => !s.warehouseId || (warehouseToEdit && s.warehouseId === warehouseToEdit.id)
  );

  const form = useForm<NewWarehouseFormValues>({
    resolver: zodResolver(newWarehouseFormSchema),
    defaultValues: {
      name: "",
      webName: "",
      id1c: "",
      warehouseType: "",
      vatRateId: "",
      responsiblePersonName: "",
      responsiblePersonPosition: "",
      bases: [{ baseId: "" }],
      storageCost: "",
      supplierLinkMode: "none",
      linkedSupplierId: "",
      newSupplierName: "",
      newSupplierFullName: "",
      newSupplierInn: "",
      isBase: false,
      isExport: false,
      services: [],
    },
  });

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "bases",
  });

  const {
    fields: serviceFields,
    append: appendService,
    remove: removeService,
  } = useFieldArray({
    control: form.control,
    name: "services",
  });

  const supplierLinkMode = form.watch("supplierLinkMode");

  React.useEffect(() => {
    if (warehouseToEdit) {
      const basesList = warehouseToEdit.baseIds && warehouseToEdit.baseIds.length > 0 
        ? warehouseToEdit.baseIds.map(id => ({ baseId: id }))
        : [{ baseId: "" }];
      
      const existingSupplierId = warehouseToEdit.supplierId;
      form.reset({
        name: warehouseToEdit.name,
        webName: warehouseToEdit.webName || warehouseToEdit.name,
        id1c: warehouseToEdit.id1c || "",
        warehouseType: warehouseToEdit.warehouseType || "",
        vatRateId: warehouseToEdit.vatRateId || "",
        responsiblePersonName: warehouseToEdit.responsiblePersonName || "",
        responsiblePersonPosition: warehouseToEdit.responsiblePersonPosition || "",
        bases: basesList,
        storageCost: warehouseToEdit.storageCost || "",
        supplierLinkMode: existingSupplierId ? "existing" : "none",
        linkedSupplierId: existingSupplierId || "",
        newSupplierName: warehouseToEdit.name,
        newSupplierFullName: "",
        newSupplierInn: "",
        isBase: warehouseToEdit.equipmentType === EQUIPMENT_TYPE.LIK,
        isExport: warehouseToEdit.isExport ?? false,
        services: (warehouseToEdit.services || []).map(s => ({
          serviceName: s.serviceName || "",
          serviceType: s.serviceType,
          serviceValue: s.serviceValue,
        })),
      });
    } else {
      form.reset({
        name: "",
        webName: "",
        id1c: "",
        warehouseType: "",
        vatRateId: "",
        responsiblePersonName: "",
        responsiblePersonPosition: "",
        bases: [{ baseId: "" }],
        storageCost: "",
        supplierLinkMode: "none",
        linkedSupplierId: "",
        newSupplierName: "",
        newSupplierFullName: "",
        newSupplierInn: "",
        isBase: false,
        isExport: false,
        services: [],
      });
    }
  }, [warehouseToEdit, form]);

  // When warehouse name changes, update default new supplier name
  const watchedName = form.watch("webName");
  React.useEffect(() => {
    if (!warehouseToEdit) {
      form.setValue("newSupplierName", watchedName);
    }
  }, [watchedName, warehouseToEdit, form]);

  const mutation = useMutation({
    mutationFn: async (data: NewWarehouseFormValues) => {
      // Build supplier action
      let supplierActionPayload: any = {};
      const currentSupplierId = warehouseToEdit?.supplierId;

      if (data.supplierLinkMode === "existing" && data.linkedSupplierId) {
        if (data.linkedSupplierId !== currentSupplierId) {
          // Поставщик изменился — переключаем на нового
          supplierActionPayload = {
            supplierLinkMode: "link",
            linkedSupplierId: data.linkedSupplierId,
          };
        } else {
          // Поставщик не изменился — всё равно сообщаем бэку текущее значение,
          // чтобы аудит не показывал ложное изменение supplierId.
          supplierActionPayload = {
            supplierLinkMode: "existing",
            linkedSupplierId: data.linkedSupplierId,
          };
        }
      } else if (data.supplierLinkMode === "create") {
        supplierActionPayload = {
          supplierLinkMode: "create",
          newSupplierData: {
            name: data.newSupplierName || data.name,
            fullName: data.newSupplierFullName || null,
            inn: data.newSupplierInn || null,
          },
        };
      } else if (data.supplierLinkMode === "none" && currentSupplierId) {
        supplierActionPayload = { supplierLinkMode: "unlink" };
      }

      const payload = {
        name: isEditing ? warehouseToEdit?.name : data.webName,
        webName: data.webName.trim(),
        warehouseType: data.warehouseType || null,
        ...(isEditing ? { vatRateId: data.vatRateId || null } : {}),
        responsiblePersonName: data.warehouseType === WAREHOUSE_1C_TYPE.STATIONARY
          ? data.responsiblePersonName?.trim() || null
          : null,
        responsiblePersonPosition: data.warehouseType === WAREHOUSE_1C_TYPE.STATIONARY
          ? data.responsiblePersonPosition?.trim() || null
          : null,
        ...(isAdmin ? { id1c: data.id1c?.trim() || null } : {}),
        bases: data.bases,
        baseIds: data.bases.map(b => b.baseId),
        ...(data.storageCost && { storageCost: data.storageCost }),
        equipmentType: data.isBase ? EQUIPMENT_TYPE.LIK : EQUIPMENT_TYPE.COMMON,
        isExport: data.isExport,
        services: data.services.map(s => ({
          serviceName: s.serviceName || null,
          serviceType: s.serviceType,
          serviceValue: String(s.serviceValue),
        })),
        ...supplierActionPayload,
      };
      const url = isEditing ? `/api/warehouses/${warehouseToEdit?.id}` : "/api/warehouses";
      const method = isEditing ? "PATCH" : "POST";
      const res = await apiRequest(method, url, payload);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/warehouses"] });
      queryClient.invalidateQueries({ queryKey: ["/api/suppliers"] });
      queryClient.invalidateQueries({ queryKey: ["/api/refueling"] });
      toast({ 
        title: isEditing ? "Склад обновлен" : "Склад создан", 
        description: isEditing 
          ? "Информация о складе успешно изменена" 
          : "Новый склад успешно добавлен" 
      });
      form.reset();
      setOpen(false);
      onSave();
    },
    onError: (error: Error) => {
      showError(error);
    },
  });

  const warehouseTitle = isEditing ? "Редактирование склада" : "Новый склад";
  const { isMinimized, MinimizeButton, MinimizedBar } = useMinimizableDialog({ title: warehouseTitle, onClose: () => setOpen(false) });
  return (
    <>
      {MinimizedBar}
    <MinimizableDialog isMinimized={isMinimized} open={open} onOpenChange={setOpen}>
      <MinimizableDialogContent isMinimized={isMinimized} className="max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-start justify-between gap-2">
            <div>
              <DialogTitle>{warehouseTitle}</DialogTitle>
              <DialogDescription>
                {isEditing 
                  ? "Изменение информации о складе" 
                  : "Добавление нового склада в систему"}
              </DialogDescription>
            </div>
            <div className="shrink-0 mt-[-4px]">{MinimizeButton}</div>
          </div>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit((data) => mutation.mutate(data))} className="space-y-4">
            {isEditing && <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Название 1С</FormLabel>
                  <FormControl>
                    <Input 
                      placeholder="Название, полученное из 1С"
                      data-testid="input-warehouse-name-1c"
                      readOnly
                      {...field} 
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />}
            <FormField
              control={form.control}
              name="webName"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Название Веб</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="Название склада в приложении"
                      data-testid="input-warehouse-web-name"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="warehouseType"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Тип склада</FormLabel>
                  <Select
                    value={field.value || "none"}
                    onValueChange={(value) => {
                      const nextValue = value === "none" ? "" : value;
                      field.onChange(nextValue);
                      if (nextValue !== WAREHOUSE_1C_TYPE.STATIONARY) {
                        form.setValue("responsiblePersonName", "");
                        form.setValue("responsiblePersonPosition", "");
                      }
                    }}
                    disabled={!!warehouseToEdit?.id1c && !isAdmin}
                  >
                    <FormControl>
                      <SelectTrigger data-testid="select-warehouse-1c-type">
                        <SelectValue placeholder="Не указан" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="none">Не указан</SelectItem>
                      {Object.entries(WAREHOUSE_1C_TYPE_LABEL)
                        .map(([value, label]) => (
                          <SelectItem
                            key={value}
                            value={value}
                            disabled={value === WAREHOUSE_1C_TYPE.MOBILE_TANK}
                          >
                            {label}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            {form.watch("warehouseType") === WAREHOUSE_1C_TYPE.STATIONARY && (
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField
                  control={form.control}
                  name="responsiblePersonName"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>ФИО материально-ответств. лица</FormLabel>
                      <FormControl>
                        <Input
                          placeholder="ФИО"
                          disabled={!!warehouseToEdit?.id1c && !isAdmin}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="responsiblePersonPosition"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Должность</FormLabel>
                      <FormControl>
                        <Input
                          placeholder="Должность"
                          disabled={!!warehouseToEdit?.id1c && !isAdmin}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            )}
            {isAdmin && (
              <FormField
                control={form.control}
                name="id1c"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>ID 1С</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="UUID объекта в 1С"
                        data-testid="input-warehouse-id-1c"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
            {isEditing && isAdmin && (
              <FormField
                control={form.control}
                name="vatRateId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Ставка НДС склада</FormLabel>
                    <Select
                      value={field.value || (warehouseToEdit?.vatRateAssigned ? "__no_vat__" : "__unassigned__")}
                      onValueChange={(value) => field.onChange(value === "__unassigned__" ? "" : value)}
                      disabled={!!warehouseToEdit?.vatRateAssigned}
                    >
                      <FormControl>
                        <SelectTrigger data-testid="select-warehouse-vat-rate">
                          <SelectValue placeholder="Ставка не закреплена" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {warehouseToEdit?.vatRateAssigned ? (
                          warehouseToEdit.vatRateId ? (
                            vatRates.some((rate) => rate.id === warehouseToEdit.vatRateId)
                              ? null
                              : (
                                <SelectItem value={warehouseToEdit.vatRateId}>
                                  Ставка НДС: {warehouseToEdit.vatRate}%
                                </SelectItem>
                              )
                          ) : (
                            <SelectItem value="__no_vat__">Без НДС</SelectItem>
                          )
                        ) : (
                          <SelectItem value="__unassigned__">Ставка НДС не закреплена</SelectItem>
                        )}
                        {vatRates.map((rate) => (
                          <SelectItem key={rate.id} value={rate.id}>
                            {rate.name} ({rate.rate}%)
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {warehouseToEdit?.vatRateAssigned && (
                      <p className="text-xs text-muted-foreground">
                        Закреплённую ставку нельзя изменить, чтобы не смешивать НДС в остатках склада.
                      </p>
                    )}
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
            {warehouseToEdit?.supplier1cConflictId && (
              <p role="alert" className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-300">
                В 1С указан другой связанный контрагент. Текущая привязка сохранена. ID контрагента 1С:{" "}
                <code className="select-all">{warehouseToEdit.supplier1cConflictId}</code>
              </p>
            )}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <FormLabel>Базисы поставки</FormLabel>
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
                      const lastField = fields[fields.length - 1];
                      if (lastField && !form.watch(`bases.${fields.length - 1}.baseId`)) {
                        return;
                      }
                      append({ baseId: "" });
                    }}
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
              </div>
              {fields.map((field, index) => (
                <div key={field.id} className="flex gap-2 items-center">
                  <div className="flex-1 min-w-0">
                    <Combobox
                      options={allBases.map((base: any) => ({
                        value: base.id,
                        label: base.name,
                        render: (
                          <div className="flex items-center gap-2">
                            {base.name}
                            <BaseTypeBadge type={base.baseType} />
                          </div>
                        )
                      }))}
                      value={form.watch(`bases.${index}.baseId`) || ""}
                      onValueChange={(value) => form.setValue(`bases.${index}.baseId`, value)}
                      placeholder="Выберите базис"
                      className="w-full"
                      dataTestId={`select-warehouse-basis-${index}`}
                    />
                    {form.formState.errors.bases?.[index]?.baseId && (
                      <p className="text-sm text-destructive mt-1">
                        {form.formState.errors.bases[index]?.baseId?.message}
                      </p>
                    )}
                  </div>
                  {fields.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => remove(index)}
                      className="shrink-0 h-9 w-9"
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              ))}
              {fields.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  Нажмите + для добавления базиса
                </p>
              )}
            </div>

            <FormField
              control={form.control}
              name="storageCost"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Стоимость хранения (₽/т)</FormLabel>
                  <FormControl>
                    <Input 
                      placeholder="Стоимость хранения" 
                      type="number"
                      min="0"
                      step="0.000001"
                      data-testid="input-storage-cost" 
                      {...field} 
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {/* Warehouse Services */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <FormLabel>Услуги склада</FormLabel>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => appendService({ serviceName: "", serviceType: "", serviceValue: "" })}
                  data-testid="button-add-warehouse-service"
                >
                  <Plus className="h-4 w-4 mr-1" />
                  Добавить услугу
                </Button>
              </div>
              {serviceFields.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  Дополнительные услуги не добавлены
                </p>
              )}
              {serviceFields.map((field, index) => {
                const currentType = form.watch(`services.${index}.serviceType`);
                return (
                  <div key={field.id} className="border rounded-md p-3 space-y-2">
                    <div className="flex gap-2 items-start">
                      <div className="flex-1 space-y-1">
                        <label className="text-xs text-muted-foreground">Название услуги</label>
                        <Input
                          placeholder="Например: Роялти ТЗК-1"
                          {...form.register(`services.${index}.serviceName`)}
                          data-testid={`input-service-name-${index}`}
                        />
                      </div>
                      <div className="flex-1 space-y-1">
                        <label className="text-xs text-muted-foreground">Тип услуги</label>
                        <Select
                          value={form.watch(`services.${index}.serviceType`) || ""}
                          onValueChange={(val) => {
                            form.setValue(`services.${index}.serviceType`, val);
                            form.setValue(`services.${index}.serviceValue`, "");
                          }}
                        >
                          <SelectTrigger data-testid={`select-service-type-${index}`}>
                            <SelectValue placeholder="Выберите тип" />
                          </SelectTrigger>
                          <SelectContent>
                            {SERVICE_TYPE_OPTIONS.map((opt) => (
                              <SelectItem key={opt.value} value={opt.value}>
                                {opt.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {form.formState.errors.services?.[index]?.serviceType && (
                          <p className="text-sm text-destructive">
                            {form.formState.errors.services[index]?.serviceType?.message}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex gap-2 items-start">
                      <div className="flex-1 space-y-1">
                        <label className="text-xs text-muted-foreground">Значение</label>
                        <Input
                          placeholder={currentType ? SERVICE_TYPE_PLACEHOLDER[currentType] : "Значение"}
                          type="number"
                          min="0"
                          step="0.000001"
                          {...form.register(`services.${index}.serviceValue`)}
                          data-testid={`input-service-value-${index}`}
                          disabled={!currentType}
                        />
                        {form.formState.errors.services?.[index]?.serviceValue && (
                          <p className="text-sm text-destructive">
                            {form.formState.errors.services[index]?.serviceValue?.message}
                          </p>
                        )}
                      </div>
                      <div className="pt-5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => removeService(index)}
                          className="shrink-0"
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <FormField
              control={form.control}
              name="isExport"
              render={({ field }) => (
                <FormItem className="flex items-center gap-2 space-y-0">
                  <FormControl>
                    <Switch
                      checked={field.value}
                      onCheckedChange={field.onChange}
                      data-testid="switch-is-export"
                    />
                  </FormControl>
                  <div className="flex items-center gap-1">
                    <Globe2 className="h-4 w-4 text-blue-500" />
                    <FormLabel className="font-normal cursor-pointer">
                      Без НДС (экспорт)
                    </FormLabel>
                  </div>
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="isBase"
              render={({ field }) => (
                <FormItem className="flex items-center gap-2 space-y-0">
                  <FormControl>
                    <Switch
                      checked={field.value}
                      onCheckedChange={(checked) => {
                        field.onChange(checked);
                        if (checked && form.getValues("supplierLinkMode") === "none") {
                          form.setValue("supplierLinkMode", "create");
                          const currentName = form.getValues("name");
                          form.setValue("newSupplierName", currentName || "");
                        }
                      }}
                      data-testid="switch-is-base"
                    />
                  </FormControl>
                  <div className="flex items-center gap-1">
                    <Building2 className="h-4 w-4 text-green-500" />
                    <FormLabel className="font-normal cursor-pointer">
                      Сделать склад базовым (Обособленное подразделение)
                    </FormLabel>
                  </div>
                </FormItem>
              )}
            />

            {/* Supplier linking section */}
            <div className="space-y-3 border rounded-md p-3">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-muted-foreground" />
                <span className="text-sm font-medium">Связанный поставщик</span>
              </div>
              <FormField
                control={form.control}
                name="supplierLinkMode"
                render={({ field }) => (
                  <FormItem>
                    <Select
                      value={field.value}
                      onValueChange={(val) => {
                        field.onChange(val);
                        if (val === "create") {
                          const currentName = form.getValues("name");
                          form.setValue("newSupplierName", currentName || "");
                        }
                      }}
                    >
                      <FormControl>
                        <SelectTrigger data-testid="select-supplier-link-mode">
                          <SelectValue placeholder="Выберите режим" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="none">Без поставщика</SelectItem>
                        <SelectItem value="existing">Привязать существующего поставщика</SelectItem>
                        <SelectItem value="create">Создать нового поставщика</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {supplierLinkMode === "existing" && (
                <FormField
                  control={form.control}
                  name="linkedSupplierId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-sm">Поставщик</FormLabel>
                      <FormControl>
                        <Combobox
                          options={freeSuppliers.map((s) => ({
                            value: s.id,
                            label: s.name,
                          }))}
                          value={field.value || ""}
                          onValueChange={field.onChange}
                          placeholder="Выберите поставщика"
                          className="w-full"
                          dataTestId="select-linked-supplier"
                        />
                      </FormControl>
                      <FormMessage />
                      {freeSuppliers.length === 0 && (
                        <p className="text-xs text-muted-foreground mt-1">
                          Нет свободных поставщиков (все привязаны к другим складам)
                        </p>
                      )}
                    </FormItem>
                  )}
                />
              )}

              {supplierLinkMode === "create" && (
                <div className="space-y-3 bg-muted/30 rounded-md p-3">
                  <p className="text-xs text-muted-foreground font-medium">Данные нового поставщика</p>
                  <FormField
                    control={form.control}
                    name="newSupplierName"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-sm">Название</FormLabel>
                        <FormControl>
                          <Input
                            placeholder="Сокращённое название"
                            data-testid="input-new-supplier-name"
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="newSupplierFullName"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-sm">Полное название</FormLabel>
                        <FormControl>
                          <Input
                            placeholder="Полное юридическое название"
                            data-testid="input-new-supplier-fullname"
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="newSupplierInn"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-sm">ИНН</FormLabel>
                        <FormControl>
                          <Input
                            placeholder="ИНН организации"
                            data-testid="input-new-supplier-inn"
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <p className="text-xs text-muted-foreground">
                    Базисы поставщика будут совпадать с базисами склада.
                    Все остальные настройки можно изменить после создания.
                  </p>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-4 pt-4">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Отмена
              </Button>
              <Button type="submit" disabled={mutation.isPending} data-testid="button-save-warehouse">
                {mutation.isPending ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    {isEditing ? "Сохранение..." : "Создание..."}
                  </>
                ) : (
                  isEditing ? "Сохранить" : "Создать"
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
    </MinimizableDialog>
    <ErrorModalComponent />
    </>
  );
}
