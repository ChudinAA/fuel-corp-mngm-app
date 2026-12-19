export type VatRateIdentity = {
  vatRateId?: string | null;
  vatRate?: number | string | null;
};

export function hasCurrentWarehouseVatRateAssignment(
  warehouse: VatRateIdentity & {
    vatRateAssigned?: boolean | null;
    vatRateLockVersion?: number | null;
  },
): boolean {
  return warehouse.vatRateAssigned === true && Number(warehouse.vatRateLockVersion ?? 0) >= 1;
}

function normalizedRate(rate: number | string | null | undefined): number | null {
  if (rate === null || rate === undefined || rate === "") return null;
  const value = Number(rate);
  return Number.isFinite(value) ? value : Number.NaN;
}

export function sameVatRate(
  left: VatRateIdentity,
  right: VatRateIdentity,
): boolean {
  if ((left.vatRateId ?? null) !== (right.vatRateId ?? null)) return false;
  const leftRate = normalizedRate(left.vatRate);
  const rightRate = normalizedRate(right.vatRate);
  if (Number.isNaN(leftRate) || Number.isNaN(rightRate)) return false;
  if (leftRate === null || rightRate === null) return leftRate === rightRate;
  return Math.abs(leftRate - rightRate) < 0.00005;
}

export function vatRateIdentityKey(identity: VatRateIdentity): string {
  const rate = normalizedRate(identity.vatRate);
  return `${identity.vatRateId ?? "no-id"}:${rate === null ? "no-rate" : rate}`;
}

export function describeVatRate(identity: VatRateIdentity): string {
  const rate = normalizedRate(identity.vatRate);
  if (rate !== null && Number.isFinite(rate)) return `${rate}%`;
  if (identity.vatRateId) return "ставке из справочника";
  return "неуказанной ставке НДС";
}

export class WarehouseVatRateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WarehouseVatRateError";
  }
}

export function getWarehouseVatRateMismatchMessage(
  warehouseName: string,
  assigned: VatRateIdentity,
  incoming: VatRateIdentity,
): string | null {
  if (sameVatRate(assigned, incoming)) return null;
  return `На складе «${warehouseName}» закреплена ставка НДС ${describeVatRate(assigned)}. Нельзя добавить товар со ставкой ${describeVatRate(incoming)}.`;
}
