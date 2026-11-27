import { useState, useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { useMutation } from "@tanstack/react-query";
import { useFieldArray, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { CUSTOMER_MODULE } from "@shared/constants";
import type { CustomerModule } from "@shared/constants";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useErrorModal } from "@/hooks/use-error-modal";
import { useMinimizableDialog } from "@/hooks/use-minimizable-dialog";
import {
  Dialog,
  MinimizableDialog,
  DialogContent,
  MinimizableDialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Plus, Loader2, X } from "lucide-react";
import type { Base, Customer } from "@shared/schema";
import { Combobox } from "@/components/ui/combobox";
import { BaseTypeBadge } from "@/components/base-type-badge";
import { CounterpartyLinkHistory } from "@/components/integration-1c/counterparty-link-history";
import { useAuth } from "@/hooks/use-auth";
import { AddBaseDialog } from "../directories/bases-dialog";
import { DateInput } from "@/components/ui/date-input";
import { format, parseISO } from "date-fns";
import { ru } from "date-fns/locale";

const customerFormSchema = z.object({
  name: z.string().min(1, "Укажите название"),
  fullName: z.string().optional(),
  iata: z.string().optional(),
  module: z.enum([
    CUSTOMER_MODULE.WHOLESALE,
    CUSTOMER_MODULE.REFUELING,
    CUSTOMER_MODULE.BOTH,
  ]),
  description: z.string().optional(),
  baseIds: z.array(z.string().optional()),
  contactPerson: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().email("Неверный формат email").optional().or(z.literal("")),
  inn: z.string().optional(),
  id1c: z.string().optional().refine((value) => !value?.trim() || z.string().uuid().safeParse(value.trim()).success, "ID 1С должен быть UUID"),
  contractNumber: z.string().optional(),
  hasSpecialConditions: z.boolean().default(false),
  specialConditions: z.string().optional(),
  specialConditionsExpiresAt: z.date().optional().nullable(),
  isIntermediary: z.boolean().default(false),
  isForeign: z.boolean().default(false),
  withVAT: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

type CustomerFormData = z.infer<typeof customerFormSchema>;

interface AddCustomerDialogProps {
  bases?: Base[];
  editCustomer?: Customer | null;
  showCreateTrigger?: boolean;
  onEditComplete?: () => void;
  isInline?: boolean;
  inlineOpen?: boolean;
  onInlineOpenChange?: (open: boolean) => void;
  onCreated?: (id: string) => void;
}

export function AddCustomerDialog({
  bases = [],
  editCustomer,
  showCreateTrigger = true,
  onEditComplete,
  isInline = false,
  inlineOpen = false,
  onInlineOpenChange,
  onCreated,
}: AddCustomerDialogProps) {
  const { hasPermission, isAdmin } = useAuth();
  const { toast } = useToast();
  const { showError, ErrorModalComponent } = useErrorModal();
  const [localOpen, setLocalOpen] = useState(false);
  const [addBaseOpen, setAddBaseOpen] = useState(false);
  const [newlyAddedBasisIndex, setNewlyAddedBasisIndex] = useState<number | null>(null);
  const newBasisRef = useRef<HTMLDivElement | null>(null);

  const open = isInline ? inlineOpen : localOpen;
  const setOpen = isInline ? onInlineOpenChange || setLocalOpen : setLocalOpen;

  const form = useForm<CustomerFormData>({
    resolver: zodResolver(customerFormSchema),
    defaultValues: {
      name: "",
      fullName: "",
      iata: "",
      module: CUSTOMER_MODULE.BOTH,
      description: "",
      baseIds: [""],
      contactPerson: "",
      phone: "",
      email: "",
      inn: "",
      id1c: "",
      contractNumber: "",
      hasSpecialConditions: false,
      specialConditions: "",
      specialConditionsExpiresAt: null,
      isIntermediary: false,
      isForeign: false,
      withVAT: false,
      isActive: true,
    },
  });

  const { fields, append, remove } = (useFieldArray as any)({
    control: form.control,
    name: "baseIds" as any,
  });

  // Ensure there is at least one empty field for bases if the list is empty
  useEffect(() => {
    if (fields.length === 0) {
      append("" as never);
    }
  }, [fields.length, append]);

  // Auto-scroll to newly added basis and clear highlight after 3 seconds
  useEffect(() => {
    if (newlyAddedBasisIndex !== null && newBasisRef.current) {
      newBasisRef.current.scrollIntoView({ behavior: "smooth", block: "nearest" });
      const timer = setTimeout(() => setNewlyAddedBasisIndex(null), 3000);
      return () => clearTimeout(timer);
    }
  }, [newlyAddedBasisIndex, fields.length]);

  const isForeign = form.watch("isForeign");
  const hasSpecialConditions = form.watch("hasSpecialConditions");

  useEffect(() => {
    if (editCustomer) {
      setOpen(true);
      const baseIdsArray =
        editCustomer.baseIds && editCustomer.baseIds.length > 0
          ? editCustomer.baseIds
          : [""];
      form.reset({
        name: editCustomer.name,
        fullName: editCustomer.fullName || "",
        iata: editCustomer.iata || "",
        module: editCustomer.module as CustomerModule,
        description: editCustomer.description || "",
        baseIds: baseIdsArray,
        contactPerson: editCustomer.contactPerson || "",
        phone: editCustomer.phone || "",
        email: editCustomer.email || "",
        inn: editCustomer.inn || "",
        id1c: (editCustomer as any).integration1cId ?? editCustomer.external1cId ?? "",
        contractNumber: editCustomer.contractNumber || "",
        hasSpecialConditions: editCustomer.hasSpecialConditions || false,
        specialConditions: editCustomer.specialConditions || "",
        specialConditionsExpiresAt: editCustomer.specialConditionsExpiresAt
          ? parseISO(editCustomer.specialConditionsExpiresAt)
          : null,
        isIntermediary: editCustomer.isIntermediary || false,
        isForeign: editCustomer.isForeign || false,
        withVAT: editCustomer.withVAT || false,
        isActive: editCustomer.isActive ?? false,
      });
    }
  }, [editCustomer, form]);

  const createMutation = useMutation({
    mutationFn: async ({ values: data, confirmGroupUpdate }: { values: CustomerFormData; confirmGroupUpdate: boolean }) => {
      const filteredBaseIds = data.baseIds.filter(
        (id) => id && id.trim() !== "",
      );
      const payload = {
        name: data.name,
        fullName: data.fullName || null,
        iata: data.iata || null,
        module: data.module,
        description: data.description,
        baseIds: filteredBaseIds.length > 0 ? filteredBaseIds : null,
        contactPerson: data.contactPerson,
        phone: data.phone,
        email: data.email || null,
        inn: data.inn,
        contractNumber: data.contractNumber,
        hasSpecialConditions: data.hasSpecialConditions,
        specialConditions: data.hasSpecialConditions ? (data.specialConditions || null) : null,
        specialConditionsExpiresAt: data.hasSpecialConditions && data.specialConditionsExpiresAt
          ? format(data.specialConditionsExpiresAt, "yyyy-MM-dd")
          : null,
        isIntermediary: data.isIntermediary,
        isForeign: data.isForeign,
        withVAT: data.isForeign ? data.withVAT : false,
        isActive: data.isActive,
      };

      if (editCustomer) {
        const res = await apiRequest(
          "PATCH",
          `/api/customers/${editCustomer.id}`,
          payload,
        );
        const entity = await res.json();
        const currentId = ((editCustomer as any).integration1cId ?? editCustomer.external1cId ?? "").trim();
        const requestedId = data.id1c?.trim() ?? "";
        let linkError: string | null = null;
        if (isAdmin && requestedId !== currentId) {
          try {
            await apiRequest("POST", `/api/admin/integrations/1c/counterparty-links/customer/${entity.id}`, {
              id1c: requestedId || null,
              confirmGroupUpdate,
            });
          } catch (error) {
            linkError = error instanceof Error ? error.message : "Не удалось сохранить ID 1С";
          }
        }
        return { ...entity, linkError };
      } else {
        const res = await apiRequest("POST", "/api/customers", payload);
        const entity = await res.json();
        const requestedId = data.id1c?.trim() ?? "";
        let linkError: string | null = null;
        if (isAdmin && requestedId) {
          try {
            await apiRequest("POST", `/api/admin/integrations/1c/counterparty-links/customer/${entity.id}`, {
              id1c: requestedId,
              confirmGroupUpdate: false,
            });
          } catch (error) {
            linkError = error instanceof Error ? error.message : "Не удалось сохранить ID 1С";
          }
        }
        return { ...entity, linkError };
      }
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/customers"] });
      if (editCustomer && isAdmin) {
        queryClient.invalidateQueries({
          queryKey: [`/api/admin/integrations/1c/counterparty-links/customer/${editCustomer.id}/history`],
        });
      }
      toast({
        title: editCustomer ? "Покупатель обновлен" : "Покупатель добавлен",
        description: data?.linkError
          ? `Карточка сохранена, но ID 1С не изменён: ${data.linkError}`
          : editCustomer
            ? "Изменения сохранены"
            : "Новый покупатель сохранен в справочнике",
      });
      form.reset({
        name: "",
        fullName: "",
        iata: "",
        module: CUSTOMER_MODULE.BOTH,
        description: "",
        baseIds: [""],
        contactPerson: "",
        phone: "",
        email: "",
        inn: "",
        id1c: "",
        contractNumber: "",
        hasSpecialConditions: false,
        specialConditions: "",
        specialConditionsExpiresAt: null,
        isIntermediary: false,
        isForeign: false,
        withVAT: false,
        isActive: true,
      });
      setOpen(false);
      if (onCreated && data?.id) {
        onCreated(data.id);
      }
      if (onEditComplete) {
        onEditComplete();
      }
    },
    onError: (error: Error) => {
      showError(error.message);
    },
  });

  const handleOpenChange = (isOpen: boolean) => {
    setOpen(isOpen);
    if (!isOpen) {
      form.reset({
        name: "",
        fullName: "",
        iata: "",
        module: CUSTOMER_MODULE.BOTH,
        description: "",
        baseIds: [""],
        contactPerson: "",
        phone: "",
        email: "",
        inn: "",
        id1c: "",
        contractNumber: "",
        hasSpecialConditions: false,
        specialConditions: "",
        specialConditionsExpiresAt: null,
        isIntermediary: false,
        isForeign: false,
        withVAT: false,
        isActive: true,
      });
      if (onEditComplete) {
        onEditComplete();
      }
    }
  };

  const custTitle = editCustomer ? "Редактирование покупателя" : "Новый покупатель";
  const { isMinimized, MinimizeButton, MinimizedBar } = useMinimizableDialog({ title: custTitle, onClose: () => handleOpenChange(false) });

  return (
    <>
    <MinimizableDialog isMinimized={isMinimized} open={open} onOpenChange={handleOpenChange}>
      {!isInline && showCreateTrigger && (
        <DialogTrigger asChild>
          <Button size="sm" data-testid="button-add-customer">
            <Plus className="mr-2 h-4 w-4" />
            Добавить
          </Button>
        </DialogTrigger>
      )}
      <MinimizableDialogContent isMinimized={isMinimized} className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-start justify-between gap-2">
            <DialogTitle>{custTitle}</DialogTitle>
            <div className="shrink-0 mt-[-4px]">{MinimizeButton}</div>
          </div>
          <DialogDescription>
            {editCustomer
              ? "Изменение данных покупателя"
              : "Добавление покупателя в справочник"}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              e.stopPropagation();
              form.handleSubmit((data) => {
                const currentId = ((editCustomer as any)?.integration1cId ?? editCustomer?.external1cId ?? "").trim();
                const requestedId = data.id1c?.trim() ?? "";
                const confirmGroupUpdate = Boolean(isAdmin && editCustomer?.integrationMappingId && requestedId && requestedId !== currentId);
                if (confirmGroupUpdate && !window.confirm("Этот ID используется всей общей группой. Изменить его для всех связанных карточек?")) return;
                createMutation.mutate({ values: data, confirmGroupUpdate });
              })(e);
            }}
            className="space-y-4"
          >
            <div className="flex gap-3">
              <div className="flex-[3]">
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Название</FormLabel>
                      <FormControl>
                        <Input
                          placeholder="Сокращенное название"
                          data-testid="input-customer-name"
                          disabled={Boolean(editCustomer?.external1cId || editCustomer?.integrationMappingId) && !isAdmin}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
              <div className="flex-1">
                <FormField
                  control={form.control}
                  name="iata"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Код IATA</FormLabel>
                      <FormControl>
                        <Input
                          placeholder="IATA"
                          data-testid="input-customer-iata"
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </div>

            <FormField
              control={form.control}
              name="fullName"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Полное название</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="Полное название"
                      data-testid="input-customer-fullname"
                      disabled={Boolean(editCustomer?.external1cId || editCustomer?.integrationMappingId) && !isAdmin}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="inn"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>ИНН</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="7712345678"
                      data-testid="input-customer-inn"
                      disabled={Boolean(editCustomer?.external1cId || editCustomer?.integrationMappingId) && !isAdmin}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {isAdmin && (
              <FormField
                control={form.control}
                name="id1c"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>ID 1С</FormLabel>
                    <FormControl>
                      <Input placeholder="UUID объекта в 1С" data-testid="input-customer-id-1c" {...field} />
                    </FormControl>
                    <FormMessage />
                    {Boolean(editCustomer?.integrationMappingId) && (
                      <p className="text-xs text-muted-foreground">Это общая связь: изменение ID затронет все карточки группы.</p>
                    )}
                  </FormItem>
                )}
              />
            )}
            {isAdmin && editCustomer && (
              <CounterpartyLinkHistory
                type="customer"
                entityId={editCustomer.id}
                enabled={open}
              />
            )}

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <FormLabel>Базисы</FormLabel>
                <div className="flex items-center gap-2">
                  {hasPermission("directories", "create") && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setAddBaseOpen(true)}
                      data-testid="button-add-base-inline"
                    >
                      <Plus className="h-4 w-4 mr-1" />
                      Создать новый
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const newIndex = fields.length;
                      append("");
                      setNewlyAddedBasisIndex(newIndex);
                    }}
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
              </div>
          {fields.map((field: any, index: number) => (
                <div
                  key={field.id}
                  ref={index === newlyAddedBasisIndex ? newBasisRef : undefined}
                  className={cn(
                    "flex gap-2 items-center rounded-md p-1 transition-all duration-300",
                    index === newlyAddedBasisIndex && "ring-2 ring-primary bg-primary/5",
                  )}
                >
                  <div className="flex-1 min-w-0">
                    <Combobox
                      options={bases.map((b) => ({
                        value: b.id,
                        label: b.name,
                        render: (
                          <div className="flex items-center gap-2">
                            {b.name}
                            <BaseTypeBadge type={b.baseType} />
                          </div>
                        ),
                      }))}
                      value={form.watch(`baseIds.${index}`) || ""}
                      onValueChange={(value) =>
                        form.setValue(`baseIds.${index}`, value)
                      }
                      placeholder="Выберите базис"
                      className="w-full"
                      dataTestId={`select-base-${index}`}
                    />
                  </div>
                  {fields.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => remove(index)}
                      className="shrink-0 h-9 w-9"
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              ))}
            </div>

            <div className="flex gap-4 items-center">
              <FormField
                control={form.control}
                name="isIntermediary"
                render={({ field }) => (
                  <FormItem className="flex items-center gap-2 space-y-0">
                    <FormControl>
                      <Switch
                        checked={field.value}
                        onCheckedChange={field.onChange}
                        data-testid="switch-customer-intermediary"
                      />
                    </FormControl>
                    <FormLabel className="font-normal cursor-pointer text-sm">
                      Посредник
                    </FormLabel>
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="isForeign"
                render={({ field }) => (
                  <FormItem className="flex items-center gap-2 space-y-0">
                    <FormControl>
                      <Switch
                        checked={field.value}
                        onCheckedChange={field.onChange}
                        data-testid="switch-customer-foreign"
                      />
                    </FormControl>
                    <FormLabel className="font-normal cursor-pointer text-sm">
                      Зарубеж
                    </FormLabel>
                  </FormItem>
                )}
              />
              {isForeign && (
                <FormField
                  control={form.control}
                  name="withVAT"
                  render={({ field }) => (
                    <FormItem className="flex items-center gap-2 space-y-0">
                      <FormControl>
                        <Switch
                          checked={field.value}
                          onCheckedChange={field.onChange}
                          data-testid="switch-customer-with-vat"
                        />
                      </FormControl>
                      <FormLabel className="font-normal cursor-pointer text-sm">
                        с/без НДС
                      </FormLabel>
                    </FormItem>
                  )}
                />
              )}
            </div>

            <div className="space-y-3">
              <FormField
                control={form.control}
                name="hasSpecialConditions"
                render={({ field }) => (
                  <FormItem className="flex items-center gap-2 space-y-0">
                    <FormControl>
                      <Switch
                        checked={field.value}
                        onCheckedChange={field.onChange}
                        data-testid="switch-customer-special-conditions"
                      />
                    </FormControl>
                    <FormLabel className="font-normal cursor-pointer text-sm">
                      Особые условия
                    </FormLabel>
                  </FormItem>
                )}
              />

              {hasSpecialConditions && (
                <div className="space-y-3 rounded-md border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-600 p-3">
                  <FormField
                    control={form.control}
                    name="specialConditions"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-sm">Текст особых условий</FormLabel>
                        <FormControl>
                          <Textarea
                            placeholder="Введите особые условия или важную информацию по контрагенту..."
                            className="resize-none"
                            rows={3}
                            data-testid="input-customer-special-conditions"
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="specialConditionsExpiresAt"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-sm">Действует до (необязательно)</FormLabel>
                        <FormControl>
                          <DateInput
                            value={field.value ?? undefined}
                            onChange={(d) => field.onChange(d ?? null)}
                            data-testid="input-customer-special-conditions-expires"
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              )}
            </div>

            <FormField
              control={form.control}
              name="description"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Описание</FormLabel>
                  <FormControl>
                    <Textarea
                      placeholder="Дополнительная информация..."
                      className="resize-none"
                      data-testid="input-customer-description"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="flex justify-end gap-4 pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => handleOpenChange(false)}
              >
                Отмена
              </Button>
              <Button
                type="submit"
                disabled={createMutation.isPending}
                data-testid="button-save-customer"
                onClick={(e) => e.stopPropagation()}
              >
                {createMutation.isPending ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Сохранение...
                  </>
                ) : editCustomer ? (
                  "Сохранить"
                ) : (
                  "Создать"
                )}
              </Button>
            </div>
          </form>
        </Form>

        <AddBaseDialog
          isInline
          inlineOpen={addBaseOpen}
          onInlineOpenChange={setAddBaseOpen}
        />
      </MinimizableDialogContent>
    <ErrorModalComponent />
    </MinimizableDialog>
    {MinimizedBar}
    </>
  );
}