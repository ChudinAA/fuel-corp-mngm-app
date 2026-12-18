import { z } from "zod";
import { internationalUnitCodeSchema } from "../catalogs/entities/nomenclature";

const externalId = z.string().trim().uuid();
const status = z.string().trim().max(64).nullable().optional();
const nullableTrimmedString = (maxLength: number) => z.preprocess(
  (value) => value == null || (typeof value === "string" && value.trim() === "") ? null : value,
  z.string().trim().max(maxLength).nullable(),
);
const nullableDate = z.preprocess(
  (value) => value == null || (typeof value === "string" && value.trim() === "") ? null : value,
  z.string().date().nullable(),
);
const batch = <T extends z.ZodTypeAny>(item: T) =>
  z.object({ items: z.array(item).min(1).max(500) }).strict();
const positiveDecimal = z.union([
  z.number().finite().positive().transform(String),
  z.string().trim().refine((value) => Number.isFinite(Number(value)) && Number(value) > 0, "Значение должно быть положительным числом"),
]);
const nonNegativeDecimal = z.union([
  z.number().finite().min(0).max(100).transform(String),
  z.string().trim().refine(
    (value) => Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 100,
    "Ставка НДС должна быть от 0 до 100",
  ),
]);
const warehouse1cType = z.enum([
  "supplier_warehouse",
  "custodian_warehouse",
  "stationary_warehouse",
  "mobile_tank",
]);

export const contractSyncItemSchema = z.object({
  id_1c: externalId,
  contract_name: z.string().trim().min(1).max(500),
  contract_number: nullableTrimmedString(120),
  contract_date: nullableDate,
  counterparty_type: z.enum(["supplier", "customer", "carrier"]),
  counterparty_id_1c: externalId,
  parent_contract_id_1c: externalId.nullable().optional(),
  status,
}).strict();
export const contractSyncBatchSchema = batch(contractSyncItemSchema);

export const nomenclatureTypeSyncItemSchema = z.object({
  id_1c: externalId,
  code: z.string().trim().min(1).max(100),
  name: z.string().trim().min(1).max(255),
  status,
}).strict();
export const nomenclatureTypeSyncBatchSchema = batch(nomenclatureTypeSyncItemSchema);

export const unitSyncItemSchema = z.object({
  id_1c: externalId,
  short_name: z.string().trim().min(1).max(80),
  full_name: z.string().trim().min(1).max(255),
  international_code: internationalUnitCodeSchema.optional(),
  conversion_factor: positiveDecimal.nullable().optional(),
  reference_unit_id_1c: externalId.nullable().optional(),
  status,
}).strict();
export const unitSyncBatchSchema = batch(unitSyncItemSchema);

export const nomenclatureSyncItemSchema = z.object({
  id_1c: externalId,
  // Transitional compatibility: older 1C clients may still send this
  // application-owned field. It is accepted but never written from sync.
  product_type: z.enum(["kerosene", "pvkj", "service"]).nullable().optional(),
  nomenclature_type_id_1c: externalId.nullable().optional(),
  name: z.string().trim().min(1).max(255),
  unit_international_code: internationalUnitCodeSchema.optional(),
  status,
}).strict();
export const nomenclatureSyncBatchSchema = batch(nomenclatureSyncItemSchema);

export const currencySyncItemSchema = z.object({
  id_1c: externalId,
  code: z.string().trim().min(1).max(10),
  name: z.string().trim().min(1).max(255),
  status,
}).strict();
export const currencySyncBatchSchema = batch(currencySyncItemSchema);

export const exchangeRateSyncItemSchema = z.object({
  id_1c: externalId,
  currency_code: z.string().trim().min(1).max(10),
  target_currency_code: z.string().trim().min(1).max(10),
  rate: positiveDecimal,
  rate_date: z.string().date(),
  status,
}).strict();
export const exchangeRateSyncBatchSchema = batch(exchangeRateSyncItemSchema);

export const vatRateSyncItemSchema = z.object({
  id_1c: externalId,
  name: z.string().trim().min(1).max(255),
  rate: nonNegativeDecimal,
  status,
}).strict();
export const vatRateSyncBatchSchema = batch(vatRateSyncItemSchema);

export const warehouseSyncItemSchema = z.object({
  id_1c: externalId,
  warehouse_type: warehouse1cType,
  name: z.string().trim().min(1).max(255),
  counterparty_id_1c: externalId.nullable().optional(),
  responsible_person_name: z.string().trim().max(255).nullable().optional(),
  responsible_person_position: z.string().trim().max(255).nullable().optional(),
  status,
}).strict();
export const warehouseSyncBatchSchema = batch(warehouseSyncItemSchema);

export function getCatalogStatusKind(value: string | null | undefined) {
  if (value == null || value === "") return "unchanged" as const;
  const normalized = value.trim().toLocaleLowerCase("ru-RU");
  if (["deleted", "delete", "deletion_marked", "пометка удаления", "удален", "удалён"].includes(normalized)) {
    return "deleted" as const;
  }
  if (["active", "updated", "enabled", "активен", "действующий"].includes(normalized)) {
    return "active" as const;
  }
  return "unknown" as const;
}
