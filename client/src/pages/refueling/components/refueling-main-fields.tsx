import { Combobox } from "@/components/ui/combobox";
import {
  FormField,
  FormItem,
  FormLabel,
  FormControl,
  FormMessage,
} from "@/components/ui/form";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { DateInput } from "@/components/ui/date-input";
import { Plus } from "lucide-react";
import type { UseFormReturn } from "react-hook-form";
import type { Supplier, Customer, Base, Warehouse, Equipment } from "@shared/schema";
import type { RefuelingFormData } from "../schemas";
import { PRODUCT_TYPES } from "../constants";
import { BASE_TYPE, CUSTOMER_MODULE, EQUIPMENT_TYPE } from "@shared/constants";
import { useState, useEffect, useRef } from "react";
import { getNomenclatureOptions, getNomenclatureSelection } from "@/pages/shared/utils/nomenclature-selection";
import { useQuery } from "@tanstack/react-query";
import { AddSupplierDialog } from "@/pages/counterparties/suppliers-dialog";
import { AddCustomerDialog } from "@/pages/counterparties/customers-dialog";
import { useAuth } from "@/hooks/use-auth";
import { BaseTypeBadge } from "@/components/base-type-badge";

interface RefuelingMainFieldsProps {
  preserveLegacySelection?: boolean;
  lockProductType?: boolean;
  primaryProductRemoved?: boolean;
  form: UseFormReturn<RefuelingFormData>;
  refuelingSuppliers: Supplier[];
  customers: Customer[] | undefined;
  selectedSupplier: Supplier | undefined;
  selectedBuyer: Customer | undefined;
  selectedBasis: string;
  setSelectedBasis: (value: string) => void;
  customerBasis: string;
  setCustomerBasis: (value: string) => void;
  availableBases: Base[];
  allBases: Base[] | undefined;
  equipmentType?: string;
  selectedEquipmentId?: string;
  setSelectedEquipmentId?: (value: string) => void;
  setEquipmentBalanceTonnes?: (value: number) => void;
  supplierWarehouse?: Warehouse;
  warehouses?: Warehouse[];
}

export function RefuelingMainFields({
  preserveLegacySelection = false,
  lockProductType = false,
  primaryProductRemoved = false,
  form,
  refuelingSuppliers,
  customers,
  selectedSupplier,
  selectedBuyer,
  selectedBasis,
  setSelectedBasis,
  customerBasis,
  setCustomerBasis,
  availableBases,
  allBases,
  equipmentType = EQUIPMENT_TYPE.COMMON,
  selectedEquipmentId = "",
  setSelectedEquipmentId,
  setEquipmentBalanceTonnes,
  supplierWarehouse,
  warehouses,
}: RefuelingMainFieldsProps) {
  const { hasPermission } = useAuth();
  const isLik = equipmentType === EQUIPMENT_TYPE.LIK;

  const [addCustomerOpen, setAddCustomerOpen] = useState(false);
  const [addSupplierOpen, setAddSupplierOpen] = useState(false);

  const handleCustomerCreated = (id: string) => {
    form.setValue("buyerId", id);
  };

  const handleSupplierCreated = (id: string) => {
    form.setValue("supplierId", id);
  };

  const refuelingBases =
    allBases?.filter((b) => b.baseType === BASE_TYPE.REFUELING) || [];

  const watchBasisId = form.watch("basisId");
  const watchedAircraftNumber = form.watch("aircraftNumber");
  const watchedBuyerId = form.watch("buyerId");
  const productType = form.watch("productType");
  const nomenclatureId = form.watch("nomenclatureId");
  const { data: nomenclatureList = [], isSuccess: nomenclatureLoaded } = useQuery<any[]>({ queryKey: ["/api/nomenclature"] });
  const nomenclatureOptions = getNomenclatureOptions(nomenclatureList, productType || "", nomenclatureId);

  useEffect(() => {
    const next = getNomenclatureSelection(nomenclatureList, productType || "", nomenclatureId, nomenclatureLoaded, preserveLegacySelection);
    if (next !== undefined) form.setValue("nomenclatureId", next, { shouldValidate: true });
  }, [productType, nomenclatureList, nomenclatureId, preserveLegacySelection, nomenclatureLoaded]);

  const { data: flightNumbersList = [] } = useQuery<{ id: string; number: string }[]>({
    queryKey: ["/api/flight-numbers", watchBasisId],
    queryFn: async () => {
      const url = watchBasisId
        ? `/api/flight-numbers?basisId=${watchBasisId}`
        : "/api/flight-numbers";
      const res = await fetch(url, { credentials: "include" });
      if (!res.ok) return [];
      return res.json();
    },
  });

  const { data: aircraftList = [] } = useQuery<{ id: string; name: string; customerId: string | null }[]>({
    queryKey: ["/api/aircraft"],
  });

  const skipNextAircraftEffect = useRef(false);
  const skipNextBuyerEffect = useRef(false);

  useEffect(() => {
    if (skipNextAircraftEffect.current) {
      skipNextAircraftEffect.current = false;
      return;
    }
    if (!watchedAircraftNumber || aircraftList.length === 0) return;
    const foundAircraft = aircraftList.find((a) => a.name === watchedAircraftNumber);
    if (foundAircraft?.customerId) {
      const currentBuyerId = form.getValues("buyerId");
      if (currentBuyerId !== foundAircraft.customerId) {
        skipNextBuyerEffect.current = true;
        form.setValue("buyerId", foundAircraft.customerId);
      }
    }
  }, [watchedAircraftNumber, aircraftList]);

  useEffect(() => {
    if (skipNextBuyerEffect.current) {
      skipNextBuyerEffect.current = false;
      return;
    }
    if (!watchedBuyerId || aircraftList.length === 0) return;
    const foundAircraft = aircraftList.find((a) => a.customerId === watchedBuyerId);
    if (foundAircraft) {
      const currentAircraftNumber = form.getValues("aircraftNumber");
      if (currentAircraftNumber !== foundAircraft.name) {
        skipNextAircraftEffect.current = true;
        form.setValue("aircraftNumber", foundAircraft.name);
      }
    }
  }, [watchedBuyerId, aircraftList]);

  // Fetch ALL equipment globally (not per-warehouse) since СЗ are independent
  const { data: likEquipmentList } = useQuery<Equipment[]>({
    queryKey: ["/api/warehouses-equipment"],
    enabled: isLik,
  });

  useEffect(() => {
    if (isLik && selectedEquipmentId && likEquipmentList) {
      const equipment = likEquipmentList.find((e) => e.id === selectedEquipmentId);
      if (equipment) {
        const equipmentWithTonnes = equipment as Equipment & {
          currentBalanceTonnes?: string | null;
        };
        const balanceTonnes = Number(equipmentWithTonnes.currentBalanceTonnes);
        if (!Number.isFinite(balanceTonnes)) {
          throw new Error("Equipment is missing currentBalanceTonnes");
        }
        setEquipmentBalanceTonnes?.(balanceTonnes);
      }
    }
  }, [selectedEquipmentId, likEquipmentList, isLik, setEquipmentBalanceTonnes]);

  return (
    <>
      <div className="grid gap-3 md:grid-cols-3 lg:grid-cols-[1fr_1fr_2fr]">
        <FormField
          control={form.control}
          name="refuelingDate"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Дата заправки</FormLabel>
              <FormControl>
                <DateInput
                  value={field.value}
                  onChange={field.onChange}
                  data-testid="input-refueling-date"
                /></FormControl>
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
              {primaryProductRemoved ? (
                <div className="flex h-10 items-center rounded-md border border-dashed px-3 text-sm text-muted-foreground">
                  Основной продукт исключён из заказа
                </div>
              ) : <Select onValueChange={field.onChange} value={field.value} disabled={lockProductType}>
                <FormControl>
                  <SelectTrigger data-testid="select-product-type">
                    <SelectValue placeholder="Выберите продукт" />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  {PRODUCT_TYPES.map((type) => (
                    <SelectItem key={type.value} value={type.value}>
                      {type.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>}
              <FormMessage />
            </FormItem>
          )}
        />
        {!primaryProductRemoved && ["kerosene", "pvkj", "service"].includes(productType || "") && (
          <FormField control={form.control} name="nomenclatureId" render={({ field }) => (
            <FormItem>
              <FormLabel>Номенклатура</FormLabel>
              <Select value={field.value || ""} onValueChange={field.onChange}>
                <FormControl><SelectTrigger data-testid="select-nomenclature"><SelectValue placeholder="Выберите номенклатуру" /></SelectTrigger></FormControl>
                <SelectContent>{nomenclatureOptions.map((item) => <SelectItem key={item.id} value={item.id} disabled={!item.unitId}>
                  {item.name} ({item.unitShortName || "единица не задана"}){item.isDefault ? " ✓" : ""}
                </SelectItem>)}</SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )} />
        )}

      </div>
      <div className="grid gap-3 md:grid-cols-3">
        <FormField
          control={form.control}
          name="aircraftNumber"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Бортовой номер</FormLabel>
              <Combobox
                options={aircraftList.map((a) => ({ value: a.name, label: a.name }))}
                value={field.value || ""}
                onValueChange={(v) => field.onChange(v || "")}
                placeholder="RA-12345"
                allowCustomValue
                dataTestId="select-aircraft-number"
                className="w-full"
              />
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="orderNumber"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Номер РТ</FormLabel>
              <FormControl>
                <Input
                  placeholder="RT-001234"
                  data-testid="input-order-number"
                  {...field}
                  value={field.value ?? ""}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="flightNumber"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Направление</FormLabel>
              <FormControl>
                <Input
                  placeholder="Направление рейса"
                  data-testid="input-flight-number"
                  {...field}
                  value={field.value ?? ""}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
      </div>

      <div className="grid gap-4 md:grid-cols-4">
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
                      options={refuelingSuppliers.map((s) => ({
                        value: s.id,
                        label: s.name,
                      }))}
                      value={field.value}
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
                <FormLabel>Базис Поставщика</FormLabel>
                <FormControl>
                  <div className="w-full">
                    <Combobox
                      options={availableBases.map((base) => ({
                        value: base.id,
                        label: base.name,
                        render: (
                          <div className="flex items-center gap-2">
                            {base.name}
                            <BaseTypeBadge type={base.baseType} short={true} />
                          </div>
                        ),
                      }))}
                      value={field.value || ""}
                      onValueChange={(value) => {
                        field.onChange(value);
                        const base = allBases?.find((b) => b.id === value);
                        if (base) {
                          setSelectedBasis(base.name);
                          form.setValue("basis", base.name);
                        }
                      }}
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
              Базис Поставщика
            </label>
            <div className="flex items-center gap-2 h-9 px-3 bg-muted rounded-md text-sm overflow-hidden truncate">
              {selectedBasis || "—"}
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
                      options={(customers || [])
                        ?.filter(
                          (c) =>
                            c.module === CUSTOMER_MODULE.REFUELING ||
                            c.module === CUSTOMER_MODULE.BOTH,
                        )
                        .map((c) => ({ value: c.id, label: c.name }))}
                      value={field.value}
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

        {isLik ? (
          <div className="space-y-2 col-span-1 min-w-0">
            <label className="text-sm font-medium flex items-center h-6">
              Средство Заправки
            </label>
            <Combobox
              options={(likEquipmentList || []).map((eq) => ({
                value: eq.id,
                label: eq.name,
              }))}
              value={selectedEquipmentId}
              onValueChange={(value) => {
                setSelectedEquipmentId?.(value);
                const equipment = likEquipmentList?.find((e) => e.id === value);
                if (equipment) {
                  const equipmentWithTonnes = equipment as Equipment & {
                    currentBalanceTonnes?: string | null;
                  };
                  const balanceTonnes = Number(
                    equipmentWithTonnes.currentBalanceTonnes,
                  );
                  if (!Number.isFinite(balanceTonnes)) {
                    throw new Error("Equipment is missing currentBalanceTonnes");
                  }
                  setEquipmentBalanceTonnes?.(balanceTonnes);
                }
              }}
              placeholder="Выберите СЗ"
              className="w-full"
              dataTestId="select-equipment-tzk"
            />
          </div>
        ) : selectedBuyer ? (
          <FormField
            control={form.control}
            name="customerBasisId"
            render={({ field }) => (
              <FormItem className="col-span-1 min-w-0">
                <FormLabel>Базис Покупателя</FormLabel>
                <FormControl>
                  <div className="w-full">
                    <Combobox
                      options={
                        selectedBuyer?.baseIds &&
                        selectedBuyer.baseIds.length > 0
                          ? (selectedBuyer.baseIds
                              .map((baseId) => {
                                const base = allBases?.find(
                                  (b) => b.id === baseId,
                                );
                                return base
                                  ? {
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
                                    }
                                  : null;
                              })
                              .filter(Boolean) as any)
                          : availableBases.map((b) => ({
                              value: b.id,
                              label: b.name,
                              render: (
                                <div className="flex items-center gap-2">
                                  {b.name}
                                  <BaseTypeBadge
                                    type={b.baseType}
                                    short={true}
                                  />
                                </div>
                              ),
                            }))
                      }
                      value={field.value || ""}
                      onValueChange={(value) => {
                        field.onChange(value);
                        const base = allBases?.find((b) => b.id === value);
                        if (base) {
                          setCustomerBasis(base.name);
                          form.setValue("customerBasis", base.name);
                        }
                      }}
                      placeholder="Выберите базис"
                      dataTestId="select-buyer-basis"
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
              Базис Покупателя
            </label>
            <div className="flex items-center gap-2 h-9 px-3 bg-muted rounded-md text-sm overflow-hidden truncate">
              {customerBasis || "—"}
            </div>
          </div>
        )}
      </div>

      <AddSupplierDialog
        bases={refuelingBases}
        isInline
        inlineOpen={addSupplierOpen}
        onInlineOpenChange={setAddSupplierOpen}
        onCreated={handleSupplierCreated}
      />

      <AddCustomerDialog
        bases={refuelingBases}
        isInline
        inlineOpen={addCustomerOpen}
        onInlineOpenChange={setAddCustomerOpen}
        onCreated={handleCustomerCreated}
      />
    </>
  );
}
