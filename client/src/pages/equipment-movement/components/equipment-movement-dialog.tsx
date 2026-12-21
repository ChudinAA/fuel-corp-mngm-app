import { useState, useEffect, useRef } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  EQUIPMENT_MOVEMENT_TYPE,
  EQUIPMENT_TYPE,
  PRODUCT_TYPE,
} from "@shared/constants";
import { format } from "date-fns";
import { ru } from "date-fns/locale";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { getReadableZodError } from "@/lib/form-errors";
import { useToast } from "@/hooks/use-toast";
import { useErrorModal } from "@/hooks/use-error-modal";
import { useMinimizableDialog } from "@/hooks/use-minimizable-dialog";
import { getWarehouseDisplayName } from "@/pages/warehouses/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DateInput } from "@/components/ui/date-input";
import { Plus, Loader2 } from "lucide-react";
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
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Combobox } from "@/components/ui/combobox";
import {
  equipmentMovementFormSchema,
  type EquipmentMovementFormData,
} from "../schemas";
import type { EquipmentMovementDialogProps } from "../types";
import { TonneVolumeSection } from "@/pages/shared/components/tonne-volume-section";
import {
  type EquipmentMovementInputMode,
} from "../unit-calculations";
import { formatPricePerTonne, formatTonnes } from "@shared/units";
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
import { useLikBalance } from "../hooks/use-lik-balance";
import { useLikCalculations } from "../hooks/use-lik-calculations";
import { Equipment } from "@shared/schema";
import { NomenclatureField } from "../../shared/components/nomenclature-field";
import { shouldPreserveLegacyNomenclatureSelection } from "@/pages/shared/utils/nomenclature-selection";

export function EquipmentMovementDialog({
  warehouses,
  editMovement,
  isCopy,
  open,
  onOpenChange,
}: EquipmentMovementDialogProps) {
  const { toast } = useToast();
  const { showError, ErrorModalComponent } = useErrorModal();
  const [inputMode, setInputMode] =
    useState<EquipmentMovementInputMode>("tonnes");
  const isEditing = !!editMovement && !isCopy;
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const initialValuesRef = useRef<EquipmentMovementFormData | null>(null);

  const form = useForm<EquipmentMovementFormData>({
    resolver: zodResolver(equipmentMovementFormSchema),
    defaultValues: {
      movementDate: new Date(),
      movementType: EQUIPMENT_MOVEMENT_TYPE.STORAGE_TO_TZK,
      productType: PRODUCT_TYPE.KEROSENE,
      nomenclatureId: "",
      fromWarehouseId: "",
      toWarehouseId: "",
      fromEquipmentId: "",
      toEquipmentId: "",
      inputMode: "tonnes",
      quantityLiters: "",
      density: "",
      quantityTonnes: "",
      notes: "",
      isDraft: false,
    },
  });

  const watchMovementType = form.watch("movementType");
  const watchFromWarehouseId = form.watch("fromWarehouseId");
  const watchToWarehouseId = form.watch("toWarehouseId");
  const watchFromEquipmentId = form.watch("fromEquipmentId");
  const watchToEquipmentId = form.watch("toEquipmentId");
  const watchProductType = form.watch("productType");
  const watchLiters = form.watch("quantityLiters");
  const watchDensity = form.watch("density");
  const watchTonnes = form.watch("quantityTonnes");
  const watchMovementDate = form.watch("movementDate");

  const likWarehouses = warehouses.filter(
    (w) => w.equipmentType === EQUIPMENT_TYPE.LIK,
  );

  // Fetch all СЗ globally (not per-warehouse)
  const { data: likEquipments = [] } = useQuery<Equipment[]>({
    queryKey: ["/api/warehouses-equipment"],
  });

  useEffect(() => {
    if (editMovement) {
      const resetValues: EquipmentMovementFormData = {
        movementDate: new Date(editMovement.movementDate),
        movementType:
          (editMovement as any).movementType ||
          EQUIPMENT_MOVEMENT_TYPE.STORAGE_TO_TZK,
        productType: editMovement.productType || PRODUCT_TYPE.KEROSENE,
        nomenclatureId: editMovement.nomenclatureId || "",
        fromWarehouseId: editMovement.fromWarehouseId || "",
        toWarehouseId: editMovement.toWarehouseId || "",
        fromEquipmentId: editMovement.fromEquipmentId || "",
        toEquipmentId: editMovement.toEquipmentId || "",
        inputMode: editMovement.inputMode
          ? editMovement.inputMode === "liters"
            ? "liters"
            : "tonnes"
          : Number.parseFloat(editMovement.quantityLiters || "0") > 0
            ? "liters"
            : "tonnes",
        quantityLiters: editMovement.quantityLiters?.toString() || "",
        density: editMovement.density?.toString() || "",
        quantityTonnes:
          editMovement.quantityTonnes !== null &&
          editMovement.quantityTonnes !== undefined
            ? String(editMovement.quantityTonnes)
            : "",
        notes: editMovement.notes || "",
        isDraft: editMovement.isDraft || false,
      };
      initialValuesRef.current = resetValues;
      form.reset(resetValues);
      setInputMode(resetValues.inputMode);
    } else {
      form.reset({
        movementDate: new Date(),
        movementType: EQUIPMENT_MOVEMENT_TYPE.STORAGE_TO_TZK,
        productType: PRODUCT_TYPE.KEROSENE,
        nomenclatureId: "",
        fromWarehouseId: "",
        toWarehouseId: "",
        fromEquipmentId: "",
        toEquipmentId: "",
        inputMode: "tonnes",
        quantityLiters: "",
        density: "",
        quantityTonnes: "",
        notes: "",
        isDraft: false,
      });
      setInputMode("tonnes");
    }
  }, [editMovement, form, open]);

  const {
    tonnesNum,
    purchaseAmount,
    averageCostPerTonne,
  } =
    useLikCalculations({
      form,
      watchMovementType,
      watchProductType,
      watchFromWarehouseId,
      watchToWarehouseId,
      watchFromEquipmentId,
      watchToEquipmentId,
      watchMovementDate,
      watchLiters,
      watchDensity,
      watchTonnes,
      inputMode,
      warehouses,
      equipments: likEquipments,
    });

  const initialQuantityTonnes =
    isEditing || isCopy
      ? Number(editMovement?.quantityTonnes || 0)
      : 0;

  const likBalance = useLikBalance({
    watchMovementType,
    watchProductType,
    watchFromWarehouseId,
    watchFromEquipmentId,
    quantityTonnes: tonnesNum,
    warehouses,
    equipments: likEquipments,
    isEditing,
    initialQuantityTonnes,
    watchMovementDate,
  });

  const mutation = useMutation({
    mutationFn: async ({
      data,
      isDraft,
    }: {
      data: EquipmentMovementFormData;
      isDraft?: boolean;
    }) => {
      const payload = {
        ...data,
        nomenclatureId: data.nomenclatureId || null,
        movementDate: format(data.movementDate, "yyyy-MM-dd'T'HH:mm:ss"),
        quantityTonnes: tonnesNum,
        quantityLiters: data.quantityLiters ? data.quantityLiters : null,
        density: data.density ? data.density : null,
        totalCost: purchaseAmount,
        costPerTonne: averageCostPerTonne,
        isDraft: !!isDraft,
      };
      const res = await apiRequest(
        isEditing ? "PATCH" : "POST",
        isEditing
          ? `/api/equipment-movement/${editMovement?.id}`
          : "/api/equipment-movement",
        payload,
      );
      return res.json();
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["/api/equipment-movement"] });
      queryClient.invalidateQueries({
        queryKey: ["/api/warehouses/equipment-map"],
      });
      queryClient.invalidateQueries({ queryKey: ["/api/warehouses"] });
      queryClient.invalidateQueries({ queryKey: ["/api/warehouses/lik"] });
      queryClient.invalidateQueries({ queryKey: ["/api/warehouses-equipment"] });
      toast({
        title: variables.isDraft
          ? "Черновик сохранен"
          : isEditing
            ? "Обновлено"
            : "Создано",
      });
      onOpenChange(false);
    },
    onError: (error: Error) => {
      showError(error, "movement");
    },
  });

  const handleOpenChange = (newOpen: boolean) => {
    if (!newOpen) {
      const currentValues = form.getValues();

      // Для копии и нового перемещения — показываем алерт если есть хотя бы одно ключевое поле
      const isNewOrCopy = !isEditing;
      const isDraftEdit = isEditing && editMovement?.isDraft;

      const hasKeyFields = !!(
        currentValues.fromWarehouseId ||
        currentValues.toWarehouseId ||
        currentValues.fromEquipmentId ||
        currentValues.toEquipmentId
      );

      let isDirty =
        form.formState.isDirty ||
        JSON.stringify(currentValues) !==
          JSON.stringify(
            initialValuesRef.current || form.control._defaultValues,
          );

      if ((isNewOrCopy && hasKeyFields) || (isDraftEdit && isDirty)) {
        if (!mutation.isPending) {
          setShowExitConfirm(true);
        }
      } else {
        onOpenChange(false);
      }
    } else {
      onOpenChange(true);
    }
  };

  const handleSaveDraftWithValidation = () => {
    const values = form.getValues();
    const hasKeyFields = !!(
      values.fromWarehouseId ||
      values.toWarehouseId ||
      values.fromEquipmentId ||
      values.toEquipmentId
    );
    if (!hasKeyFields) {
      showError("Для сохранения черновика необходимо заполнить хотя бы одно поле: Откуда или Куда");
      return;
    }
    mutation.mutate({ data: values, isDraft: true });
  };

  const eqMovTitle = isEditing ? "Редактирование перемещения ОП" : "Новое перемещение ОП";
  const { isMinimized, MinimizeButton, MinimizedBar } = useMinimizableDialog({
    title: eqMovTitle,
    onClose: () => onOpenChange(false),
  });

  return (
    <>
      <MinimizableDialog isMinimized={isMinimized} open={open} onOpenChange={handleOpenChange}>
        <MinimizableDialogContent isMinimized={isMinimized} className="sm:max-w-[800px] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <div className="flex items-start justify-between gap-2">
              <div>
                <DialogTitle>{eqMovTitle}</DialogTitle>
                <DialogDescription>
                  Локальное распределение топлива между базовыми складами и СЗ
                </DialogDescription>
              </div>
              <div className="shrink-0 mt-[-4px]">{MinimizeButton}</div>
            </div>
          </DialogHeader>

          <Form {...form}>
            <form
              onSubmit={form.handleSubmit(
                (data) => {
                  if (!data.nomenclatureId && (!isEditing || editMovement?.nomenclatureId)) {
                    form.setError("nomenclatureId", { message: "Выберите номенклатуру" });
                    showError("Выберите номенклатуру.");
                    return;
                  }
                  // Бизнес-валидация для полного создания сделки
                  const hasFrom = !!(data.fromWarehouseId || data.fromEquipmentId);
                  const hasTo = !!(data.toWarehouseId || data.toEquipmentId);
                  if (!hasFrom) {
                    showError("Укажите склад или оборудование источника (поле «Откуда»).");
                    return;
                  }
                  if (!hasTo) {
                    showError("Укажите склад или оборудование получателя (поле «Куда»).");
                    return;
                  }
                  mutation.mutate({ data, isDraft: false });
                },
                (errors) => {
                  showError(getReadableZodError(errors, "Заполните все обязательные поля перед созданием сделки."));
                },
              )}
              className="space-y-6"
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="movementDate"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Дата</FormLabel>
                      <FormControl>
                        <DateInput
                          value={field.value ?? undefined}
                          onChange={field.onChange}
                          data-testid="input-equipment-movement-date"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="movementType"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Тип перемещения</FormLabel>
                      <Select
                        onValueChange={(val) => {
                          field.onChange(val);
                          form.setValue("fromWarehouseId", "", { shouldValidate: false });
                          form.setValue("toWarehouseId", "", { shouldValidate: false });
                          form.setValue("fromEquipmentId", "", { shouldValidate: false });
                          form.setValue("toEquipmentId", "", { shouldValidate: false });
                        }}
                        value={field.value}
                      >
                        <FormControl>
                          <SelectTrigger data-testid="select-equipment-movement-type">
                            <SelectValue placeholder="Выберите тип" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem
                            value={EQUIPMENT_MOVEMENT_TYPE.STORAGE_TO_TZK}
                          >
                            Склад {"->"} СЗ
                          </SelectItem>
                          <SelectItem
                            value={EQUIPMENT_MOVEMENT_TYPE.TZK_TO_STORAGE}
                          >
                            СЗ {"->"} Склад
                          </SelectItem>
                          <SelectItem
                            value={EQUIPMENT_MOVEMENT_TYPE.TZK_TO_TZK}
                          >
                            СЗ {"->"} СЗ
                          </SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="productType"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Продукт</FormLabel>
                      <Select
                        onValueChange={field.onChange}
                        value={field.value}
                      >
                        <FormControl>
                          <SelectTrigger data-testid="select-equipment-product">
                            <SelectValue placeholder="Выберите продукт" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value={PRODUCT_TYPE.KEROSENE}>
                            Керосин
                          </SelectItem>
                          <SelectItem value={PRODUCT_TYPE.PVKJ}>
                            ПВКЖ
                          </SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <NomenclatureField
                  form={form}
                  productType={watchProductType}
                  preserveLegacySelection={shouldPreserveLegacyNomenclatureSelection({
                    isEditing,
                    currentNomenclatureId: editMovement?.nomenclatureId,
                    currentProductType: watchProductType,
                    originalProductType: editMovement?.productType,
                  })}
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-4 border p-4 rounded-md">
                  <h3 className="font-medium text-sm border-b pb-2">Откуда</h3>
                  <FormItem>
                    <FormLabel>
                      {watchMovementType === EQUIPMENT_MOVEMENT_TYPE.STORAGE_TO_TZK ? "Склад" : "СЗ"}
                    </FormLabel>
                    <Combobox
                      options={
                        watchMovementType === EQUIPMENT_MOVEMENT_TYPE.STORAGE_TO_TZK
                          ? likWarehouses.map((w) => ({ label: getWarehouseDisplayName(w), value: w.id }))
                          : likEquipments.map((e) => ({ label: e.name, value: e.id }))
                      }
                      value={
                        watchMovementType === EQUIPMENT_MOVEMENT_TYPE.STORAGE_TO_TZK
                          ? (watchFromWarehouseId || "")
                          : (watchFromEquipmentId || "")
                      }
                      onValueChange={(val) => {
                        if (watchMovementType === EQUIPMENT_MOVEMENT_TYPE.STORAGE_TO_TZK) {
                          form.setValue("fromWarehouseId", val, { shouldValidate: true });
                        } else {
                          form.setValue("fromEquipmentId", val, { shouldValidate: true });
                        }
                      }}
                      placeholder={
                        watchMovementType === EQUIPMENT_MOVEMENT_TYPE.STORAGE_TO_TZK
                          ? "Выберите склад"
                          : "Выберите СЗ"
                      }
                      dataTestId={
                        watchMovementType === EQUIPMENT_MOVEMENT_TYPE.STORAGE_TO_TZK
                          ? "select-equipment-movement-from-warehouse"
                          : "select-equipment-movement-from-equipment"
                      }
                    />
                  </FormItem>
                  <div className="pt-2">
                    <p className="text-xs text-muted-foreground">
                      Текущий остаток:
                    </p>
                    <p
                      className={`text-sm font-semibold ${likBalance.status === "error" ? "text-destructive" : "text-emerald-600 dark:text-emerald-400"}`}
                    >
                      {likBalance.message}
                    </p>
                    {isEditing && (
                      <p className="text-[10px] text-muted-foreground mt-1 italic">
                        * С учетом текущего перемещения (
                        {formatTonnes(initialQuantityTonnes)} т)
                      </p>
                    )}
                  </div>
                </div>

                <div className="space-y-4 border p-4 rounded-md">
                  <h3 className="font-medium text-sm border-b pb-2">Куда</h3>
                  <FormItem>
                    <FormLabel>
                      {watchMovementType === EQUIPMENT_MOVEMENT_TYPE.TZK_TO_STORAGE ? "Склад" : "СЗ"}
                    </FormLabel>
                    <Combobox
                      options={
                        watchMovementType === EQUIPMENT_MOVEMENT_TYPE.TZK_TO_STORAGE
                          ? likWarehouses.map((w) => ({ label: getWarehouseDisplayName(w), value: w.id }))
                          : likEquipments.map((e) => ({ label: e.name, value: e.id }))
                      }
                      value={
                        watchMovementType === EQUIPMENT_MOVEMENT_TYPE.TZK_TO_STORAGE
                          ? (watchToWarehouseId || "")
                          : (watchToEquipmentId || "")
                      }
                      onValueChange={(val) => {
                        if (watchMovementType === EQUIPMENT_MOVEMENT_TYPE.TZK_TO_STORAGE) {
                          form.setValue("toWarehouseId", val, { shouldValidate: true });
                        } else {
                          form.setValue("toEquipmentId", val, { shouldValidate: true });
                        }
                      }}
                      placeholder={
                        watchMovementType === EQUIPMENT_MOVEMENT_TYPE.TZK_TO_STORAGE
                          ? "Выберите склад"
                          : "Выберите СЗ"
                      }
                      dataTestId={
                        watchMovementType === EQUIPMENT_MOVEMENT_TYPE.TZK_TO_STORAGE
                          ? "select-equipment-movement-to-warehouse"
                          : "select-equipment-movement-to-equipment"
                      }
                    />
                  </FormItem>
                </div>
              </div>

              <TonneVolumeSection
                form={form as any}
                setInputMode={setInputMode}
              />

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 border-t pt-4">
                <div className="space-y-1">
                  <p className="text-xs text-muted-foreground">
                    Себестоимость (за тонну):
                  </p>
                  <p className="text-lg font-bold">
                    {formatPricePerTonne(averageCostPerTonne)} ₽/т
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-xs text-muted-foreground">
                    Сумма покупки:
                  </p>
                  <p className="text-lg font-bold text-primary">
                    {purchaseAmount.toLocaleString()} ₽
                  </p>
                </div>
              </div>

              <FormField
                control={form.control}
                name="notes"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Примечания</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="Дополнительная информация..."
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="flex justify-end gap-4 pt-4 border-t">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onOpenChange(false)}
                >
                  Отмена
                </Button>
                {(!isEditing || (editMovement && editMovement.isDraft)) && (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={mutation.isPending}
                    onClick={handleSaveDraftWithValidation}
                  >
                    {mutation.isPending ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      "Сохранить черновик"
                    )}
                  </Button>
                )}
                <Button
                  type="submit"
                  disabled={mutation.isPending || likBalance.status === "error"}
                  data-testid="button-create-equipment-movement"
                >
                  {mutation.isPending ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Plus className="mr-2 h-4 w-4" />
                  )}
                  {isEditing && !editMovement.isDraft
                    ? "Обновить"
                    : "Создать перемещение"}
                </Button>
              </div>
            </form>
          </Form>
        </MinimizableDialogContent>
      </MinimizableDialog>
      {MinimizedBar}

      <AlertDialog open={showExitConfirm} onOpenChange={setShowExitConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Сохранить черновик?</AlertDialogTitle>
            <AlertDialogDescription>
              Вы начали вводить данные. Хотите сохранить изменения как черновик
              перед закрытием?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => { setShowExitConfirm(false); onOpenChange(false); }}>
              Нет
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setShowExitConfirm(false);
                handleSaveDraftWithValidation();
              }}
            >
              Да, сохранить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <ErrorModalComponent />
    </>
  );
}
