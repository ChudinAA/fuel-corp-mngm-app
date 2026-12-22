import { Combobox } from "@/components/ui/combobox";
import { getMissingPriceContractDetails, isPriceContractRequired } from "@shared/price-contract-selection";
import {
  FormField,
  FormItem,
  FormLabel,
  FormControl,
  FormMessage,
} from "@/components/ui/form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { DateInput } from "@/components/ui/date-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { AlertTriangle, X, Plus } from "lucide-react";
import type {
  Control,
  FieldArrayWithId,
  UseFieldArrayRemove,
  UseFieldArrayAppend,
  UseFormSetValue,
} from "react-hook-form";
import { useWatch, useController } from "react-hook-form";
import { useQuery } from "@tanstack/react-query";
import type { PriceFormData } from "../types";
import type { Base, Supplier, Customer, Currency } from "@shared/schema";
import {
  PRODUCT_TYPE,
  COUNTERPARTY_TYPE,
  COUNTERPARTY_ROLE,
} from "@shared/constants";
import { AddBaseDialog } from "@/pages/directories/bases-dialog";
import { useEffect, useRef, useState } from "react";
import { getNomenclatureOptions } from "@/pages/shared/utils/nomenclature-selection";
import { useAuth } from "@/hooks/use-auth";
import { BaseTypeBadge } from "@/components/base-type-badge";

interface PriceFormFieldsProps {
  preserveLegacySelection?: boolean;
  control: Control<PriceFormData>;
  setValue: UseFormSetValue<PriceFormData>;
  contractors: Array<Supplier | Customer>;
  availableBases: Base[];
  currencies: Currency[];
  vatRates: Array<{ id: string; name: string; rate: string; isDefault: boolean }>;
  fields: FieldArrayWithId<PriceFormData, "priceValues", "id">[];
  remove: UseFieldArrayRemove;
  append: UseFieldArrayAppend<PriceFormData, "priceValues">;
}

export function PriceFormFields({
  preserveLegacySelection = false,
  control,
  setValue,
  contractors,
  availableBases,
  currencies,
  vatRates,
  fields,
  remove,
  append,
}: PriceFormFieldsProps) {
  const { hasPermission } = useAuth();
  const [addBaseOpen, setAddBaseOpen] = useState(false);

  const counterpartyType = useWatch({ control, name: "counterpartyType" });
  const counterpartyRole = useWatch({ control, name: "counterpartyRole" });
  const counterpartyId = useWatch({ control, name: "counterpartyId" });
  const productType = useWatch({ control, name: "productType" });
  const limitType = useWatch({ control, name: "limitType" });
  const contractLimitEnabled = useWatch({ control, name: "contractLimitEnabled" });
  const selectedContractId = useWatch({ control, name: "contractId" });
  const isLimitEnabled = contractLimitEnabled !== false;
  const { data: contractList = [] } = useQuery<any[]>({ queryKey: ["/api/contracts"] });
  const { data: nomenclatureList = [], isSuccess: nomenclatureLoaded } = useQuery<any[]>({ queryKey: ["/api/nomenclature"] });
  const partyContracts = contractList.filter((item) =>
    counterpartyRole === COUNTERPARTY_ROLE.SUPPLIER
      ? item.supplierId === counterpartyId || item.counterpartyGroupMemberIds?.includes(counterpartyId)
      : item.buyerId === counterpartyId || item.counterpartyGroupMemberIds?.includes(counterpartyId),
  );
  const savedContract = selectedContractId
    ? contractList.find((item) => item.id === selectedContractId)
    : undefined;
  const contractsForParty = savedContract && !partyContracts.some((item) => item.id === savedContract.id)
    ? [...partyContracts, savedContract]
    : partyContracts;
  const selectedContract = contractsForParty.find((item) => item.id === selectedContractId);
  const missingContractDetails = selectedContract
    ? getMissingPriceContractDetails(selectedContract)
    : [];
  const selectedNomenclatureId = useWatch({ control, name: "nomenclatureId" });
  const contractNomenclature = (selectedContract?.nomenclatureSelections || [])
    .filter((item: any) => item.productType === productType);
  const allowedIds = new Set(contractNomenclature.map((item: any) => item.nomenclatureId));
  const allowedNomenclature = selectedContract
    ? nomenclatureList.filter((item) => allowedIds.has(item.id))
    : nomenclatureList;
  const selectedNomenclature = nomenclatureList.find((item) => item.id === selectedNomenclatureId);
  const selectedUnitCode = String(selectedNomenclature?.unitInternationalCode || "").trim().toUpperCase();
  const servicePriceUnit = productType === PRODUCT_TYPE.SERVICE
    ? selectedUnitCode === "PCE" ? "piece"
      : selectedUnitCode === "LTR" ? "liter"
        : ["KGM", "TNE"].includes(selectedUnitCode) ? "tonne"
          : undefined
    : undefined;
  const nomenclatureForProduct = getNomenclatureOptions(
    selectedNomenclature && !allowedNomenclature.some((item) => item.id === selectedNomenclature.id)
      ? [...allowedNomenclature, selectedNomenclature]
      : allowedNomenclature,
    productType,
    selectedNomenclatureId,
  );
  const selectionContextRef = useRef<string | null>(null);

  useEffect(() => {
    if (!nomenclatureLoaded) return;
    const context = `${selectedContractId || ""}|${productType}`;
    const previous = selectionContextRef.current;
    selectionContextRef.current = context;
    if (previous === context || (previous === null && selectedNomenclatureId)) return;
    const allowed = selectedContract
      ? nomenclatureList.filter((item) => allowedIds.has(item.id) && item.productType === productType && item.unitId)
      : nomenclatureList.filter((item) => item.productType === productType && item.unitId);
    if (selectedNomenclatureId && allowed.some((item) => item.id === selectedNomenclatureId)) return;
    const defaultId = contractNomenclature.find((item: any) => item.isDefault)?.nomenclatureId
      || (!selectedContract ? allowed.find((item) => item.isDefault)?.id : undefined)
      || "";
    setValue("nomenclatureId", defaultId, { shouldValidate: true });
  }, [productType, selectedContractId, selectedContract, contractNomenclature, allowedIds, nomenclatureList, selectedNomenclatureId, setValue, nomenclatureLoaded]);

  useEffect(() => {
    if (productType !== PRODUCT_TYPE.SERVICE || !selectedNomenclature) return;
    const code = String(selectedNomenclature.unitInternationalCode || "").trim().toUpperCase();
    const unit = code === "PCE" ? "piece" : code === "LTR" ? "liter" : ["KGM", "TNE"].includes(code) ? "tonne" : undefined;
    if (unit) setValue("priceUnit", unit, { shouldValidate: true });
  }, [productType, selectedNomenclature, setValue]);

  return (
    <>
      <div className="grid grid-cols-2 gap-4">
        <FormField
          control={control}
          name="dateFrom"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Срок действия ОТ</FormLabel>
              <FormControl>
                <DateInput
                  value={field.value}
                  onChange={field.onChange}
                  data-testid="input-date-from"
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={control}
          name="dateTo"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Срок действия ДО</FormLabel>
              <FormControl>
                <DateInput
                  value={field.value}
                  onChange={field.onChange}
                  data-testid="input-date-to"
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
      </div>

      <div className="grid grid-cols-2 gap-4">
        <FormField
          control={control}
          name="counterpartyType"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Тип сделки</FormLabel>
              <Select onValueChange={field.onChange} value={field.value}>
                <FormControl>
                  <SelectTrigger data-testid="select-counterparty-type">
                    <SelectValue />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  <SelectItem value={COUNTERPARTY_TYPE.WHOLESALE}>
                    ОПТ
                  </SelectItem>
                  <SelectItem value={COUNTERPARTY_TYPE.REFUELING}>
                    Заправка ВС
                  </SelectItem>
                  <SelectItem value={COUNTERPARTY_TYPE.REFUELING_ABROAD}>
                    Заправка ВС Зарубеж
                  </SelectItem>
                  <SelectItem value={COUNTERPARTY_TYPE.TRANSPORTATION}>
                    Перевозка
                  </SelectItem>
                </SelectContent>
              </Select>
              {selectedContract && contractNomenclature.length === 0 && (
                <p className="text-xs text-amber-700 dark:text-amber-400">Для этого договора ещё не привязана номенклатура типа «{productType}».</p>
              )}
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={control}
          name="counterpartyRole"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Роль контрагента</FormLabel>
              <Select
                onValueChange={field.onChange}
                value={field.value}
                disabled={counterpartyType === COUNTERPARTY_TYPE.TRANSPORTATION}
              >
                <FormControl>
                  <SelectTrigger data-testid="select-counterparty-role">
                    <SelectValue />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  <SelectItem value={COUNTERPARTY_ROLE.SUPPLIER}>
                    Поставщик
                  </SelectItem>
                  <SelectItem value={COUNTERPARTY_ROLE.BUYER}>
                    Покупатель
                  </SelectItem>
                </SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )}
        />


        {counterpartyType === COUNTERPARTY_TYPE.REFUELING_ABROAD && (
          <FormField
            control={control}
            name="currencyId"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Валюта</FormLabel>
                <FormControl>
                  <Combobox
                    options={
                      currencies?.map((c) => ({
                        value: c.id,
                        label: c.code,
                      })) || []
                    }
                    value={field.value}
                    onValueChange={(val) => {
                      field.onChange(val);
                      const selected = currencies?.find((c) => c.id === val);
                      if (selected) {
                        // @ts-ignore - backward compatibility
                        control._formValues.currency = selected.code;
                      }
                    }}
                    placeholder="Выберите валюту"
                    className="w-full"
                    dataTestId="select-currency"
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        )}
      </div>

      <div className="grid grid-cols-2 gap-4">
        <FormField
          control={control}
          name="counterpartyId"
          render={({ field }) => (
            <FormItem className="col-span-2 min-w-0">
              <FormLabel>Контрагент</FormLabel>
              <FormControl>
                <div className="w-full">
                  <Combobox
                    options={
                      contractors?.map((c) => ({
                        value: c.id,
                        label: c.name,
                      })) || []
                    }
                    value={field.value}
                    onValueChange={field.onChange}
                    placeholder="Выберите контрагента"
                    className="w-full"
                    dataTestId="select-counterparty"
                  />
                </div>
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={control}
          name="productType"
          render={({ field }) => (
            <FormItem className="col-span-1 min-w-0">
              <FormLabel>Тип продукта</FormLabel>
              <Select
                onValueChange={field.onChange}
                value={field.value}
                disabled={counterpartyType === COUNTERPARTY_TYPE.TRANSPORTATION}
              >
                <FormControl>
                  <SelectTrigger data-testid="select-product-type">
                    <SelectValue />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  <SelectItem value={PRODUCT_TYPE.KEROSENE}>Керосин</SelectItem>
                  {counterpartyType !== COUNTERPARTY_TYPE.TRANSPORTATION && (
                    <SelectItem value={PRODUCT_TYPE.SERVICE}>Услуга</SelectItem>
                  )}
                  <SelectItem value={PRODUCT_TYPE.PVKJ}>ПВКЖ</SelectItem>
                </SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )}
        />
        {["kerosene", "pvkj", "service"].includes(productType) && (
          <FormField control={control} name="nomenclatureId" render={({ field }) => (
            <FormItem className="min-w-0">
              <FormLabel>Номенклатура</FormLabel>
              <Select value={field.value || ""} onValueChange={field.onChange}>
                <FormControl><SelectTrigger data-testid="select-price-nomenclature"><SelectValue placeholder="Выберите номенклатуру" /></SelectTrigger></FormControl>
                <SelectContent>
                  {nomenclatureForProduct.map((item) => <SelectItem key={item.id} value={item.id} disabled={!item.unitId}>
                    {item.name} ({item.unitShortName || "единица не задана"}){item.isDefault ? " ✓" : ""}
                  </SelectItem>)}
                </SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )} />
        )}
      </div>

      {counterpartyType === COUNTERPARTY_TYPE.TRANSPORTATION && (
        <div className="grid grid-cols-2 gap-4">
          <FormField
            control={control}
            name="loadingBasisId"
            render={({ field }) => (
              <FormItem className="col-span-1 min-w-0">
                <FormLabel>Базис погрузки</FormLabel>
                <FormControl>
                  <div className="w-full">
                    <Combobox
                      options={
                        availableBases?.map((b) => ({
                          value: b.id,
                          label: b.name,
                          render: (
                            <div className="flex items-center gap-2">
                              {b.name}
                              <BaseTypeBadge type={b.baseType} short={true} />
                            </div>
                          ),
                        })) || []
                      }
                      value={field.value}
                      onValueChange={field.onChange}
                      placeholder="Выберите базис погрузки"
                      className="w-full"
                      dataTestId="select-loading-basis"
                    />
                  </div>
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={control}
            name="basisId"
            render={({ field }) => (
              <FormItem className="col-span-1 min-w-0">
                <FormLabel>Базис (место поставки/заправки)</FormLabel>
                <div className="flex gap-1 items-center w-full">
                  <FormControl>
                    <div className="flex-1 min-w-0">
                      <Combobox
                        options={
                          availableBases?.map((b) => ({
                            value: b.id,
                            label: b.name,
                            render: (
                              <div className="flex items-center gap-2">
                                {b.name}
                                <BaseTypeBadge type={b.baseType} short={true} />
                              </div>
                            ),
                          })) || []
                        }
                        value={field.value}
                        onValueChange={(val) => {
                          field.onChange(val);
                          const selectedBase = availableBases.find((b) => b.id === val);
                          if (selectedBase) {
                            control._formValues.basis = selectedBase.name;
                          }
                        }}
                        placeholder="Выберите базис"
                        className="w-full"
                        dataTestId="select-basis"
                      />
                    </div>
                  </FormControl>
                  {hasPermission("directories", "create") && (
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      onClick={() => setAddBaseOpen(true)}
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
        </div>
      )}

      <div className="grid grid-cols-2 gap-4">
        {counterpartyType !== COUNTERPARTY_TYPE.TRANSPORTATION && (
        <FormField
          control={control}
          name="basisId"
          render={({ field }) => (
            <FormItem className="col-span-1 min-w-0">
              <FormLabel>Базис (место поставки/заправки)</FormLabel>
              <div className="flex gap-1 items-center w-full">
                <FormControl>
                  <div className="flex-1 min-w-0">
                    <Combobox
                      options={
                        availableBases?.map((b) => ({
                          value: b.id,
                          label: b.name,
                          render: (
                            <div className="flex items-center gap-2">
                              {b.name}
                              <BaseTypeBadge type={b.baseType} short={true} />
                            </div>
                          ),
                        })) || []
                      }
                      value={field.value}
                      onValueChange={(val) => {
                        field.onChange(val);
                        const selectedBase = availableBases.find(
                          (b) => b.id === val,
                        );
                        if (selectedBase) {
                          control._formValues.basis = selectedBase.name;
                        }
                      }}
                      placeholder="Выберите базис"
                      className="w-full"
                      dataTestId="select-basis"
                    />
                  </div>
                </FormControl>
                {hasPermission("directories", "create") && (
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    onClick={() => setAddBaseOpen(true)}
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
        )}

        <div className="space-y-2">
          <FormField
            control={control}
            name="limitType"
            render={({ field }) => (
              <FormItem>
                <div className="flex items-center gap-2">
                  <FormLabel className="mb-0">Ограничение по договору</FormLabel>
                  <FormField
                    control={control}
                    name="contractLimitEnabled"
                    render={({ field: checkField }) => (
                      <FormItem className="flex items-center space-x-1 space-y-0">
                        <FormControl>
                          <Checkbox
                            checked={checkField.value !== false}
                            onCheckedChange={checkField.onChange}
                            data-testid="checkbox-contract-limit-enabled"
                          />
                        </FormControl>
                      </FormItem>
                    )}
                  />
                </div>
                <div className={`flex items-center gap-1 ${!isLimitEnabled ? "opacity-40 pointer-events-none" : ""}`}>
                  <button
                    type="button"
                    onClick={() => {
                      field.onChange("volume");
                      setValue("maxDealAmount", "");
                    }}
                    className={`px-2 py-1 text-xs rounded-md border transition-colors ${
                      (field.value ?? "volume") === "volume"
                        ? "bg-primary text-primary-foreground border-primary"
                        : "border-input hover-elevate"
                    }`}
                    data-testid="button-limit-type-volume"
                  >
                    По объёму (т)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      field.onChange("amount");
                      setValue("volume", "");
                    }}
                    className={`px-2 py-1 text-xs rounded-md border transition-colors ${
                      field.value === "amount"
                        ? "bg-primary text-primary-foreground border-primary"
                        : "border-input hover-elevate"
                    }`}
                    data-testid="button-limit-type-amount"
                  >
                    По сумме
                  </button>
                </div>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={control}
            name="volume"
            render={({ field }) => (
              <FormItem className={(!isLimitEnabled || limitType === "amount") ? "opacity-40 pointer-events-none" : ""}>
                <FormLabel>Объем по договору (т)</FormLabel>
                <FormControl>
                  <Input
                    type="number"
                    step="0.00001"
                    min="0"
                    placeholder="Объем поставки в тоннах"
                    data-testid="input-volume"
                    disabled={!isLimitEnabled || limitType === "amount"}
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={control}
            name="maxDealAmount"
            render={({ field }) => (
              <FormItem className={(!isLimitEnabled || limitType !== "amount") ? "opacity-40 pointer-events-none" : ""}>
                <FormLabel>Максимальная сумма сделки</FormLabel>
                <FormControl>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="Максимальная сумма"
                    data-testid="input-max-deal-amount"
                    disabled={!isLimitEnabled || limitType !== "amount"}
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <FormLabel>Цены (добавьте одну или несколько)</FormLabel>
          {servicePriceUnit ? (
            <span className="rounded-md border bg-muted px-2 py-1 text-xs" data-testid="label-price-unit">
              {servicePriceUnit === "piece" ? "за штуку" : servicePriceUnit === "liter" ? "за литр" : "за тонну"}
            </span>
          ) : (
            <FormField control={control} name="priceUnit" render={({ field }) => (
              <FormItem>
                <div className="flex items-center gap-1">
                  <button type="button" onClick={() => field.onChange("tonne")} className={`px-2 py-1 text-xs rounded-md border transition-colors ${field.value === "tonne" ? "bg-primary text-primary-foreground border-primary" : "border-input hover-elevate"}`} data-testid="button-price-unit-tonne">за тонну</button>
                  <button type="button" onClick={() => field.onChange("liter")} className={`px-2 py-1 text-xs rounded-md border transition-colors ${field.value === "liter" ? "bg-primary text-primary-foreground border-primary" : "border-input hover-elevate"}`} data-testid="button-price-unit-liter">за литр</button>
                </div>
              </FormItem>
            )} />
          )}
        </div>
        {fields.map((field, index) => (
          <div key={field.id} className="flex gap-2 items-end">
            <FormField
              control={control}
              name={`priceValues.${index}.price`}
              render={({ field }) => (
                <FormItem className="flex-1">
                  <FormControl>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="Цена"
                      data-testid={`input-price-${index}`}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            {fields.length > 1 && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => remove(index)}
                data-testid={`button-remove-price-${index}`}
              >
                <X className="h-4 w-4" />
              </Button>
            )}
            {index === fields.length - 1 && (
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => append({ price: "" })}
                data-testid="button-add-price-field"
              >
                <Plus className="h-4 w-4" />
              </Button>
            )}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <FormField control={control} name="contractId" render={({ field }) => (
          <FormItem>
            <FormLabel>Договор{!isPriceContractRequired(counterpartyType) ? " (необязательно)" : ""}</FormLabel>
            <Select value={field.value || "__none__"} onValueChange={(value) => {
              const id = value === "__none__" ? "" : value;
              field.onChange(id);
              const selected = contractsForParty.find((item) => item.id === id);
              setValue("contractNumber", selected?.contractNumber || "");
              setValue("contractAppendix", selected?.parentContractId ? selected.contractNumber : "");
            }}>
              <FormControl><SelectTrigger data-testid="select-price-contract"><SelectValue placeholder="Выберите договор" /></SelectTrigger></FormControl>
              <SelectContent>
                {!isPriceContractRequired(counterpartyType) && <SelectItem value="__none__">Без договора</SelectItem>}
                {contractsForParty.map((item) => <SelectItem key={item.id} value={item.id}>
                  {item.isDefault ? "★ " : ""}{item.contractNumber || "Без номера"} — {item.contractName}{item.parentContractId ? " (приложение)" : ""}{item.counterpartyGroupNames?.length ? " · общая группа 1С" : ""}
                </SelectItem>)}
              </SelectContent>
            </Select>
            {missingContractDetails.length > 0 && (
              <p
                className="flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400"
                role="status"
                data-testid="warning-price-contract-details"
              >
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                У выбранного договора отсутствуют: {missingContractDetails.join(" и ")}.
              </p>
            )}
            {contractsForParty.length === 0 && <p className="text-xs text-muted-foreground">Для выбранного контрагента договоры не заведены в справочнике.</p>}
            <FormMessage />
          </FormItem>
        )} />
        <FormField
          control={control}
          name="vatRateId"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Ставка НДС</FormLabel>
              <Select
                value={field.value || ""}
                onValueChange={field.onChange}
                disabled={vatRates.length === 0}
              >
                <FormControl><SelectTrigger data-testid="select-price-vat-rate"><SelectValue placeholder={vatRates.length ? "Выберите ставку НДС" : "Ожидается синхронизация ставок из 1С"} /></SelectTrigger></FormControl>
                <SelectContent>
                  {vatRates.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.name} — {Number(item.rate)}%{item.isDefault ? " · по умолчанию" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )}
        />
      </div>

      <FormField
        control={control}
        name="notes"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Примечание (опционально)</FormLabel>
            <FormControl>
              <Textarea
                placeholder="Дополнительная информация"
                data-testid="input-notes"
                {...field}
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />

      <AddBaseDialog
        isInline
        inlineOpen={addBaseOpen}
        onInlineOpenChange={setAddBaseOpen}
      />
    </>
  );
}
