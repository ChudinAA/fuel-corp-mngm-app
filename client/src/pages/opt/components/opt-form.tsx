import {
  useState,
  useEffect,
  useMemo,
  forwardRef,
  useImperativeHandle,
  useRef,
} from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { format } from "date-fns";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { getReadableZodError } from "@/lib/form-errors";
import { useToast } from "@/hooks/use-toast";
import { useErrorModal } from "@/hooks/use-error-modal";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Plus, Loader2 } from "lucide-react";
import type {
  Supplier,
  Base,
  Customer,
  Warehouse,
  LogisticsCarrier,
  LogisticsDeliveryLocation,
} from "@shared/schema";
import type { DeliveryCostApiRecord } from "@/pages/delivery/types";
import { OptMainFields } from "./opt-main-fields";
import { OptPricingSection } from "./opt-pricing-section";
import { SpecialConditionsBanner } from "@/components/special-conditions-banner";
import { VolumeInputSection } from "./opt-form-sections";
import { LogisticsSection } from "./opt-form-sections";
import { optFormSchema, type OptFormData } from "../schemas";
import type { OptFormProps } from "../types";
import { useOptCalculations } from "../hooks/use-opt-calculations";
import { useOptFilters } from "../hooks/use-opt-filters";
import { BASE_TYPE, PRODUCT_TYPE } from "@shared/constants";
import { formatTonnes, formatTonnesForInput } from "@shared/units";
import { useAutoPriceSelection } from "../../shared/hooks/use-auto-price-selection";
import { extractPriceIdsForSubmit } from "../../shared/utils/price-utils";
import { shouldPreserveLegacyNomenclatureSelection } from "@/pages/shared/utils/nomenclature-selection";
import { useDuplicateCheck } from "../../shared/hooks/use-duplicate-check";
import { DuplicateAlertDialog } from "../../shared/components/duplicate-alert-dialog";
import {
  type OptInputMode,
} from "../unit-calculations";

export interface OptFormHandle {
  getFormState: () => { supplierId: string; buyerId: string };
  saveAsDraft: () => Promise<void>;
  isDirty: () => boolean;
}

export const OptForm = forwardRef<OptFormHandle, OptFormProps>(
  ({ onSuccess, editData }, ref) => {
    const { toast } = useToast();
    const { showError, ErrorModalComponent } = useErrorModal();
    const [inputMode, setInputMode] = useState<OptInputMode>("tonnes");
    const [noDeliveryRequired, setNoDeliveryRequired] = useState<boolean>(false);
    const [selectedBasis, setSelectedBasis] = useState<string>("");
    const [customerBasis, setCustomerBasis] = useState<string>("");
    const [selectedPurchasePriceId, setSelectedPurchasePriceId] =
      useState<string>("");
    const [selectedSalePriceId, setSelectedSalePriceId] = useState<string>("");
    const [initialQuantityTonnes, setInitialQuantityTonnes] =
      useState<number>(0);
    const isEditing = !!editData && !!editData.id;

    const initialValuesRef = useRef<OptFormData | null>(null);

    const form = useForm<OptFormData>({
      resolver: zodResolver(optFormSchema),
      defaultValues: {
        dealDate: editData ? new Date(editData.dealDate) : new Date(),
        supplierId: "",
        buyerId: "",
        warehouseId: "",
        quantityLiters: "",
        density: "",
        quantityTonnes: "",
        carrierId: "",
        deliveryLocationId: "",
        notes: "",
        isApproxVolume: false,
        isPlannedDeal: false,
        isDraft: editData?.isDraft || false,
        productType: editData?.productType || PRODUCT_TYPE.KEROSENE,
        nomenclatureId: (editData as any)?.nomenclatureId || "",
        nomenclatureQuantity: (editData as any)?.nomenclatureQuantity?.toString() || "",
        selectedPurchasePriceId: "",
        selectedSalePriceId: "",
        basis: "",
        customerBasis: "",
        basisId: "",
        customerBasisId: "",
        inputMode: "tonnes",
      },
    });

    useImperativeHandle(ref, () => ({
      getFormState: () => ({
        supplierId: form.getValues("supplierId") || "",
        buyerId: form.getValues("buyerId") || "",
      }),
      saveAsDraft: async () => {
        const values = form.getValues();
        if (editData?.id) {
          await updateMutation.mutateAsync({
            ...values,
            isDraft: true,
            id: editData.id,
          });
        } else {
          await createMutation.mutateAsync({ ...values, isDraft: true });
        }
      },
      isDirty: () => {
        if (!initialValuesRef.current) return form.formState.isDirty;
        const currentValues = form.getValues();
        // Глубокое сравнение для надежности
        return (
          JSON.stringify(currentValues) !==
          JSON.stringify(initialValuesRef.current)
        );
      },
    }));

    const { data: suppliers } = useQuery<Supplier[]>({
      queryKey: ["/api/suppliers"],
    });

    const { data: allBases } = useQuery<Base[]>({
      queryKey: ["/api/bases"],
    });

    const { data: customers } = useQuery<Customer[]>({
      queryKey: ["/api/customers"],
    });

    const { data: warehouses } = useQuery<Warehouse[]>({
      queryKey: ["/api/warehouses"],
    });

    const { data: carriers } = useQuery<LogisticsCarrier[]>({
      queryKey: ["/api/logistics/carriers"],
    });

    const { data: deliveryLocations } = useQuery<LogisticsDeliveryLocation[]>({
      queryKey: ["/api/logistics/delivery-locations"],
    });

    const { data: deliveryCosts } = useQuery<DeliveryCostApiRecord[]>({
      queryKey: ["/api/delivery-costs"],
    });

    const watchSupplierId = form.watch("supplierId");
    const watchBuyerId = form.watch("buyerId");
    const watchDealDate = form.watch("dealDate");
    const watchLiters = form.watch("quantityLiters");
    const watchDensity = form.watch("density");
    const watchTonnes = form.watch("quantityTonnes");
    const watchCarrierId = form.watch("carrierId");
    const watchDeliveryLocationId = form.watch("deliveryLocationId");
    const watchProductType = form.watch("productType");
    const watchNomenclatureId = form.watch("nomenclatureId");
    const watchNomenclatureQuantity = form.watch("nomenclatureQuantity");
    const { data: nomenclatureList = [] } = useQuery<any[]>({ queryKey: ["/api/nomenclature"] });
    const selectedNomenclature = nomenclatureList.find((item) => item.id === watchNomenclatureId);
    const nomenclatureUnitCode = selectedNomenclature?.unitInternationalCode || "";
    useEffect(() => {
      if (
        watchProductType === PRODUCT_TYPE.SERVICE &&
        ["PCE", "LTR", "KGM", "TNE"].includes(nomenclatureUnitCode.toUpperCase())
      ) {
        form.setValue("inputMode", "tonnes", { shouldDirty: true });
        if (["PCE", "LTR"].includes(nomenclatureUnitCode.toUpperCase())) {
          form.setValue("quantityTonnes", "0", { shouldDirty: true });
        }
        form.setValue("density", "", { shouldDirty: true });
        if (nomenclatureUnitCode.toUpperCase() === "PCE") {
          form.setValue("quantityLiters", "", { shouldDirty: true });
        }
        if (["KGM", "TNE"].includes(nomenclatureUnitCode.toUpperCase())) {
          form.setValue("quantityLiters", "", { shouldDirty: true });
        }
        setInputMode("tonnes");
      }
    }, [watchProductType, nomenclatureUnitCode, form]);
    const watchBasisId = form.watch("basisId");
    const watchCustomerBasisId = form.watch("customerBasisId");
    const autoSelectedDeliveryLocationIdRef = useRef<string | null>(null);

    const selectedSupplier = suppliers?.find((s) => s.id === watchSupplierId);
    const selectedBuyer = customers?.find((c) => c.id === watchBuyerId);
    const isWarehouseSupplier = selectedSupplier?.isWarehouse || false;
    const supplierWarehouse = warehouses?.find(
      (w) => w.supplierId === watchSupplierId,
    );

    // Use filtering hook
    const {
      purchasePrices,
      salePrices,
      wholesaleSuppliers,
      wholesaleBases,
      availableCarriers,
      availableLocations,
      autoDetectedTariff,
    } = useOptFilters({
      supplierId: watchSupplierId,
      buyerId: watchBuyerId,
      dealDate: watchDealDate,
      basisId: watchBasisId || "",
      customerBasisId: watchCustomerBasisId || "",
      carrierId: watchCarrierId || "",
      deliveryLocationId: watchDeliveryLocationId || "",
      productType: watchProductType || PRODUCT_TYPE.KEROSENE,
      nomenclatureId: watchNomenclatureId || undefined,
      suppliers,
      allBases,
      carriers,
      deliveryLocations,
      deliveryCosts,
      supplierWarehouse,
    });

    // Use calculations hook
    const {
      calculatedTonnes,
      finalTonnes,
      purchasePricePerTonne,
      salePricePerTonne,
      purchasePriceRequiresDensity,
      priceRequiresDensity,
      deliveryCost,
      matchedDeliveryCost,
      purchaseAmount,
      saleAmount,
      purchaseVatRateId,
      purchaseVatRate,
      purchaseVatAmount,
      saleVatRateId,
      saleVatRate,
      saleVatAmount,
      profit,
      otherServiceFee,
      deliveryTariffPerTonne,
      contractVolumeStatus,
      supplierContractVolumeStatus,
      warehouseBalanceAtDateTonnes,
      isWarehouseBalanceLoading,
    } = useOptCalculations({
      inputMode,
      quantityLiters: watchLiters || "",
      density: watchDensity || "",
      quantityTonnes: watchTonnes || "",
      isWarehouseSupplier,
      supplierWarehouse,
      basisId: watchBasisId || "",
      customerBasisId: watchCustomerBasisId || "",
      purchasePrices,
      salePrices,
      selectedPurchasePriceId,
      selectedSalePriceId,
      deliveryCosts,
      carrierId: watchCarrierId || "",
      deliveryLocationId: watchDeliveryLocationId || "",
      isEditing: isEditing,
      initialQuantityTonnes,
      dealDate: watchDealDate,
      productType: watchProductType || PRODUCT_TYPE.KEROSENE,
      nomenclatureUnitCode,
      nomenclatureQuantity: watchNomenclatureQuantity || "",
      selectedSupplier,
      noDeliveryRequired,
      initialPurchaseAmount: Number((editData as any)?.purchaseAmount || 0),
      initialSaleAmount: Number((editData as any)?.saleAmount || 0),
    });

    const {
      showDuplicateDialog,
      setShowDuplicateDialog,
      checkDuplicate,
      handleConfirm,
      handleCancel,
      isChecking,
    } = useDuplicateCheck({
      type: "opt",
      getFields: () => ({
        date: watchDealDate,
        supplierId: watchSupplierId,
        buyerId: watchBuyerId,
        productType: watchProductType,
        basisId: watchBasisId,
        customerBasisId: watchCustomerBasisId,
        deliveryLocationId: watchDeliveryLocationId,
        quantityTonnes: finalTonnes,
      }),
    });

    // Есть ли тариф без точки поставки (базис→базис или склад→базис)
    const hasBaseTariff =
      autoDetectedTariff?.tariffType === "base_to_base" ||
      autoDetectedTariff?.tariffType === "warehouse_to_base";

    // Мягкое предупреждение о незаполненной логистике (только для новых сделок)
    const deliveryError = useMemo(() => {
      if (isEditing) return null;
      // Не показываем пока оба поля пустые
      if (!watchCarrierId && !watchDeliveryLocationId) return null;
      // Если тариф базис→базис найден — точка поставки не обязательна
      if (!watchDeliveryLocationId && !hasBaseTariff) return "Не выбрана точка поставки";
      if (!watchCarrierId) return "Не выбран перевозчик";
      if (deliveryCost === null && finalTonnes > 0)
        return "Тариф доставки не найден для выбранного маршрута";
      return null;
    }, [isEditing, watchCarrierId, watchDeliveryLocationId, hasBaseTariff, deliveryCost, finalTonnes]);

    // Автоматический выбор базиса при выборе поставщика
    useEffect(() => {
      if (watchSupplierId && suppliers && allBases) {
        const supplier = suppliers.find((s) => s.id === watchSupplierId);

        if (supplier?.isWarehouse) {
          const warehouse = warehouses?.find(
            (w) => w.supplierId === supplier.id,
          );
          if (warehouse) {
            form.setValue("warehouseId", warehouse.id, { shouldDirty: true });
          }
        } else {
          form.setValue("warehouseId", "", { shouldDirty: true });
        }

        // Автоматически выбираем первый базис только при СОЗДАНИИ новой сделки (не при копировании/редактировании)
        if (!editData && supplier?.baseIds && supplier.baseIds.length > 0) {
          const base = allBases.find(
            (b) =>
              supplier.baseIds?.includes(b.id) &&
              b.baseType === BASE_TYPE.WHOLESALE,
          );
          if (base) {
            form.setValue("basis", base.name, { shouldDirty: true });
            form.setValue("basisId", base.id, { shouldDirty: true });
            setSelectedBasis(base.name);
          }
        }
      }
    }, [watchSupplierId, suppliers, allBases, warehouses, form, isEditing]);

    // Авто-выбор перевозчика и точки доставки по данным сделки
    useEffect(() => {
      // Только при создании новой сделки (не при редактировании)
      if (isEditing) return;

      const previousAutoLocationId = autoSelectedDeliveryLocationIdRef.current;
      const currentLocationIsAutoSelected =
        Boolean(previousAutoLocationId) &&
        watchDeliveryLocationId === previousAutoLocationId;
      if (previousAutoLocationId && !currentLocationIsAutoSelected) {
        autoSelectedDeliveryLocationIdRef.current = null;
      }
      if (!autoDetectedTariff) {
        if (currentLocationIsAutoSelected) {
          form.setValue("deliveryLocationId", "", { shouldDirty: true });
          autoSelectedDeliveryLocationIdRef.current = null;
        }
        return;
      }

      // Авто-устанавливаем перевозчика, если он ещё не выбран
      if (!watchCarrierId && autoDetectedTariff.carrierId) {
        form.setValue("carrierId", autoDetectedTariff.carrierId, { shouldDirty: true });
      }

      if (autoDetectedTariff.tariffType !== "via_location") {
        // Убираем только точку, которую подставила сама форма: тариф базис → базис
        // или склад → базис имеет приоритет над ранее найденным тарифом через точку.
        if (currentLocationIsAutoSelected) {
          form.setValue("deliveryLocationId", "", { shouldDirty: true });
          autoSelectedDeliveryLocationIdRef.current = null;
        }
        return;
      }

      const nextAutoLocationId = autoDetectedTariff.deliveryLocationId;
      if (
        nextAutoLocationId &&
        (!watchDeliveryLocationId || currentLocationIsAutoSelected)
      ) {
        if (watchDeliveryLocationId !== nextAutoLocationId) {
          form.setValue("deliveryLocationId", nextAutoLocationId, { shouldDirty: true });
        }
        autoSelectedDeliveryLocationIdRef.current = nextAutoLocationId;
      }
    }, [
      autoDetectedTariff,
      watchCarrierId,
      watchDeliveryLocationId,
      isEditing,
      form,
    ]);

    // Используем общий хук для автоматического выбора цен
    useAutoPriceSelection({
      supplierId: watchSupplierId,
      buyerId: watchBuyerId,
      purchasePrices,
      salePrices,
      isWarehouseSupplier,
      editData,
      setSelectedPurchasePriceId,
      setSelectedSalePriceId,
      formSetValue: form.setValue,
    });

    // Update form when editData changes
    useEffect(() => {
      if (editData && suppliers && customers && allBases && warehouses) {
        const supplier = suppliers.find(
          (s) => s.name === editData.supplierId || s.id === editData.supplierId,
        );
        const buyer = customers.find(
          (c) => c.name === editData.buyerId || c.id === editData.buyerId,
        );

        if (editData.basisId) {
          // Find basis name by ID
          const base = allBases.find((b) => b.id === editData.basisId);
          if (base) setSelectedBasis(base.name);
        }

        if (editData.customerBasisId) {
          // Find basis name by ID
          const base = allBases.find((b) => b.id === editData.customerBasisId);
          if (base) setCustomerBasis(base.name);
        }

        const purchasePriceCompositeId =
          editData.purchasePriceId &&
          editData.purchasePriceIndex !== undefined &&
          editData.purchasePriceIndex !== null
            ? `${editData.purchasePriceId}-${editData.purchasePriceIndex}`
            : editData.purchasePriceId || "";

        const salePriceCompositeId =
          editData.salePriceId &&
          editData.salePriceIndex !== undefined &&
          editData.salePriceIndex !== null
            ? `${editData.salePriceId}-${editData.salePriceIndex}`
            : editData.salePriceId || "";

        // Сохраняем изначальный остаток на складе (с учетом текущей сделки)
        if (editData.warehouseId) {
          // Логика перенесена в хук useOptWarehouseBalance
        }

        const resetValues: OptFormData = {
          dealDate: new Date(editData.dealDate),
          supplierId: supplier?.id || "",
          buyerId: buyer?.id || "",
          warehouseId: editData.warehouseId || "",
          productType: editData.productType || PRODUCT_TYPE.KEROSENE,
          nomenclatureId: (editData as any).nomenclatureId || "",
          nomenclatureQuantity: (editData as any).nomenclatureQuantity?.toString() || "",
          quantityLiters: editData.quantityLiters?.toString() || "",
          density: editData.density?.toString() || "",
          quantityTonnes: formatTonnesForInput(
            Number(editData.quantityTonnes || 0),
          ),
          carrierId: editData.carrierId || "",
          deliveryLocationId: editData.deliveryLocationId || "",
          notes: editData.notes || "",
          isApproxVolume: editData.isApproxVolume || false,
          isPlannedDeal: editData.isPlannedDeal || false,
          inputMode: editData.inputMode === "liters" ? "liters" : "tonnes",
          basis: editData.basis || "",
          basisId: editData.basisId || "",
          customerBasis: editData.customerBasis || "",
          customerBasisId: editData.customerBasisId || "",
          selectedPurchasePriceId: purchasePriceCompositeId,
          selectedSalePriceId: salePriceCompositeId,
          isDraft: editData.isDraft || false,
          isNoDeliveryRequired: editData.isNoDeliveryRequired ?? false,
        };

        initialValuesRef.current = resetValues;
        form.reset(resetValues, { keepDefaultValues: false });

        setNoDeliveryRequired((editData as any).isNoDeliveryRequired || false);
        setSelectedPurchasePriceId(purchasePriceCompositeId);
        setSelectedSalePriceId(salePriceCompositeId);
        setInitialQuantityTonnes(
          isEditing && !editData.isDraft
            ? Number(editData.quantityTonnes || 0)
            : 0,
        );

        if (editData.quantityLiters && !editData.inputMode) {
          setInputMode("liters");
        } else if (editData.inputMode === "liters") {
          setInputMode("liters");
        } else {
          setInputMode("tonnes");
        }
      }
    }, [editData, suppliers, customers, allBases, warehouses, form]);

    const createMutation = useMutation({
      mutationFn: async (data: OptFormData) => {
        const {
          purchasePriceId,
          purchasePriceIndex,
          salePriceId,
          salePriceIndex,
        } = extractPriceIdsForSubmit(
          selectedPurchasePriceId,
          selectedSalePriceId,
          purchasePrices,
          salePrices,
          isWarehouseSupplier && data.productType !== PRODUCT_TYPE.SERVICE,
        );
        const {
          quantityTonnes: _quantityTonnes,
          selectedPurchasePriceId: _selectedPurchasePriceId,
          selectedSalePriceId: _selectedSalePriceId,
          ...formData
        } = data;

        const payload = {
          ...formData,
          supplierId: data.supplierId || null,
          buyerId: data.buyerId || null,
          isDraft: data.isDraft || false,
          isNoDeliveryRequired: noDeliveryRequired,
          inputMode: data.inputMode || inputMode,
          warehouseId:
            isWarehouseSupplier && supplierWarehouse
              ? supplierWarehouse.id
              : null,
          productType: data.productType || PRODUCT_TYPE.KEROSENE,
          nomenclatureId: data.nomenclatureId || null,
          nomenclatureQuantity: data.nomenclatureQuantity ? Number(data.nomenclatureQuantity) : null,
          basis: data.basis || null,
          basisId: data.basisId || null,
          customerBasis: data.customerBasis || null,
          customerBasisId: data.customerBasisId || null,
          carrierId: noDeliveryRequired ? null : (data.carrierId || null),
          deliveryLocationId: noDeliveryRequired ? null : (data.deliveryLocationId || null),
          dealDate: data.dealDate
            ? format(data.dealDate, "yyyy-MM-dd'T'HH:mm:ss")
            : null,
          quantityTonnes: finalTonnes,
          quantityLiters: data.quantityLiters
            ? parseFloat(data.quantityLiters)
            : null,
          density: data.density ? parseFloat(data.density) : null,
          purchasePricePerTonne,
          purchasePriceId: purchasePriceId || null,
          contractNumber:
            purchasePrices.find((price) => price.id === purchasePriceId)?.contractNumber ||
            salePrices.find((price) => price.id === salePriceId)?.contractNumber || null,
          purchasePriceIndex:
            purchasePriceIndex !== undefined ? purchasePriceIndex : null,
          salePricePerTonne,
          salePriceId: salePriceId || null,
          salePriceIndex: salePriceIndex !== undefined ? salePriceIndex : null,
          purchaseAmount: purchaseAmount !== null ? purchaseAmount : null,
          saleAmount: saleAmount !== null ? saleAmount : null,
          purchaseVatRateId,
          purchaseVatRate,
          purchaseVatAmount,
          saleVatRateId,
          saleVatRate,
          saleVatAmount,
          deliveryCost: noDeliveryRequired ? 0 : (deliveryCost !== null ? deliveryCost : null),
          deliveryTariffPerTonne: noDeliveryRequired ? 0 : deliveryTariffPerTonne,
          profit: profit !== null ? profit : null,
        };
        const res = await apiRequest("POST", "/api/opt", payload);
        return res.json();
      },
      onSuccess: (data) => {
        if (data?.id && !data?.isDraft) {
          localStorage.setItem("lastCreatedDeal_opt", JSON.stringify({ id: data.id, timestamp: Date.now() }));
          window.dispatchEvent(new CustomEvent("dealCreated", { detail: { type: "opt", id: data.id } }));
        }
        queryClient.invalidateQueries({ queryKey: ["/api/opt/contract-used"] });
        queryClient.invalidateQueries({
          predicate: (query) => {
            const key = query.queryKey[0] as string;
            return (
              key?.startsWith("/api/opt") || key?.startsWith("/api/warehouses")
            );
          },
        });
        toast({
          title: "Сделка создана",
          description: "Оптовая сделка успешно сохранена",
        });
        setSelectedPurchasePriceId("");
        setSelectedSalePriceId("");
        setSelectedBasis("");
        setCustomerBasis("");
        setNoDeliveryRequired(false);
        setInputMode("tonnes");
        form.reset({
          dealDate: new Date(),
          supplierId: "",
          buyerId: "",
          warehouseId: "",
          productType: PRODUCT_TYPE.KEROSENE,
          nomenclatureId: "",
          nomenclatureQuantity: "",
          quantityLiters: "",
          density: "",
          quantityTonnes: "",
          carrierId: "",
          deliveryLocationId: "",
          notes: "",
          isApproxVolume: false,
          isPlannedDeal: false,
          isNoDeliveryRequired: false,
          selectedPurchasePriceId: "",
          selectedSalePriceId: "",
          basis: "",
          basisId: "",
          customerBasis: "",
          customerBasisId: "",
          inputMode: "tonnes",
        });
        onSuccess?.();
      },
      onError: (error: Error) => {
        showError(error, "opt");
      },
    });

    const updateMutation = useMutation({
      mutationFn: async (data: OptFormData & { id: string }) => {
        const {
          purchasePriceId,
          purchasePriceIndex,
          salePriceId,
          salePriceIndex,
        } = extractPriceIdsForSubmit(
          selectedPurchasePriceId,
          selectedSalePriceId,
          purchasePrices,
          salePrices,
          isWarehouseSupplier && data.productType !== PRODUCT_TYPE.SERVICE,
        );
        const existingDeal =
          editData?.id === data.id && !editData.isDraft && !data.isDraft
            ? editData
            : null;
        const existingMode =
          existingDeal?.inputMode === "liters" ||
          (!existingDeal?.inputMode && !!existingDeal?.quantityLiters)
            ? "liters"
            : "tonnes";
        const sameNumber = (
          left: string | number | null | undefined,
          right: string | number | null | undefined,
        ) => {
          const leftValue =
            left === null || left === undefined || left === ""
              ? null
              : Number(left);
          const rightValue =
            right === null || right === undefined || right === ""
              ? null
              : Number(right);
          return leftValue === null || rightValue === null
            ? leftValue === rightValue
            : Math.abs(leftValue - rightValue) < 0.0000001;
        };
        const sameQuantityInput =
          !!existingDeal &&
          data.inputMode === existingMode &&
          (data.inputMode === "liters"
            ? sameNumber(data.quantityLiters, existingDeal.quantityLiters) &&
              sameNumber(data.density, existingDeal.density)
            : sameNumber(data.quantityTonnes, existingDeal.quantityTonnes));
        const existingWarehouseId =
          isWarehouseSupplier && supplierWarehouse ? supplierWarehouse.id : null;
        const preserveHistoricalAmounts =
          !!existingDeal &&
          sameQuantityInput &&
          sameNumber(data.dealDate.getTime(), new Date(existingDeal.dealDate).getTime()) &&
          data.supplierId === existingDeal.supplierId &&
          data.buyerId === existingDeal.buyerId &&
          data.productType === existingDeal.productType &&
          data.basisId === existingDeal.basisId &&
          data.customerBasisId === existingDeal.customerBasisId &&
          existingWarehouseId === existingDeal.warehouseId &&
          (purchasePriceId || null) === (existingDeal.purchasePriceId || null) &&
          (purchasePriceIndex ?? 0) === (existingDeal.purchasePriceIndex ?? 0) &&
          (salePriceId || null) === (existingDeal.salePriceId || null) &&
          (salePriceIndex ?? 0) === (existingDeal.salePriceIndex ?? 0) &&
          (data.carrierId || null) === (existingDeal.carrierId || null) &&
          (data.deliveryLocationId || null) ===
            (existingDeal.deliveryLocationId || null) &&
          noDeliveryRequired === !!existingDeal.isNoDeliveryRequired;
        const preservedValue = (
          value: string | number | null | undefined,
        ): number | null =>
          value === null || value === undefined ? null : Number(value);
        const {
          quantityTonnes: _quantityTonnes,
          selectedPurchasePriceId: _selectedPurchasePriceId,
          selectedSalePriceId: _selectedSalePriceId,
          id: _id,
          ...formData
        } = data;

        const payload = {
          ...formData,
          supplierId: data.supplierId || null,
          buyerId: data.buyerId || null,
          isDraft: data.isDraft || false,
          isNoDeliveryRequired: noDeliveryRequired,
          inputMode: data.inputMode || inputMode,
          warehouseId:
            isWarehouseSupplier && supplierWarehouse
              ? supplierWarehouse.id
              : null,
          productType: data.productType || PRODUCT_TYPE.KEROSENE,
          nomenclatureId: data.nomenclatureId || null,
          nomenclatureQuantity: data.nomenclatureQuantity ? Number(data.nomenclatureQuantity) : null,
          basis: data.basis || null,
          basisId: data.basisId || null,
          customerBasis: data.customerBasis || null,
          customerBasisId: data.customerBasisId || null,
          carrierId: noDeliveryRequired ? null : (data.carrierId || null),
          deliveryLocationId: noDeliveryRequired ? null : (data.deliveryLocationId || null),
          dealDate: data.dealDate
            ? format(data.dealDate, "yyyy-MM-dd'T'HH:mm:ss")
            : null,
          quantityTonnes: preserveHistoricalAmounts
            ? Number(existingDeal!.quantityTonnes)
            : finalTonnes,
          quantityLiters: data.quantityLiters
            ? parseFloat(data.quantityLiters)
            : null,
          density: data.density ? parseFloat(data.density) : null,
          purchasePricePerTonne: preserveHistoricalAmounts
            ? preservedValue(existingDeal!.purchasePricePerTonne)
            : purchasePricePerTonne,
          purchasePriceId: purchasePriceId || null,
          contractNumber:
            purchasePrices.find((price) => price.id === purchasePriceId)?.contractNumber ||
            salePrices.find((price) => price.id === salePriceId)?.contractNumber || null,
          purchasePriceIndex:
            purchasePriceIndex !== undefined ? purchasePriceIndex : null,
          salePricePerTonne: preserveHistoricalAmounts
            ? preservedValue(existingDeal!.salePricePerTonne)
            : salePricePerTonne,
          salePriceId: salePriceId || null,
          salePriceIndex: salePriceIndex !== undefined ? salePriceIndex : null,
          purchaseAmount: preserveHistoricalAmounts
            ? preservedValue(existingDeal!.purchaseAmount)
            : purchaseAmount,
          saleAmount: preserveHistoricalAmounts
            ? preservedValue(existingDeal!.saleAmount)
            : saleAmount,
        purchaseVatRateId,
        purchaseVatRate,
        purchaseVatAmount,
        saleVatRateId,
        saleVatRate,
        saleVatAmount,
          deliveryCost: preserveHistoricalAmounts
            ? preservedValue(existingDeal!.deliveryCost)
            : noDeliveryRequired
              ? 0
              : deliveryCost,
          deliveryTariffPerTonne: preserveHistoricalAmounts
            ? preservedValue(existingDeal!.deliveryTariffPerTonne)
            : noDeliveryRequired
              ? 0
              : deliveryTariffPerTonne,
          profit: preserveHistoricalAmounts
            ? preservedValue(existingDeal!.profit)
            : profit,
        };
        const res = await apiRequest("PATCH", `/api/opt/${data.id}`, payload);
        return res.json();
      },
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: ["/api/opt/contract-used"] });
        queryClient.invalidateQueries({
          predicate: (query) => {
            const key = query.queryKey[0] as string;
            return (
              key?.startsWith("/api/opt") || key?.startsWith("/api/warehouses")
            );
          },
        });
        toast({
          title: "Сделка обновлена",
          description: "Оптовая сделка успешно обновлена",
        });
        setSelectedPurchasePriceId("");
        setSelectedSalePriceId("");
        setSelectedBasis("");
        setCustomerBasis("");
        setNoDeliveryRequired(false);
        setInputMode("tonnes");
        form.reset({
          dealDate: new Date(),
          supplierId: "",
          buyerId: "",
          warehouseId: "",
          productType: PRODUCT_TYPE.KEROSENE,
          nomenclatureId: "",
          nomenclatureQuantity: "",
          quantityLiters: "",
          density: "",
          quantityTonnes: "",
          carrierId: "",
          deliveryLocationId: "",
          notes: "",
          isApproxVolume: false,
          isPlannedDeal: false,
          isNoDeliveryRequired: false,
          selectedPurchasePriceId: "",
          selectedSalePriceId: "",
          basis: "",
          basisId: "",
          customerBasis: "",
          customerBasisId: "",
          inputMode: "tonnes",
        });
        onSuccess?.();
      },
      onError: (error: Error) => {
        showError(error, "opt");
      },
    });

    const onSubmit = async (data: OptFormData, isDraftSubmit?: boolean) => {
      const isDraft = isDraftSubmit ?? data.isDraft;

      // Если это не черновик, выполняем полную валидацию
      if (!isDraft) {
        // Проверяем наличие количества
        const unitCode = nomenclatureUnitCode.toUpperCase();
        const quantityValid = unitCode === "PCE"
          ? Number(watchNomenclatureQuantity || 0) > 0
          : unitCode === "LTR"
            ? Number(watchLiters || 0) > 0
            : finalTonnes > 0;
        if (!quantityValid) {
          showError(watchProductType === PRODUCT_TYPE.SERVICE
            ? "Укажите количество услуги."
            : "Укажите корректную массу в тоннах или объём в литрах с плотностью.");
          return;
        }

        if (priceRequiresDensity) {
          showError("Для пересчёта цены за литр укажите плотность сделки.");
          return;
        }

        // Проверяем налич �е ошибок в ценах
        if (purchaseAmount === null) {
          showError("Не указана цена покупки. Выберите цену из списка или проверьте настройки поставщика и базиса.");
          return;
        }

        if (saleAmount === null) {
          showError("Не указана цена продажи. Выберите цену из списка или проверьте настройки покупателя.");
          return;
        }

        // Проверяем достаточность объема на складе для складских поставщиков
        if (isWarehouseSupplier && supplierWarehouse) {
          const availableBalanceTonnes = warehouseBalanceAtDateTonnes ?? 0;

          // ВАЖНО: При проверке перед сохранением мы должны убедиться, что
          // остаток БЕЗ учета текущей сделки достаточен для нового объема
          const baseBalanceTonnes = isEditing
            ? availableBalanceTonnes - finalTonnes
            : availableBalanceTonnes;

          if (baseBalanceTonnes < 0) {
            showError(
              `На складе "${supplierWarehouse.name}" на выбранную дату недостаточно топлива. Доступно: ${formatTonnes(baseBalanceTonnes)} т, требуется: ${formatTonnes(finalTonnes)} т`,
            );
            return;
          }
        }

        // Проверяем наличие рассчитанной доставки (только при создании новой сделки и если доставка нужна)
        if (!isEditing && !noDeliveryRequired) {
          const carrierId = data.carrierId;
          const deliveryLocationId = data.deliveryLocationId;

          // Точка поставки обязательна только если нет тарифа базис→базис или склад→базис
          if (!deliveryLocationId && !hasBaseTariff) {
            showError("Не выбрана точка поставки. Заполните раздел «Логистика» перед сохранением сделки.");
            return;
          }
          if (!carrierId) {
            showError("Не выбран перевозчик. Заполните раздел «Логистика» перед сохранением сделки.");
            return;
          }
          if (deliveryCost === null) {
            showError("Не найден тариф доставки для выбранного маршрута. Проверьте настройки логистики или обратитесь к администратору.");
            return;
          }
        }

        if (contractVolumeStatus.status === "error") {
          showError(contractVolumeStatus.message);
          return;
        }

        if (
          !isWarehouseSupplier &&
          supplierContractVolumeStatus.status === "error"
        ) {
          showError(supplierContractVolumeStatus.message);
          return;
        }
      } else {
        // Для черновика проверяем только поставщика и покупателя (уже проверено Zod)
        // Но дополнительно убедимся, что ID не пустые строки
        if (!data.supplierId || !data.buyerId) {
          showError("Для сохранения черновика необходимо выбрать поставщика и покупателя.");
          return;
        }
      }

      if (editData && editData.id) {
        updateMutation.mutate({ ...data, isDraft, id: editData.id });
      } else {
        const isNewDeal = !isEditing;
        const isPublishingDraft = editData?.isDraft && !isDraft;

        if (isNewDeal || isPublishingDraft || editData.id !== undefined) {
          checkDuplicate(() => createMutation.mutate({ ...data, isDraft }));
          return;
        }
        createMutation.mutate({ ...data, isDraft });
      }
    };

    return (
      <>
        <Form {...form}>
          <form
            onSubmit={(e) => e.preventDefault()}
            className="space-y-6"
          >
            <OptMainFields
              preserveLegacySelection={shouldPreserveLegacyNomenclatureSelection({
                isEditing,
                currentNomenclatureId: editData?.nomenclatureId,
                currentProductType: watchProductType,
                originalProductType: editData?.productType,
              })}
              form={form}
              wholesaleSuppliers={wholesaleSuppliers}
              customers={customers}
              selectedSupplier={selectedSupplier}
              selectedBuyer={selectedBuyer}
              selectedBasis={selectedBasis}
              setSelectedBasis={setSelectedBasis}
              customerBasis={customerBasis}
              setCustomerBasis={setCustomerBasis}
              wholesaleBases={wholesaleBases}
            />

            <VolumeInputSection
              form={form}
              setInputMode={setInputMode}
              calculatedTonnes={calculatedTonnes}
              nomenclatureUnitCode={nomenclatureUnitCode}
            />

            <LogisticsSection
              form={form}
              carriers={availableCarriers}
              deliveryLocations={availableLocations}
              bases={allBases}
              deliveryCost={deliveryCost}
              deliveryError={deliveryError}
              autoTariffType={autoDetectedTariff?.tariffType}
              matchedDeliveryCost={matchedDeliveryCost}
              noDeliveryRequired={noDeliveryRequired}
              onNoDeliveryRequiredChange={(val) => {
                setNoDeliveryRequired(val);
                // При самовывозе — автоматически подставить базис поставщика как базис покупателя
                if (val && watchBasisId && allBases) {
                  const base = allBases.find((b) => b.id === watchBasisId);
                  if (base) {
                    form.setValue("customerBasisId", base.id, { shouldDirty: true });
                    form.setValue("customerBasis", base.name, { shouldDirty: true });
                    setCustomerBasis(base.name);
                  }
                }
              }}
            />

            <OptPricingSection
              form={form}
              isWarehouseSupplier={isWarehouseSupplier}
              purchasePrices={purchasePrices}
              salePrices={salePrices}
              selectedPurchasePriceId={selectedPurchasePriceId}
              selectedSalePriceId={selectedSalePriceId}
              setSelectedPurchasePriceId={setSelectedPurchasePriceId}
              setSelectedSalePriceId={setSelectedSalePriceId}
              purchasePricePerTonne={purchasePricePerTonne}
              purchaseAmount={purchaseAmount}
              saleAmount={saleAmount}
              purchaseVatRate={purchaseVatRate}
              purchaseVatAmount={purchaseVatAmount}
              saleVatRate={saleVatRate}
              saleVatAmount={saleVatAmount}
              profit={profit}
              otherServiceFee={otherServiceFee}
              supplierWarehouse={supplierWarehouse}
              purchasePriceRequiresDensity={purchasePriceRequiresDensity}
              isEditing={isEditing}
              contractVolumeStatus={contractVolumeStatus}
              supplierContractVolumeStatus={supplierContractVolumeStatus}
              warehouseBalanceAtDateTonnes={warehouseBalanceAtDateTonnes}
              isWarehouseBalanceLoading={isWarehouseBalanceLoading}
              finalTonnes={finalTonnes}
            />

            <div className="grid gap-4 md:grid-cols-2 items-end">
              <FormField
                control={form.control}
                name="notes"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Примечания</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="Дополнительная информация..."
                        data-testid="input-notes"
                        {...field}
                        value={field.value ?? ""}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="flex flex-col gap-2 pb-2">
                <FormField
                  control={form.control}
                  name="isApproxVolume"
                  render={({ field }) => (
                    <FormItem className="flex items-center gap-2 space-y-0">
                      <FormControl>
                        <Checkbox
                          checked={field.value}
                          onCheckedChange={field.onChange}
                          data-testid="checkbox-approx-volume"
                        />
                      </FormControl>
                      <FormLabel className="text-sm font-normal cursor-pointer">
                        Примерный объем (требует уточнения)
                      </FormLabel>
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="isPlannedDeal"
                  render={({ field }) => (
                    <FormItem className="flex items-center gap-2 space-y-0">
                      <FormControl>
                        <Checkbox
                          checked={field.value}
                          onCheckedChange={field.onChange}
                          data-testid="checkbox-planned-deal"
                        />
                      </FormControl>
                      <FormLabel className="text-sm font-normal cursor-pointer">
                        Планируемая сделка
                      </FormLabel>
                    </FormItem>
                  )}
                />
              </div>
            </div>

            <div className="space-y-2">
              <SpecialConditionsBanner
                counterparty={selectedSupplier}
                label={selectedSupplier?.name}
              />
              <SpecialConditionsBanner
                counterparty={selectedBuyer}
                label={selectedBuyer?.name}
              />
            </div>

            <div className="flex justify-end gap-4 pt-4 border-t">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  form.reset();
                  setSelectedPurchasePriceId("");
                  setSelectedSalePriceId("");
                  onSuccess?.();
                }}
              >
                {editData ? "Отмена" : "Очистить"}
              </Button>

              {!isEditing || (editData && editData.isDraft) ? (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={
                    createMutation.isPending ||
                    updateMutation.isPending ||
                    isChecking
                  }
                  onClick={() => {
                    form.clearErrors();
                    form.handleSubmit(
                      (data) => onSubmit(data, true),
                      (errors) => {
                        showError(getReadableZodError(errors, "Для сохранения черновика необходимо выбрать поставщика и покупателя."));
                      },
                    )();
                  }}
                >
                  {createMutation.isPending ||
                  updateMutation.isPending ||
                  isChecking ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : null}
                  Сохранить черновик
                </Button>
              ) : null}

              <Button
                type="button"
                disabled={
                  createMutation.isPending ||
                  updateMutation.isPending ||
                  isChecking
                }
                onClick={() => {
                  form.handleSubmit(
                    (data) => onSubmit(data, false),
                    (errors) => {
                      showError(getReadableZodError(errors, "Заполните все обязательные поля перед созданием сделки."));
                    },
                  )();
                }}
                data-testid="button-submit-opt"
              >
                {createMutation.isPending ||
                updateMutation.isPending ||
                isChecking ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    {isEditing ? "Сохранение..." : "Создание..."}
                  </>
                ) : (
                  <>
                    {isEditing && !editData.isDraft
                      ? "Сохранить изменения"
                      : "Создать сделку"}
                  </>
                )}
              </Button>
            </div>
          </form>
        </Form>

        <DuplicateAlertDialog
          open={showDuplicateDialog}
          onOpenChange={setShowDuplicateDialog}
          onConfirm={handleConfirm}
          onCancel={handleCancel}
          description="В системе уже есть сделка с такими же параметрами (дата, поставщик, покупатель, базис, место доставки и объем). Продолжить создание?"
        />
        <ErrorModalComponent />
      </>
    );
  },
);
