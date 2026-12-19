import { CalculatedField } from "./calculated-field";
import { formatNumber, formatCurrency } from "../utils";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useState } from "react";
import { Plus, AlertTriangle } from "lucide-react";
import { MOVEMENT_TYPE } from "@shared/constants";
import { formatPricePerTonne } from "@shared/units";
import { AddPriceDialog } from "@/pages/prices/components/add-price-dialog";
import {
  formatMovementPriceOption,
  type MovementInputMode,
} from "../unit-calculations";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  FormControl,
  FormField,
  FormItem,
  FormLabel,
} from "@/components/ui/form";
import type { UseFormReturn } from "react-hook-form";
import type { MovementFormData } from "../schemas";
import type { VatAdjustment } from "../hooks/use-movement-calculations";
import { ContractHint } from "@/pages/shared/components/contract-hint";

interface WarehouseService {
  serviceName?: string | null;
  serviceType: string;
  serviceValue: string;
}

interface MovementCostSummaryProps {
  form: UseFormReturn<MovementFormData>;
  availablePrices: any[];
  purchasePrice: number | null;
  purchaseAmount: number;
  vatRate?: number | null;
  vatAmount?: number;
  storageCost: number;
  warehouseServicesCost?: number;
  destinationWarehouseServices?: WarehouseService[];
  deliveryCost: number;
  costPerTonne: number;
  inputMode: MovementInputMode;
  density: string;
  watchMovementType: string;
  selectedPurchasePriceId: string;
  setSelectedPurchasePriceId: (id: string) => void;
  vatAdjustment?: VatAdjustment;
  rawTotalCost?: number;
}

function getServiceTypeLabel(service: WarehouseService): string {
  if (service.serviceName && service.serviceName.trim()) return service.serviceName.trim();
  if (service.serviceType === "royalty_per_ton") return "Роялти/т";
  if (service.serviceType === "percent_of_amount") return "% от суммы";
  if (service.serviceType === "fixed") return "Фикс.";
  return service.serviceType;
}

function getServiceTypeDescription(service: WarehouseService): string {
  const value = parseFloat(service.serviceValue || "0");
  if (service.serviceType === "royalty_per_ton") return `${formatNumber(value)} ₽/т`;
  if (service.serviceType === "percent_of_amount") return `${formatNumber(value)}%`;
  if (service.serviceType === "fixed") return `${formatNumber(value)} ₽`;
  return service.serviceValue;
}

export function MovementCostSummary({
  form,
  availablePrices,
  purchasePrice,
  purchaseAmount,
  vatRate,
  vatAmount = 0,
  storageCost,
  warehouseServicesCost = 0,
  destinationWarehouseServices = [],
  deliveryCost,
  costPerTonne,
  inputMode,
  density,
  watchMovementType,
  selectedPurchasePriceId,
  setSelectedPurchasePriceId,
  vatAdjustment,
  rawTotalCost,
}: MovementCostSummaryProps) {
  const { hasPermission } = useAuth();
  const [addPurchasePriceOpen, setAddPurchasePriceOpen] = useState(false);

  const hasServices = warehouseServicesCost > 0;
  const selectedPrice = availablePrices.find((price) =>
    selectedPurchasePriceId === price.priceId ||
    selectedPurchasePriceId.startsWith(`${price.priceId}-`)
  );
  const colCount = hasServices ? 7 : 6;
  const gridClass = hasServices
    ? "grid gap-2 items-start md:grid-cols-2 lg:grid-cols-6"
    : "grid gap-2 items-start md:grid-cols-2 lg:grid-cols-5";
  
  const costLabel = vatAdjustment
    ? vatAdjustment.type === "deduct"
      ? "Себест-ть (−НДС)"
      : "Себест-ть (+НДС)"
    : "Себест-ть";

  return (
    <div className="space-y-3">
      <div className={gridClass}>
        <div>
          {watchMovementType === MOVEMENT_TYPE.SUPPLY && availablePrices.length > 0 ? (
            <FormField
              control={form.control}
              name="selectedPurchasePriceId"
              render={({ field }) => (
                <FormItem className="space-y-1">
                  <FormLabel className="flex h-4 items-center text-xs leading-4 text-muted-foreground">Цена закупки</FormLabel>
                  <div className="flex gap-1">
                    <Select
                      onValueChange={(value) => {
                        setSelectedPurchasePriceId(value);
                        field.onChange(value);
                      }}
                      value={selectedPurchasePriceId}
                    >
                      <FormControl>
                        <SelectTrigger data-testid="select-purchase-price" className="flex-1">
                          <SelectValue placeholder="Выберите цену" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {availablePrices.map((p) => (
                          <SelectItem
                            key={`${p.priceId}-${p.index}`}
                            value={`${p.priceId}-${p.index}`}
                          >
                            {formatMovementPriceOption(
                              p.price,
                              p.rateUnit === "liter" ||
                              p.rateUnit === "tonne"
                                ? p.rateUnit
                                : inputMode === "liters"
                                  ? "liter"
                                  : "tonne",
                              density,
                            )}
                          </SelectItem>
                        ))}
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
                  <ContractHint contractNumber={selectedPrice?.contractNumber} contractName={selectedPrice?.contractName} />
                </FormItem>
              )}
            />
          ) : (
            <div className="flex items-end gap-1">
              <CalculatedField
                label="Цена закупки"
                value={
                  purchasePrice !== null
                    ? formatPricePerTonne(purchasePrice)
                    : "нет цены!"
                }
                suffix={purchasePrice !== null ? " ₽/т" : ""}
              />
              {hasPermission("prices", "create") &&
                watchMovementType === MOVEMENT_TYPE.SUPPLY && (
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
          )}
        </div>

        <div className="min-w-0">
          <CalculatedField
            label="Сумма покупки"
            value={formatCurrency(purchaseAmount)}
          />
          <p
            className="mt-1 truncate text-xs text-muted-foreground"
            data-testid="movement-vat-summary"
            title={vatRate != null ? `НДС ${formatNumber(vatRate)}%` : "НДС со склада"}
          >
            {vatRate != null ? `НДС ${formatNumber(vatRate)}%` : "НДС со склада"}:{" "}
            {vatAmount > 0 ? formatCurrency(vatAmount) : "—"}
          </p>
        </div>
        <CalculatedField label="Хранение" value={formatCurrency(storageCost)} />
        {hasServices && (
          <div className="flex flex-col gap-1">
            <CalculatedField
              label="Услуги склада"
              value={formatCurrency(warehouseServicesCost)}
            />
            {destinationWarehouseServices.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {destinationWarehouseServices.map((svc, idx) => (
                  <Badge
                    key={idx}
                    variant="secondary"
                    className="text-[10px] px-1.5 py-0 h-4 font-normal"
                    title={getServiceTypeDescription(svc)}
                  >
                    {getServiceTypeLabel(svc)}
                  </Badge>
                ))}
              </div>
            )}
          </div>
        )}
        <CalculatedField label="Доставка" value={formatCurrency(deliveryCost)} />
        <CalculatedField
          label={costLabel}
          value={formatPricePerTonne(costPerTonne)}
          suffix=" ₽/т"
        />
      </div>

      {vatAdjustment && (
        <div
          className={`rounded-md border p-3 space-y-1.5 ${
            vatAdjustment.type === "deduct"
              ? "border-amber-300 bg-amber-50 dark:bg-amber-950 dark:border-amber-700"
              : "border-blue-300 bg-blue-50 dark:bg-blue-950 dark:border-blue-700"
          }`}
          data-testid="vat-adjustment-info"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle
              className={`h-4 w-4 mt-0.5 shrink-0 ${
                vatAdjustment.type === "deduct"
                  ? "text-amber-600 dark:text-amber-400"
                  : "text-blue-600 dark:text-blue-400"
              }`}
            />
            <p
              className={`text-sm font-medium ${
                vatAdjustment.type === "deduct"
                  ? "text-amber-800 dark:text-amber-200"
                  : "text-blue-800 dark:text-blue-200"
              }`}
            >
              {vatAdjustment.description}
            </p>
          </div>
          <div className="ml-6 space-y-0.5 text-sm">
            {vatAdjustment.type === "deduct" ? (
              <>
                <div className="flex items-center gap-3 text-muted-foreground">
                  <span>Себестоимость без вычета НДС:</span>
                  <span className="font-medium">
                    {formatCurrency(vatAdjustment.rawTotal)}
                  </span>
                </div>
                <div className="flex items-center gap-3 text-amber-800 dark:text-amber-200">
                  <span>После вычета НДС 20%:</span>
                  <span className="font-semibold">
                    {formatCurrency(vatAdjustment.adjustedTotal)}
                  </span>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center gap-3 text-muted-foreground">
                  <span>Себестоимость без НДС:</span>
                  <span className="font-medium">
                    {formatCurrency(vatAdjustment.rawTotal)}
                  </span>
                </div>
                <div className="flex items-center gap-3 text-blue-800 dark:text-blue-200">
                  <span>С добавлением НДС 20%:</span>
                  <span className="font-semibold">
                    {formatCurrency(vatAdjustment.adjustedTotal)}
                  </span>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      <AddPriceDialog
        isInline
        inlineOpen={addPurchasePriceOpen}
        onInlineOpenChange={setAddPurchasePriceOpen}
      />
    </div>
  );
}
