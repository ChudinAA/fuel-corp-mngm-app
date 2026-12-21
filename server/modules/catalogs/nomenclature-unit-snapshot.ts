type DealUnitFields = {
  nomenclatureId?: string | null;
  nomenclatureUnitCode?: string | null;
  nomenclatureQuantity?: number | string | null;
  quantityTonnes?: number | string | null;
  quantityLiters?: number | string | null;
};

function numeric(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export async function withNomenclatureUnitSnapshot<T extends DealUnitFields>(
  data: T,
  getUnitInfo: (id: string) => Promise<{ unitInternationalCode: string | null } | undefined>,
): Promise<T & { nomenclatureUnitCode?: string | null; nomenclatureQuantity?: number | null }> {
  if (!data.nomenclatureId) return { ...data } as T & { nomenclatureUnitCode?: string | null; nomenclatureQuantity?: number | null };
  const unitInfo = await getUnitInfo(data.nomenclatureId);
  const code = unitInfo?.unitInternationalCode?.trim().toUpperCase();
  if (!code) return { ...data } as T & { nomenclatureUnitCode?: string | null; nomenclatureQuantity?: number | null };

  let quantity: number | null;
  switch (code) {
    case "KGM": {
      const tonnes = numeric(data.quantityTonnes);
      quantity = tonnes === null ? null : tonnes * 1_000;
      break;
    }
    case "TNE":
      quantity = numeric(data.quantityTonnes);
      break;
    case "LTR":
      quantity = numeric(data.quantityLiters);
      break;
    case "PCE":
      quantity = numeric(data.nomenclatureQuantity);
      break;
    default:
      quantity = numeric(data.nomenclatureQuantity);
      break;
  }

  return {
    ...data,
    nomenclatureUnitCode: code,
    nomenclatureQuantity: quantity,
  };
}
