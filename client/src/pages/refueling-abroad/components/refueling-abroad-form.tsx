import {
  useEffect,
  useState,
  forwardRef,
  useImperativeHandle,
  useRef,
} from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { ru } from "date-fns/locale";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { NomenclatureField } from "@/pages/shared/components/nomenclature-field";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DateInput } from "@/components/ui/date-input";
import { Loader2, Plane, DollarSign, Plus } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useErrorModal } from "@/hooks/use-error-modal";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { getReadableZodError } from "@/lib/form-errors";
import {
  refuelingAbroadFormSchema,
  type RefuelingAbroadFormData,
} from "../schemas";
import type { RefuelingAbroadFormProps } from "../types";
import { useRefuelingAbroadCalculations } from "../hooks/use-refueling-abroad-calculations";
import { useSupplierCardBalance } from "../hooks/use-supplier-card-balance";
import { useBuyerCardBalance } from "../hooks/use-buyer-card-balance";
import {
  DealChainSection,
  type ChainItem,
  type ChainIntermediaryItem,
  type ChainExchangeRateItem,
  type ChainBankCommissionItem,
} from "./deal-chain";
import { computeBankCommission } from "./deal-chain/types";
import { formatCurrency, formatNumber, formatPrice } from "../utils";
import { formatPricePerTonne, formatTonnes } from "@shared/units";
import {
  calculateRefuelingPricePerTonne,
  type RefuelingPriceUnit,
} from "../unit-calculations";
import { getPriceRateOptions } from "@/pages/shared/utils/price-rate";

function formatRefuelingPriceOption(
  sourcePrice: string | number,
  inputMode: "liters" | "tonnes",
  density: string,
  sourceUnit?: RefuelingPriceUnit,
): string {
  const price = Number.parseFloat(String(sourcePrice));
  const unit = sourceUnit ?? (inputMode === "liters" ? "liter" : "tonne");
  if (unit === "piece") {
    return `${formatPrice(price)} $/шт.`;
  }
  if (unit === "liter" && (!Number.isFinite(Number.parseFloat(density)) || Number.parseFloat(density) <= 0)) {
    return `${formatPrice(price)} $/л`;
  }
  const pricePerTonne = calculateRefuelingPricePerTonne(
    price,
    inputMode,
    density,
    unit,
  );
  if (pricePerTonne === null) {
    return "Цена за тонну недоступна — проверьте плотность";
  }

  const perTonne = `${formatPricePerTonne(pricePerTonne)} $/т`;
  return unit === "liter"
    ? `${perTonne} (${formatPrice(price)} $/л)`
    : perTonne;
}
import { PRODUCT_TYPES_ABROAD } from "../constants";
import type {
  Supplier,
  Customer,
  ExchangeRate,
  StorageCard,
  Base,
} from "@shared/schema";
import { Combobox } from "@/components/ui/combobox";
import { BaseTypeBadge } from "@/components/base-type-badge";
import { BASE_TYPE, COUNTERPARTY_TYPE, PRODUCT_TYPE } from "@shared/constants";
import { useAuth } from "@/hooks/use-auth";
import { AddCustomerDialog } from "@/pages/counterparties/customers-dialog";
import { AddSupplierDialog } from "@/pages/counterparties/suppliers-dialog";
import { useRefuelingFilters } from "@/pages/refueling/hooks/use-refueling-filters";
import { useAutoPriceSelection } from "@/pages/shared/hooks/use-auto-price-selection";
import { extractPriceIdsForSubmit } from "@/pages/shared/utils/price-utils";
import { shouldPreserveLegacyNomenclatureSelection } from "@/pages/shared/utils/nomenclature-selection";
import { CalculatedField } from "@/pages/refueling/calculated-field";
import { AddPriceDialog } from "@/pages/prices/components/add-price-dialog";
import { SpecialConditionsBanner } from "@/components/special-conditions-banner";
import { ContractHint, getSelectedPriceContract } from "@/pages/shared/components/contract-hint";

export interface RefuelingAbroadFormHandle {
  getFormState: () => { supplierId: string; buyerId: string };
  saveAsDraft: () => Promise<void>;
  isDirty: () => boolean;
}

export const RefuelingAbroadForm = forwardRef<RefuelingAbroadFormHandle, RefuelingAbroadFormProps>(
  ({ onSuccess, editData }, ref) => {
  const { hasPermission } = useAuth();
  const { toast } = useToast();

  const { showError, ErrorModalComponent } = useErrorModal();
  const isEditing = !!editData && !!editData.id;
  const initialValuesRef = useRef<RefuelingAbroadFormData | null>(null);
  const initialIntermediariesRef = useRef<string>("");

  const [addPurchasePriceOpen, setAddPurchasePriceOpen] = useState(false);
  const handlePurchasePriceCreated = (id: string) => {
    form.setValue("selectedPurchasePriceId", id);
  };

  const [addSalePriceOpen, setAddSalePriceOpen] = useState(false);
  const handleSalePriceCreated = (id: string) => {
    form.setValue("selectedSalePriceId", id);
  };

  const [addCustomerOpen, setAddCustomerOpen] = useState(false);
  const [addSupplierOpen, setAddSupplierOpen] = useState(false);

  const [selectedPurchasePriceId, setSelectedPurchasePriceId] =
    useState<string>("");
  const [selectedSalePriceId, setSelectedSalePriceId] = useState<string>("");

  const handleCustomerCreated = (id: string) => {
    form.setValue("buyerId", id);
  };

  const handleSupplierCreated = (id: string) => {
    form.setValue("supplierId", id);
  };

  const [chainItems, setChainItems] = useState<ChainItem[]>([]);

  const isCopy = !!editData && !editData.id;
  const originalId = isCopy ? (editData as any).originalId : editData?.id;

  const { data: suppliers = [] } = useQuery<Supplier[]>({
    queryKey: ["/api/suppliers"],
  });

  const { data: customers = [] } = useQuery<Customer[]>({
    queryKey: ["/api/customers"],
  });

  const { data: allBases } = useQuery<Base[]>({
    queryKey: ["/api/bases"],
  });

  const { data: exchangeRates = [] } = useQuery<ExchangeRate[]>({
    queryKey: ["/api/exchange-rates"],
  });

  const { data: currencies = [] } = useQuery<any[]>({
    queryKey: ["/api/currencies"],
  });

  const { data: aircraftList = [] } = useQuery<{ id: string; name: string; customerId: string | null }[]>({
    queryKey: ["/api/aircraft"],
  });

  const { data: allFlightNumbers = [] } = useQuery<{ id: string; number: string; basisId: string | null }[]>({
    queryKey: ["/api/flight-numbers"],
  });

  const { data: existingIntermediaries = [] } = useQuery<any[]>({
    queryKey: ["/api/refueling-abroad", originalId, "intermediaries"],
    queryFn: async () => {
      if (!originalId) return [];
      const res = await fetch(
        `/api/refueling-abroad/${originalId}/intermediaries`,
      );
      if (!res.ok) return [];
      return res.json();
    },
    enabled: !!originalId,
  });

  const { data: existingChainExchangeRates = [] } = useQuery<any[]>({
    queryKey: ["/api/refueling-abroad", originalId, "chain-exchange-rates"],
    queryFn: async () => {
      if (!originalId) return [];
      const res = await fetch(
        `/api/refueling-abroad/${originalId}/chain-exchange-rates`,
      );
      if (!res.ok) return [];
      return res.json();
    },
    enabled: !!originalId,
  });

  const { data: existingChainBankCommissions = [] } = useQuery<any[]>({
    queryKey: ["/api/refueling-abroad", originalId, "chain-bank-commissions"],
    queryFn: async () => {
      if (!originalId) return [];
      const res = await fetch(
        `/api/refueling-abroad/${originalId}/chain-bank-commissions`,
      );
      if (!res.ok) return [];
      return res.json();
    },
    enabled: !!originalId,
  });

  useEffect(() => {
    if (editData) {
      const purchasePriceCompositeId =
        editData.purchasePriceId && editData.purchasePriceIndex !== undefined
          ? `${editData.purchasePriceId}-${editData.purchasePriceIndex}`
          : editData.purchasePriceId || "";

      const salePriceCompositeId =
        editData.salePriceId && editData.salePriceIndex !== undefined
          ? `${editData.salePriceId}-${editData.salePriceIndex}`
          : editData.salePriceId || "";

      setSelectedPurchasePriceId(purchasePriceCompositeId);
      setSelectedSalePriceId(salePriceCompositeId);

      const initialValues = {
        refuelingDate: editData.refuelingDate
          ? new Date(editData.refuelingDate)
          : new Date(),
        productType: editData.productType || PRODUCT_TYPE.KEROSENE,
        nomenclatureId: editData.nomenclatureId || "",
        nomenclatureQuantity: editData.nomenclatureQuantity?.toString() || "",
        aircraftNumber: editData.aircraftNumber || "",
        flightNumber: editData.flightNumber || "",
        rtNumber: editData.rtNumber || "",
        airportCode: editData.airport || "",
        supplierId: editData.supplierId || "",
        buyerId: editData.buyerId || "",
        basisId: editData.basisId || "",
        intermediaries: [],
        inputMode: (
          editData.inputMode === "liters" ||
          Number.parseFloat(editData.quantityLiters || "0") > 0
            ? "liters"
            : "tonnes"
        ) as "liters" | "tonnes",
        quantityLiters: editData.quantityLiters?.toString() || "",
        density: editData.density?.toString() || "0.8",
        quantityTonnes: editData.quantityTonnes != null
          ? String(editData.quantityTonnes)
          : "",
        selectedPurchasePriceId: purchasePriceCompositeId,
        selectedSalePriceId: salePriceCompositeId,
        purchasePriceUsd:
          editData.purchasePriceUsdPerTonne?.toString() || "",
        salePriceUsd: editData.salePriceUsdPerTonne?.toString() || "",
        purchaseExchangeRateId: editData.purchaseExchangeRateId || "",
        manualPurchaseExchangeRate:
          editData.purchaseExchangeRateValue?.toString() || "",
        manualPurchaseExchangeRateDate: editData.purchaseExchangeRateDate || "",
        saleExchangeRateId: editData.saleExchangeRateId || "",
        manualSaleExchangeRate:
          editData.saleExchangeRateValue?.toString() || "",
        manualSaleExchangeRateDate: editData.saleExchangeRateDate || "",
        notes: editData.notes || "",
        isApproxVolume: editData.isApproxVolume || false,
        isDraft: editData.isDraft || false,
      };

      initialValuesRef.current = initialValues;
      form.reset(initialValues, { keepDefaultValues: false });
    }

    if (originalId && (existingIntermediaries.length > 0 || existingChainExchangeRates.length > 0 || existingChainBankCommissions.length > 0)) {
      const VALID_INCOME_TYPES = ["percent_sale", "royalty_per_ton", "fixed"];
      const intermediaryItems: ChainIntermediaryItem[] =
        existingIntermediaries.map((item: any) => {
          const storedFormula = item.commissionFormula || "";
          const incomeType = VALID_INCOME_TYPES.includes(storedFormula)
            ? (storedFormula as "percent_sale" | "royalty_per_ton" | "fixed")
            : "fixed";
          const rateValue = item.manualCommissionUsd
            ? parseFloat(item.manualCommissionUsd)
            : item.commissionUsd
              ? parseFloat(String(item.commissionUsd))
              : undefined;
          const customerIntermediaryId = item.customerIntermediaryId || item.customerIntermediary?.id || null;
          const supplierIntermediaryId = item.intermediaryId || item.supplierIntermediary?.id || null;
          const isCustomerIntermediary = !!customerIntermediaryId && !supplierIntermediaryId;
          return {
            type: "intermediary" as const,
            chainPosition: item.orderIndex ?? 0,
            id: isCopy ? undefined : item.id,
            intermediaryId: customerIntermediaryId || supplierIntermediaryId || "",
            intermediarySource: isCustomerIntermediary ? "customer" : "supplier",
            incomeType,
            rateValue,
            commissionUsd: item.commissionUsd
              ? parseFloat(String(item.commissionUsd))
              : null,
            commissionRub: item.commissionRub
              ? parseFloat(String(item.commissionRub))
              : null,
            notes: item.notes || "",
          };
        });

      const exchangeRateItems: ChainExchangeRateItem[] =
        existingChainExchangeRates.map((item: any) => ({
          type: "exchange_rate" as const,
          chainPosition: item.chainPosition ?? 0,
          id: isCopy ? undefined : item.id,
          exchangeRateId: item.exchangeRateId,
          fromCurrencyId: item.fromCurrencyId,
          toCurrencyId: item.toCurrencyId,
          fromCurrencyCode: item.fromCurrencyCode,
          toCurrencyCode: item.toCurrencyCode,
          rate: item.rate ? parseFloat(String(item.rate)) : undefined,
          rateDate: item.rateDate,
          notes: item.notes,
        }));

      const bankCommissionItems: ChainBankCommissionItem[] =
        existingChainBankCommissions.map((item: any) => ({
          type: "bank_commission" as const,
          chainPosition: item.chainPosition ?? 0,
          id: isCopy ? undefined : item.id,
          commissionType: item.commissionType || "percent",
          percent: item.percent ? parseFloat(String(item.percent)) : undefined,
          minValue: item.minValue
            ? parseFloat(String(item.minValue))
            : undefined,
          bankName: item.bankName,
          notes: item.notes,
        }));

      const merged = [
        ...intermediaryItems,
        ...exchangeRateItems,
        ...bankCommissionItems,
      ].sort((a, b) => a.chainPosition - b.chainPosition);

      setChainItems(merged);
      initialIntermediariesRef.current = JSON.stringify(merged);
    }
  }, [
    existingIntermediaries,
    existingChainExchangeRates,
    existingChainBankCommissions,
    isCopy,
    editData,
  ]);

  const latestUsdRate = exchangeRates
    .filter((r) => r.currency === "USD" && r.targetCurrency === "RUB")
    .sort(
      (a, b) => new Date(b.rateDate).getTime() - new Date(a.rateDate).getTime(),
    )[0];

  const form = useForm<RefuelingAbroadFormData>({
    resolver: zodResolver(refuelingAbroadFormSchema),
    defaultValues: {
      refuelingDate: editData?.refuelingDate
        ? new Date(editData.refuelingDate)
        : new Date(),
      productType: editData?.productType || PRODUCT_TYPE.KEROSENE,
      nomenclatureId: editData?.nomenclatureId || "",
      nomenclatureQuantity: editData?.nomenclatureQuantity?.toString() || "",
      aircraftNumber: editData?.aircraftNumber || "",
      flightNumber: editData?.flightNumber || "",
      rtNumber: editData?.rtNumber || "",
      airportCode: editData?.airport || "",
      supplierId: editData?.supplierId || "",
      buyerId: editData?.buyerId || "",
      basisId: editData?.basisId || "",
      intermediaries: [],
      inputMode:
        editData?.inputMode === "liters" ||
        Number.parseFloat(editData?.quantityLiters || "0") > 0
          ? "liters"
          : "tonnes",
      quantityLiters: editData?.quantityLiters?.toString() || "",
      density: editData?.density?.toString() || "0.8",
      quantityTonnes: editData?.quantityTonnes != null
        ? String(editData.quantityTonnes)
        : "",
      selectedPurchasePriceId: "",
      selectedSalePriceId: "",
      purchasePriceUsd: editData?.purchasePriceUsdPerTonne?.toString() || "",
      salePriceUsd: editData?.salePriceUsdPerTonne?.toString() || "",
      purchaseExchangeRateId:
        editData?.purchaseExchangeRateId || latestUsdRate?.id || "",
      manualPurchaseExchangeRate:
        editData?.purchaseExchangeRateValue?.toString() || "",
      manualPurchaseExchangeRateDate: editData?.purchaseExchangeRateDate || "",
      saleExchangeRateId:
        editData?.saleExchangeRateId || latestUsdRate?.id || "",
      manualSaleExchangeRate: editData?.saleExchangeRateValue?.toString() || "",
      manualSaleExchangeRateDate: editData?.saleExchangeRateDate || "",
      notes: editData?.notes || "",
      isApproxVolume: editData?.isApproxVolume || false,
      isDraft: editData?.isDraft || false,
    },
  });

  useImperativeHandle(ref, () => ({
    getFormState: () => ({
      supplierId: form.getValues("supplierId") || "",
      buyerId: form.getValues("buyerId") || "",
    }),
    saveAsDraft: async () => {
      const values = form.getValues();
      await createMutation.mutateAsync({ ...values, isDraft: true });
    },
    isDirty: () => {
      const currentValues = form.getValues();
      const currentChain = JSON.stringify(chainItems);

      const valuesChanged = initialValuesRef.current
        ? JSON.stringify(currentValues) !==
          JSON.stringify(initialValuesRef.current)
        : false;

      const chainChanged = initialIntermediariesRef.current !== currentChain;

      return valuesChanged || chainChanged || form.formState.isDirty;
    },
  }));

  const watchedValues = form.watch();
  const { data: nomenclatureList = [] } = useQuery<any[]>({
    queryKey: ["/api/nomenclature"],
  });
  const selectedNomenclature = nomenclatureList.find((item) => item.id === watchedValues.nomenclatureId);
  const nomenclatureUnitCode = String(selectedNomenclature?.unitInternationalCode || "").toUpperCase();
  const isUnitCountService = watchedValues.productType === PRODUCT_TYPE.SERVICE &&
    ["PCE", "LTR"].includes(nomenclatureUnitCode);
  const isMassService = watchedValues.productType === PRODUCT_TYPE.SERVICE &&
    ["KGM", "TNE"].includes(nomenclatureUnitCode);
  useEffect(() => {
    if (watchedValues.productType !== PRODUCT_TYPE.SERVICE || !nomenclatureUnitCode) return;
    form.setValue("inputMode", "tonnes");
    form.setValue("density", "");
    if (isUnitCountService) form.setValue("quantityTonnes", "0");
    if (nomenclatureUnitCode === "PCE") form.setValue("quantityLiters", "");
    if (isMassService) form.setValue("quantityLiters", "");
  }, [watchedValues.productType, nomenclatureUnitCode, isUnitCountService, form]);
  const foreignSuppliers = suppliers.filter((s) => s.isForeign);
  const foreignCustomers = customers.filter((c) => c.isForeign);
  const foreignBases =
    allBases?.filter((b) => b.baseType === BASE_TYPE.ABROAD) || [];

  const selectedSupplier = foreignSuppliers?.find(
    (s) => s.id === watchedValues.supplierId,
  );
  const selectedBuyer = foreignCustomers?.find(
    (c) => c.id === watchedValues.buyerId,
  );
  const selectedBasis = foreignBases?.find(
    (b) => b.id === watchedValues.basisId,
  );

  const filteredFlightNumbers = allFlightNumbers.filter(
    (fn) => !watchedValues.basisId || fn.basisId === watchedValues.basisId || fn.basisId === null
  );

  useEffect(() => {
    if (!watchedValues.basisId) return;
    const basis = foreignBases?.find((b) => b.id === watchedValues.basisId);
    const iataCode = (basis as any)?.iataCode;
    if (iataCode) {
      form.setValue("airportCode", iataCode);
    }
  }, [watchedValues.basisId, foreignBases]);

  const prevSupplierIdRef = useRef<string | undefined>(
    form.getValues("supplierId") || undefined
  );
  useEffect(() => {
    const currentSupplierId = watchedValues.supplierId;
    if (!currentSupplierId || currentSupplierId === prevSupplierIdRef.current) return;
    prevSupplierIdRef.current = currentSupplierId;
    const supplier = foreignSuppliers.find((s) => s.id === currentSupplierId);
    if (supplier?.baseIds && supplier.baseIds.length > 0) {
      const firstforeignBaseId = foreignBases.find(element => supplier.baseIds?.includes(element.id))?.id;
      form.setValue("basisId", firstforeignBaseId || "");
    }
  }, [watchedValues.supplierId, foreignSuppliers, foreignBases]);

  const skipNextAircraftAbroadEffect = useRef(false);
  const skipNextBuyerAbroadEffect = useRef(false);

  useEffect(() => {
    if (skipNextAircraftAbroadEffect.current) {
      skipNextAircraftAbroadEffect.current = false;
      return;
    }
    const currentAircraft = watchedValues.aircraftNumber;
    if (!currentAircraft || aircraftList.length === 0) return;
    const foundAircraft = aircraftList.find((a) => a.name === currentAircraft);
    if (foundAircraft?.customerId) {
      const currentBuyerId = form.getValues("buyerId");
      if (currentBuyerId !== foundAircraft.customerId) {
        skipNextBuyerAbroadEffect.current = true;
        form.setValue("buyerId", foundAircraft.customerId);
      }
    }
  }, [watchedValues.aircraftNumber, aircraftList]);

  useEffect(() => {
    if (skipNextBuyerAbroadEffect.current) {
      skipNextBuyerAbroadEffect.current = false;
      return;
    }
    const currentBuyerId = watchedValues.buyerId;
    if (!currentBuyerId || aircraftList.length === 0) return;
    const foundAircraft = aircraftList.find((a) => a.customerId === currentBuyerId);
    if (foundAircraft) {
      const currentAircraftNumber = form.getValues("aircraftNumber");
      if (currentAircraftNumber !== foundAircraft.name) {
        skipNextAircraftAbroadEffect.current = true;
        form.setValue("aircraftNumber", foundAircraft.name);
      }
    }
  }, [watchedValues.buyerId, aircraftList]);

  const selectedPurchaseExchangeRate = exchangeRates.find(
    (r) => r.id === watchedValues.purchaseExchangeRateId,
  );
  const purchaseExchangeRate = watchedValues.manualPurchaseExchangeRate
    ? parseFloat(watchedValues.manualPurchaseExchangeRate)
    : selectedPurchaseExchangeRate
      ? parseFloat(selectedPurchaseExchangeRate.rate)
      : 0;

  const selectedSaleExchangeRate = exchangeRates.find(
    (r) => r.id === watchedValues.saleExchangeRateId,
  );
  const saleExchangeRate = watchedValues.manualSaleExchangeRate
    ? parseFloat(watchedValues.manualSaleExchangeRate)
    : selectedSaleExchangeRate
      ? parseFloat(selectedSaleExchangeRate.rate)
      : 0;

  const effectiveSaleExchangeRateDate =
    watchedValues.manualSaleExchangeRateDate ||
    (selectedSaleExchangeRate?.rateDate
      ? new Date(selectedSaleExchangeRate.rateDate).toLocaleDateString("ru-RU")
      : null);

  const effectivePurchaseExchangeRateDate =
    watchedValues.manualPurchaseExchangeRateDate ||
    (selectedPurchaseExchangeRate?.rateDate
      ? new Date(selectedPurchaseExchangeRate.rateDate).toLocaleDateString(
          "ru-RU",
        )
      : null);

  // Use filtering hook
  const abroadPriceUnit: "tonne" | "liter" | "piece" =
    watchedValues.productType === PRODUCT_TYPE.SERVICE && nomenclatureUnitCode === "PCE"
      ? "piece"
      : watchedValues.productType === PRODUCT_TYPE.SERVICE && nomenclatureUnitCode === "LTR"
        ? "liter"
        : watchedValues.inputMode === "liters" ? "liter" : "tonne";

  const { refuelingSuppliers, availableBases, purchasePrices, salePrices } =
    useRefuelingFilters({
      supplierId: watchedValues.supplierId ?? "",
      buyerId: watchedValues.buyerId ?? "",
      refuelingDate: watchedValues.refuelingDate ?? new Date(),
      basisId: watchedValues.basisId ?? "",
      customerBasisId: watchedValues.basisId ?? "",
      productType: watchedValues.productType ?? PRODUCT_TYPE.KEROSENE,
      nomenclatureId: watchedValues.nomenclatureId || undefined,
      baseType: BASE_TYPE.ABROAD,
      counterpartyType: COUNTERPARTY_TYPE.REFUELING_ABROAD,
      suppliers: foreignSuppliers,
      allBases: foreignBases,
      priceUnit: abroadPriceUnit,
    });

  const calculations = useRefuelingAbroadCalculations({
    inputMode: watchedValues.inputMode,
    quantityLiters: watchedValues.quantityLiters || "",
    density: watchedValues.density || "0.8",
    quantityTonnes: watchedValues.quantityTonnes || "",
    nomenclatureUnitCode,
    nomenclatureQuantity: watchedValues.nomenclatureQuantity || "",
    purchaseExchangeRate,
    saleExchangeRate,
    purchasePrices,
    salePrices,
    selectedPurchasePriceId,
    selectedSalePriceId,
    productType: watchedValues.productType || "",
    chainItems,
    initialQuantityTonnes:
      isEditing && !editData.isDraft
        ? Number(editData?.quantityTonnes ?? 0)
        : 0,
    initialPurchaseAmountUsd:
      isEditing && !editData.isDraft
        ? Number.parseFloat(editData?.purchaseAmountUsd || "0")
        : 0,
    initialSaleAmountUsd:
      isEditing && !editData.isDraft
        ? Number.parseFloat(editData?.saleAmountUsd || "0")
        : 0,
  });

  const supplierBalanceStatus = useSupplierCardBalance({
    supplierId: watchedValues.supplierId ?? "",
    purchaseAmountUsd: calculations.purchaseAmountUsd,
    initialPurchaseAmountUsd:
      isEditing && !editData.isDraft
        ? parseFloat(editData?.purchaseAmountUsd || "0")
        : 0,
  });

  // Blended purchase rate calculation using supplier card weighted average rate
  const supplierCardWeightedRate = parseFloat(
    String(supplierBalanceStatus.supplierCard?.weightedAverageRate || "0")
  );
  const purchaseAmountUsdNum = calculations.purchaseAmountUsd ?? 0;
  const supplierCardCoveredAmount =
    supplierCardWeightedRate > 0 && supplierBalanceStatus.currentBalance > 0
      ? Math.min(supplierBalanceStatus.currentBalance, purchaseAmountUsdNum)
      : 0;
  const remainingAfterCard = Math.max(0, purchaseAmountUsdNum - supplierCardCoveredAmount);
  const blendedPurchaseExchangeRate =
    supplierCardCoveredAmount > 0 && purchaseAmountUsdNum > 0
      ? (supplierCardCoveredAmount * supplierCardWeightedRate +
          remainingAfterCard * purchaseExchangeRate) /
        purchaseAmountUsdNum
      : purchaseExchangeRate;
  const blendedPurchaseAmountRub =
    purchaseAmountUsdNum > 0 && blendedPurchaseExchangeRate > 0
      ? purchaseAmountUsdNum * blendedPurchaseExchangeRate
      : (calculations.purchaseAmountRub ?? null);
  const blendedPurchaseVatAmountRub =
    calculations.purchaseVatAmountUsd != null && blendedPurchaseExchangeRate > 0
      ? calculations.purchaseVatAmountUsd * blendedPurchaseExchangeRate
      : calculations.purchaseVatAmountRub;
  const blendedProfitRub =
    calculations.saleAmountRub !== null && blendedPurchaseAmountRub !== null
      ? (calculations.saleAmountRub - (calculations.saleVatAmountRub ?? 0)) -
        (blendedPurchaseAmountRub - (blendedPurchaseVatAmountRub ?? 0)) -
        (calculations.totalIntermediaryCommissionRub +
          calculations.totalBankCommissionRub)
      : calculations.profitRub;

  const buyerBalanceStatus = useBuyerCardBalance({
    buyerId: watchedValues.buyerId ?? "",
    saleAmountUsd: calculations.saleAmountUsd,
    initialSaleAmountUsd:
      isEditing && !editData.isDraft
        ? parseFloat(editData?.saleAmountUsd || "0")
        : 0,
  });

  // Используем общий хук для автоматического выбора цен
  useAutoPriceSelection({
    supplierId: watchedValues.supplierId ?? "",
    buyerId: watchedValues.buyerId ?? "",
    purchasePrices,
    salePrices,
    isWarehouseSupplier: false,
    editData,
    setSelectedPurchasePriceId,
    setSelectedSalePriceId,
    formSetValue: form.setValue as any,
  });

  const createMutation = useMutation({
    mutationFn: async (data: RefuelingAbroadFormData) => {
      const {
        purchasePriceId,
        purchasePriceIndex,
        salePriceId,
        salePriceIndex,
      } = extractPriceIdsForSubmit(
        selectedPurchasePriceId,
        selectedSalePriceId,
        purchasePrices,
        salePrices,
        false,
      );
      const payload = {
        refuelingDate: data.refuelingDate
          ? format(data.refuelingDate, "yyyy-MM-dd'T'HH:mm:ss")
          : null,
        productType: data.productType || null,
        nomenclatureId: data.nomenclatureId || null,
        nomenclatureQuantity: data.nomenclatureQuantity
          ? Number(data.nomenclatureQuantity)
          : null,
        contractNumber:
          purchasePrices.find((price) => price.id === purchasePriceId)?.contractNumber ||
          salePrices.find((price) => price.id === salePriceId)?.contractNumber || null,
        aircraftNumber: data.aircraftNumber || null,
        flightNumber: data.flightNumber || null,
        rtNumber: data.rtNumber || null,
        airport: data.airportCode || null,
        country: null,
        supplierId:
          data.supplierId && data.supplierId !== "none"
            ? data.supplierId
            : null,
        buyerId: data.buyerId && data.buyerId !== "none" ? data.buyerId : null,
        basisId: data.basisId && data.basisId !== "none" ? data.basisId : null,
        intermediaryId: null,
        intermediaryCommissionFormula: null,
        intermediaryCommissionUsd: calculations.totalIntermediaryCommissionUsd,
        intermediaryCommissionRub: calculations.totalIntermediaryCommissionRub,
        quantityLiters:
          (data.inputMode === "liters" || (data.productType === PRODUCT_TYPE.SERVICE && nomenclatureUnitCode === "LTR")) && data.quantityLiters
            ? parseFloat(data.quantityLiters)
            : null,
        density: data.density ? parseFloat(data.density) : null,
        quantityTonnes: calculations.finalTonnes || 0,
        purchasePriceId: purchasePriceId || null,
        purchasePriceIndex:
          purchasePriceIndex !== undefined ? purchasePriceIndex : null,
        salePriceId: salePriceId || null,
        salePriceIndex: salePriceIndex !== undefined ? salePriceIndex : null,
        currency: "USD",
        purchaseExchangeRateId: data.purchaseExchangeRateId || null,
        purchaseExchangeRateValue: purchaseExchangeRate || null,
        purchaseExchangeRateDate: data.manualPurchaseExchangeRateDate || null,
        saleExchangeRateId: data.saleExchangeRateId || null,
        saleExchangeRateValue: saleExchangeRate || null,
        saleExchangeRateDate: data.manualSaleExchangeRateDate || null,
        purchasePriceUsdPerTonne: calculations.purchasePricePerTonne ?? null,
        purchasePriceRubPerTonne:
          calculations.purchasePricePerTonne !== null && purchaseExchangeRate
            ? calculations.purchasePricePerTonne * purchaseExchangeRate
            : null,
        salePriceUsdPerTonne: calculations.salePricePerTonne ?? null,
        salePriceRubPerTonne:
          calculations.salePricePerTonne !== null && saleExchangeRate
            ? calculations.salePricePerTonne * saleExchangeRate
            : null,
        purchaseAmountUsd: calculations.purchaseAmountUsd || null,
        saleAmountUsd: calculations.saleAmountUsd || null,
        purchaseAmountRub: blendedPurchaseAmountRub || calculations.purchaseAmountRub || null,
        saleAmountRub: calculations.saleAmountRub || null,
        purchaseVatRateId: calculations.purchaseVatRateId,
        purchaseVatRate: calculations.purchaseVatRate,
        purchaseVatAmountUsd: calculations.purchaseVatAmountUsd,
        purchaseVatAmountRub: blendedPurchaseVatAmountRub,
        saleVatRateId: calculations.saleVatRateId,
        saleVatRate: calculations.saleVatRate,
        saleVatAmountUsd: calculations.saleVatAmountUsd,
        saleVatAmountRub: calculations.saleVatAmountRub,
        profitUsd: calculations.profitUsd ?? null,
        profitRub: blendedProfitRub ?? calculations.profitRub ?? null,
        bankCommissionUsd: calculations.totalBankCommissionUsd,
        bankCommissionRub: calculations.totalBankCommissionRub,
        notes: data.notes || null,
        isApproxVolume: data.isApproxVolume || false,
        inputMode: data.inputMode,
        isDraft: data.isDraft,
      };

      let refuelingId: string;

      if (editData && editData.id) {
        const response = await apiRequest(
          "PATCH",
          `/api/refueling-abroad/${editData.id}`,
          payload,
        );
        const result = await response.json();
        refuelingId = editData.id;
      } else {
        const response = await apiRequest(
          "POST",
          "/api/refueling-abroad",
          payload,
        );
        const result = await response.json();
        refuelingId = result.id;
      }

      const intermediariesPayload = chainItems
        .filter(
          (item): item is ChainIntermediaryItem => item.type === "intermediary",
        )
        .filter((item) => item.intermediaryId && item.intermediaryId !== "none")
        .map((item) => ({
          intermediaryId:
            item.intermediarySource === "customer" ? null : (item.intermediaryId || null),
          customerIntermediaryId:
            item.intermediarySource === "customer" ? (item.intermediaryId || null) : null,
          orderIndex: item.chainPosition,
          commissionFormula: item.incomeType || null,
          manualCommissionUsd: item.rateValue ?? null,
          commissionUsd: item.commissionUsd ?? null,
          commissionRub: item.commissionRub ?? null,
          buyCurrencyId: null,
          sellCurrencyId: null,
          buyExchangeRate: null,
          sellExchangeRate: null,
          crossConversionCost: 0,
          crossConversionCostRub: 0,
          notes: item.notes || null,
        }));

      await apiRequest(
        "PUT",
        `/api/refueling-abroad/${refuelingId}/intermediaries`,
        intermediariesPayload,
      );

      const chainExchangeRatesPayload = chainItems
        .filter(
          (item): item is ChainExchangeRateItem =>
            item.type === "exchange_rate",
        )
        .map((item) => ({
          chainPosition: item.chainPosition,
          exchangeRateId: item.exchangeRateId || null,
          fromCurrencyId: item.fromCurrencyId || null,
          toCurrencyId: item.toCurrencyId || null,
          fromCurrencyCode: item.fromCurrencyCode || null,
          toCurrencyCode: item.toCurrencyCode || null,
          rate: item.rate ?? null,
          rateDate: item.rateDate || null,
          notes: item.notes || null,
        }));

      await apiRequest(
        "PUT",
        `/api/refueling-abroad/${refuelingId}/chain-exchange-rates`,
        chainExchangeRatesPayload,
      );

      const chainBankCommissionsPayload = chainItems
        .filter(
          (item): item is ChainBankCommissionItem =>
            item.type === "bank_commission",
        )
        .map((item) => ({
          chainPosition: item.chainPosition,
          commissionType: item.commissionType,
          percent: item.percent ?? null,
          minValue: item.minValue ?? null,
          bankName: item.bankName || null,
          notes: item.notes || null,
        }));

      await apiRequest(
        "PUT",
        `/api/refueling-abroad/${refuelingId}/chain-bank-commissions`,
        chainBankCommissionsPayload,
      );

      return { id: refuelingId };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["/api/refueling-abroad/contract-used"],
      });
      queryClient.invalidateQueries({ queryKey: ["/api/storage-cards/advances"] });
      queryClient.invalidateQueries({ queryKey: ["/api/refueling-abroad"] });
      queryClient.invalidateQueries({
        queryKey: ["/api/storage-cards/advances"],
      });
      toast({ title: editData ? "Запись обновлена" : "Запись создана" });
      setSelectedPurchasePriceId("");
      setSelectedSalePriceId("");
      onSuccess?.();
    },
    onError: (error: any) => {
      showError(error.message || "Не удалось сохранить запись");
    },
  });

  const onSubmit = async (
    data: RefuelingAbroadFormData,
    isDraftOverride?: boolean,
  ) => {
    const finalIsDraft = isDraftOverride ?? data.isDraft;
    // Update the form state directly so validation pass or fail based on current state
    form.setValue("isDraft", finalIsDraft);

    if (!finalIsDraft) {
      const quantityValid = nomenclatureUnitCode === "PCE"
        ? Number(data.nomenclatureQuantity || 0) > 0
        : nomenclatureUnitCode === "LTR"
          ? Number(data.quantityLiters || 0) > 0
          : calculations.finalTonnes > 0;
      if (!quantityValid) {
        showError(data.productType === PRODUCT_TYPE.SERVICE
          ? "Укажите количество услуги."
          : "Укажите корректный объем.");
        return;
      }
      if (calculations.purchaseAmountUsd === null || calculations.saleAmountUsd === null) {
        showError("Выберите цены покупки и продажи.");
        return;
      }
    }
    if (calculations.contractVolumeStatus.status === "error") {
      showError(calculations.contractVolumeStatus.message);
      return;
    }

    createMutation.mutate({ ...data, isDraft: finalIsDraft });
  };

  return (
    <>
    <Form {...form}>
      <form
        onSubmit={(e) => e.preventDefault()}
        className="space-y-4"
      >
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <Plane className="h-4 w-4" />
              Информация о рейсе
            </CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 md:grid-cols-6 gap-4">
            <FormField
              control={form.control}
              name="refuelingDate"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Дата заправки</FormLabel>
                  <FormControl>
                    <DateInput
                      value={field.value ?? undefined}
                      onChange={field.onChange}
                      data-testid="input-refueling-date"
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="productType"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Продукт</FormLabel>
                  <Select
                    onValueChange={field.onChange}
                    value={field.value || ""}
                  >
                    <FormControl>
                      <SelectTrigger data-testid="select-product-type">
                        <SelectValue placeholder="Выберите" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {PRODUCT_TYPES_ABROAD.map((pt) => (
                        <SelectItem key={pt.value} value={pt.value}>
                          {pt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="min-w-0 md:col-span-2">
              <NomenclatureField
                form={form}
                productType={watchedValues.productType || PRODUCT_TYPE.KEROSENE}
                preserveLegacySelection={shouldPreserveLegacyNomenclatureSelection({
                  isEditing: !!editData?.id,
                  currentNomenclatureId: editData?.nomenclatureId,
                  currentProductType: watchedValues.productType,
                  originalProductType: editData?.productType,
                })}
              />
            </div>
            <div className="col-span-2 grid grid-cols-2 gap-4 md:col-span-6 md:grid-cols-4">
            <FormField
              control={form.control}
              name="airportCode"
              render={({ field }) => {
                const basisIata = (selectedBasis as any)?.iataCode;
                const isAutoFilled = !!basisIata;
                return (
                  <FormItem>
                    <FormLabel>
                      Код аэропорта
                      {isAutoFilled && (
                        <span className="ml-2 text-xs text-muted-foreground font-normal">(из базиса)</span>
                      )}
                    </FormLabel>
                    <FormControl>
                      <Input
                        placeholder="JFK"
                        {...field}
                        value={field.value || ""}
                        readOnly={isAutoFilled}
                        className={isAutoFilled ? "bg-muted" : ""}
                        data-testid="input-airport-code"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                );
              }}
            />

            <FormField
              control={form.control}
              name="aircraftNumber"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Борт</FormLabel>
                  <FormControl>
                    <Combobox
                      options={aircraftList.map((a) => ({ value: a.name, label: a.name }))}
                      value={field.value || ""}
                      onValueChange={field.onChange}
                      placeholder="RA-12345"
                      allowCustomValue
                      dataTestId="select-aircraft-number"
                      className="w-full"
                    />
                  </FormControl>
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="flightNumber"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Номер рейса</FormLabel>
                  <FormControl>
                    <Combobox
                      options={filteredFlightNumbers.map((fn) => ({ value: fn.number, label: fn.number }))}
                      value={field.value || ""}
                      onValueChange={field.onChange}
                      placeholder="SU-123"
                      allowCustomValue
                      dataTestId="select-flight-number"
                      className="w-full"
                    />
                  </FormControl>
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="rtNumber"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Номер РТ</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="РТ-001"
                      {...field}
                      value={field.value || ""}
                      data-testid="input-rt-number"
                    />
                  </FormControl>
                </FormItem>
              )}
            />
            </div>
          </CardContent>
        </Card>

        <div className="grid grid-cols-1 lg:grid-cols-[5fr_2fr] gap-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Контрагенты</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <FormField
                control={form.control}
                name="supplierId"
                render={({ field }) => (
                  <FormItem className="col-span-1 min-w-0">
                    <FormLabel>Поставщик</FormLabel>
                    <div className="flex gap-1 items-center w-full">
                      <FormControl>
                        <div className="flex-1 min-w-0">
                          <Combobox
                            options={foreignSuppliers.map((s) => ({
                              value: s.id,
                              label: s.name,
                            }))}
                            value={field.value ?? ""}
                            onValueChange={field.onChange}
                            placeholder="Выберите поставщика"
                            className="w-full"
                            dataTestId="select-supplier"
                          />
                        </div>
                      </FormControl>
                      {hasPermission("directories", "create") && (
                        <Button
                          type="button"
                          size="icon"
                          variant="outline"
                          onClick={() => setAddSupplierOpen(true)}
                          data-testid="button-add-supplier-inline"
                          className="shrink-0 h-9 w-9"
                        >
                          <Plus className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {selectedSupplier &&
              selectedSupplier.baseIds &&
              selectedSupplier.baseIds.length > 0 ? (
                <FormField
                  control={form.control}
                  name="basisId"
                  render={({ field }) => (
                    <FormItem className="col-span-1 min-w-0">
                      <FormLabel>Базис</FormLabel>
                      <FormControl>
                        <div className="w-full">
                          <Combobox
                            options={availableBases.map((base) => ({
                              value: base.id,
                              label: base.name,
                              render: (
                                <div className="flex items-center gap-2">
                                  {base.name}
                                  <BaseTypeBadge
                                    type={base.baseType}
                                    short={true}
                                  />
                                </div>
                              ),
                            }))}
                            value={field.value || ""}
                            onValueChange={field.onChange}
                            placeholder="Выберите базис"
                            dataTestId="select-basis"
                            className="w-full"
                          />
                        </div>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              ) : (
                <div className="space-y-2 col-span-1 min-w-0">
                  <label className="text-sm font-medium flex items-center h-6">
                    Базис
                  </label>
                  <div className="flex items-center gap-2 h-9 px-3 bg-muted rounded-md text-sm overflow-hidden truncate">
                    {selectedBasis?.name || "—"}
                  </div>
                </div>
              )}

              <FormField
                control={form.control}
                name="buyerId"
                render={({ field }) => (
                  <FormItem className="col-span-1 min-w-0">
                    <FormLabel>Покупатель</FormLabel>
                    <div className="flex gap-1 items-center w-full">
                      <FormControl>
                        <div className="flex-1 min-w-0">
                          <Combobox
                            options={(foreignCustomers || [])?.map((c) => ({
                              value: c.id,
                              label: c.name,
                            }))}
                            value={field.value ?? ""}
                            onValueChange={field.onChange}
                            placeholder="Выберите покупателя"
                            className="w-full"
                            dataTestId="select-buyer"
                          />
                        </div>
                      </FormControl>
                      {hasPermission("directories", "create") && (
                        <Button
                          type="button"
                          size="icon"
                          variant="outline"
                          onClick={() => setAddCustomerOpen(true)}
                          data-testid="button-add-customer-inline"
                          className="shrink-0 h-9 w-9"
                        >
                          <Plus className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Объем топлива</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {isUnitCountService ? (
                nomenclatureUnitCode === "PCE" ? (
                  <FormField control={form.control} name="nomenclatureQuantity" render={({ field }) => (
                    <FormItem className="max-w-sm">
                      <FormLabel>Количество (шт.)</FormLabel>
                      <FormControl><Input type="number" min="0" step="1" {...field} value={field.value || ""} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                ) : (
                  <FormField control={form.control} name="quantityLiters" render={({ field }) => (
                    <FormItem className="max-w-sm">
                      <FormLabel>Количество (л)</FormLabel>
                      <FormControl><Input type="number" min="0" step="0.01" {...field} value={field.value || ""} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                )
              ) : isMassService ? (
                <FormField control={form.control} name="quantityTonnes" render={({ field }) => (
                  <FormItem className="max-w-sm">
                    <FormLabel>Количество (т)</FormLabel>
                    <FormControl><Input type="number" min="0" step="0.00001" {...field} value={field.value || ""} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
              ) : (
                <>
                  <FormField
                    control={form.control}
                    name="inputMode"
                    render={({ field }) => (
                      <FormItem>
                        <FormControl>
                          <RadioGroup value={field.value} onValueChange={field.onChange} className="flex gap-4">
                            <div className="flex items-center space-x-2">
                              <RadioGroupItem value="tonnes" id="mode-tonnes" />
                              <Label htmlFor="mode-tonnes">Ввод в тоннах</Label>
                            </div>
                            <div className="flex items-center space-x-2">
                              <RadioGroupItem value="liters" id="mode-liters" />
                              <Label htmlFor="mode-liters">Ввод в литрах</Label>
                            </div>
                          </RadioGroup>
                        </FormControl>
                      </FormItem>
                    )}
                  />
                  <div className="grid grid-cols-2 md:grid-cols-2 gap-4">
                    <FormField control={form.control} name="quantityTonnes" render={({ field }) => (
                      <FormItem>
                        <FormLabel>Масса (т)</FormLabel>
                        <FormControl><Input type="number" min="0" step="0.00001" disabled={watchedValues.inputMode === "liters"} {...field} value={field.value || ""} data-testid="input-quantity-tonnes" /></FormControl>
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="quantityLiters" render={({ field }) => (
                      <FormItem>
                        <FormLabel>Литры</FormLabel>
                        <FormControl><Input type="number" min="0" step="0.01" disabled={watchedValues.inputMode !== "liters"} {...field} value={field.value || ""} data-testid="input-quantity-liters" /></FormControl>
                      </FormItem>
                    )} />
                    <div>
                      <Label className="text-muted-foreground">Итого (т)</Label>
                      <div className="h-9 px-3 flex items-center bg-muted rounded-md text-sm font-medium">
                        {formatTonnes(calculations.finalTonnes)}
                      </div>
                    </div>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </div>

        <DealChainSection
          chainItems={chainItems}
          onChange={setChainItems}
          purchaseAmountUsd={calculations.purchaseAmountUsd ?? 0}
          saleAmountUsd={calculations.saleAmountUsd ?? 0}
          quantityTonnes={calculations.finalTonnes}
          purchasePrice={calculations.purchasePricePerTonne ?? 0}
          salePrice={calculations.salePricePerTonne ?? 0}
          exchangeRate={saleExchangeRate}
          currencies={currencies}
          buyerName={selectedBuyer?.name}
          supplierName={selectedSupplier?.name}
          saleExchangeRate={saleExchangeRate}
          purchaseExchangeRate={purchaseExchangeRate}
          saleExchangeRateDate={effectiveSaleExchangeRateDate ?? undefined}
          purchaseExchangeRateDate={effectivePurchaseExchangeRateDate ?? undefined}
          blendedPurchaseExchangeRate={
            supplierCardCoveredAmount > 0 ? blendedPurchaseExchangeRate : undefined
          }
          supplierCardAmount={supplierCardCoveredAmount > 0 ? supplierCardCoveredAmount : undefined}
          supplierCardWeightedRate={supplierCardWeightedRate > 0 ? supplierCardWeightedRate : undefined}
          remainingAfterCard={supplierCardCoveredAmount > 0 ? remainingAfterCard : undefined}
        />
        <div className="grid grid-cols-2 gap-3 rounded-md border bg-muted/20 p-3 text-sm">
          <div>
            <div className="text-muted-foreground">НДС покупки{calculations.purchaseVatRate != null ? ` (${calculations.purchaseVatRate}%)` : ""}</div>
            <div>{formatCurrency(calculations.purchaseVatAmountUsd ?? 0, "USD")} / {formatCurrency(blendedPurchaseVatAmountRub ?? 0, "RUB")}</div>
          </div>
          <div>
            <div className="text-muted-foreground">НДС продажи{calculations.saleVatRate != null ? ` (${calculations.saleVatRate}%)` : ""}</div>
            <div>{formatCurrency(calculations.saleVatAmountUsd ?? 0, "USD")} / {formatCurrency(calculations.saleVatAmountRub ?? 0, "RUB")}</div>
          </div>
        </div>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <DollarSign className="h-4 w-4" />
              Ценообразование (USD)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 items-start md:grid-cols-5 gap-4">
              {purchasePrices.length > 0 ? (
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

                    if (
                      !selectedPurchasePriceId &&
                      !field.value &&
                      firstPriceId
                    ) {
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
                                getPriceRateOptions(price).map(({ value, unit }, idx) =>
                                  value === null ? null : (
                                    <SelectItem
                                      key={`${price.id}-${idx}`}
                                      value={`${price.id}-${idx}`}
                                    >
                                      {formatRefuelingPriceOption(
                                        value,
                                        watchedValues.inputMode,
                                        watchedValues.density || "0.8",
                                        unit,
                                      )}
                                    </SelectItem>
                                  ),
                                ),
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
                        <ContractHint
                          contractNumber={getSelectedPriceContract(purchasePrices, effectiveValue)?.contractNumber}
                          contractName={(getSelectedPriceContract(purchasePrices, effectiveValue) as any)?.contractName}
                        />
                        <FormMessage />
                      </FormItem>
                    );
                  }}
                />
              ) : (
                <div className="flex items-end gap-1">
                  <CalculatedField
                    label="Покупка"
                    value="Нет цены!"
                    status="error"
                  />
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
              )}

              {salePrices.length > 0 ? (
                <FormField
                  control={form.control}
                  name="selectedSalePriceId"
                  render={({ field }) => {
                    const firstPriceId =
                      salePrices.length > 0
                        ? `${salePrices[0].id}-0`
                        : undefined;
                    const effectiveValue =
                      selectedSalePriceId || field.value || firstPriceId;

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
                                getPriceRateOptions(price).map(({ value, unit }, idx) =>
                                  value === null ? null : (
                                    <SelectItem
                                      key={`${price.id}-${idx}`}
                                      value={`${price.id}-${idx}`}
                                    >
                                      {formatRefuelingPriceOption(
                                        value,
                                        watchedValues.inputMode,
                                        watchedValues.density || "0.8",
                                        unit,
                                      )}
                                    </SelectItem>
                                  ),
                                ),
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
                        <ContractHint
                          contractNumber={getSelectedPriceContract(salePrices, effectiveValue)?.contractNumber}
                          contractName={(getSelectedPriceContract(salePrices, effectiveValue) as any)?.contractName}
                        />
                        <FormMessage />
                      </FormItem>
                    );
                  }}
                />
              ) : (
                <div className="flex items-end gap-1">
                  <CalculatedField
                    label="Продажа"
                    value="Нет цены!"
                    status="error"
                  />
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
                label="Остаток на карте Поставщика"
                value={supplierBalanceStatus.supplierBalanceStatus.message}
                status={supplierBalanceStatus.supplierBalanceStatus.status}
              />

              <CalculatedField
                label="Остаток на карте Покупателя"
                value={buyerBalanceStatus.buyerBalanceStatus.message}
                status={buyerBalanceStatus.buyerBalanceStatus.status}
              />

              <CalculatedField
                label="Доступн. об-м Покупателя"
                value={calculations.contractVolumeStatus.message}
                status={calculations.contractVolumeStatus.status}
              />
            </div>

            <div className="border-t pt-4 mt-4">
              <h4 className="text-sm font-medium mb-3">Курсы USD/RUB</h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-3">
                  <h5 className="text-xs text-muted-foreground font-medium">
                    Для продажи Покупателю
                  </h5>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <FormField
                      control={form.control}
                      name="saleExchangeRateId"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Курс из справочника</FormLabel>
                          <Select
                            onValueChange={field.onChange}
                            value={field.value || ""}
                          >
                            <FormControl>
                              <SelectTrigger data-testid="select-sale-exchange-rate">
                                <SelectValue placeholder="Выберите курс" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              {exchangeRates
                                .filter(
                                  (r) =>
                                    r.currency === "USD" &&
                                    r.targetCurrency === "RUB",
                                )
                                .map((rate) => (
                                  <SelectItem key={rate.id} value={rate.id}>
                                    {rate.rate} (
                                    {new Date(rate.rateDate).toLocaleDateString(
                                      "ru-RU",
                                    )}
                                    )
                                  </SelectItem>
                                ))}
                            </SelectContent>
                          </Select>
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="manualSaleExchangeRate"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Или вручную</FormLabel>
                          <FormControl>
                            <Input
                              type="number"
                              min="0"
                              step="0.01"
                              placeholder={
                                selectedSaleExchangeRate?.rate || "90.00"
                              }
                              {...field}
                              value={field.value || ""}
                              data-testid="input-manual-sale-exchange-rate"
                            />
                          </FormControl>
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="manualSaleExchangeRateDate"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Дата фиксации</FormLabel>
                          <FormControl>
                            <DateInput
                              value={field.value ? new Date(field.value + "T00:00:00") : undefined}
                              onChange={(d) => field.onChange(d ? format(d, "yyyy-MM-dd") : "")}
                              data-testid="input-sale-exchange-rate-date"
                            />
                          </FormControl>
                        </FormItem>
                      )}
                    />
                  </div>
                </div>

                <div className="space-y-3">
                  <h5 className="text-xs text-muted-foreground font-medium">
                    Для закупки у Поставщика
                  </h5>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <FormField
                      control={form.control}
                      name="purchaseExchangeRateId"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Курс из справочника</FormLabel>
                          <Select
                            onValueChange={field.onChange}
                            value={field.value || ""}
                          >
                            <FormControl>
                              <SelectTrigger data-testid="select-purchase-exchange-rate">
                                <SelectValue placeholder="Выберите курс" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              {exchangeRates
                                .filter(
                                  (r) =>
                                    r.currency === "USD" &&
                                    r.targetCurrency === "RUB",
                                )
                                .map((rate) => (
                                  <SelectItem key={rate.id} value={rate.id}>
                                    {rate.rate} (
                                    {new Date(rate.rateDate).toLocaleDateString(
                                      "ru-RU",
                                    )}
                                    )
                                  </SelectItem>
                                ))}
                            </SelectContent>
                          </Select>
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="manualPurchaseExchangeRate"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Или вручную</FormLabel>
                          <FormControl>
                            <Input
                              type="number"
                              min="0"
                              step="0.01"
                              placeholder={
                                selectedPurchaseExchangeRate?.rate || "90.00"
                              }
                              {...field}
                              value={field.value || ""}
                              data-testid="input-manual-purchase-exchange-rate"
                            />
                          </FormControl>
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="manualPurchaseExchangeRateDate"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Дата фиксации</FormLabel>
                          <FormControl>
                            <DateInput
                              value={field.value ? new Date(field.value + "T00:00:00") : undefined}
                              onChange={(d) => field.onChange(d ? format(d, "yyyy-MM-dd") : "")}
                              data-testid="input-purchase-exchange-rate-date"
                            />
                          </FormControl>
                        </FormItem>
                      )}
                    />
                  </div>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        <div className="grid gap-4 md:grid-cols-2 items-end">
          <FormField
            control={form.control}
            name="notes"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Примечания</FormLabel>
                <FormControl>
                  <Input
                    placeholder="Дополнительная информация..."
                    data-testid="input-notes"
                    {...field}
                    value={field.value || ""}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="isApproxVolume"
            render={({ field }) => (
              <FormItem className="flex items-center gap-2 space-y-0 pb-2">
                <FormControl>
                  <Checkbox
                    checked={field.value}
                    onCheckedChange={field.onChange}
                    data-testid="checkbox-approx-volume"
                  />
                </FormControl>
                <FormLabel className="text-sm font-normal cursor-pointer">
                  Примерный объем (требует уточнения)
                </FormLabel>
              </FormItem>
            )}
          />
        </div>

        <div className="space-y-2">
          <SpecialConditionsBanner counterparty={selectedSupplier} label={selectedSupplier?.name} />
          <SpecialConditionsBanner counterparty={selectedBuyer} label={selectedBuyer?.name} />
        </div>

        <div className="flex justify-end gap-3 pt-4 border-t">
          {!isEditing || (editData && editData.isDraft) ? (
            <Button
              type="button"
              variant="secondary"
              disabled={createMutation.isPending}
              onClick={() => {
                form.clearErrors();
                onSubmit(form.getValues(), true);
              }}
            >
              {createMutation.isPending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : null}
              Сохранить черновик
            </Button>
          ) : null}

          <Button
            type="button"
            disabled={createMutation.isPending}
            onClick={() => {
              form.handleSubmit(
                (data) => onSubmit(data, false),
                (errors) => {
                  showError(getReadableZodError(errors, "Заполните все обязательные поля перед созданием сделки."));
                },
              )();
            }}
            data-testid="button-submit-refueling"
          >
            {createMutation.isPending ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {isEditing ? "Сохранение..." : "Создание..."}
              </>
            ) : (
              <>
                {isEditing && !editData.isDraft
                  ? "Сохранить изменения"
                  : "Создать сделку"}
              </>
            )}
          </Button>
        </div>
      </form>

      <AddPriceDialog
        isInline
        inlineOpen={addPurchasePriceOpen}
        onInlineOpenChange={setAddPurchasePriceOpen}
        onCreated={handlePurchasePriceCreated}
      />

      <AddPriceDialog
        isInline
        inlineOpen={addSalePriceOpen}
        onInlineOpenChange={setAddSalePriceOpen}
        onCreated={handleSalePriceCreated}
      />

      <AddSupplierDialog
        bases={allBases || []}
        isInline
        inlineOpen={addSupplierOpen}
        onInlineOpenChange={setAddSupplierOpen}
        onCreated={handleSupplierCreated}
      />

      <AddCustomerDialog
        bases={allBases || []}
        isInline
        inlineOpen={addCustomerOpen}
        onInlineOpenChange={setAddCustomerOpen}
        onCreated={handleCustomerCreated}
      />
    </Form>
    <ErrorModalComponent />
    </>
  );
});
