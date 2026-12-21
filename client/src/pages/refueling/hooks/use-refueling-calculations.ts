import { useMemo } from "react";
import { amountOfStoredVat, amountOfVat } from "@shared/vat";
import type { Supplier, Warehouse, Price } from "@shared/schema";
import { EQUIPMENT_TYPE, PRODUCT_TYPE } from "@shared/constants";
import { usePriceExtraction } from "../../shared/hooks/use-price-extraction";
import { parsePriceCompositeId } from "@/pages/shared/utils/price-utils";
import { useContractVolume } from "@/pages/shared/hooks/use-contract-volume";
import { useWarehouseBalance } from "@/hooks/use-warehouse-balance";
import { useEquipmentBalance } from "@/hooks/use-equipment-balance";
import {
  formatTonnes,
} from "@shared/units";
import { normalizeCurrencyForDisplay } from "../utils";
import {
  calculateRefuelingAmount,
  calculateRefuelingMassTonnes,
  calculateRefuelingPricePerTonne,
  type RefuelingPriceUnit,
} from "../unit-calculations";
import { useSelectedPriceVat } from "@/pages/shared/hooks/use-selected-price-vat";

interface UseRefuelingCalculationsProps {
  inputMode: "liters" | "tonnes";
  quantityLiters: string;
  density: string;
  quantityTonnes: string;
  isWarehouseSupplier: boolean;
  supplierWarehouse: Warehouse | undefined;
  selectedBasis: string;
  selectedBasisId?: string;
  purchasePrices: Price[];
  salePrices: Price[];
  selectedPurchasePriceId: string;
  selectedSalePriceId: string;
  selectedSupplier: Supplier | undefined;
  productType: string;
  nomenclatureUnitCode?: string;
  nomenclatureQuantity?: string;
  isEditing: boolean;
  initialQuantityTonnes?: number;
  initialPurchaseAmount?: number;
  initialSaleAmount?: number;
  refuelingDate?: Date;
  isPriceRecharge?: boolean;
  isPvkjRecharge?: boolean;
  setSalePriceZero?: boolean;
  equipmentType?: string;
  selectedEquipmentId?: string;
  equipmentBalanceTonnes?: number;
  /** Включено ли агентское вознаграждение в экономику сделки */
  isAgentFeeEnabled?: boolean;
  /** Включена ли прочая услуга в экономику сделки */
  isOtherServiceEnabled?: boolean;
  initialAgentFee?: number;
  initialAgentFeeRatePerTonne?: number;
  initialOtherServiceFee?: number;
  initialOtherServiceName?: string | null;
  initialOtherServiceType?: string | null;
  initialOtherServiceQuantity?: number | null;
}

export function useRefuelingCalculations({
  inputMode,
  quantityLiters,
  density,
  quantityTonnes,
  isWarehouseSupplier,
  supplierWarehouse,
  selectedBasis,
  selectedBasisId,
  purchasePrices,
  salePrices,
  selectedPurchasePriceId,
  selectedSalePriceId,
  selectedSupplier,
  productType,
  nomenclatureUnitCode,
  nomenclatureQuantity,
  isEditing,
  initialQuantityTonnes = 0,
  initialPurchaseAmount = 0,
  initialSaleAmount = 0,
  refuelingDate,
  isPriceRecharge = false,
  isPvkjRecharge = false,
  setSalePriceZero = false,
  equipmentType = EQUIPMENT_TYPE.COMMON,
  selectedEquipmentId,
  equipmentBalanceTonnes = 0,
  isAgentFeeEnabled = true,
  isOtherServiceEnabled = true,
  initialAgentFee = 0,
  initialAgentFeeRatePerTonne = 0,
  initialOtherServiceFee = 0,
  initialOtherServiceName = null,
  initialOtherServiceType = null,
  initialOtherServiceQuantity = null,
}: UseRefuelingCalculationsProps) {
  const quantityInput = inputMode === "liters" ? quantityLiters : quantityTonnes;
  const isPieceService = productType === PRODUCT_TYPE.SERVICE && nomenclatureUnitCode?.toUpperCase() === "PCE";
  const isLiterService = productType === PRODUCT_TYPE.SERVICE && nomenclatureUnitCode?.toUpperCase() === "LTR";
  const finalTonnes = isPieceService || isLiterService ? 0 :
    calculateRefuelingMassTonnes(inputMode, quantityInput, density) ?? 0;
  const normalizedInitialQuantityTonnes = Math.max(
    0,
    Number.isFinite(initialQuantityTonnes) ? initialQuantityTonnes : 0,
  );

  const isLikMode = equipmentType === EQUIPMENT_TYPE.LIK;

  const { data: warehouseData, isLoading: isHistoricalLoading } = useWarehouseBalance(
    isWarehouseSupplier && !isLikMode ? supplierWarehouse?.id : undefined,
    refuelingDate,
    productType
  );

  const { data: currentWarehouseData, isLoading: isCurrentLoading } = useWarehouseBalance(
    isWarehouseSupplier && !isLikMode ? supplierWarehouse?.id : undefined,
    new Date(),
    productType
  );

  // For LIK mode: fetch equipment cost at refueling date
  const { data: equipmentData, isLoading: isEquipmentLoading } = useEquipmentBalance(
    isLikMode ? selectedEquipmentId : undefined,
    refuelingDate,
    productType
  );

  const warehouseBalanceAtDate = useMemo(() => {
    if (isHistoricalLoading || isCurrentLoading) return null;
    const histTonnes = Number(
      (warehouseData as { balanceTonnes?: unknown } | null)?.balanceTonnes,
    );
    const currTonnes = Number(
      (currentWarehouseData as { balanceTonnes?: unknown } | null)
        ?.balanceTonnes,
    );
    if (!Number.isFinite(histTonnes) || !Number.isFinite(currTonnes)) {
      return null;
    }
    const baseBalanceTonnes = Math.min(
      Math.max(0, histTonnes),
      Math.max(0, currTonnes),
    );
    return isEditing
      ? baseBalanceTonnes + initialQuantityTonnes
      : baseBalanceTonnes;
  }, [warehouseData, currentWarehouseData, isHistoricalLoading, isCurrentLoading, isEditing, initialQuantityTonnes]);

  const warehousePriceAtDate = useMemo(() => {
    if (isHistoricalLoading) return null;
    if (!warehouseData || typeof warehouseData !== "object") return null;
    if (
      "averageCostPerTonne" in warehouseData &&
      warehouseData.averageCostPerTonne != null
    ) {
      return Number(warehouseData.averageCostPerTonne);
    }
    const rate = Number(
      (warehouseData as { averageCostPerTonne?: unknown })
        .averageCostPerTonne,
    );
    return Number.isFinite(rate) ? rate : null;
  }, [warehouseData, isHistoricalLoading]);

  const isBalanceLoading = isHistoricalLoading || isCurrentLoading;

  const {
    purchasePrice: extractedPurchasePrice,
    purchasePriceUnit: extractedPurchasePriceUnit,
    salePrice: extractedSalePrice,
    salePriceUnit: extractedSalePriceUnit,
  } = usePriceExtraction({
    purchasePrices,
    salePrices,
    selectedPurchasePriceId,
    selectedSalePriceId,
    isWarehouseSupplier,
    supplierWarehouse,
    selectedSupplier,
    productType,
    basisId: selectedBasisId,
  });
  const purchaseVat = useSelectedPriceVat(purchasePrices, selectedPurchasePriceId);
  const saleVat = useSelectedPriceVat(salePrices, selectedSalePriceId);

  // Equipment (СЗ) average cost at the refueling date
  const equipmentPriceAtDate = useMemo(() => {
    if (!isLikMode || isEquipmentLoading) return null;
    if (!equipmentData || typeof equipmentData !== "object") return null;
    if ("averageCostPerTonne" in equipmentData && equipmentData.averageCostPerTonne != null) {
      return Number(equipmentData.averageCostPerTonne);
    }
    const rate = Number(
      (equipmentData as { averageCostPerTonne?: unknown })
        .averageCostPerTonne,
    );
    return Number.isFinite(rate) ? rate : null;
  }, [isLikMode, equipmentData, isEquipmentLoading]);

  const purchasePrice = useMemo(() => {
    // LIK mode: cost comes from the selected equipment (СЗ) average cost at refueling date.
    if (isLikMode && productType !== PRODUCT_TYPE.SERVICE) {
      return equipmentPriceAtDate !== null ? equipmentPriceAtDate : extractedPurchasePrice;
    }
    // Warehouse supplier cost remains authoritative for fuel and PVKJ.
    if (isWarehouseSupplier && productType !== PRODUCT_TYPE.SERVICE) {
      return warehousePriceAtDate !== null ? warehousePriceAtDate : extractedPurchasePrice;
    }
    return extractedPurchasePrice;
  }, [isLikMode, isWarehouseSupplier, productType, equipmentPriceAtDate, warehousePriceAtDate, extractedPurchasePrice]);

  const isRechargeActive =
    (isPriceRecharge && productType === PRODUCT_TYPE.SERVICE) ||
    (isPvkjRecharge && productType === PRODUCT_TYPE.PVKJ);

  const salePrice = useMemo(() => {
    if (setSalePriceZero && productType === PRODUCT_TYPE.SERVICE) {
      return 0;
    }
    if (isPriceRecharge && productType === PRODUCT_TYPE.SERVICE) {
      return purchasePrice;
    }
    if (isPvkjRecharge && productType === PRODUCT_TYPE.PVKJ) {
      return purchasePrice;
    }
    return extractedSalePrice;
  }, [setSalePriceZero, isPriceRecharge, isPvkjRecharge, productType, purchasePrice, extractedSalePrice]);

  const equipmentCostSelected =
    isLikMode &&
    productType !== PRODUCT_TYPE.SERVICE &&
    equipmentPriceAtDate !== null;
  const warehouseCostSelected =
    isWarehouseSupplier &&
    productType !== PRODUCT_TYPE.SERVICE &&
    warehousePriceAtDate !== null;
  const purchasePriceUnit: RefuelingPriceUnit = equipmentCostSelected
    ? "tonne"
    : warehouseCostSelected
      ? "tonne"
      : extractedPurchasePriceUnit;
  const salePriceUnit: RefuelingPriceUnit = isRechargeActive
    ? purchasePriceUnit
    : extractedSalePriceUnit;

  const purchasePricePerTonne = calculateRefuelingPricePerTonne(
    purchasePrice,
    inputMode,
    density,
    purchasePriceUnit,
  );
  const salePricePerTonne = calculateRefuelingPricePerTonne(
    salePrice,
    inputMode,
    density,
    salePriceUnit,
  );
  const purchaseAmount = calculateRefuelingAmount(
    purchasePricePerTonne,
    finalTonnes,
  );
  const baseSaleAmount = calculateRefuelingAmount(
    salePricePerTonne,
    finalTonnes,
  );
  const directServiceQuantity = isPieceService
    ? Number.parseFloat(nomenclatureQuantity || "0")
    : isLiterService
      ? Number.parseFloat(quantityLiters || "0")
      : null;
  const directServiceUnit = isPieceService ? "piece" : isLiterService ? "liter" : null;
  const piecePurchaseAmount =
    directServiceQuantity !== null && purchasePrice !== null &&
    purchasePriceUnit === directServiceUnit && Number.isFinite(directServiceQuantity)
      ? purchasePrice * directServiceQuantity
      : null;
  const pieceSaleAmount =
    directServiceQuantity !== null && salePrice !== null &&
    salePriceUnit === directServiceUnit && Number.isFinite(directServiceQuantity)
      ? salePrice * directServiceQuantity
      : null;
  const effectivePurchaseAmount = piecePurchaseAmount ?? purchaseAmount;
  const effectiveBaseSaleAmount = pieceSaleAmount ?? baseSaleAmount;
  const warehouseVatPerTonne = Number(
    (warehouseData as { averageVatPerTonne?: string | number } | null)?.averageVatPerTonne ?? 0,
  );
  const purchaseVatRateId = warehouseCostSelected || equipmentCostSelected ? null : purchaseVat.vatRateId;
  const purchaseVatRate = warehouseCostSelected || equipmentCostSelected ? null : purchaseVat.vatRate;
  const purchaseVatAmount = effectivePurchaseAmount === null
    ? null
    : warehouseCostSelected && Number.isFinite(warehouseVatPerTonne)
      ? warehouseVatPerTonne * finalTonnes
      : equipmentCostSelected
        ? 0
        : amountOfVat(effectivePurchaseAmount, purchaseVatRate);
  const effectiveSaleVatRateId = isRechargeActive ? purchaseVatRateId : saleVat.vatRateId;
  const effectiveSaleVatRate = isRechargeActive ? purchaseVatRate : saleVat.vatRate;
  const saleVatAmount = effectiveBaseSaleAmount === null
    ? null
    : isRechargeActive && warehouseCostSelected
      ? (Number.isFinite(warehouseVatPerTonne) ? warehouseVatPerTonne * finalTonnes : 0)
      : isRechargeActive && equipmentCostSelected
        ? 0
        : amountOfVat(effectiveBaseSaleAmount, effectiveSaleVatRate);

  const agentFeeRatePerTonne = initialAgentFeeRatePerTonne;

  const agentFee = useMemo(() => {
    return agentFeeRatePerTonne > 0 && finalTonnes > 0
      ? agentFeeRatePerTonne * finalTonnes
      : initialAgentFee;
  }, [agentFeeRatePerTonne, finalTonnes, initialAgentFee]);

  const otherServiceName = initialOtherServiceName;
  const otherServiceType = initialOtherServiceType;
  const otherServiceQuantity = initialOtherServiceQuantity == null
    ? null
    : String(initialOtherServiceQuantity);
  const hasOtherService = Boolean(
    initialOtherServiceName || initialOtherServiceType || initialOtherServiceFee,
  );
  const otherServiceFee = initialOtherServiceFee;

  // Эффективные суммы с учётом чекбоксов включения
  const effectiveAgentFee = isAgentFeeEnabled ? agentFee : 0;
  const effectiveOtherServiceFee = isOtherServiceEnabled ? otherServiceFee : 0;
  const saleAmount =
    effectiveBaseSaleAmount !== null
      ? effectiveBaseSaleAmount +
        (isRechargeActive
          ? effectiveAgentFee + effectiveOtherServiceFee
          : 0)
      : null;

  const netPurchaseAmount = amountOfStoredVat(effectivePurchaseAmount, purchaseVatAmount);
  const netSaleAmount = amountOfStoredVat(saleAmount, saleVatAmount);
  const rawProfit =
    effectivePurchaseAmount !== null && saleAmount !== null
      ? netSaleAmount - netPurchaseAmount - effectiveAgentFee - effectiveOtherServiceFee
      : null;
  const profit =
    rawProfit === null ? null : normalizeCurrencyForDisplay(rawProfit, 2);

  const getWarehouseStatus = (): {
    status: "ok" | "warning" | "error";
    message: string;
  } => {
    if (productType === PRODUCT_TYPE.SERVICE) {
      return { status: "ok", message: "—" };
    }

    if (equipmentType === EQUIPMENT_TYPE.LIK) {
      const likBalanceTonnes = Math.max(
        0,
        Number.isFinite(equipmentBalanceTonnes) ? equipmentBalanceTonnes : 0,
      );
      const availableTonnes = isEditing
        ? likBalanceTonnes + initialQuantityTonnes
        : likBalanceTonnes;
      if (!selectedEquipmentId) {
        if (finalTonnes <= 0) {
          return { status: "ok", message: "Выберите ТЗК" };
        }
        return { status: "error", message: "Выберите ТЗК" };
      }
      if (finalTonnes <= 0) {
        return { status: "ok", message: `${formatTonnes(availableTonnes)} т` };
      }
      const likRemaining = availableTonnes - finalTonnes;
      if (likRemaining >= 0) {
        return { status: "ok", message: `ОК: ${formatTonnes(likRemaining)} т` };
      } else {
        return {
          status: "error",
          message: `Недостаточно на ТЗК! Доступно: ${formatTonnes(availableTonnes)} т`,
        };
      }
    }

    if (!isWarehouseSupplier) {
      return { status: "ok", message: "Объем не со склада" };
    }

    if (!supplierWarehouse) {
      return { status: "ok", message: "—" };
    }

    if (isBalanceLoading) {
      return { status: "ok", message: "Загрузка..." };
    }

    const availableBalance = warehouseBalanceAtDate !== null ? warehouseBalanceAtDate : 0;

    if (finalTonnes <= 0) {
      return { status: "ok", message: `${formatTonnes(availableBalance)} т` };
    }
    
    const remaining = availableBalance - finalTonnes;

    if (remaining >= 0) {
      return { status: "ok", message: `ОК: ${formatTonnes(remaining)} т` };
    } else {
      return {
        status: "error",
        message: `Недостаточно! Доступно: ${formatTonnes(availableBalance)} т`,
      };
    }
  };

  const warehouseStatus = getWarehouseStatus();

  // Логика проверки объема по договору
  const contractVolumeStatus = useContractVolume({
    priceId: parsePriceCompositeId(selectedSalePriceId).priceId,
    currentQuantityTonnes: finalTonnes,
    initialQuantityTonnes: normalizedInitialQuantityTonnes,
    mode: "refueling",
    currentDealAmount: saleAmount ?? 0,
    initialDealAmount: initialSaleAmount,
  });

  // Логика проверки объема по договору поставщика
  const supplierContractVolumeStatus = useContractVolume({
    priceId: parsePriceCompositeId(selectedPurchasePriceId).priceId,
    currentQuantityTonnes: finalTonnes,
    initialQuantityTonnes: normalizedInitialQuantityTonnes,
    mode: "refueling",
    currentDealAmount: purchaseAmount ?? 0,
    initialDealAmount: initialPurchaseAmount,
  });

  return {
    finalTonnes,
    purchasePrice,
    salePrice,
    purchasePriceUnit,
    salePriceUnit,
    purchasePricePerTonne,
    salePricePerTonne,
    purchaseAmount: effectivePurchaseAmount,
    purchaseVatRateId,
    purchaseVatRate,
    purchaseVatAmount,
    saleAmount,
    saleVatRateId: effectiveSaleVatRateId,
    saleVatRate: effectiveSaleVatRate,
    saleVatAmount,
    isRechargeActive,
    agentFee,
    agentFeeRatePerTonne,
    otherServiceFee,
    hasOtherService,
    otherServiceName,
    otherServiceType,
    otherServiceQuantity,
    profit,
    warehouseStatus,
    contractVolumeStatus,
    supplierContractVolumeStatus,
  };
}
