import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Price } from "@shared/schema";
import { parsePriceCompositeId } from "@/pages/shared/utils/price-utils";

type VatRateItem = { id: string; rate: string; name: string; isDefault: boolean };

export function useSelectedPriceVat(prices: Price[], selectedCompositeId: string) {
  const { data: rates = [] } = useQuery<VatRateItem[]>({
    queryKey: ["/api/vat-rates"],
  });
  return useMemo(() => {
    const priceId = parsePriceCompositeId(selectedCompositeId).priceId;
    const price = priceId ? prices.find((item) => item.id === priceId) : undefined;
    const rateId = (price as (Price & { vatRateId?: string | null }) | undefined)?.vatRateId ?? null;
    const rate = rates.find((item) => item.id === rateId);
    return {
      vatRateId: rateId,
      vatRate: rate ? Number(rate.rate) : null,
      vatRateName: rate?.name ?? null,
    };
  }, [prices, selectedCompositeId, rates]);
}
