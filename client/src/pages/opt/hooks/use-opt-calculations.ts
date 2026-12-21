import { useMemo } from "react";
import { amountOfStoredVat, amountOfVat } from "@shared/vat";
import type { Price, Warehouse, Base, Supplier } from "@shared/schema";
import type { DeliveryCostApiRecord } from "@/pages/delivery/types";
import { DELIVERY_ENTITY_TYPE, PRODUCT_TYPE } from "@shared/constants";
import { usePriceExtraction } from "../../shared/hooks/use-price-extraction";
import { useContractVolume } from "@/pages/shared/hooks/use-contract-volume";
import { parsePriceCompositeId } from "@/pages/shared/utils/price-utils";
import { useOptWarehouseBalance } from "./use-opt-warehouse-balance";
import { useSelectedPriceVat } from "@/pages/shared/hooks/use-selected-price-vat";
import {
  formatTonnesForInput,
} from "@shared/units";
import {
  calculateOptTonnes,
  contractPricePerTonne,
  type OptInputMode,
} from "../unit-calculations";

interface UseOptCalculationsProps {
  inputMode: OptInputMode;
  quantityLiters: string;
  density: string;
  quantityTonnes: string;
  isWarehouseSupplier: boolean;
  supplierWarehouse: Warehouse | undefined;
  basisId: string;
  customerBasisId: string;
  purchasePrices: Price[];
  salePrices: Price[];
  selectedPurchasePriceId: string;
  selectedSalePriceId: string;
  deliveryCosts: DeliveryCostApiRecord[] | undefined;
  carrierId: string;
  deliveryLocationId: string;
  isEditing: boolean;
  initialQuantityTonnes?: number;
  dealDate?: Date;
  productType: string;
  nomenclatureUnitCode?: string;
  nomenclatureQuantity?: string;
  selectedSupplier?: Supplier;
  noDeliveryRequired?: boolean;
  initialPurchaseAmount?: number;
  initialSaleAmount?: number;
}

export function useOptCalculations({
  inputMode,
  quantityLiters,
  density,
  quantityTonnes,
  isWarehouseSupplier,
  supplierWarehouse,
  basisId,
  customerBasisId,
  purchasePrices,
  salePrices,
  selectedPurchasePriceId,
  selectedSalePriceId,
  deliveryCosts,
  carrierId,
  deliveryLocationId,
  isEditing,
  initialQuantityTonnes = 0,
  dealDate,
  productType,
  nomenclatureUnitCode,
  nomenclatureQuantity,
  selectedSupplier,
  noDeliveryRequired = false,
  initialPurchaseAmount = 0,
  initialSaleAmount = 0,
}: UseOptCalculationsProps) {
  const isPieceService = productType === PRODUCT_TYPE.SERVICE && nomenclatureUnitCode?.toUpperCase() === "PCE";
  const isLiterService = productType === PRODUCT_TYPE.SERVICE && nomenclatureUnitCode?.toUpperCase() === "LTR";
  const finalTonnes = isPieceService || isLiterService ? 0 : calculateOptTonnes({
    inputMode,
    quantityTonnes,
    quantityLiters,
    density,
  });
  const calculatedTonnes =
    finalTonnes > 0 ? formatTonnesForInput(finalTonnes) : "";

  const {
    availableBalanceTonnes: warehouseBalanceAtDateTonnes,
    warehousePricePerTonne: warehousePricePerTonneAtDate,
    warehouseVatPerTonne: warehouseVatPerTonneAtDate,
    isLoading: isWarehouseBalanceLoading,
  } = useOptWarehouseBalance({
    productType,
    warehouseId: isWarehouseSupplier ? supplierWarehouse?.id : undefined,
    dealDate,
    editQuantityTonnes: isEditing
      ? initialQuantityTonnes.toString()
      : "0",
  });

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
    productType,
  });
  const purchaseVat = useSelectedPriceVat(purchasePrices, selectedPurchasePriceId);
  const saleVat = useSelectedPriceVat(salePrices, selectedSalePriceId);

  const useWarehouseCost = isWarehouseSupplier &&
    productType !== PRODUCT_TYPE.SERVICE &&
    warehousePricePerTonneAtDate !== null;
  const purchasePriceUnit =
    useWarehouseCost
      ? "tonne"
      : extractedPurchasePriceUnit;
  const salePriceUnit = extractedSalePriceUnit;

  const rawPurchasePrice =
    useWarehouseCost
      ? warehousePricePerTonneAtDate
      : extractedPurchasePrice;
  const purchasePricePerTonne =
    useWarehouseCost
      ? warehousePricePerTonneAtDate
      : contractPricePerTonne(rawPurchasePrice, purchasePriceUnit, density);
  const salePricePerTonne = contractPricePerTonne(
    extractedSalePrice,
    salePriceUnit,
    density,
  );
  const densityValue = parseFloat(density);
  const validDensity = Number.isFinite(densityValue) && densityValue > 0;
  const purchasePriceRequiresDensity =
    purchasePriceUnit === "liter" && !validDensity;
  const salePriceRequiresDensity = salePriceUnit === "liter" && !validDensity;
  const priceRequiresDensity =
    !isLiterService && (purchasePriceRequiresDensity || salePriceRequiresDensity);

  // Получение стоимости доставки с гибким поиском тарифа по приоритету:
  // 1. Самовывоз (noDeliveryRequired) → 0
  // 2. Точка поставки → delivery_location (если выбрана)
  // 3. Базис поставщика → базис покупателя (base → base)
  // 4. Склад поставщика → базис покупателя (warehouse → base)
  const matchedDeliveryCost = useMemo(() => {
    if (noDeliveryRequired) {
      return null;
    }
    if (!carrierId || !deliveryCosts) {
      return null;
    }

    const baseId = basisId;
    const warehouse = supplierWarehouse;

    // Приоритет 1: тариф через конкретную точку поставки
    if (deliveryLocationId) {
      const cost = deliveryCosts.find((dc) => {
        const matchesCarrier = dc.carrierId === carrierId;
        const matchesDestination =
          dc.toEntityType === DELIVERY_ENTITY_TYPE.DELIVERY_LOCATION &&
          dc.toEntityId === deliveryLocationId;

        let matchesSource = false;
        if (
          warehouse &&
          dc.fromEntityType === DELIVERY_ENTITY_TYPE.WAREHOUSE &&
          dc.fromEntityId === warehouse.id
        ) {
          matchesSource = true;
        } else if (
          baseId &&
          dc.fromEntityType === DELIVERY_ENTITY_TYPE.BASE &&
          dc.fromEntityId === baseId
        ) {
          matchesSource = true;
        }

        return matchesCarrier && matchesDestination && matchesSource && dc.isActive;
      });

      if (cost?.costPerTonne) {
        return cost;
      }
    }

    // Приоритет 2: тариф базис поставщика → базис покупателя
    if (baseId && customerBasisId) {
      const cost = deliveryCosts.find((dc) =>
        dc.carrierId === carrierId &&
        dc.isActive &&
        dc.fromEntityType === DELIVERY_ENTITY_TYPE.BASE &&
        dc.fromEntityId === baseId &&
        dc.toEntityType === DELIVERY_ENTITY_TYPE.BASE &&
        dc.toEntityId === customerBasisId
      );

      if (cost?.costPerTonne) {
        return cost;
      }
    }

    // Приоритет 3: тариф склад поставщика → базис покупателя
    if (warehouse && customerBasisId) {
      const cost = deliveryCosts.find((dc) =>
        dc.carrierId === carrierId &&
        dc.isActive &&
        dc.fromEntityType === DELIVERY_ENTITY_TYPE.WAREHOUSE &&
        dc.fromEntityId === warehouse.id &&
        dc.toEntityType === DELIVERY_ENTITY_TYPE.BASE &&
        dc.toEntityId === customerBasisId
      );

      if (cost?.costPerTonne) {
        return cost;
      }
    }

    return null;
  }, [
    noDeliveryRequired,
    deliveryLocationId,
    carrierId,
    deliveryCosts,
    basisId,
    customerBasisId,
    supplierWarehouse,
  ]);
  const deliveryCost =
    noDeliveryRequired
      ? 0
      : matchedDeliveryCost && finalTonnes > 0
        ? Number(matchedDeliveryCost.costPerTonne) * finalTonnes
        : null;

  const directServiceQuantity = isPieceService
    ? Number(nomenclatureQuantity || 0)
    : isLiterService
      ? Number(quantityLiters || 0)
      : null;
  const directServiceUnit = isPieceService ? "piece" : isLiterService ? "liter" : null;
  const purchaseAmount = directServiceQuantity !== null && purchasePriceUnit === directServiceUnit
    ? Number.isFinite(directServiceQuantity) && directServiceQuantity >= 0 && rawPurchasePrice !== null
      ? rawPurchasePrice * directServiceQuantity
      : null
    : purchasePricePerTonne !== null && finalTonnes > 0
      ? purchasePricePerTonne * finalTonnes
      : null;
  const saleAmount = directServiceQuantity !== null && salePriceUnit === directServiceUnit
    ? Number.isFinite(directServiceQuantity) && directServiceQuantity >= 0 && extractedSalePrice !== null
      ? extractedSalePrice * directServiceQuantity
      : null
    : salePricePerTonne !== null && finalTonnes > 0
      ? salePricePerTonne * finalTonnes
      : null;
  const purchaseVatRateId = useWarehouseCost ? null : purchaseVat.vatRateId;
  const purchaseVatRate = useWarehouseCost ? null : purchaseVat.vatRate;
  const purchaseVatAmount = purchaseAmount === null
    ? null
    : useWarehouseCost
      ? (warehouseVatPerTonneAtDate ?? 0) * finalTonnes
      : amountOfVat(purchaseAmount, purchaseVatRate);
  const saleVatRateId = saleVat.vatRateId;
  const saleVatRate = saleVat.vatRate;
  const saleVatAmount = saleAmount === null ? null : amountOfVat(saleAmount, saleVatRate);
  const netPurchaseAmount = amountOfStoredVat(purchaseAmount, purchaseVatAmount);
  const netSaleAmount = amountOfStoredVat(saleAmount, saleVatAmount);

  const otherServiceFee = 0;

  const profit = useMemo(() => {
    if (
      purchaseAmount !== null &&
      saleAmount !== null &&
      deliveryCost !== null
    ) {
      return netSaleAmount - netPurchaseAmount - deliveryCost - otherServiceFee;
    }
    if (purchaseAmount !== null && saleAmount !== null) {
      return netSaleAmount - netPurchaseAmount - otherServiceFee;
    }
    return null;
  }, [purchaseAmount, saleAmount, purchaseVatAmount, saleVatAmount, deliveryCost, otherServiceFee, netPurchaseAmount, netSaleAmount]);

  const deliveryTariffPerTonne =
    deliveryCost !== null && finalTonnes > 0
      ? deliveryCost / finalTonnes
      : null;

  // Логика проверки объема по договору
  const contractVolumeStatus = useContractVolume({
    priceId: parsePriceCompositeId(selectedSalePriceId).priceId,
    currentQuantityTonnes: finalTonnes,
    initialQuantityTonnes,
    mode: "opt",
    currentDealAmount: saleAmount ?? 0,
    initialDealAmount: initialSaleAmount || (salePricePerTonne ?? 0) * initialQuantityTonnes,
  });

  // Логика проверки объема по договору поставщика
  const supplierContractVolumeStatus = useContractVolume({
    priceId: parsePriceCompositeId(selectedPurchasePriceId).priceId,
    currentQuantityTonnes: finalTonnes,
    initialQuantityTonnes,
    mode: "opt",
    currentDealAmount: purchaseAmount ?? 0,
    initialDealAmount: initialPurchaseAmount || (purchasePricePerTonne ?? 0) * initialQuantityTonnes,
  });

  return {
    calculatedTonnes,
    finalTonnes,
    purchasePricePerTonne,
    salePricePerTonne,
    purchasePriceUnit,
    salePriceUnit,
    purchasePriceRequiresDensity,
    salePriceRequiresDensity,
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
  };
}
