// Product types used across the application
export const PRODUCT_TYPE = {
  KEROSENE: "kerosene",
  PVKJ: "pvkj",
  SERVICE: "service",
  STORAGE: "storage",
  AGENT: "agent",
} as const;

// Transaction types for storage card operations
export const STORAGE_CARD_TRANSACTION_TYPE = {
  INCOME: "income",
  EXPENSE: "expense",
  ADJUSTMENT: "adjustment",
} as const;

// Transaction types for warehouse operations
export const TRANSACTION_TYPE = {
  SALE: "sale",
  RECEIPT: "receipt",
  TRANSFER_IN: "transfer_in",
  TRANSFER_OUT: "transfer_out",
  INVENTORY: "inventory",
} as const;

// Transaction source types for warehouse operations
export const SOURCE_TYPE = {
  MOVEMENT: "movement",
  OPT: "opt",
  REFUELING: "refueling",
  REFUELING_ABROAD: "refueling_abroad",
} as const;

// Currencies for foreign operations
export const CURRENCY = {
  RUB: "RUB",
  USD: "USD",
  EUR: "EUR",
} as const;

// Movement types
export const MOVEMENT_TYPE = {
  SUPPLY: "supply",
  INTERNAL: "internal",
} as const;

// EQUIPMENT Movement types
export const EQUIPMENT_MOVEMENT_TYPE = {
  STORAGE_TO_TZK: "storage_to_tzk",
  TZK_TO_STORAGE: "tzk_to_storage",
  TZK_TO_TZK: "tzk_to_tzk",
} as const;

// Entity types for delivery cost
export const DELIVERY_ENTITY_TYPE = {
  BASE: "base",
  WAREHOUSE: "warehouse",
  DELIVERY_LOCATION: "delivery_location",
} as const;

// Counterparty types
export const COUNTERPARTY_TYPE = {
  WHOLESALE: "wholesale",
  REFUELING: "refueling",
  REFUELING_ABROAD: "abroad",
  TRANSPORTATION: "transportation",
} as const;

// Counterparty roles
export const COUNTERPARTY_ROLE = {
  SUPPLIER: "supplier",
  BUYER: "buyer",
} as const;

// Base types
export const BASE_TYPE = {
  WHOLESALE: "wholesale",
  REFUELING: "refueling",
  ABROAD: "abroad",
} as const;

// Equipment types for warehouses
export const EQUIPMENT_TYPE = {
  COMMON: "common",
  LIK: "lik",
} as const;

export const WAREHOUSE_1C_TYPE = {
  SUPPLIER: "supplier_warehouse",
  CUSTODIAN: "custodian_warehouse",
  STATIONARY: "stationary_warehouse",
  MOBILE_TANK: "mobile_tank",
} as const;

export const WAREHOUSE_1C_TYPE_LABEL: Record<string, string> = {
  [WAREHOUSE_1C_TYPE.SUPPLIER]: "Склад поставщика",
  [WAREHOUSE_1C_TYPE.CUSTODIAN]: "Склад хранителя",
  [WAREHOUSE_1C_TYPE.STATIONARY]: "Стационарный склад",
  [WAREHOUSE_1C_TYPE.MOBILE_TANK]: "Передвижная емкость",
};

// Customer modules
export const CUSTOMER_MODULE = {
  WHOLESALE: "wholesale",
  REFUELING: "refueling",
  BOTH: "both",
} as const;

// Recalculation queue status
export const RECALCULATION_STATUS = {
  PENDING: "pending",
  PROCESSING: "processing",
  COMPLETED: "completed",
  FAILED: "failed",
} as const;

// Type exports for TypeScript
export type ProductType = (typeof PRODUCT_TYPE)[keyof typeof PRODUCT_TYPE];
export type StorageCardTransactionType =
  (typeof STORAGE_CARD_TRANSACTION_TYPE)[keyof typeof STORAGE_CARD_TRANSACTION_TYPE];
export type TransactionType =
  (typeof TRANSACTION_TYPE)[keyof typeof TRANSACTION_TYPE];
export type MovementType = (typeof MOVEMENT_TYPE)[keyof typeof MOVEMENT_TYPE];
export type DeliveryEntityType =
  (typeof DELIVERY_ENTITY_TYPE)[keyof typeof DELIVERY_ENTITY_TYPE];
export type CounterpartyType =
  (typeof COUNTERPARTY_TYPE)[keyof typeof COUNTERPARTY_TYPE];
export type CounterpartyRole =
  (typeof COUNTERPARTY_ROLE)[keyof typeof COUNTERPARTY_ROLE];
export type BaseType = (typeof BASE_TYPE)[keyof typeof BASE_TYPE];
export type EquipmentType =
  (typeof EQUIPMENT_TYPE)[keyof typeof EQUIPMENT_TYPE];
export type CustomerModule =
  (typeof CUSTOMER_MODULE)[keyof typeof CUSTOMER_MODULE];
export type RecalculationStatus =
  (typeof RECALCULATION_STATUS)[keyof typeof RECALCULATION_STATUS];
export type SourceType = (typeof SOURCE_TYPE)[keyof typeof SOURCE_TYPE];
export type Currency = (typeof CURRENCY)[keyof typeof CURRENCY];
