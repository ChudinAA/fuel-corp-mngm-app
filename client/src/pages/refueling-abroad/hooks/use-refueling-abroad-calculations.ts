import { useMemo } from "react";
import { amountOfStoredVat, amountOfVat } from "@shared/vat";
import { evaluateCommissionFormula } from "../utils";
import { Price } from "@shared/schema";
import { usePriceExtraction } from "@/pages/shared/hooks/use-price-extraction";
import { parsePriceCompositeId } from "@/pages/shared/utils/price-utils";
import { useContractVolume } from "@/pages/shared/hooks/use-contract-volume";
import { useSelectedPriceVat } from "@/pages/shared/hooks/use-selected-price-vat";
import { ChainBankCommissionItem, ChainItem } from "../components/deal-chain";
import {
  ChainIntermediaryItem,
  computeBankCommission,
  computeIntermediaryCommission,
} from "../components/deal-chain/types";
import {
  calculateRefuelingAmount,
  calculateRefuelingMassTonnes,
  calculateRefuelingPricePerTonne,
} from "../unit-calculations";

interface UseRefuelingAbroadCalculationsProps {
  inputMode: "liters" | "tonnes";
  quantityLiters: string;
  density: string;
  quantityTonnes: string;
  nomenclatureUnitCode?: string;
  nomenclatureQuantity?: string;
  purchaseExchangeRate: number;
  saleExchangeRate: number;
  purchasePrices: Price[];
  salePrices: Price[];
  selectedPurchasePriceId: string;
  selectedSalePriceId: string;
  productType: string;
  chainItems: ChainItem[];
  initialQuantityTonnes?: number;
  initialPurchaseAmountUsd?: number;
  initialSaleAmountUsd?: number;
}

export function useRefuelingAbroadCalculations({
  inputMode,
  quantityLiters,
  density,
  quantityTonnes,
  nomenclatureUnitCode,
  nomenclatureQuantity,
  purchaseExchangeRate,
  saleExchangeRate,
  salePrices,
  purchasePrices,
  selectedPurchasePriceId,
  selectedSalePriceId,
  productType,
  chainItems,
  initialQuantityTonnes = 0,
  initialPurchaseAmountUsd = 0,
  initialSaleAmountUsd = 0,
}: UseRefuelingAbroadCalculationsProps) {
  const isService = productType === "service";
  const isPieceService = isService && nomenclatureUnitCode?.toUpperCase() === "PCE";
  const isLiterService = isService && nomenclatureUnitCode?.toUpperCase() === "LTR";
  const finalTonnes = isPieceService || isLiterService ? 0 :
    calculateRefuelingMassTonnes(
      inputMode,
      inputMode === "liters" ? quantityLiters : quantityTonnes,
      density,
    ) ?? 0;
  const {
    purchasePrice: extractedPurchasePrice,
    purchasePriceUnit,
    salePrice: extractedSalePrice,
    salePriceUnit,
  } = usePriceExtraction({
    purchasePrices,
    salePrices,
    selectedPurchasePriceId,
    selectedSalePriceId,
    isWarehouseSupplier: false,
    supplierWarehouse: undefined,
    selectedSupplier: undefined,
    productType,
  });
  const purchaseVat = useSelectedPriceVat(purchasePrices, selectedPurchasePriceId);
  const saleVat = useSelectedPriceVat(salePrices, selectedSalePriceId);

  const purchasePrice = useMemo(() => {
    return extractedPurchasePrice;
  }, [extractedPurchasePrice]);

  const salePrice = useMemo(() => {
    return extractedSalePrice;
  }, [extractedSalePrice]);

  const purchasePricePerTonne = useMemo(
    () =>
      purchasePrice === null
        ? null
        : calculateRefuelingPricePerTonne(
            purchasePrice,
            inputMode,
            density,
            purchasePriceUnit,
          ),
    [purchasePrice, inputMode, density, purchasePriceUnit],
  );

  const salePricePerTonne = useMemo(
    () =>
      salePrice === null
        ? null
        : calculateRefuelingPricePerTonne(
            salePrice,
            inputMode,
            density,
            salePriceUnit,
          ),
    [salePrice, inputMode, density, salePriceUnit],
  );

  const serviceQuantity = isPieceService
    ? Number(nomenclatureQuantity || 0)
    : isLiterService
      ? Number(quantityLiters || 0)
      : null;
  const serviceUnit = isPieceService ? "piece" : isLiterService ? "liter" : null;
  const purchaseAmountUsd = useMemo(() => {
    if (serviceQuantity !== null && purchasePriceUnit === serviceUnit) {
      return purchasePrice === null || !Number.isFinite(serviceQuantity)
        ? null
        : purchasePrice * serviceQuantity;
    }
    return calculateRefuelingAmount(purchasePricePerTonne, finalTonnes);
  }, [serviceQuantity, serviceUnit, purchasePriceUnit, purchasePrice, purchasePricePerTonne, finalTonnes]);

  const saleAmountUsd = useMemo(() => {
    if (serviceQuantity !== null && salePriceUnit === serviceUnit) {
      return salePrice === null || !Number.isFinite(serviceQuantity)
        ? null
        : salePrice * serviceQuantity;
    }
    return calculateRefuelingAmount(salePricePerTonne, finalTonnes);
  }, [serviceQuantity, serviceUnit, salePriceUnit, salePrice, salePricePerTonne, finalTonnes]);
  const purchaseVatRateId = purchaseVat.vatRateId;
  const purchaseVatRate = purchaseVat.vatRate;
  const saleVatRateId = saleVat.vatRateId;
  const saleVatRate = saleVat.vatRate;
  const purchaseVatAmountUsd = purchaseAmountUsd === null ? null : amountOfVat(purchaseAmountUsd, purchaseVatRate);
  const saleVatAmountUsd = saleAmountUsd === null ? null : amountOfVat(saleAmountUsd, saleVatRate);
  const purchaseVatAmountRub = purchaseVatAmountUsd !== null && purchaseExchangeRate > 0
    ? purchaseVatAmountUsd * purchaseExchangeRate
    : null;
  const saleVatAmountRub = saleVatAmountUsd !== null && saleExchangeRate > 0
    ? saleVatAmountUsd * saleExchangeRate
    : null;

  const totalIntermediaryCommissionUsd = useMemo(() => {
    const intermediaryChainItems = chainItems.filter(
      (i): i is ChainIntermediaryItem => i.type === "intermediary",
    );
    return intermediaryChainItems.reduce((sum, item) => {
      return (
        sum +
        computeIntermediaryCommission(
          item.incomeType,
          item.rateValue,
          saleAmountUsd ?? 0,
          finalTonnes,
        )
      );
    }, 0);
  }, [chainItems, saleAmountUsd, finalTonnes]);

  const totalBankCommissionUsd = useMemo(() => {
    const bankChainItems = chainItems.filter(
      (i): i is ChainBankCommissionItem => i.type === "bank_commission",
    );
    return bankChainItems.reduce((sum, item) => {
      return (
        sum +
        computeBankCommission(
          item.commissionType,
          item.percent,
          item.minValue,
          purchaseAmountUsd ?? 0,
        )
      );
    }, 0);
  }, [chainItems, purchaseAmountUsd]);

  const purchaseAmountRub = useMemo(() => {
    return purchaseAmountUsd !== null && purchaseExchangeRate > 0
      ? purchaseAmountUsd * purchaseExchangeRate
      : null;
  }, [purchaseAmountUsd, purchaseExchangeRate]);

  const saleAmountRub = useMemo(() => {
    return saleAmountUsd !== null && saleExchangeRate > 0
      ? saleAmountUsd * saleExchangeRate
      : null;
  }, [saleAmountUsd, saleExchangeRate]);

  const totalIntermediaryCommissionRub = useMemo(() => {
    return saleExchangeRate
      ? totalIntermediaryCommissionUsd * saleExchangeRate
      : purchaseExchangeRate
        ? totalIntermediaryCommissionUsd * purchaseExchangeRate
        : 0;
  }, [totalIntermediaryCommissionUsd, saleExchangeRate, purchaseExchangeRate]);

  const totalBankCommissionRub = useMemo(() => {
    return saleExchangeRate
      ? totalBankCommissionUsd * saleExchangeRate
      : purchaseExchangeRate
        ? totalBankCommissionUsd * purchaseExchangeRate
        : 0;
  }, [totalBankCommissionUsd, saleExchangeRate, purchaseExchangeRate]);

  const profitUsd = useMemo(() => {
    if (purchaseAmountUsd === null || saleAmountUsd === null) return null;
    const commission = totalIntermediaryCommissionUsd + totalBankCommissionUsd;
    return amountOfStoredVat(saleAmountUsd, saleVatAmountUsd) -
      amountOfStoredVat(purchaseAmountUsd, purchaseVatAmountUsd) - commission;
  }, [
    purchaseAmountUsd,
    saleAmountUsd,
    purchaseVatAmountUsd,
    saleVatAmountUsd,
    totalIntermediaryCommissionUsd,
    totalBankCommissionUsd,
  ]);

  const profitRub = useMemo(() => {
    if (purchaseAmountRub === null || saleAmountRub === null) return null;
    const commissionRubVal =
      totalIntermediaryCommissionRub + totalBankCommissionRub || 0;
    return amountOfStoredVat(saleAmountRub, saleVatAmountRub) -
      amountOfStoredVat(purchaseAmountRub, purchaseVatAmountRub) - commissionRubVal;
  }, [
    purchaseAmountRub,
    saleAmountRub,
    purchaseVatAmountRub,
    saleVatAmountRub,
    totalIntermediaryCommissionRub,
    totalBankCommissionRub,
  ]);

  // Логика проверки объема по договору
  const contractVolumeStatus = useContractVolume({
    priceId: parsePriceCompositeId(selectedSalePriceId).priceId,
    currentQuantityTonnes: finalTonnes,
    initialQuantityTonnes,
    mode: "refueling-abroad",
    currentDealAmount: saleAmountUsd ?? 0,
    initialDealAmount: initialSaleAmountUsd,
  });

  // Логика проверки объема по договору поставщика
  const supplierContractVolumeStatus = useContractVolume({
    priceId: parsePriceCompositeId(selectedPurchasePriceId).priceId,
    currentQuantityTonnes: finalTonnes,
    initialQuantityTonnes,
    mode: "refueling-abroad",
    currentDealAmount: purchaseAmountUsd ?? 0,
    initialDealAmount: initialPurchaseAmountUsd,
  });

  return {
    finalTonnes,
    purchasePrice,
    salePrice,
    purchasePricePerTonne,
    salePricePerTonne,
    purchaseAmountUsd,
    saleAmountUsd,
    purchaseAmountRub,
    saleAmountRub,
    purchaseVatRateId,
    purchaseVatRate,
    purchaseVatAmountUsd,
    purchaseVatAmountRub,
    saleVatRateId,
    saleVatRate,
    saleVatAmountUsd,
    saleVatAmountRub,
    totalIntermediaryCommissionUsd,
    totalIntermediaryCommissionRub,
    totalBankCommissionUsd,
    totalBankCommissionRub,
    profitUsd,
    profitRub,
    contractVolumeStatus,
    supplierContractVolumeStatus,
  };
}
