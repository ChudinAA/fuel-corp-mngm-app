
import { z } from "zod";

export const warehouseFormSchema = z.object({
  name: z.string().min(1, "Укажите название"),
  baseId: z.string().min(1, "Выберите базис"),
});

export const newWarehouseFormSchema = z.object({
  name: z.string().default(""),
  webName: z.string().trim().min(1, "Укажите название склада"),
  id1c: z.union([z.string().uuid("Укажите корректный UUID"), z.literal("")]).optional(),
  warehouseType: z.string().optional(),
  vatRateId: z.string().optional(),
  responsiblePersonName: z.string().optional(),
  responsiblePersonPosition: z.string().optional(),
  bases: z.array(
    z.object({ 
      baseId: z.string().min(1, "Выберите базис") 
    })
  ).min(1, "Добавьте хотя бы один базис"),
  storageCost: z.string().optional(),
  supplierLinkMode: z.enum(["none", "existing", "create"]).default("none"),
  linkedSupplierId: z.string().optional(),
  newSupplierName: z.string().optional(),
  newSupplierFullName: z.string().optional(),
  newSupplierInn: z.string().optional(),
  isBase: z.boolean().default(false),
  isExport: z.boolean().default(false),
  services: z.array(z.object({
    serviceName: z.string().optional().default(""),
    serviceType: z.string().min(1, "Выберите тип услуги"),
    serviceValue: z.union([z.string(), z.number()])
      .transform(v => String(v))
      .refine(v => v.trim().length > 0, "Укажите значение"),
  })).default([]),
});

export type WarehouseFormData = z.infer<typeof warehouseFormSchema>;
