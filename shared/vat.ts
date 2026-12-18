/**
 * VAT rates are stored as percentage points (for example, 20 means 20%).
 * A missing rate preserves legacy behavior and treats the amount as untaxed.
 */
export function amountExcludingVat(
  grossAmount: number | string | null | undefined,
  ratePercent: number | string | null | undefined,
): number {
  const gross = Number(grossAmount ?? 0);
  const rate = Number(ratePercent);
  if (!Number.isFinite(gross)) return 0;
  if (ratePercent == null || ratePercent === "") return gross;
  if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
    throw new RangeError("VAT rate must be between 0 and 100 percent");
  }
  return gross / (1 + rate / 100);
}

export function amountOfVat(
  grossAmount: number | string | null | undefined,
  ratePercent: number | string | null | undefined,
): number {
  const gross = Number(grossAmount ?? 0);
  if (!Number.isFinite(gross)) return 0;
  return gross - amountExcludingVat(gross, ratePercent);
}

export function vatPerTonne(
  grossPricePerTonne: number | string | null | undefined,
  ratePercent: number | string | null | undefined,
): number {
  return amountOfVat(grossPricePerTonne, ratePercent);
}

export function amountOfStoredVat(
  grossAmount: number | string | null | undefined,
  vatAmount: number | string | null | undefined,
): number {
  const gross = Number(grossAmount ?? 0);
  const vat = Number(vatAmount ?? 0);
  if (!Number.isFinite(gross) || !Number.isFinite(vat)) return gross;
  return gross - vat;
}
