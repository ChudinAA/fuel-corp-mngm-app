type Item = {
  id: string;
  name?: string;
  productType?: string | null;
  unitId?: string | null;
  unitShortName?: string | null;
  isDefault?: boolean;
};

export function getNomenclatureOptions(items: Item[], productType: string, currentId?: string | null): Item[] {
  const selectable = items.filter((item) => item.productType === productType && item.unitId);
  const current = currentId
    ? items.find((item) => item.id === currentId && item.productType === productType)
    : undefined;
  if (current && !current.unitId && !selectable.some((item) => item.id === current.id)) {
    return [...selectable, current];
  }
  return selectable;
}

export function shouldPreserveLegacyNomenclatureSelection({
  isEditing,
  currentNomenclatureId,
  currentProductType,
  originalProductType,
}: {
  isEditing: boolean;
  currentNomenclatureId?: string | null;
  currentProductType?: string | null;
  originalProductType?: string | null;
}): boolean {
  return (
    isEditing &&
    !currentNomenclatureId &&
    Boolean(currentProductType) &&
    currentProductType === originalProductType
  );
}

/** undefined means no write: especially important while loading or when the list is empty. */
export function getNomenclatureSelection(
  items: Item[],
  productType: string,
  current: string | null | undefined,
  loaded: boolean,
  preserveLegacy = false,
): string | undefined {
  if (!loaded || (preserveLegacy && !current)) return undefined;
  const options = items.filter((item) => item.productType === productType && item.unitId);
  const currentLegacyItem = current
    ? items.find((item) => item.id === current && item.productType === productType && !item.unitId)
    : undefined;
  if (currentLegacyItem) return undefined;
  if (options.some((item) => item.id === current)) return undefined;
  const next = options.find((item) => item.isDefault)?.id || "";
  return next === (current || "") ? undefined : next;
}
