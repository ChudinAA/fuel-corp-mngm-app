type InventoryNomenclature = {
  productType: string | null;
  unitId: string | null;
} | null | undefined;

export function isInventoryNomenclatureCompatible(
  item: InventoryNomenclature,
  productType: string,
): boolean {
  return Boolean(item && item.productType === productType && item.unitId);
}
