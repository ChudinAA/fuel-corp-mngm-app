import {
  FormField,
  FormItem,
  FormLabel,
  FormControl,
  FormMessage,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { UseFormReturn } from "react-hook-form";
import type { Price, Warehouse } from "@shared/schema";
import type { OptFormData } from "../schemas";
import { COUNTERPARTY_TYPE, COUNTERPARTY_ROLE, PRODUCT_TYPE } from "@shared/constants";
import { CalculatedField } from "./calculated-field";
import { formatCurrency } from "../utils";
import { formatPricePerTonne, formatTonnes } from "@shared/units";
import { contractPricePerTonne } from "../unit-calculations";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Plus } from "lucide-react";
import { useState } from "react";
import { AddPriceDialog } from "@/pages/prices/components/add-price-dialog";
import { useAuth } from "@/hooks/use-auth";
import { ContractHint, getSelectedPriceContract } from "@/pages/shared/components/contract-hint";
import { getPriceRateOptions } from "@/pages/shared/utils/price-rate";

interface OptPricingSectionProps {
  form: UseFormReturn<OptFormData>;
  isWarehouseSupplier: boolean;
  purchasePrices: Price[];
  salePrices: Price[];
  selectedPurchasePriceId: string;
  selectedSalePriceId: string;
  setSelectedPurchasePriceId: (id: string) => void;
  setSelectedSalePriceId: (id: string) => void;
  purchasePricePerTonne: number | null;
  purchaseAmount: number | null;
  purchaseVatRate?: number | null;
  purchaseVatAmount?: number | null;
  saleAmount: number | null;
  saleVatRate?: number | null;
  saleVatAmount?: number | null;
  profit: number | null;
  otherServiceFee?: number;
  supplierWarehouse: Warehouse | undefined;
  purchasePriceRequiresDensity: boolean;
  isEditing: boolean;
  contractVolumeStatus: { status: "ok" | "warning" | "error"; message: string };
  supplierContractVolumeStatus: {
    status: "ok" | "warning" | "error";
    message: string;
  };
  warehouseBalanceAtDateTonnes: number | null;
  isWarehouseBalanceLoading?: boolean;
  finalTonnes: number;
}

export function OptPricingSection({
  form,
  isWarehouseSupplier,
  purchasePrices,
  salePrices,
  selectedPurchasePriceId,
  selectedSalePriceId,
  setSelectedPurchasePriceId,
  setSelectedSalePriceId,
  purchasePricePerTonne,
  purchaseAmount,
  purchaseVatRate,
  purchaseVatAmount,
  saleAmount,
  saleVatRate,
  saleVatAmount,
  profit,
  otherServiceFee = 0,
  supplierWarehouse,
  purchasePriceRequiresDensity,
  isEditing,
  contractVolumeStatus,
  supplierContractVolumeStatus,
  warehouseBalanceAtDateTonnes,
  isWarehouseBalanceLoading,
  finalTonnes,
}: OptPricingSectionProps) {
  const { hasPermission } = useAuth();

  const watchSupplierId = form.watch("supplierId");
  const watchBuyerId = form.watch("buyerId");
  const watchBasisId = form.watch("basisId");
  const watchBasis = form.watch("basis");
  const watchCustomerBasisId = form.watch("customerBasisId");
  const watchCustomerBasis = form.watch("customerBasis");
  const watchProductType = form.watch("productType");
  const watchDensity = form.watch("density");
  const formatPriceOption = (value: number, unit: string) => {
    if (watchProductType === PRODUCT_TYPE.SERVICE && unit === "piece") {
      return `${new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(value)} ₽/шт.`;
    }
    if (watchProductType === PRODUCT_TYPE.SERVICE && unit === "liter") {
      return `${new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)} ₽/л`;
    }
    const pricePerTonne = contractPricePerTonne(value, unit as any, watchDensity);
    return pricePerTonne === null
      ? "Укажите плотность"
      : `${formatPricePerTonne(pricePerTonne)} ₽/т`;
  };

  const [addPurchasePriceOpen, setAddPurchasePriceOpen] = useState(false);
  const handlePurchasePriceCreated = (id: string) => {
    form.setValue("selectedPurchasePriceId", id);
  };

  const [addSalePriceOpen, setAddSalePriceOpen] = useState(false);
  const handleSalePriceCreated = (id: string) => {
    form.setValue("selectedSalePriceId", id);
  };

  const getWarehouseStatus = (): {
    status: "ok" | "warning" | "error";
    message: string;
  } => {
    if (!isWarehouseSupplier || watchProductType === PRODUCT_TYPE.SERVICE) {
      return { status: "ok", message: "Объем не со склада" };
    }

    if (!supplierWarehouse) {
      return { status: "ok", message: "—" };
    }

    const availableBalanceTonnes = warehouseBalanceAtDateTonnes ?? 0;

    // Остаток на складе сейчас (без учета текущего ввода)
    if (finalTonnes <= 0) {
      return {
        status: "ok",
        message: `${formatTonnes(availableBalanceTonnes)} т`,
      };
    }

    // Показываем сколько останется: (Доступно) - (Новый ввод)
    const remaining = availableBalanceTonnes - finalTonnes;

    if (remaining >= 0) {
      return {
        status: "ok",
        message: `ОК: ${formatTonnes(remaining)} т`,
      };
    } else {
      return {
        status: "error",
        message: `Недостаточно! Доступно: ${formatTonnes(availableBalanceTonnes)} т`,
      };
    }
  };

  const warehouseStatus = getWarehouseStatus();

  return (
    <>
      <div className="grid items-start gap-3 md:grid-cols-4">
        {(!isWarehouseSupplier || watchProductType === PRODUCT_TYPE.SERVICE) && purchasePrices.length > 0 ? (
          <FormField
            control={form.control}
            name="selectedPurchasePriceId"
            render={({ field }) => {
              const firstPriceId =
                purchasePrices.length > 0
                  ? `${purchasePrices[0].id}-0`
                  : undefined;
              const effectiveValue =
                selectedPurchasePriceId || field.value || firstPriceId;
              const selectedContract = getSelectedPriceContract(purchasePrices, effectiveValue);

              if (!selectedPurchasePriceId && !field.value && firstPriceId) {
                setSelectedPurchasePriceId(firstPriceId);
                field.onChange(firstPriceId);
              }

              return (
                <FormItem className="space-y-1">
                  <FormLabel className="flex h-4 items-center text-xs leading-4 text-muted-foreground">
                    Покупка
                  </FormLabel>
                  <div className="flex gap-1">
                    <Select
                      onValueChange={(value) => {
                        field.onChange(value);
                        setSelectedPurchasePriceId(value);
                      }}
                      value={effectiveValue}
                    >
                      <FormControl>
                        <SelectTrigger
                          data-testid="select-purchase-price"
                          className="flex-1"
                        >
                          <SelectValue placeholder="Выберите цену" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {purchasePrices.map((price) =>
                          getPriceRateOptions(price).map(({ value, unit }, idx) => {
                            if (value === null) return null;
                            return (
                              <SelectItem
                                key={`${price.id}-${idx}`}
                                value={`${price.id}-${idx}`}
                              >
                                {formatPriceOption(value, unit)}
                              </SelectItem>
                            );
                          }),
                        )}
                      </SelectContent>
                    </Select>
                    {hasPermission("prices", "create") && (
                      <Button
                        type="button"
                        size="icon"
                        variant="outline"
                        onClick={() => setAddPurchasePriceOpen(true)}
                        data-testid="button-add-purchase-price-inline"
                      >
                        <Plus className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                  <ContractHint contractNumber={selectedContract?.contractNumber} contractName={(selectedContract as any)?.contractName} />
                  <FormMessage />
                </FormItem>
              );
            }}
          />
        ) : !isWarehouseSupplier ? (
          <div className="flex items-end gap-1">
            <CalculatedField label="Покупка" value="Нет цены!" status="error" />
            {hasPermission("prices", "create") && (
              <Button
                type="button"
                size="icon"
                variant="outline"
                onClick={() => setAddPurchasePriceOpen(true)}
                data-testid="button-add-purchase-price-inline"
              >
                <Plus className="h-4 w-4" />
              </Button>
            )}
          </div>
        ) : (
          <CalculatedField
            label="Покупка"
            value={
              purchasePricePerTonne !== null
                ? formatPricePerTonne(purchasePricePerTonne)
                : purchasePriceRequiresDensity
                  ? "Укажите плотность"
                : isWarehouseSupplier && isWarehouseBalanceLoading
                  ? "Загрузка..."
                  : "Нет цены!"
            }
            suffix={purchasePricePerTonne !== null ? " ₽/т" : ""}
            status={
              purchasePricePerTonne !== null ||
              (isWarehouseSupplier && isWarehouseBalanceLoading)
                ? "ok"
                : "error"
            }
          />
        )}

        <CalculatedField
          label="Сумма закупки"
          value={
            purchaseAmount !== null ? formatCurrency(purchaseAmount) : "Ошибка"
          }
          status={purchaseAmount !== null ? "ok" : "error"}
        />

        {salePrices.length > 0 ? (
          <FormField
            control={form.control}
            name="selectedSalePriceId"
            render={({ field }) => {
              const firstPriceId =
                salePrices.length > 0 ? `${salePrices[0].id}-0` : undefined;
              const effectiveValue =
                selectedSalePriceId || field.value || firstPriceId;
              const selectedContract = getSelectedPriceContract(salePrices, effectiveValue);

              if (!selectedSalePriceId && !field.value && firstPriceId) {
                setSelectedSalePriceId(firstPriceId);
                field.onChange(firstPriceId);
              }

              return (
                <FormItem className="space-y-1">
                  <FormLabel className="flex h-4 items-center text-xs leading-4 text-muted-foreground">
                    Продажа
                  </FormLabel>
                  <div className="flex gap-1">
                    <Select
                      onValueChange={(value) => {
                        field.onChange(value);
                        setSelectedSalePriceId(value);
                      }}
                      value={effectiveValue}
                    >
                      <FormControl>
                        <SelectTrigger
                          data-testid="select-sale-price"
                          className="flex-1"
                        >
                          <SelectValue placeholder="Выберите цену" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {salePrices.map((price) =>
                          getPriceRateOptions(price).map(({ value, unit }, idx) => {
                            if (value === null) return null;
                            return (
                              <SelectItem
                                key={`${price.id}-${idx}`}
                                value={`${price.id}-${idx}`}
                              >
                                {formatPriceOption(value, unit)}
                              </SelectItem>
                            );
                          }),
                        )}
                      </SelectContent>
                    </Select>
                    {hasPermission("prices", "create") && (
                      <Button
                        type="button"
                        size="icon"
                        variant="outline"
                        onClick={() => setAddSalePriceOpen(true)}
                        data-testid="button-add-sale-price-inline"
                      >
                        <Plus className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                  <ContractHint contractNumber={selectedContract?.contractNumber} contractName={(selectedContract as any)?.contractName} />
                  <FormMessage />
                </FormItem>
              );
            }}
          />
        ) : (
          <div className="flex items-end gap-1">
            <CalculatedField label="Продажа" value="Нет цены!" status="error" />
            {hasPermission("prices", "create") && (
              <Button
                type="button"
                size="icon"
                variant="outline"
                onClick={() => setAddSalePriceOpen(true)}
                data-testid="button-add-sale-price-inline"
              >
                <Plus className="h-4 w-4" />
              </Button>
            )}
          </div>
        )}

        <CalculatedField
          label="Сумма продажи"
          value={saleAmount !== null ? formatCurrency(saleAmount) : "Ошибка"}
          status={saleAmount !== null ? "ok" : "error"}
        />
      </div>

      <div className="grid gap-2 md:grid-cols-4">
        <CalculatedField
          label="Объем на складе"
          value={
            isWarehouseBalanceLoading ? "Загрузка..." : warehouseStatus.message
          }
          status={isWarehouseBalanceLoading ? "ok" : warehouseStatus.status}
        />

        <CalculatedField
          label="Доступн. об-м Поставщика"
          value={
            isWarehouseSupplier ? "ОК" : supplierContractVolumeStatus.message
          }
          status={
            isWarehouseSupplier ? "ok" : supplierContractVolumeStatus.status
          }
        />

        <CalculatedField
          label="Доступн. об-м Покупателя"
          value={contractVolumeStatus.message}
          status={contractVolumeStatus.status}
        />

        <CalculatedField
          label="Прибыль"
          value={profit !== null ? formatCurrency(profit) : "—"}
          status={
            profit !== null && profit >= 0
              ? "ok"
              : profit !== null
                ? "warning"
                : undefined
          }
        />
      </div>

      {otherServiceFee > 0 && (
        <Alert>
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>
            Прочие услуги: {formatCurrency(otherServiceFee)} ₽
          </AlertDescription>
        </Alert>
      )}

      <AddPriceDialog
        isInline
        inlineOpen={addPurchasePriceOpen}
        onInlineOpenChange={setAddPurchasePriceOpen}
        onCreated={handlePurchasePriceCreated}
        inlineDefaults={{
          counterpartyType: COUNTERPARTY_TYPE.WHOLESALE,
          counterpartyRole: COUNTERPARTY_ROLE.SUPPLIER,
          counterpartyId: watchSupplierId || "",
          basisId: watchBasisId || undefined,
          basis: watchBasis || "",
          productType: (watchProductType as any) || PRODUCT_TYPE.KEROSENE,
          nomenclatureId: form.getValues("nomenclatureId") || undefined,
        }}
      />
      <div className="grid grid-cols-2 gap-3">
        <div className="text-xs text-muted-foreground">
          НДС покупки{purchaseVatRate != null ? ` (${purchaseVatRate}%)` : " со склада"}:{" "}
          <span className="font-medium text-foreground">{purchaseVatAmount != null ? formatCurrency(purchaseVatAmount) : "—"}</span>
        </div>
        <div className="text-xs text-muted-foreground">
          НДС продажи{saleVatRate != null ? ` (${saleVatRate}%)` : ""}:{" "}
          <span className="font-medium text-foreground">{saleVatAmount != null ? formatCurrency(saleVatAmount) : "—"}</span>
        </div>
      </div>

      <AddPriceDialog
        isInline
        inlineOpen={addSalePriceOpen}
        onInlineOpenChange={setAddSalePriceOpen}
        onCreated={handleSalePriceCreated}
        inlineDefaults={{
          counterpartyType: COUNTERPARTY_TYPE.WHOLESALE,
          counterpartyRole: COUNTERPARTY_ROLE.BUYER,
          counterpartyId: watchBuyerId || "",
          basisId: watchCustomerBasisId || undefined,
          basis: watchCustomerBasis || "",
          productType: (watchProductType as any) || PRODUCT_TYPE.KEROSENE,
          nomenclatureId: form.getValues("nomenclatureId") || undefined,
        }}
      />
    </>
  );
}
