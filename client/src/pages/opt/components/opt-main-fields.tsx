import { useEffect, useState } from "react";
import { getNomenclatureOptions, getNomenclatureSelection } from "@/pages/shared/utils/nomenclature-selection";
import { useQuery } from "@tanstack/react-query";
import { Combobox } from "@/components/ui/combobox";
import {
  FormField,
  FormItem,
  FormLabel,
  FormControl,
  FormMessage,
} from "@/components/ui/form";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Plus } from "lucide-react";
import type { UseFormReturn } from "react-hook-form";
import type { Supplier, Customer } from "@shared/schema";
import { PRODUCT_TYPES } from "../constants";
import type { OptFormData } from "../schemas";
import { CUSTOMER_MODULE } from "@shared/constants";
import { AddCustomerDialog } from "@/pages/counterparties/customers-dialog";
import { AddSupplierDialog } from "@/pages/counterparties/suppliers-dialog";
import { useAuth } from "@/hooks/use-auth";
import { BaseTypeBadge } from "@/components/base-type-badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface OptMainFieldsProps {
  preserveLegacySelection?: boolean;
  form: UseFormReturn<OptFormData>;
  wholesaleSuppliers: Supplier[];
  customers: Customer[] | undefined;
  selectedSupplier: Supplier | undefined;
  selectedBuyer: Customer | undefined;
  selectedBasis: string;
  setSelectedBasis: (value: string) => void;
  customerBasis: string;
  setCustomerBasis: (value: string) => void;
  wholesaleBases: any[];
}

export function OptMainFields({
  preserveLegacySelection = false,
  form,
  wholesaleSuppliers,
  customers,
  selectedSupplier,
  selectedBuyer,
  selectedBasis,
  setSelectedBasis,
  customerBasis,
  setCustomerBasis,
  wholesaleBases,
}: OptMainFieldsProps) {
  const { hasPermission } = useAuth();
  const [addCustomerOpen, setAddCustomerOpen] = useState(false);
  const [addSupplierOpen, setAddSupplierOpen] = useState(false);
  const productType = form.watch("productType");
  const nomenclatureId = form.watch("nomenclatureId");
  const { data: nomenclatureList = [], isSuccess: nomenclatureLoaded } = useQuery<any[]>({ queryKey: ["/api/nomenclature"] });
  const nomenclatureOptions = getNomenclatureOptions(nomenclatureList, productType || "", nomenclatureId);

  useEffect(() => {
    const next = getNomenclatureSelection(nomenclatureList, productType || "", nomenclatureId, nomenclatureLoaded, preserveLegacySelection);
    if (next !== undefined) form.setValue("nomenclatureId", next, { shouldValidate: true });
  }, [productType, nomenclatureList, nomenclatureId, preserveLegacySelection, nomenclatureLoaded]);

  const handleCustomerCreated = (id: string) => {
    form.setValue("buyerId", id);
  };

  const handleSupplierCreated = (id: string) => {
    form.setValue("supplierId", id);
  };

  return (
    <>
      <div className="grid gap-3 md:grid-cols-[1fr_1fr_2fr]">
        <FormField
          control={form.control}
          name="dealDate"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Дата сделки</FormLabel>
              <FormControl>
                <DateInput
                  value={field.value}
                  onChange={field.onChange}
                  data-testid="input-deal-date"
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
              <Select onValueChange={field.onChange} value={field.value}>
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
              </Select>
              <FormMessage />
            </FormItem>
          )}
        />
      {["kerosene", "pvkj", "service"].includes(productType || "") && (
        <FormField control={form.control} name="nomenclatureId" render={({ field }) => (
          <FormItem className="min-w-0">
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
      <div className="grid gap-2 md:grid-cols-4">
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
                      options={wholesaleSuppliers.map((s) => ({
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
                      options={
                        selectedSupplier?.baseIds &&
                        selectedSupplier.baseIds.length > 0
                          ? (selectedSupplier.baseIds
                              .map((baseId) => {
                                const base = wholesaleBases?.find(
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
                          : []
                      }
                      value={field.value || ""}
                      onValueChange={(value) => {
                        field.onChange(value);
                        const base = wholesaleBases?.find(
                          (b) => b.id === value,
                        );
                        if (base) {
                          form.setValue("basis", base.name);
                          setSelectedBasis(base.name);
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
                        .filter(
                          (c) =>
                            c.module === CUSTOMER_MODULE.WHOLESALE ||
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

        {selectedBuyer ? (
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
                                const base = wholesaleBases?.find(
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
                          : (wholesaleBases || []).map((b) => ({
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
                        const base = wholesaleBases?.find(
                          (b) => b.id === value,
                        );
                        if (base) {
                          form.setValue("customerBasis", base.name);
                          setCustomerBasis(base.name);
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

        <AddSupplierDialog
          bases={wholesaleBases}
          isInline
          inlineOpen={addSupplierOpen}
          onInlineOpenChange={setAddSupplierOpen}
          onCreated={handleSupplierCreated}
        />

        <AddCustomerDialog
          bases={wholesaleBases}
          isInline
          inlineOpen={addCustomerOpen}
          onInlineOpenChange={setAddCustomerOpen}
          onCreated={handleCustomerCreated}
        />
      </div>
    </>
  );
}
