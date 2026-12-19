import { z } from "zod";
const customWidgetRangeSchema = z.enum(["week", "month", "quarter", "custom"]);

export const CUSTOM_WIDGET_VISUALIZATIONS = ["kpi", "line", "bar", "pie", "table"] as const;
export type CustomWidgetVisualization = typeof CUSTOM_WIDGET_VISUALIZATIONS[number];
export const CUSTOM_WIDGET_BUILDER_SOURCES = [
  {
    key: "builder.opt",
    label: "Настраиваемые данные: сделки ОПТ",
    module: "opt",
    unit: "₽",
    periodType: "period",
    requiredPermissions: ["opt.view"],
    breakdowns: [],
    fields: [
      { key: "date", label: "Дата", kind: "date" },
      { key: "supplier", label: "Поставщик", kind: "dimension" },
      { key: "buyer", label: "Покупатель", kind: "dimension" },
      { key: "basis", label: "База", kind: "dimension" },
      { key: "product", label: "Продукт", kind: "dimension" },
      { key: "volume", label: "Объём, т", kind: "measure", unit: "т" },
      { key: "amount", label: "Сумма, ₽", kind: "measure", unit: "₽" },
      { key: "profit", label: "Прибыль, ₽", kind: "measure", unit: "₽" },
    ],
  },
  {
    key: "builder.refueling",
    label: "Настраиваемые данные: заправки",
    module: "refueling",
    unit: "₽",
    periodType: "period",
    requiredPermissions: ["refueling.view"],
    breakdowns: [],
    fields: [
      { key: "date", label: "Дата", kind: "date" },
      { key: "aircraft", label: "Борт", kind: "dimension" },
      { key: "flight", label: "Рейс", kind: "dimension" },
      { key: "buyer", label: "Покупатель", kind: "dimension" },
      { key: "basis", label: "База", kind: "dimension" },
      { key: "product", label: "Продукт", kind: "dimension" },
      { key: "volume", label: "Объём, т", kind: "measure", unit: "т" },
      { key: "amount", label: "Сумма, ₽", kind: "measure", unit: "₽" },
      { key: "profit", label: "Прибыль, ₽", kind: "measure", unit: "₽" },
    ],
  },
  {
    key: "builder.warehouse",
    label: "Настраиваемые данные: складские операции",
    module: "warehouse",
    unit: "т",
    periodType: "period",
    requiredPermissions: ["warehouses.view"],
    breakdowns: [],
    fields: [
      { key: "date", label: "Дата", kind: "date" },
      { key: "warehouse", label: "Склад", kind: "dimension" },
      { key: "type", label: "Тип операции", kind: "dimension" },
      { key: "product", label: "Продукт", kind: "dimension" },
      { key: "quantity", label: "Объём, т", kind: "measure", unit: "т" },
      { key: "amount", label: "Сумма, ₽", kind: "measure", unit: "₽" },
    ],
  },
  {
    key: "builder.exchange_deals",
    label: "Настраиваемые данные: сделки Биржи",
    module: "exchange-deals",
    unit: "т",
    periodType: "period",
    requiredPermissions: ["exchange-deals.view"],
    breakdowns: [],
    fields: [
      { key: "date", label: "Дата", kind: "date" },
      { key: "number", label: "Номер сделки", kind: "dimension" },
      { key: "seller", label: "Продавец", kind: "dimension" },
      { key: "buyer", label: "Покупатель", kind: "dimension" },
      { key: "received", label: "Получено на склад", kind: "dimension" },
      { key: "volume", label: "Объём, т", kind: "measure", unit: "т" },
      { key: "price", label: "Цена за тонну", kind: "measure", unit: "₽/т" },
    ],
  },
  {
    key: "builder.abroad",
    label: "Настраиваемые данные: зарубежные заправки",
    module: "abroad",
    unit: "т",
    periodType: "period",
    requiredPermissions: ["abroad.view"],
    breakdowns: [],
    fields: [
      { key: "date", label: "Дата", kind: "date" },
      { key: "airport", label: "Аэропорт", kind: "dimension" },
      { key: "country", label: "Страна", kind: "dimension" },
      { key: "aircraft", label: "Борт", kind: "dimension" },
      { key: "flight", label: "Рейс", kind: "dimension" },
      { key: "product", label: "Продукт", kind: "dimension" },
      { key: "volume", label: "Объём, т", kind: "measure", unit: "т" },
      { key: "amount", label: "Сумма, ₽", kind: "measure", unit: "₽" },
    ],
  },
  {
    key: "builder.movement",
    label: "Настраиваемые данные: перемещения",
    module: "movement",
    unit: "т",
    periodType: "period",
    requiredPermissions: ["movement.view"],
    breakdowns: [],
    fields: [
      { key: "date", label: "Дата", kind: "date" },
      { key: "type", label: "Тип", kind: "dimension" },
      { key: "product", label: "Продукт", kind: "dimension" },
      { key: "from", label: "Со склада", kind: "dimension" },
      { key: "to", label: "На склад", kind: "dimension" },
      { key: "supplier", label: "Поставщик", kind: "dimension" },
      { key: "basis", label: "База", kind: "dimension" },
      { key: "volume", label: "Объём, т", kind: "measure", unit: "т" },
    ],
  },
  {
    key: "builder.logistics",
    label: "Настраиваемые данные: маршруты логистики",
    module: "logistics",
    unit: "т",
    periodType: "period",
    requiredPermissions: ["transportation.view"],
    breakdowns: [],
    fields: [
      { key: "date", label: "Дата начала", kind: "date" },
      { key: "from", label: "Откуда", kind: "dimension" },
      { key: "to", label: "Куда", kind: "dimension" },
      { key: "status", label: "Тип маршрута", kind: "dimension" },
      { key: "volume", label: "Объём, т", kind: "measure", unit: "т" },
    ],
  },
  {
    key: "builder.exchange_advances",
    label: "Настраиваемые данные: авансы Биржи",
    module: "exchange",
    unit: "₽",
    periodType: "period",
    requiredPermissions: ["exchange-advances.view"],
    breakdowns: [],
    fields: [
      { key: "date", label: "Дата", kind: "date" },
      { key: "seller", label: "Продавец", kind: "dimension" },
      { key: "type", label: "Тип операции", kind: "dimension" },
      { key: "description", label: "Описание", kind: "dimension" },
      { key: "amount", label: "Сумма, ₽", kind: "measure", unit: "₽" },
      { key: "balance", label: "Остаток, ₽", kind: "measure", unit: "₽" },
    ],
  },
  {
    key: "builder.prices",
    label: "Настраиваемые данные: цены",
    module: "prices",
    unit: "за единицу",
    periodType: "period",
    requiredPermissions: ["prices.view"],
    allowedAggregations: ["average", "count"],
    breakdowns: [],
    fields: [
      { key: "product", label: "Продукт", kind: "dimension" },
      { key: "supplier", label: "Поставщик", kind: "dimension" },
      { key: "buyer", label: "Покупатель", kind: "dimension" },
      { key: "basis", label: "Базис", kind: "dimension" },
      { key: "currency", label: "Валюта", kind: "dimension" },
      { key: "priceUnit", label: "Единица цены", kind: "dimension" },
      { key: "validFrom", label: "Действует с", kind: "date" },
      { key: "validTo", label: "Действует до", kind: "date" },
      { key: "price", label: "Цена", kind: "measure", unit: "за единицу" },
    ],
  },
  {
    key: "builder.delivery",
    label: "Настраиваемые данные: тарифы доставки",
    module: "delivery",
    unit: "₽/т",
    periodType: "period",
    requiredPermissions: ["delivery.view"],
    allowedAggregations: ["average", "count"],
    breakdowns: [],
    fields: [
      { key: "carrier", label: "Перевозчик", kind: "dimension" },
      { key: "from", label: "Откуда", kind: "dimension" },
      { key: "to", label: "Куда", kind: "dimension" },
      { key: "route", label: "Маршрут: откуда — куда", kind: "dimension" },
      { key: "costPerTonne", label: "Тариф за тонну", kind: "measure", unit: "₽/т" },
      { key: "distance", label: "Расстояние, км", kind: "measure", unit: "км" },
      { key: "transitDays", label: "Срок, дней", kind: "measure", unit: "дн." },
    ],
  },
] as const;

export type CustomWidgetModule =
  | "opt" | "refueling" | "warehouse" | "logistics" | "planning" | "exchange" | "abroad"
  | "movement" | "exchange-deals" | "abroad-advances" | "budget" | "prices" | "delivery"
  | "lik-refueling" | "lik-movement" | "equipment" | "counterparties";

export const CUSTOM_WIDGET_RECORD_SOURCES = [
  {
    key: "records.opt",
    label: "Последние сделки: ОПТ",
    module: "opt",
    unit: "записей",
    periodType: "records",
    requiredPermissions: ["opt.view"],
    breakdowns: [],
    fields: [
      { key: "date", label: "Дата" },
      { key: "supplier", label: "Поставщик" },
      { key: "buyer", label: "Покупатель" },
      { key: "basis", label: "База" },
      { key: "product", label: "Продукт" },
      { key: "volume", label: "Объём, т" },
      { key: "amount", label: "Сумма, ₽" },
    ],
  },
  {
    key: "records.refueling",
    label: "Последние сделки: Заправки",
    module: "refueling",
    unit: "записей",
    periodType: "records",
    requiredPermissions: ["refueling.view"],
    breakdowns: [],
    fields: [
      { key: "date", label: "Дата" },
      { key: "aircraft", label: "Борт" },
      { key: "flight", label: "Рейс" },
      { key: "buyer", label: "Покупатель" },
      { key: "basis", label: "База" },
      { key: "product", label: "Продукт" },
      { key: "volume", label: "Объём, т" },
      { key: "amount", label: "Сумма, ₽" },
    ],
  },
  {
    key: "records.warehouse",
    label: "Последние сделки: Склады",
    module: "warehouse",
    unit: "записей",
    periodType: "records",
    requiredPermissions: ["warehouses.view"],
    breakdowns: [],
    fields: [
      { key: "date", label: "Дата" },
      { key: "warehouse", label: "Склад" },
      { key: "type", label: "Тип операции" },
      { key: "product", label: "Продукт" },
      { key: "quantity", label: "Объём, т" },
      { key: "amount", label: "Сумма, ₽" },
      { key: "balance", label: "Остаток, т" },
    ],
  },
  {
    key: "records.planning",
    label: "Последние сделки: Планирование",
    module: "planning",
    unit: "записей",
    periodType: "records",
    requiredPermissions: ["planning.view", "warehouses.view"],
    breakdowns: [],
    fields: [
      { key: "date", label: "Дата" },
      { key: "warehouse", label: "Склад" },
      { key: "type", label: "Тип" },
      { key: "volume", label: "Объём, т" },
      { key: "basis", label: "База" },
      { key: "notes", label: "Комментарий" },
    ],
  },
  {
    key: "records.exchange",
    label: "Последние сделки: Биржа",
    module: "exchange",
    unit: "записей",
    periodType: "records",
    requiredPermissions: ["exchange-advances.view"],
    breakdowns: [],
    fields: [
      { key: "date", label: "Дата" },
      { key: "seller", label: "Продавец" },
      { key: "type", label: "Тип операции" },
      { key: "amount", label: "Сумма, ₽" },
      { key: "balance", label: "Остаток, ₽" },
      { key: "description", label: "Описание" },
    ],
  },
  {
    key: "records.abroad",
    label: "Последние сделки: Зарубеж",
    module: "abroad",
    unit: "записей",
    periodType: "records",
    requiredPermissions: ["abroad.view"],
    breakdowns: [],
    fields: [
      { key: "date", label: "Дата" },
      { key: "airport", label: "Аэропорт" },
      { key: "country", label: "Страна" },
      { key: "aircraft", label: "Борт" },
      { key: "flight", label: "Рейс" },
      { key: "product", label: "Продукт" },
      { key: "volume", label: "Объём, т" },
      { key: "amount", label: "Сумма" },
    ],
  },
  {
    key: "records.logistics",
    label: "Последние сделки: Перевозка",
    module: "logistics",
    unit: "записей",
    periodType: "records",
    requiredPermissions: ["transportation.view"],
    breakdowns: [],
    fields: [
      { key: "date", label: "Дата" },
      { key: "from", label: "Откуда" },
      { key: "to", label: "Куда" },
      { key: "volume", label: "Объём, т" },
      { key: "status", label: "Статус" },
      { key: "notes", label: "Комментарий" },
    ],
  },
  {
    key: "records.movement",
    label: "Последние сделки: Перемещения",
    module: "movement",
    unit: "записей",
    periodType: "records",
    requiredPermissions: ["movement.view"],
    breakdowns: [],
    fields: [
      { key: "date", label: "Дата" },
      { key: "type", label: "Тип" },
      { key: "product", label: "Продукт" },
      { key: "from", label: "Со склада" },
      { key: "to", label: "На склад" },
      { key: "supplier", label: "Поставщик" },
      { key: "volume", label: "Объём, т" },
      { key: "basis", label: "База" },
    ],
  },
  {
    key: "records.exchange_deals",
    label: "Последние сделки: Сделки Биржи",
    module: "exchange-deals",
    unit: "записей",
    periodType: "records",
    requiredPermissions: ["exchange-deals.view"],
    breakdowns: [],
    fields: [
      { key: "date", label: "Дата" },
      { key: "number", label: "Номер сделки" },
      { key: "seller", label: "Продавец" },
      { key: "buyer", label: "Покупатель" },
      { key: "volume", label: "Объём, т" },
      { key: "price", label: "Цена за тонну" },
      { key: "received", label: "Получено на склад" },
      { key: "status", label: "Статус получения" },
    ],
  },
  {
    key: "records.exchange_railway",
    label: "Справочники Биржи: железнодорожные тарифы",
    module: "exchange-deals",
    unit: "тарифов",
    periodType: "snapshot",
    requiredPermissions: ["exchange-deals.view"],
    breakdowns: [],
    fields: [
      { key: "from", label: "Станция отправления" },
      { key: "to", label: "Станция назначения" },
      { key: "zone", label: "Зона" },
      { key: "price", label: "Тариф за тонну" },
    ],
  },
  {
    key: "records.abroad_advances",
    label: "Последние сделки: Зарубежные авансы",
    module: "abroad-advances",
    unit: "записей",
    periodType: "records",
    requiredPermissions: ["abroad.view"],
    breakdowns: [],
    fields: [
      { key: "date", label: "Дата" },
      { key: "card", label: "Карточка" },
      { key: "currency", label: "Валюта" },
      { key: "type", label: "Тип операции" },
      { key: "amount", label: "Сумма в валюте" },
      { key: "balance", label: "Остаток в валюте" },
    ],
  },
  {
    key: "records.budget",
    label: "Последние сделки: БДР",
    module: "budget",
    unit: "записей",
    periodType: "records",
    requiredPermissions: ["budget.view"],
    breakdowns: [],
    fields: [
      { key: "month", label: "Месяц" },
      { key: "salesVolume", label: "Объём продаж, т" },
      { key: "salesRevenue", label: "Выручка" },
      { key: "totalExpenses", label: "Расходы" },
      { key: "netProfit", label: "Чистая прибыль" },
    ],
  },
  {
    key: "records.prices",
    label: "Последние сделки: Цены",
    module: "prices",
    unit: "записей",
    periodType: "records",
    requiredPermissions: ["prices.view"],
    breakdowns: [],
    fields: [
      { key: "product", label: "Продукт" },
      { key: "basis", label: "Базис" },
      { key: "currency", label: "Валюта" },
      { key: "price", label: "Цена за тонну" },
      { key: "validFrom", label: "Действует с" },
      { key: "validTo", label: "Действует до" },
    ],
  },
  {
    key: "records.delivery",
    label: "Последние сделки: Доставка",
    module: "delivery",
    unit: "записей",
    periodType: "snapshot",
    requiredPermissions: ["delivery.view"],
    breakdowns: [],
    fields: [
      { key: "carrier", label: "Перевозчик" },
      { key: "from", label: "Откуда" },
      { key: "to", label: "Куда" },
      { key: "costPerTonne", label: "Цена за тонну" },
      { key: "distance", label: "Расстояние, км" },
      { key: "transitDays", label: "Срок, дней" },
    ],
  },
  {
    key: "records.lik_refueling",
    label: "Последние сделки: Заправки ЛИК",
    module: "lik-refueling",
    unit: "записей",
    periodType: "records",
    requiredPermissions: ["lik-refueling.view", "warehouses.view"],
    breakdowns: [],
    fields: [
      { key: "date", label: "Дата" },
      { key: "aircraft", label: "Борт" },
      { key: "flight", label: "Рейс" },
      { key: "warehouse", label: "Склад ЛИК" },
      { key: "product", label: "Продукт" },
      { key: "volume", label: "Объём, т" },
    ],
  },
  {
    key: "records.lik_movement",
    label: "Последние сделки: Перемещения ЛИК",
    module: "lik-movement",
    unit: "записей",
    periodType: "records",
    requiredPermissions: ["lik-movement.view", "warehouses.view"],
    breakdowns: [],
    fields: [
      { key: "date", label: "Дата" },
      { key: "type", label: "Тип" },
      { key: "product", label: "Продукт" },
      { key: "from", label: "Со склада" },
      { key: "to", label: "На склад" },
      { key: "volume", label: "Объём, т" },
    ],
  },
  {
    key: "records.equipment",
    label: "Последние сделки: Средства заправки",
    module: "equipment",
    unit: "записей",
    periodType: "records",
    requiredPermissions: ["equipment.view", "warehouses.view"],
    breakdowns: [],
    fields: [
      { key: "date", label: "Дата" },
      { key: "equipment", label: "Средство заправки" },
      { key: "type", label: "Тип операции" },
      { key: "product", label: "Продукт" },
      { key: "volume", label: "Объём, т" },
      { key: "amount", label: "Сумма, ₽" },
    ],
  },
  {
    key: "records.counterparties",
    label: "Последние сделки: Контрагенты",
    module: "counterparties",
    unit: "записей",
    periodType: "records",
    requiredPermissions: ["counterparties.view"],
    breakdowns: [],
    fields: [
      { key: "name", label: "Контрагент" },
      { key: "type", label: "Тип" },
      { key: "active", label: "Активен" },
    ],
  },
] as const;

export const CUSTOM_WIDGET_METRICS = [
  ...CUSTOM_WIDGET_BUILDER_SOURCES,
  {
    key: "opt.operation_count",
    label: "ОПТ: количество сделок",
    module: "opt",
    unit: "шт.",
    periodType: "period",
    requiredPermissions: ["opt.view"],
    breakdowns: ["time", "basis"],
  },
  {
    key: "opt.revenue",
    label: "ОПТ: выручка",
    module: "opt",
    unit: "₽",
    periodType: "period",
    requiredPermissions: ["opt.view"],
    breakdowns: ["time", "basis"],
  },
  {
    key: "opt.profit",
    label: "ОПТ: прибыль",
    module: "opt",
    unit: "₽",
    periodType: "period",
    requiredPermissions: ["opt.view"],
    breakdowns: ["time", "basis"],
  },
  {
    key: "opt.margin_percent",
    label: "ОПТ: доходность / маржа",
    module: "opt",
    unit: "%",
    periodType: "period",
    requiredPermissions: ["opt.view"],
    breakdowns: ["time", "basis", "counterparty"],
  },
  {
    key: "opt.volume_tonnes",
    label: "ОПТ: объём",
    module: "opt",
    unit: "т",
    periodType: "period",
    requiredPermissions: ["opt.view"],
    breakdowns: ["time", "basis"],
  },
  {
    key: "refueling.operation_count",
    label: "Заправки: количество операций",
    module: "refueling",
    unit: "шт.",
    periodType: "period",
    requiredPermissions: ["refueling.view"],
    breakdowns: ["time", "basis"],
  },
  {
    key: "refueling.revenue",
    label: "Заправки: выручка",
    module: "refueling",
    unit: "₽",
    periodType: "period",
    requiredPermissions: ["refueling.view"],
    breakdowns: ["time", "basis"],
  },
  {
    key: "refueling.profit",
    label: "Заправки: прибыль",
    module: "refueling",
    unit: "₽",
    periodType: "period",
    requiredPermissions: ["refueling.view"],
    breakdowns: ["time", "basis"],
  },
  {
    key: "refueling.margin_percent",
    label: "Заправки: доходность / маржа",
    module: "refueling",
    unit: "%",
    periodType: "period",
    requiredPermissions: ["refueling.view"],
    breakdowns: ["time", "basis", "counterparty"],
  },
  {
    key: "refueling.volume_tonnes",
    label: "Заправки: объём",
    module: "refueling",
    unit: "т",
    periodType: "period",
    requiredPermissions: ["refueling.view"],
    breakdowns: ["time", "basis"],
  },
  {
    key: "warehouse.stock_tonnes",
    label: "Склады: текущий остаток",
    module: "warehouse",
    unit: "т",
    periodType: "snapshot",
    requiredPermissions: ["warehouses.view"],
    breakdowns: ["warehouse"],
  },
  {
    key: "warehouse.stock_kerosene_tonnes",
    label: "Склады: остаток керосина",
    module: "warehouse",
    unit: "т",
    periodType: "snapshot",
    requiredPermissions: ["warehouses.view"],
    breakdowns: ["warehouse"],
  },
  {
    key: "warehouse.stock_pvkj_tonnes",
    label: "Склады: остаток ПВКЖ",
    module: "warehouse",
    unit: "т",
    periodType: "snapshot",
    requiredPermissions: ["warehouses.view"],
    breakdowns: ["warehouse"],
  },
  {
    key: "warehouse.monthly_stock_economics",
    label: "Склады: остатки по продуктам и план/факт склада",
    module: "warehouse",
    unit: "т",
    periodType: "period",
    requiredPermissions: ["warehouses.view", "planning.view"],
    breakdowns: ["time"],
  },
  {
    key: "planning.expense_plan_tonnes",
    label: "Планирование: плановый расход по складам",
    module: "planning",
    unit: "т",
    periodType: "period",
    requiredPermissions: ["planning.view", "warehouses.view"],
    breakdowns: ["time", "warehouse"],
  },
  {
    key: "planning.expense_actual_tonnes",
    label: "Планирование: фактический расход по складам",
    module: "planning",
    unit: "т",
    periodType: "period",
    requiredPermissions: ["planning.view", "warehouses.view"],
    breakdowns: ["time", "warehouse"],
  },
  {
    key: "planning.expense_execution_by_basis",
    label: "Планирование: исполнение расхода по аэропортам",
    module: "planning",
    unit: "т",
    periodType: "period",
    requiredPermissions: ["planning-monthly.view", "warehouses.view"],
    breakdowns: ["basis"],
  },
  {
    key: "planning.plan_fact_by_basis",
    label: "Планирование: поступления и расходы — план/факт по аэропортам",
    module: "planning",
    unit: "т",
    periodType: "period",
    requiredPermissions: ["planning-monthly.view", "warehouses.view"],
    breakdowns: ["basis"],
  },
  {
    key: "planning.plan_fact_by_warehouse",
    label: "Планирование: поступления и расходы — план/факт по складам",
    module: "planning",
    unit: "т",
    periodType: "period",
    requiredPermissions: ["planning.view", "warehouses.view"],
    breakdowns: ["warehouse"],
  },
  {
    key: "planning.income_plan_tonnes",
    label: "Планирование: плановое поступление по складам",
    module: "planning",
    unit: "т",
    periodType: "period",
    requiredPermissions: ["planning.view", "warehouses.view"],
    breakdowns: ["time", "warehouse"],
  },
  {
    key: "planning.income_actual_tonnes",
    label: "Планирование: фактическое поступление по складам",
    module: "planning",
    unit: "т",
    periodType: "period",
    requiredPermissions: ["planning.view", "warehouses.view"],
    breakdowns: ["time", "warehouse"],
  },
  {
    key: "exchange.advance_balance",
    label: "Биржа: остаток авансов",
    module: "exchange",
    unit: "₽",
    periodType: "snapshot",
    requiredPermissions: ["exchange-advances.view"],
    breakdowns: ["seller"],
  },
  {
    key: "abroad.margin_percent",
    label: "Зарубеж: доходность / маржа",
    module: "abroad",
    unit: "%",
    periodType: "period",
    requiredPermissions: ["abroad.view"],
    breakdowns: ["time", "basis"],
  },
  {
    key: "logistics.delivery_count",
    label: "Перевозка: количество операций",
    module: "logistics",
    unit: "шт.",
    periodType: "period",
    requiredPermissions: ["transportation.view"],
    breakdowns: ["time"],
  },
  {
    key: "logistics.delivery_volume_tonnes",
    label: "Перевозка: объём",
    module: "logistics",
    unit: "т",
    periodType: "period",
    requiredPermissions: ["transportation.view"],
    breakdowns: ["time"],
  },
  {
    key: "logistics.margin_percent",
    label: "Перевозки: доходность / маржа",
    module: "logistics",
    unit: "%",
    periodType: "period",
    requiredPermissions: ["transportation.view"],
    breakdowns: ["time"],
  },
  {
    key: "logistics.plan_route_count",
    label: "Логистика: маршруты в периоде",
    module: "logistics",
    unit: "маршрутов",
    periodType: "period",
    requiredPermissions: ["transportation.view"],
    breakdowns: ["time"],
  },
  {
    key: "logistics.unplanned_route_count",
    label: "Логистика: нерасписанные маршруты",
    module: "logistics",
    unit: "маршрутов",
    periodType: "period",
    requiredPermissions: ["transportation.view"],
    breakdowns: ["time"],
  },
  {
    key: "logistics.weekly_plan_summary",
    label: "Логистика: сводка плана за период",
    module: "logistics",
    unit: "машин",
    periodType: "period",
    requiredPermissions: ["transportation.view"],
    breakdowns: [],
  },
  {
    key: "logistics.plan_route_volume_tonnes",
    label: "Логистика: объём маршрутов",
    module: "logistics",
    unit: "т",
    periodType: "period",
    requiredPermissions: ["transportation.view"],
    breakdowns: ["time"],
  },
  {
    key: "logistics.fleet_status",
    label: "Логистика: состояние автопарка",
    module: "logistics",
    unit: "машин",
    periodType: "period",
    requiredPermissions: ["transportation.view"],
    breakdowns: ["status", "carrier"],
  },
  {
    key: "logistics.fleet_load_by_carrier",
    label: "Логистика: загрузка машин по перевозчикам",
    module: "logistics",
    unit: "%",
    periodType: "period",
    requiredPermissions: ["transportation.view"],
    breakdowns: ["carrier"],
  },
  {
    key: "movement.volume_tonnes",
    label: "Перемещения: объём",
    module: "movement",
    unit: "т",
    periodType: "period",
    requiredPermissions: ["movement.view"],
    breakdowns: ["time"],
  },
  {
    key: "exchange_deals.volume_tonnes",
    label: "Биржа: объём сделок",
    module: "exchange-deals",
    unit: "т",
    periodType: "period",
    requiredPermissions: ["exchange-deals.view"],
    breakdowns: ["time"],
  },
  {
    key: "budget.net_profit",
    label: "БДР: чистая прибыль",
    module: "budget",
    unit: "₽",
    periodType: "period",
    requiredPermissions: ["budget.view"],
    breakdowns: ["time"],
  },
  {
    key: "counterparties.margin_percent",
    label: "Контрагенты: средняя маржа",
    module: "counterparties",
    unit: "%",
    periodType: "period",
    requiredPermissions: ["opt.view", "refueling.view", "counterparties.view"],
    breakdowns: ["counterparty"],
  },
  {
    key: "dashboard.directional_profitability",
    label: "Доходность по направлениям",
    module: "counterparties",
    unit: "%",
    periodType: "period",
    requiredPermissions: ["opt.view", "refueling.view", "abroad.view", "transportation.view"],
    breakdowns: [],
  },
  {
    key: "delivery.average_cost_per_tonne",
    label: "Доставка: средняя цена за тонну",
    module: "delivery",
    unit: "₽/т",
    periodType: "snapshot",
    requiredPermissions: ["delivery.view"],
    breakdowns: [],
  },
  {
    key: "abroad.advance_balance_by_card_currency",
    label: "Зарубеж: остатки авансов по карточкам и валютам",
    module: "abroad-advances",
    unit: "в валюте карточки",
    periodType: "snapshot",
    requiredPermissions: ["abroad.view"],
    breakdowns: [],
  },
  {
    key: "prices.active_price_count",
    label: "Цены: количество действующих цен",
    module: "prices",
    unit: "шт.",
    periodType: "snapshot",
    requiredPermissions: ["prices.view"],
    breakdowns: [],
  },
  {
    key: "lik_refueling.volume_tonnes",
    label: "Заправки ЛИК: объём",
    module: "lik-refueling",
    unit: "т",
    periodType: "period",
    requiredPermissions: ["lik-refueling.view", "warehouses.view"],
    breakdowns: ["time"],
  },
  {
    key: "lik_movement.volume_tonnes",
    label: "Перемещения ЛИК: объём",
    module: "lik-movement",
    unit: "т",
    periodType: "period",
    requiredPermissions: ["lik-movement.view", "warehouses.view"],
    breakdowns: ["time"],
  },
  {
    key: "equipment.stock_tonnes",
    label: "Средства заправки: текущий остаток",
    module: "equipment",
    unit: "т",
    periodType: "snapshot",
    requiredPermissions: ["equipment.view", "warehouses.view"],
    breakdowns: [],
  },
  ...CUSTOM_WIDGET_RECORD_SOURCES,
] as const;

export type CustomWidgetMetric = typeof CUSTOM_WIDGET_METRICS[number];

export const customWidgetConfigSchema = z.object({
  // Internal marker for widgets provisioned from system and role templates.
  // User-facing widget forms never submit this value; update routes preserve it.
  templateSourceKey: z.string().min(1).max(200).optional(),
  rowLimit: z.preprocess(
    (value) => typeof value === "string" && value.trim() ? Number(value) : value,
    z.number().int().min(1).max(50),
  ).optional(),
  recordMetricKey: z.string().regex(/^records\.[a-z_]+$/).optional(),
  visibleFields: z.preprocess(
    (value) => typeof value === "string" ? value.split(",").filter(Boolean) : value,
    z.array(z.string().min(1).max(40)).min(1).max(12),
  ).refine(
    (fields) => new Set(fields).size === fields.length,
    "Поля не должны повторяться",
  ).optional(),
  range: customWidgetRangeSchema.optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  historyFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  historyTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  compareFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  compareTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  basisId: z.string().uuid().optional(),
  groupBy: z.enum(["day", "week", "month"]).optional(),
  breakdownBy: z.enum(["time", "basis", "warehouse", "seller", "status", "carrier", "counterparty"]).optional(),
  carrierIds: z.preprocess(
    (value) => typeof value === "string" ? value.split(",").filter(Boolean) : value,
    z.array(z.string().uuid()).max(500).refine(
      (ids) => new Set(ids).size === ids.length,
      "Перевозчики не должны повторяться",
    ),
  ).optional(),
  vehicleIds: z.preprocess(
    (value) => typeof value === "string" ? value.split(",").filter(Boolean) : value,
    z.array(z.string().uuid()).max(500).refine(
      (ids) => new Set(ids).size === ids.length,
      "Машины не должны повторяться",
    ),
  ).optional(),
  counterpartyKeys: z.array(z.string().regex(/^(customer|supplier):[0-9a-f-]{36}$/i)).max(500).refine(
    (keys) => new Set(keys).size === keys.length,
    "Контрагенты не должны повторяться",
  ).optional(),
  warehouseIds: z.preprocess(
    (value) => typeof value === "string" ? value.split(",").filter(Boolean) : value,
    z.array(z.string().uuid()).max(500).refine(
      (ids) => new Set(ids).size === ids.length,
      "Склады не должны повторяться",
    ),
  ).optional(),
  productTypes: z.preprocess(
    (value) => typeof value === "string" ? value.split(",").filter(Boolean) : value,
    z.array(z.enum(["kerosene", "pvkj"])).max(2).refine(
      (types) => new Set(types).size === types.length,
      "Продукты не должны повторяться",
    ),
  ).optional(),
  stockSeriesMode: z.enum(["total", "warehouse_product"]).optional(),
  chartVisible: z.boolean().optional(),
  chartType: z.enum(["line", "bar", "pie"]).optional(),
  visibleEconomyMetrics: z.array(z.enum([
    "stockTonnes",
    "averageCostPerTonne",
    "stockValue",
    "allocatedVolumeTonnes",
    "plannedIncomeTonnes",
    "plannedExpenseTonnes",
    "actualIncomeTonnes",
    "actualExpenseTonnes",
    "limitVolumeTonnes",
    "incomeCompletionPercent",
    "expenseCompletionPercent",
  ])).max(11).refine(
    (metrics) => new Set(metrics).size === metrics.length,
    "Показатели экономики не должны повторяться",
  ).optional(),
  visibleFleetMetrics: z.array(z.enum(["timeUtilizationPercent", "capacityUtilizationPercent"])).max(2).refine(
    (metrics) => new Set(metrics).size === metrics.length,
    "Показатели загрузки не должны повторяться",
  ).optional(),
  visibleProfitDirections: z.preprocess(
    (value) => typeof value === "string" ? value.split(",").filter(Boolean) : value,
    z.array(z.enum(["opt", "refueling", "abroad", "transportation"])).max(4).refine(
      (directions) => new Set(directions).size === directions.length,
      "Направления не должны повторяться",
    ),
  ).optional(),
  builder: z.object({
    dimension: z.string().min(1).max(40),
    compareBy: z.enum(["carrier"]).optional(),
    measure: z.string().min(1).max(40).optional(),
    compareMeasures: z.array(z.string().min(1).max(40)).max(3).refine(
      (measures) => new Set(measures).size === measures.length,
      "Показатели для сравнения не должны повторяться",
    ).optional(),
    aggregation: z.enum(["sum", "average", "count"]),
    filters: z.array(z.object({
      field: z.string().min(1).max(40),
      operator: z.enum(["eq", "neq", "contains", "gt", "gte", "lt", "lte"]),
      value: z.string().min(1).max(100).optional(),
      values: z.array(z.string().min(1).max(100)).min(1).max(100).optional(),
    }).strict().refine(
      (filter) => Boolean(filter.value) !== Boolean(filter.values),
      "Укажите одно значение или список значений",
    ).refine(
      (filter) => !filter.values || new Set(filter.values).size === filter.values.length,
      "Значения фильтра не должны повторяться",
    )).max(8),
  }).strict().optional(),
    basisIds: z.preprocess(
    (value) => typeof value === "string" ? value.split(",").filter(Boolean) : value,
    z.array(z.string().uuid()).max(10).refine(
      (ids) => new Set(ids).size === ids.length,
      "Аэропорты не должны повторяться",
    ),
  ).optional(),
}).strict().superRefine((value, context) => {
  if (Boolean(value.historyFrom) !== Boolean(value.historyTo)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Укажите обе границы истории" });
  }
  if (value.historyFrom && value.historyTo) {
    const historyStart = Date.parse(`${value.historyFrom}T00:00:00.000Z`);
    const historyEnd = Date.parse(`${value.historyTo}T00:00:00.000Z`);
    if (!Number.isFinite(historyStart) || new Date(historyStart).toISOString().slice(0, 10) !== value.historyFrom
      || !Number.isFinite(historyEnd) || new Date(historyEnd).toISOString().slice(0, 10) !== value.historyTo
      || historyEnd < historyStart
      || (historyEnd - historyStart) / 86_400_000 > 1_827) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "Историю можно выбрать максимум за пять лет" });
    }
  }
  if (Boolean(value.from) !== Boolean(value.to)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Укажите обе даты периода" });
  }
  if (Boolean(value.compareFrom) !== Boolean(value.compareTo)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Укажите обе даты периода сравнения" });
  }
  if (value.compareFrom && value.compareTo && value.compareFrom > value.compareTo) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Начало периода сравнения не может быть позже окончания" });
  }
  if (value.compareFrom && value.compareTo) {
    const compareStart = Date.parse(`${value.compareFrom}T00:00:00.000Z`);
    const compareEnd = Date.parse(`${value.compareTo}T00:00:00.000Z`);
    if (!Number.isFinite(compareStart) || new Date(compareStart).toISOString().slice(0, 10) !== value.compareFrom
      || !Number.isFinite(compareEnd) || new Date(compareEnd).toISOString().slice(0, 10) !== value.compareTo
      || (compareEnd - compareStart) / 86_400_000 > 365) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "Укажите корректный период сравнения не длиннее 366 дней" });
    }
  }
  if (value.from && value.to) {
    if (value.from > value.to) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "Начало периода не может быть позже окончания" });
    }
    const start = Date.parse(`${value.from}T00:00:00.000Z`);
    const end = Date.parse(`${value.to}T00:00:00.000Z`);
    if (!Number.isFinite(start) || new Date(start).toISOString().slice(0, 10) !== value.from
      || !Number.isFinite(end) || new Date(end).toISOString().slice(0, 10) !== value.to) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "Укажите корректные даты" });
    } else if ((end - start) / 86_400_000 > 365) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "Период не может превышать 366 дней" });
    }
    if (value.range && value.range !== "custom") {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "Для диапазона дат выберите пользовательский период" });
    }
  } else if (value.range === "custom") {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Для пользовательского периода укажите даты" });
  }
});

export const customWidgetDefinitionInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).optional().nullable(),
  metricKey: z.string().min(1).max(80),
  visualization: z.enum(CUSTOM_WIDGET_VISUALIZATIONS),
  defaultConfig: customWidgetConfigSchema.default({ range: "month", groupBy: "day" }),
}).strict();

export const customWidgetPreviewInputSchema = z.object({
  metricKey: z.string().min(1).max(80),
  visualization: z.enum(CUSTOM_WIDGET_VISUALIZATIONS),
  config: customWidgetConfigSchema.default({ range: "month", groupBy: "day" }),
}).strict();

export function getCustomWidgetMetric(metricKey: string): CustomWidgetMetric | undefined {
  return CUSTOM_WIDGET_METRICS.find((metric) => metric.key === metricKey);
}

export function getCustomWidgetRecordSource(metricKey: string) {
  return CUSTOM_WIDGET_RECORD_SOURCES.find((source) => source.key === metricKey);
}

export function customWidgetSupportsConfig(
  metric: CustomWidgetMetric,
  visualization: CustomWidgetVisualization,
  config: z.infer<typeof customWidgetConfigSchema>,
) {
  return getCustomWidgetConfigValidationMessage(metric, visualization, config) === null;
}

export function getCustomWidgetConfigValidationMessage(
  metric: CustomWidgetMetric,
  visualization: CustomWidgetVisualization,
  config: z.infer<typeof customWidgetConfigSchema>,
): string | null {
  if (metric.key === "planning.plan_fact_by_warehouse" && (config.warehouseIds?.length ?? 0) > 10) {
    return "Для план-факта выберите не больше десяти складов.";
  }
  if (["planning.plan_fact_by_basis", "planning.expense_execution_by_basis"].includes(metric.key)
    && (config.basisIds?.length ?? 0) > 10) {
    return "Для план-факта выберите не больше десяти аэропортов.";
  }
  const builderSource = CUSTOM_WIDGET_BUILDER_SOURCES.find((source) => source.key === metric.key);
  if (builderSource) {
    const query = config.builder;
    if (!query) return "Выберите показатель и поле, по которому нужно сгруппировать данные.";
    if (!["line", "bar", "pie", "table", "kpi"].includes(visualization)) {
      return "Выберите числовую карточку, график или таблицу.";
    }
    const dimension = builderSource.fields.find((field) => field.key === query.dimension);
    const measure = query.measure
      ? builderSource.fields.find((field) => field.key === query.measure)
      : undefined;
    if (!dimension || dimension.kind === "measure") {
      return "Выберите поле для группировки из списка этого раздела.";
    }
    if (query.aggregation === "count" ? query.measure !== undefined : measure?.kind !== "measure") {
      return query.aggregation === "count"
        ? "Для подсчёта записей уберите выбранное числовое поле."
        : "Выберите числовое поле для суммы или среднего значения.";
    }
    const comparisonMeasures = query.compareMeasures ?? [];
    if (comparisonMeasures.length) {
      const unit = measure && "unit" in measure ? measure.unit ?? builderSource.unit : builderSource.unit;
      const compatible = comparisonMeasures.every((key) => {
        const field = builderSource.fields.find((candidate) => candidate.key === key);
        return field?.kind === "measure"
          && key !== query.measure
          && (("unit" in field ? field.unit : undefined) ?? builderSource.unit) === unit;
      });
      if (query.aggregation === "count" || !compatible || query.compareBy) {
        return "Сравнение показателей доступно только для числовых полей с одинаковыми единицами измерения.";
      }
      if (!["line", "bar", "table"].includes(visualization)) {
        return "Для сравнения нескольких показателей выберите линейный график, столбцы или таблицу.";
      }
    }
    if (query.compareBy !== undefined
      && (metric.key !== "builder.delivery"
        || query.dimension !== "route"
        || !["average", "count"].includes(query.aggregation)
        || (query.aggregation === "average" && query.measure !== "costPerTonne")
        || !["bar", "table"].includes(visualization))) {
      return "Сравнение перевозчиков доступно для тарифов по маршруту в виде столбчатой диаграммы или таблицы.";
    }
    if ("allowedAggregations" in builderSource
      && !builderSource.allowedAggregations.includes(query.aggregation as never)) {
      return "Для этого источника доступны только указанные в списке способы расчёта.";
    }
    if (metric.key === "builder.prices" && query.aggregation === "average") {
      const hasExactFilter = (field: string) => query.filters.some((filter) =>
        filter.field === field && filter.operator === "eq" && filter.value?.trim());
      if ((query.dimension !== "currency" && !hasExactFilter("currency"))
        || (query.dimension !== "priceUnit" && !hasExactFilter("priceUnit"))) {
        return "Среднюю цену можно сравнивать только в одной валюте и единице измерения. Сгруппируйте по ним или задайте точные фильтры.";
      }
    }
    const filtersAreValid = query.filters.every((filter) => {
      const field = builderSource.fields.find((candidate) => candidate.key === filter.field);
      if (!field) return false;
      if (filter.values) {
        return metric.key === "builder.prices"
          && ["supplier", "buyer"].includes(filter.field)
          && filter.operator === "eq";
      }
      const value = filter.value;
      if (!value) return false;
      if (filter.operator === "contains") return field.kind === "dimension";
      if (field.kind === "measure" && !/^-?\d+(?:\.\d+)?$/.test(value)) return false;
      if (field.kind === "date") {
        const parsed = Date.parse(`${value}T00:00:00.000Z`);
        if (!Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0, 10) !== value) return false;
      }
      if (["gt", "gte", "lt", "lte"].includes(filter.operator)) {
        if (field.kind === "dimension") return false;
        return true;
      }
      return true;
    });
    if (!filtersAreValid) {
      return "Проверьте фильтры: выберите поле из списка и задайте одно допустимое значение.";
    }
    return null;
  }
  const source = getCustomWidgetRecordSource(metric.key);
  if (!source) return null;
  if (visualization !== "table") {
    return "Для списка последних записей доступна только таблица.";
  }
  if (!config.visibleFields?.length) {
    return "Отметьте хотя бы одно поле, которое нужно показать.";
  }
  const allowedFields = new Set<string>(source.fields.map((field) => field.key));
  if (!config.visibleFields.every((field) => allowedFields.has(field))) {
    return "Удалите поля, которых нет в выбранном разделе, и выберите доступные поля.";
  }
  return null;
}

export function getCustomWidgetKey(
  id: string,
  module: CustomWidgetModule,
) {
  return `custom-${module}-${id}`;
}

export function getCustomWidgetId(widgetKey: string) {
  const match = /^custom-(?:opt|refueling|warehouse|logistics|planning|exchange|abroad|movement|exchange-deals|abroad-advances|budget|prices|delivery|lik-refueling|lik-movement|equipment|counterparties)-([0-9a-f-]{36})$/i.exec(widgetKey);
  return match?.[1];
}

export function customWidgetSupportsBreakdown(
  metric: CustomWidgetMetric,
  breakdownBy: "time" | "basis" | "warehouse" | "seller" | "status" | "carrier" | "counterparty" | undefined,
) {
  return !breakdownBy || (metric.breakdowns as readonly string[]).includes(breakdownBy);
}
