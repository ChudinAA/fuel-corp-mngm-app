import React from "react";
import { useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Dialog, MinimizableDialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, MinimizableDialogContent } from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2 } from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useErrorModal } from "@/hooks/use-error-modal";
import { useMinimizableDialog } from "@/hooks/use-minimizable-dialog";
import type { Equipment } from "@shared/schema";
import type { WarehouseWithTonnes } from "../../warehouses/types";
import { z } from "zod";
import { useAuth } from "@/hooks/use-auth";

const formSchema = z.object({
  name: z.string().min(1, "Название обязательно"),
  id1c: z.union([z.string().uuid("Укажите корректный UUID"), z.literal("")]).optional(),
  // warehouseId: z.string().uuid("Выберите материнский склад"),
});

type FormValues = z.infer<typeof formSchema>;

interface AddEquipmentDialogProps {
  equipmentToEdit: Equipment | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  likWarehouses: WarehouseWithTonnes[];
}

export function AddEquipmentDialog({
  equipmentToEdit,
  open,
  onOpenChange,
  likWarehouses,
}: AddEquipmentDialogProps) {
  const { toast } = useToast();
  const { showError, ErrorModalComponent } = useErrorModal();
  const { isAdmin } = useAuth();
  const isEditing = !!equipmentToEdit;

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: "",
      id1c: "",
      // warehouseId: undefined,
    },
  });

  React.useEffect(() => {
    if (equipmentToEdit) {
      form.reset({
        name: equipmentToEdit.name,
        id1c: equipmentToEdit.id1c || "",
        // warehouseId: undefined,
      });
    } else {
      form.reset({
        name: "",
        id1c: "",
        // warehouseId: undefined,
      });
    }
  }, [equipmentToEdit, form]);

  const mutation = useMutation({
    mutationFn: async (data: FormValues) => {
      const method = isEditing ? "PATCH" : "POST";
      const url = isEditing 
        ? `/api/warehouses-equipment/${equipmentToEdit?.id}` 
        : "/api/warehouses-equipment";
      
      const payload = {
        name: data.name,
        ...(isAdmin ? { id1c: data.id1c?.trim() || null } : {}),
      };
      const res = await apiRequest(method, url, payload);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/warehouses-equipment"] });
      queryClient.invalidateQueries({ queryKey: ["/api/warehouses/equipment-map"] });
      toast({
        title: isEditing ? "Обновлено" : "Создано",
        description: "Средство заправки успешно сохранено",
      });
      onOpenChange(false);
    },
    onError: (error: Error) => {
      showError(error.message);
    },
  });

  const eqTitle = isEditing ? "Редактирование СЗ" : "Новое средство заправки (СЗ)";
  const { isMinimized, MinimizeButton, MinimizedBar } = useMinimizableDialog({ title: eqTitle, onClose: () => onOpenChange(false) });
  return (
    <>
      {MinimizedBar}
    <MinimizableDialog isMinimized={isMinimized} open={open} onOpenChange={onOpenChange}>
      <MinimizableDialogContent isMinimized={isMinimized}>
        <DialogHeader>
          <div className="flex items-start justify-between gap-2">
            <div>
              <DialogTitle>{eqTitle}</DialogTitle>
              <DialogDescription>
                Укажите название
              </DialogDescription>
            </div>
            <div className="shrink-0 mt-[-4px]">{MinimizeButton}</div>
          </div>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit((data) => mutation.mutate(data))} className="space-y-4">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Название / Номер СЗ</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="Например, СЗ-01"
                      disabled={!!equipmentToEdit?.id1c && !isAdmin}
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
                      <Input
                        placeholder="UUID объекта в 1С"
                        data-testid="input-equipment-id-1c"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}

            {/* <FormField
              control={form.control}
              name="warehouseId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Материнский склад (ЛИК)</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Выберите склад" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {likWarehouses.map((w) => (
                        <SelectItem key={w.id} value={w.id}>
                          {w.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            /> */}

            <div className="flex justify-end gap-3 pt-4">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Отмена
              </Button>
              <Button type="submit" disabled={mutation.isPending}>
                {mutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {isEditing ? "Сохранить" : "Создать"}
              </Button>
            </div>
          </form>
        </Form>
      </MinimizableDialogContent>
    <ErrorModalComponent />
    </MinimizableDialog>
    </>
  );
}