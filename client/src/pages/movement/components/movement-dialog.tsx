import { useState, useEffect, useRef } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { MOVEMENT_TYPE, PRODUCT_TYPE } from "@shared/constants";
import { format } from "date-fns";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useErrorModal } from "@/hooks/use-error-modal";
import { useMinimizableDialog } from "@/hooks/use-minimizable-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Plus, Loader2 } from "lucide-react";
import { movementFormSchema, type MovementFormData } from "../schemas";
import type { MovementDialogProps } from "../types";
import {
  type MovementInputMode,
} from "../unit-calculations";
import { TonneVolumeSection } from "@/pages/shared/components/tonne-volume-section";
import { MovementFormHeader } from "./movement-form-header";
import { MovementSourceSection } from "./movement-source-section";
import { MovementDestinationSection } from "./movement-destination-section";
import { MovementCostSummary } from "./movement-cost-summary";
import { parsePriceCompositeId } from "@/pages/shared/utils/price-utils";
import { extractPriceIdsForSubmit } from "@/pages/shared/utils/price-utils";
import { shouldPreserveLegacyNomenclatureSelection } from "@/pages/shared/utils/nomenclature-selection";
import {
  useMovementCalculations,
  useAvailableCarriers,
  useWarehouseBalance,
  useMovementValidation,
} from "../hooks";
import { useWarehouseBalanceMov } from "../hooks/use-warehouse-balance";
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

export function MovementDialog({
  warehouses,
  suppliers,
  carriers,
  vehicles,
  trailers,
  drivers,
  deliveryCosts,
  editMovement,
  isCopy,
  open,
  onOpenChange,
}: MovementDialogProps) {
  const { toast } = useToast();
  const { showError, ErrorModalComponent } = useErrorModal();
  const [inputMode, setInputMode] = useState<MovementInputMode>("tonnes");
  const [selectedPurchasePriceId, setSelectedPurchasePriceId] =
    useState<string>("");
  const isEditing = !!editMovement && !isCopy;
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const initialValuesRef = useRef<MovementFormData | null>(null);

  const { data: allBases } = useQuery<any[]>({
    queryKey: ["/api/bases"],
  });

  const form = useForm<MovementFormData>({
    resolver: zodResolver(movementFormSchema),
    defaultValues: {
      movementDate: new Date(),
      movementType: MOVEMENT_TYPE.SUPPLY,
      productType: PRODUCT_TYPE.KEROSENE,
      nomenclatureId: "",
      supplierId: "",
      basis: "",
      basisId: "",
      fromWarehouseId: "",
      toWarehouseId: "",
      inputMode: "tonnes",
      quantityLiters: "",
      density: "",
      quantityTonnes: "",
      purchasePrice: "",
      selectedPurchasePriceId: "",
      purchasePriceId: "",
      purchasePriceIndex: 0,
      carrierId: "",
      notes: "",
    },
  });

  const [initialQuantityTonnes, setInitialQuantityTonnes] = useState<number>(0);

  // Обновляем форму при изменении editMovement или открытии диалога
  useEffect(() => {
    if (editMovement) {
      // При редактировании внутреннего перемещения учитываем исходную массу.
      if (
        !isCopy &&
        editMovement.movementType === MOVEMENT_TYPE.INTERNAL &&
        editMovement.fromWarehouseId
      ) {
        setInitialQuantityTonnes(
          editMovement.quantityTonnes !== null &&
            editMovement.quantityTonnes !== undefined
            ? Number(editMovement.quantityTonnes)
            : 0,
        );
      } else {
        setInitialQuantityTonnes(0);
      }

      // Сохранение начальных значений для проверки isDirty
      const resetValues: MovementFormData = {
        movementDate: new Date(editMovement.movementDate),
        movementType: editMovement.movementType,
        productType: editMovement.productType,
        nomenclatureId: editMovement.nomenclatureId || "",
        supplierId: editMovement.supplierId || "",
        basis: editMovement.basis || "",
        basisId: editMovement.basisId || "",
        fromWarehouseId: editMovement.fromWarehouseId || "",
        toWarehouseId: editMovement.toWarehouseId,
        inputMode: editMovement.inputMode
          ? editMovement.inputMode === "liters"
            ? "liters"
            : "tonnes"
          : Number.parseFloat(editMovement.quantityLiters || "0") > 0
            ? "liters"
            : "tonnes",
        quantityLiters: editMovement.quantityLiters
          ? String(editMovement.quantityLiters)
          : undefined,
        density: editMovement.density
          ? String(editMovement.density)
          : undefined,
        quantityTonnes:
          editMovement.quantityTonnes !== null &&
          editMovement.quantityTonnes !== undefined
            ? String(editMovement.quantityTonnes)
            : undefined,
        purchasePrice:
          editMovement.purchasePricePerTonne !== null &&
          editMovement.purchasePricePerTonne !== undefined
            ? String(editMovement.purchasePricePerTonne)
            : "",
        selectedPurchasePriceId: editMovement.purchasePriceId
          ? `${editMovement.purchasePriceId}-${editMovement.purchasePriceIndex || 0}`
          : "",
        purchasePriceId: editMovement.purchasePriceId || "",
        purchasePriceIndex: editMovement.purchasePriceIndex || 0,
        carrierId: editMovement.carrierId || "",
        notes: editMovement.notes || "",
        isDraft: editMovement.isDraft || false,
      };

      initialValuesRef.current = resetValues;
      form.reset(resetValues, { keepDefaultValues: false });

      setSelectedPurchasePriceId(
        editMovement.purchasePriceId
          ? `${editMovement.purchasePriceId}-${editMovement.purchasePriceIndex || 0}`
          : "",
      );

      setInputMode(resetValues.inputMode);
      setInitialQuantityTonnes(
        isEditing
          ? editMovement.quantityTonnes !== null &&
            editMovement.quantityTonnes !== undefined
            ? Number(editMovement.quantityTonnes)
            : 0
          : 0,
      );
    } else {
      form.reset({
        movementDate: new Date(),
        movementType: MOVEMENT_TYPE.SUPPLY,
        productType: PRODUCT_TYPE.KEROSENE,
        nomenclatureId: "",
        supplierId: "",
        basis: "",
        basisId: "",
        fromWarehouseId: "",
        toWarehouseId: "",
        inputMode: "tonnes",
        quantityLiters: undefined,
        density: undefined,
        quantityTonnes: undefined,
        carrierId: "",
        notes: "",
        selectedPurchasePriceId: "",
        purchasePriceId: "",
        purchasePriceIndex: 0,
      });
      setSelectedPurchasePriceId("");
      setInitialQuantityTonnes(0);
    }
  }, [editMovement, form, warehouses]);

  // Watch form values
  const watchMovementType = form.watch("movementType");
  const watchProductType = form.watch("productType");
  const watchNomenclatureId = form.watch("nomenclatureId");
  const watchSupplierId = form.watch("supplierId");
  const watchBasis = form.watch("basis");
  const watchBasisId = form.watch("basisId");
  const watchFromWarehouseId = form.watch("fromWarehouseId");
  const watchToWarehouseId = form.watch("toWarehouseId");
  const watchCarrierId = form.watch("carrierId");
  const watchMovementDate = form.watch("movementDate");
  const watchLiters = form.watch("quantityLiters");
  const watchDensity = form.watch("density");
  const watchTonnes = form.watch("quantityTonnes");

  // Use custom hooks for calculations and logic
  const {
    calculatedTonnes,
    tonnesNum,
    availablePrices,
    purchasePrice,
    purchasePriceId,
    purchasePriceIndex,
    purchaseAmount,
    storageCost,
    warehouseServicesCost,
    destinationWarehouseServices,
    deliveryCost,
    matchedDeliveryCost,
    totalCost,
    rawTotalCost,
    costPerTonne,
    supplierContractVolumeStatus,
    vatAdjustment,
    purchaseVatRateId,
    purchaseVatRate,
    purchaseVatPerTonne,
  } = useMovementCalculations({
    form,
    watchMovementType: watchMovementType || MOVEMENT_TYPE.SUPPLY,
    watchProductType: watchProductType || PRODUCT_TYPE.KEROSENE,
    nomenclatureId: watchNomenclatureId || undefined,
    watchSupplierId: watchSupplierId || "",
    watchBasisId: watchBasisId || "",
    watchFromWarehouseId: watchFromWarehouseId || "",
    watchToWarehouseId: watchToWarehouseId || "",
    watchCarrierId: watchCarrierId || "",
    watchMovementDate: watchMovementDate || new Date(),
    watchLiters: watchLiters || "",
    watchDensity: watchDensity || "",
    watchTonnes: watchTonnes || "",
    inputMode,
    warehouses,
    suppliers,
    deliveryCosts,
    selectedPurchasePriceId,
    setSelectedPurchasePriceId,
    initialQuantityTonnes,
    initialPurchaseAmount: (() => {
      if (!editMovement || isCopy) return 0;
      if (editMovement.purchaseAmount != null) {
        return Number(editMovement.purchaseAmount);
      }
      if (
        editMovement.purchasePricePerTonne != null &&
        editMovement.quantityTonnes != null
      ) {
        return (
          Number(editMovement.purchasePricePerTonne) *
          Number(editMovement.quantityTonnes)
        );
      }
      return 0;
    })(),
  });

  const availableCarriers = useAvailableCarriers({
    watchMovementType: watchMovementType || MOVEMENT_TYPE.SUPPLY,
    watchSupplierId: watchSupplierId || "",
    watchBasisId: watchBasisId || "",
    watchFromWarehouseId: watchFromWarehouseId || "",
    watchToWarehouseId: watchToWarehouseId || "",
    warehouses,
    suppliers,
    carriers,
    deliveryCosts,
  });

  const warehouseBalance = useWarehouseBalanceMov({
    watchMovementType: watchMovementType || MOVEMENT_TYPE.SUPPLY,
    watchProductType: watchProductType || PRODUCT_TYPE.KEROSENE,
    watchFromWarehouseId: watchFromWarehouseId || "",
    warehouses,
    isEditing,
    quantityTonnes: tonnesNum,
    initialQuantityTonnes,
    watchMovementDate: watchMovementDate || new Date(),
  });

  // Same-basis detection: if supplier basis matches destination warehouse basis — no delivery needed
  const destinationWarehouse = warehouses?.find((w) => w.id === watchToWarehouseId);
  const sourceWarehouse = warehouses?.find((w) => w.id === watchFromWarehouseId);
  const incomingVatRateId = watchMovementType === MOVEMENT_TYPE.SUPPLY
    ? purchaseVatRateId
    : sourceWarehouse?.vatRateId ?? null;
  const incomingVatRate = watchMovementType === MOVEMENT_TYPE.SUPPLY
    ? purchaseVatRate
    : sourceWarehouse?.vatRate ?? null;
  const sameVatRateIdentity = (() => {
    const destinationRateId = destinationWarehouse?.vatRateId ?? null;
    if (destinationRateId !== (incomingVatRateId ?? null)) return false;
    const destinationRate = destinationWarehouse?.vatRate == null
      ? null
      : Number(destinationWarehouse.vatRate);
    const incomingRate = incomingVatRate == null ? null : Number(incomingVatRate);
    return destinationRate === incomingRate;
  })();
  const incomingVatIdentityKnown = watchMovementType === MOVEMENT_TYPE.SUPPLY
    ? purchasePrice !== null
    : sourceWarehouse?.vatRateAssigned === true;
  const vatRateMismatchMessage = destinationWarehouse?.vatRateAssigned &&
    incomingVatIdentityKnown &&
    !sameVatRateIdentity
      ? `На складе «${destinationWarehouse.name}» закреплена ставка НДС ${destinationWarehouse.vatRate == null ? "не указана" : `${destinationWarehouse.vatRate}%`}. Выбранная ставка перемещения отличается.`
      : null;
  const sameBasis = Boolean(
    watchBasisId &&
    watchMovementType === MOVEMENT_TYPE.SUPPLY &&
    destinationWarehouse?.baseIds?.includes(watchBasisId),
  );

  // Auto-zero logistics when same basis
  useEffect(() => {
    if (sameBasis) {
      if (watchCarrierId) form.setValue("carrierId", "");
    }
  }, [sameBasis]);

  const { validateForm } = useMovementValidation({
    watchMovementType: watchMovementType || MOVEMENT_TYPE.SUPPLY,
    watchProductType: watchProductType || PRODUCT_TYPE.KEROSENE,
    watchFromWarehouseId: watchFromWarehouseId || "",
    watchCarrierId: watchCarrierId || "",
    calculatedTonnes,
    tonnesNum,
    purchasePrice,
    warehouses,
    supplierContractVolumeStatus,
    toast,
    sameBasis,
    vatRateMismatchMessage,
  });

  const createMutation = useMutation({
    mutationFn: async ({
      data,
      isDraft,
    }: {
      data: MovementFormData;
      isDraft?: boolean;
    }) => {
      if (!isDraft) {
        validateForm();
      } else {
        // Для черновика требуется хотя бы одно ключевое поле: склад-назначение или поставщик
        if (!data.toWarehouseId && !data.supplierId) {
          throw new Error("Для сохранения черновика необходимо заполнить хотя бы одно поле: Поставщик или Склад-назначение");
        }
      }

      const {
        purchasePriceId: extractedPriceId,
        purchasePriceIndex: extractedPriceIndex,
      } = extractPriceIdsForSubmit(
        selectedPurchasePriceId,
        "",
        availablePrices.filter(
          (p) =>
            p.id === parsePriceCompositeId(selectedPurchasePriceId).priceId,
        ),
        [],
        false,
      );

      const payload = {
        movementDate: data.movementDate
          ? format(data.movementDate, "yyyy-MM-dd'T'HH:mm:ss")
          : null,
        movementType: data.movementType,
        productType: data.productType,
        nomenclatureId: data.nomenclatureId || null,
        supplierId: data.supplierId || null,
        basis: data.basis || null,
        basisId: data.basisId || null,
        fromWarehouseId: data.fromWarehouseId || null,
        toWarehouseId: data.toWarehouseId || null,
        carrierId: data.carrierId || null,
        quantityLiters: data.quantityLiters
          ? parseFloat(data.quantityLiters)
          : null,
        density: data.density ? parseFloat(data.density) : null,
        quantityTonnes: calculatedTonnes,
        inputMode: data.inputMode,
        purchasePricePerTonne: purchasePrice,
        vatRateId: purchaseVatRateId,
        vatRate: purchaseVatRate,
        vatPerTonne: purchaseVatPerTonne,
        purchasePriceId: extractedPriceId || null,
        purchasePriceIndex: extractedPriceIndex ?? 0,
        deliveryPricePerTonne:
          deliveryCost > 0 && tonnesNum > 0
            ? deliveryCost / tonnesNum
            : null,
        deliveryCost: deliveryCost,
        storageCost: storageCost,
        warehouseServicesCost: warehouseServicesCost,
        totalCost: totalCost,
        costPerTonne: costPerTonne,
        notes: data.notes || null,
        isDraft: !!isDraft,
      };
      const res = await apiRequest(
        isEditing ? "PATCH" : "POST",
        isEditing ? `/api/movement/${editMovement?.id}` : "/api/movement",
        payload,
      );
      return res.json();
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["/api/movement"] });
      queryClient.invalidateQueries({ queryKey: ["/api/warehouses"] });
      queryClient.invalidateQueries({ queryKey: ["/api/opt/contract-used"] });
      queryClient.invalidateQueries({ predicate: (q) => typeof q.queryKey[0] === "string" && (q.queryKey[0] as string).includes("/monthly-stats") });
      toast({
        title: variables.isDraft
          ? "Черновик сохранен"
          : isEditing
            ? "Перемещение обновлено"
            : "Перемещение создано",
        description: "Запись успешно сохранена",
      });
      form.reset();
      onOpenChange(false);
    },
    onError: (error: Error) => {
      showError(error, "movement");
    },
  });

  const handleOpenChange = (open: boolean) => {
    if (!open) {
      let isDirty = form.formState.isDirty;
      const currentValues = form.getValues();

      if (initialValuesRef.current) {
        isDirty = JSON.stringify(currentValues) !== JSON.stringify(initialValuesRef.current);
      }

      const isNewRecord = !isEditing;
      const isDraftEdit = isEditing && editMovement?.isDraft;

      // Алерт для новой записи/копии: если заполнено хотя бы одно ключевое поле
      // (склад-назначение ИЛИ поставщик)
      const hasKeyFields = !!(currentValues.toWarehouseId || currentValues.supplierId);

      if ((isNewRecord && hasKeyFields) || (isDraftEdit && isDirty)) {
        setShowExitConfirm(true);
      } else {
        onOpenChange(false);
      }
    } else {
      onOpenChange(true);
    }
  };

  const handleSaveDraft = async () => {
    createMutation.mutate({
      data: form.getValues(),
      isDraft: true,
    });
    setShowExitConfirm(false);
  };

  const handleDiscard = () => {
    setShowExitConfirm(false);
    onOpenChange(false);
  };

  const movTitle = isCopy
    ? "Копирование перемещения"
    : isEditing
      ? editMovement?.isDraft ? "Редактирование черновика" : "Редактирование перемещения"
      : "Новое перемещение";
  const { isMinimized, MinimizeButton, MinimizedBar } = useMinimizableDialog({
    title: movTitle,
    onClose: () => onOpenChange(false),
  });

  return (
    <>
      <Dialog open={open && !isMinimized} onOpenChange={handleOpenChange}>
        <DialogContent className="sm:max-w-[1000px] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <div className="flex items-start justify-between gap-2">
              <div>
                <DialogTitle>{movTitle}</DialogTitle>
                <DialogDescription>
                  {isCopy
                    ? "Создание нового перемещения на основе существующего"
                    : isEditing
                      ? "Изменение существующей записи"
                      : "Создание записи о поставке или внутреннем перемещении"}
                </DialogDescription>
              </div>
              <div className="shrink-0 mt-[-4px]">{MinimizeButton}</div>
            </div>
          </DialogHeader>
          <Form {...form}>
            <form
              onSubmit={form.handleSubmit((data) =>
                createMutation.mutate({ data, isDraft: false }),
              )}
              className="space-y-6"
            >
              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4 items-end">
                <MovementFormHeader
                  form={form}
                  preserveLegacySelection={shouldPreserveLegacyNomenclatureSelection({
                    isEditing,
                    currentNomenclatureId: editMovement?.nomenclatureId,
                    currentProductType: watchProductType,
                    originalProductType: editMovement?.productType,
                  })}
                />
                <MovementSourceSection
                  form={form}
                  watchMovementType={watchMovementType || MOVEMENT_TYPE.SUPPLY}
                  watchSupplierId={watchSupplierId || ""}
                  watchFromWarehouseId={watchFromWarehouseId || ""}
                  suppliers={suppliers}
                  warehouses={warehouses}
                  allBases={allBases}
                />
              </div>

              <MovementDestinationSection
                form={form as any}
                watchMovementType={watchMovementType || MOVEMENT_TYPE.SUPPLY}
                watchFromWarehouseId={watchFromWarehouseId || ""}
                warehouses={warehouses}
                availableCarriers={availableCarriers}
                matchedDeliveryCost={sameBasis ? null : matchedDeliveryCost}
                warehouseBalance={warehouseBalance}
                supplierContractVolumeStatus={supplierContractVolumeStatus}
                sameBasis={sameBasis}
                vatRateMismatchMessage={vatRateMismatchMessage}
              />

              <TonneVolumeSection
                form={form as any}
                setInputMode={(mode) => {
                  setInputMode(mode);
                  setSelectedPurchasePriceId("");
                  form.setValue("selectedPurchasePriceId", "");
                }}
              />

              <MovementCostSummary
                form={form as any}
                availablePrices={availablePrices}
                purchasePrice={purchasePrice}
                purchaseAmount={purchaseAmount}
                vatRate={purchaseVatRate}
                vatAmount={purchaseVatPerTonne * tonnesNum}
                storageCost={storageCost}
                warehouseServicesCost={warehouseServicesCost}
                destinationWarehouseServices={destinationWarehouseServices}
                deliveryCost={deliveryCost}
                costPerTonne={costPerTonne}
                inputMode={inputMode}
                density={watchDensity || ""}
                watchMovementType={watchMovementType || MOVEMENT_TYPE.SUPPLY}
                selectedPurchasePriceId={selectedPurchasePriceId}
                setSelectedPurchasePriceId={setSelectedPurchasePriceId}
                vatAdjustment={vatAdjustment}
                rawTotalCost={rawTotalCost}
              />

              <FormField
                control={form.control}
                name="notes"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Примечания</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="Дополнительная информация..."
                        data-testid="input-movement-notes"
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
                {!isEditing || (editMovement && editMovement?.isDraft) ? (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={createMutation.isPending}
                    onClick={() =>
                      createMutation.mutate({
                        data: form.getValues(),
                        isDraft: true,
                      })
                    }
                    data-testid="button-save-draft"
                  >
                    {createMutation.isPending ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      "Сохранить черновик"
                    )}
                  </Button>
                ) : null}
                <Button
                  type="submit"
                  disabled={
                    createMutation.isPending ||
                    (watchMovementType === MOVEMENT_TYPE.INTERNAL &&
                      warehouseBalance.status === "error")
                  }
                  data-testid="button-create-movement"
                >
                  {createMutation.isPending ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      {isEditing ? "Обновление..." : "Сохранение..."}
                    </>
                  ) : (
                    <>
                      {isEditing && !editMovement.isDraft ? null : (
                        <Plus className="mr-2 h-4 w-4" />
                      )}
                      {isEditing && !editMovement.isDraft
                        ? "Обновить"
                        : "Создать перемещение"}
                    </>
                  )}
                </Button>
              </div>
            </form>
          </Form>
        </DialogContent>
      </Dialog>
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
            <AlertDialogCancel onClick={handleDiscard}>Нет</AlertDialogCancel>
            <AlertDialogAction onClick={handleSaveDraft}>
              Да, сохранить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <ErrorModalComponent />
    </>
  );
}
