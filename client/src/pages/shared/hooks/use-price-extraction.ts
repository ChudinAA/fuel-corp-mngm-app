
import { useMemo } from "react";
import type { Price, Supplier, Warehouse } from "@shared/schema";
import { PRODUCT_TYPE } from "@shared/constants";
import {
  extractPriceRate,
  warehouseAverageCostRate,
  type PriceRateUnit,
} from "../utils/price-rate";

type WarehouseWithCostRates = Warehouse & {
  averageCostPerTonne?: string | null;
  pvkjAverageCostPerTonne?: string | null;
};

interface UsePriceExtractionProps {
  purchasePrices: Price[];
  salePrices: Price[];
  selectedPurchasePriceId: string;
  selectedSalePriceId: string;
  isWarehouseSupplier: boolean;
  supplierWarehouse?: WarehouseWithCostRates;
  selectedSupplier?: Supplier;
  productType?: string;
  basisId?: string;
}

export function usePriceExtraction({
  purchasePrices,
  salePrices,
  selectedPurchasePriceId,
  selectedSalePriceId,
  isWarehouseSupplier,
  supplierWarehouse,
  selectedSupplier,
  productType,
  basisId,
}: UsePriceExtractionProps) {
  const purchaseRate = useMemo(() => {
    if (isWarehouseSupplier && supplierWarehouse && productType !== PRODUCT_TYPE.SERVICE) {
      return warehouseAverageCostRate(
        productType === PRODUCT_TYPE.PVKJ
          ? supplierWarehouse.pvkjAverageCostPerTonne
          : supplierWarehouse.averageCostPerTonne,
      );
    }

    return extractPriceRate(purchasePrices, selectedPurchasePriceId);
  }, [purchasePrices, selectedPurchasePriceId, isWarehouseSupplier, supplierWarehouse, selectedSupplier, productType, basisId]);

  const saleRate = useMemo(() => {
    return extractPriceRate(salePrices, selectedSalePriceId);
  }, [salePrices, selectedSalePriceId]);

  return {
    purchasePrice: purchaseRate.value,
    purchasePriceUnit: purchaseRate.unit as PriceRateUnit,
    salePrice: saleRate.value,
    salePriceUnit: saleRate.unit,
  };
}
