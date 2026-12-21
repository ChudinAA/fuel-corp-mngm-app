import { Badge } from "@/components/ui/badge";
import type { ComboboxOption } from "@/components/ui/combobox";
import { formatNumber } from "../utils";
import { getWarehouseDisplayName } from "@/pages/warehouses/utils";

interface WarehouseVatOptionData {
  id: string;
  name: string;
  webName?: string | null;
  vatRateAssigned?: boolean | null;
  vatRate?: number | string | null;
}

function getVatLabel(warehouse: WarehouseVatOptionData): string {
  if (!warehouse.vatRateAssigned) return "НДС —";
  return warehouse.vatRate == null
    ? "Без НДС"
    : `НДС ${formatNumber(warehouse.vatRate)}%`;
}

function getVatBadgeClassName(warehouse: WarehouseVatOptionData): string {
  if (!warehouse.vatRateAssigned) {
    return "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200";
  }
  if (warehouse.vatRate == null) {
    return "border-slate-300 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200";
  }
  return "border-blue-300 bg-blue-50 text-blue-800 dark:border-blue-700 dark:bg-blue-950 dark:text-blue-200";
}

function WarehouseVatBadge({ warehouse }: { warehouse: WarehouseVatOptionData }) {
  const label = getVatLabel(warehouse);
  return (
    <Badge
      variant="outline"
      title={warehouse.vatRateAssigned ? label : "Ставка будет закреплена при первом новом перемещении"}
      className={`h-5 shrink-0 whitespace-nowrap px-1.5 text-[10px] font-medium leading-none ${getVatBadgeClassName(warehouse)}`}
    >
      {label}
    </Badge>
  );
}

export function warehouseVatComboboxOption(
  warehouse: WarehouseVatOptionData,
): ComboboxOption {
  const badgeLabel = getVatLabel(warehouse);
  const content = (
    <div className="flex min-w-0 items-center gap-2">
      <span className="min-w-0 truncate">{getWarehouseDisplayName(warehouse)}</span>
      <WarehouseVatBadge warehouse={warehouse} />
    </div>
  );
  return {
    value: warehouse.id,
    label: `${getWarehouseDisplayName(warehouse)} ${badgeLabel}`,
    render: content,
    selectedRender: content,
  };
}
