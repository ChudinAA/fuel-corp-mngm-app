// ─── Человекочитаемые названия типов сущностей ───────────────────────────────
export const ENTITY_TYPE_LABELS: Record<string, string> = {
  opt: "Опт",
  aircraft_refueling: "Заправка ВС",
  aircraft_refueling_abroad: "Заправка ВС (загран.)",
  movement: "Перемещение",
  exchange: "Обмен",
  warehouses: "Склад",
  prices: "Прайс",
  counterparty_contracts: "Договор контрагента",
  nomenclature: "Номенклатура",
  nomenclature_types: "Вид номенклатуры",
  units_of_measure: "Единица измерения",
  suppliers: "Поставщик",
  customers: "Покупатель",
  bases: "База",
  logistics_carriers: "Перевозчик",
  logistics_delivery_locations: "Место доставки",
  logistics_vehicles: "ТС",
  logistics_trailers: "Прицеп",
  logistics_drivers: "Водитель",
  delivery_cost: "Тариф доставки",
  cashflow_transactions: "Движение ДС",
  payment_calendar: "Платёжный календарь",
  price_calculations: "Расчёт цен",
  users: "Пользователь",
  roles: "Роль",
  exchange_rates: "Курс валюты",
  storage_cards: "Карта хранения",
  equipment: "Средство заправки",
  equipment_movement: "Перемещение оборудования",
  transportation: "Перевозки ОП",
  railway_stations: "Ж/д станция",
  railway_tariffs: "Ж/д тариф",
  exchange_deals: "Обменная сделка",
  exchange_advance_cards: "Авансовая карта",
  plan_entries: "Плановая запись",
  free_volume_allocations: "Свободный объём",
  logistics_transport_units: "Транспортная единица",
  logistics_plan_routes: "Маршрут",
  planning_resource: "Ресурс планирования",
};

// ─── Поля-маппинг для каждого типа сущности ──────────────────────────────────
// Kg-named keys are retained only to render historical audit snapshots. Do not
// add them back to current form schemas or API contracts.
export const FIELD_LABELS: Record<string, Record<string, string>> = {
  // ── ОПТ ──────────────────────────────────────────────────────────────────────
  opt: {
    dealDate: "Дата сделки",
    basis: "Базис",
    customerBasis: "Базис покупателя",
    productType: "Тип топлива",
    inputMode: "Единица ввода",
    quantityKg: "Количество (т)",
    quantityTonnes: "Количество (т)",
    quantityLiters: "Количество (л)",
    density: "Плотность",
    buyerId: "Покупатель",
    supplierId: "Поставщик",
    carrierId: "Перевозчик",
    warehouseId: "Склад",
    deliveryLocationId: "Место доставки",
    purchasePrice: "Цена покупки",
    purchasePricePerTonne: "Цена покупки (₽/т)",
    purchasePriceIndex: "Индекс цены покупки",
    salePrice: "Цена продажи",
    salePricePerTonne: "Цена продажи (₽/т)",
    salePriceIndex: "Индекс цены продажи",
    purchaseAmount: "Сумма покупки",
    saleAmount: "Сумма продажи",
    profit: "Прибыль",
    deliveryCost: "Стоимость доставки",
    deliveryTariff: "Тариф доставки",
    deliveryTariffPerTonne: "Тариф доставки (₽/т)",
    contractNumber: "Номер договора",
    notes: "Примечания",
    isApproxVolume: "Примерный объём",
    isPlannedDeal: "Плановая сделка",
    isDraft: "Черновик",
    isNoDeliveryRequired: "Без доставки",
  },

  // ── ЗАПРАВКА ВС ──────────────────────────────────────────────────────────────
  aircraft_refueling: {
    refuelingDate: "Дата заправки",
    aircraftNumber: "Номер ВС",
    orderNumber: "Номер заказа",
    flightNumber: "Номер рейса",
    productType: "Тип топлива",
    inputMode: "Единица ввода",
    quantityKg: "Количество (т)",
    quantityTonnes: "Количество (т)",
    quantityLiters: "Количество (л)",
    density: "Плотность",
    basis: "Базис",
    customerBasis: "Базис покупателя",
    buyerId: "Покупатель",
    supplierId: "Поставщик",
    warehouseId: "Склад",
    purchasePrice: "Цена покупки",
    purchasePricePerTonne: "Цена покупки (₽/т)",
    purchasePriceIndex: "Индекс цены покупки",
    salePrice: "Цена продажи",
    salePricePerTonne: "Цена продажи (₽/т)",
    salePriceIndex: "Индекс цены продажи",
    agentFeeRatePerTonne: "Ставка агента (₽/т)",
    purchaseAmount: "Сумма покупки",
    saleAmount: "Сумма продажи",
    profit: "Прибыль",
    contractNumber: "Номер договора",
    agentFee: "Агентский сбор (сумма)",
    agentFeeRate: "Ставка агентского сбора (₽/т)",
    isAgentFeeEnabled: "Агентский сбор включён",
    otherServiceName: "Доп. услуга: название",
    otherServiceType: "Доп. услуга: тип начисления",
    otherServiceQuantity: "Доп. услуга: количество",
    otherServiceFee: "Доп. услуга: сумма",
    isOtherServiceEnabled: "Доп. услуга включена",
    isPvkjRecharge: "Дозаправка ПВКЖ",
    isPriceRecharge: "Переоформление цены",
    isApproxVolume: "Примерный объём",
    isPlannedDeal: "Плановая сделка",
    isDraft: "Черновик",
    notes: "Примечания",
  },

  // ── ЗАПРАВКА ВС ЗАГРАН ────────────────────────────────────────────────────────
  aircraft_refueling_abroad: {
    refuelingDate: "Дата заправки",
    aircraftNumber: "Номер ВС",
    orderNumber: "Номер заказа",
    flightNumber: "Номер рейса",
    airportCode: "Код аэропорта",
    airport: "Аэропорт",
    country: "Страна",
    // Посредники, банки и курсы в цепочке (форматируются сервером как строки)
    intermediaries: "Посредники",
    bankCommissions: "Банки в цепочке",
    chainExchangeRates: "Курсы конвертации в цепочке",
    productType: "Тип топлива",
    inputMode: "Единица ввода",
    quantityKg: "Количество (т)",
    quantityTonnes: "Количество (т)",
    quantityLiters: "Количество (л)",
    density: "Плотность",
    buyerId: "Покупатель",
    supplierId: "Поставщик",
    intermediaryCommissionFormula: "Формула комиссии посредника",
    intermediaryCommissionUsd: "Комиссия посредника (USD)",
    intermediaryCommissionRub: "Комиссия посредника (руб.)",
    currency: "Валюта",
    exchangeRateValue: "Курс",
    purchaseExchangeRateValue: "Курс покупки",
    saleExchangeRateValue: "Курс продажи",
    saleExchangeRateDate: "Дата курса продажи",
    purchaseExchangeRateDate: "Дата курса покупки",
    purchasePriceUsd: "Цена покупки (USD/т)",
    purchasePriceRub: "Цена покупки (₽/т)",
    purchasePriceUsdPerTonne: "Цена покупки (USD/т)",
    purchasePriceRubPerTonne: "Цена покупки (₽/т)",
    purchasePriceIndex: "Индекс цены покупки",
    salePriceUsd: "Цена продажи (USD/т)",
    salePriceRub: "Цена продажи (₽/т)",
    salePriceUsdPerTonne: "Цена продажи (USD/т)",
    salePriceRubPerTonne: "Цена продажи (₽/т)",
    salePriceIndex: "Индекс цены продажи",
    purchaseAmountUsd: "Сумма покупки (USD)",
    purchaseAmountRub: "Сумма покупки (руб.)",
    saleAmountUsd: "Сумма продажи (USD)",
    saleAmountRub: "Сумма продажи (руб.)",
    profitUsd: "Прибыль (USD)",
    profitRub: "Прибыль (руб.)",
    bankCommissionUsd: "Банковская комиссия (USD)",
    bankCommissionRub: "Банковская комиссия (руб.)",
    contractNumber: "Номер договора",
    notes: "Примечания",
    isApproxVolume: "Примерный объём",
    isDraft: "Черновик",
    needsTopUp: "Требует пополнения",
  },

  // ── ПЕРЕМЕЩЕНИЕ ───────────────────────────────────────────────────────────────
  movement: {
    movementDate: "Дата перемещения",
    movementType: "Тип перемещения",
    productType: "Тип топлива",
    inputMode: "Единица ввода",
    supplierId: "Поставщик",
    // Real DB field names (from schema):
    fromWarehouseId: "Склад-источник",
    toWarehouseId: "Склад-получатель",
    carrierId: "Перевозчик",
    basis: "Базис",
    quantityLiters: "Количество (л)",
    quantityKg: "Количество (т)",
    density: "Плотность",
    purchasePrice: "Цена покупки",
    purchasePriceIndex: "Индекс цены покупки",
    deliveryPrice: "Цена доставки",
    deliveryCost: "Стоимость доставки",
    storageCost: "Стоимость хранения",
    warehouseServicesCost: "Услуги склада",
    totalCost: "Итоговая себестоимость",
    costPerKg: "Себестоимость за т",
    vehicleNumber: "Номер ТС",
    trailerNumber: "Номер прицепа",
    driverName: "Водитель",
    notes: "Примечания",
    isDraft: "Черновик",
    fromExchange: "От биржи",
  },

  // ── ОБМЕН ─────────────────────────────────────────────────────────────────────
  exchange: {
    exchangeDate: "Дата обмена",
    supplierId: "Поставщик",
    warehouseId: "Склад",
    productType: "Тип топлива",
    inputMode: "Единица ввода",
    quantityKg: "Количество (т)",
    quantityLiters: "Количество (л)",
    density: "Плотность",
    notes: "Примечания",
  },

  // ── СКЛАДЫ ────────────────────────────────────────────────────────────────────
  warehouses: {
    name: "Название",
    id1c: "ID 1С",
    id_1c: "ID 1С",
    supplier1cConflictId: "ID поставщика 1С без привязки",
    warehouseType: "Тип склада 1С",
    responsiblePersonName: "ФИО материально-ответственного лица",
    responsiblePersonPosition: "Должность материально-ответственного лица",
    equipmentType: "Тип склада",
    isPinned: "Закреплён сверху",
    supplierId: "Связанный поставщик",
    storageCost: "Стоимость хранения (руб./т)",
    isExport: "Экспортный склад",
    isActive: "Активен",
    limitVolume: "Лимит объёма (т)",
    limitVolumeTonnes: "Лимит объёма (т)",
    limitProductType: "Лимит по типу топлива",
    limitExpiresAt: "Срок действия лимита",
    // Базисы и услуги — показываем (разрешено в ENTITY_SPECIFIC_SHOW)
    baseIds: "Базисы",
    services: "Услуги склада",
  },

  // ── ПРАЙС ─────────────────────────────────────────────────────────────────────
  prices: {
    productType: "Тип топлива",
    counterpartyType: "Тип сделки",
    counterpartyRole: "Роль контрагента",
    counterpartyId: "Контрагент",
    basis: "Базис",
    volume: "Объём",
    limitType: "Тип лимита",
    maxDealAmount: "Макс. сумма сделки",
    dateFrom: "Действует с",
    dateTo: "Действует по",
    contractNumber: "Номер договора",
    contractId: "Договор",
    nomenclatureId: "Номенклатура",
    contractAppendix: "Приложение к договору",
    priceUnit: "Единица цены",
    contractLimitEnabled: "Лимит по договору",
    currency: "Валюта",
    isActive: "Активен",
    notes: "Примечания",
    priceValues: "Цены",
  },
  counterparty_contracts: {
    contractName: "Наименование договора",
    contractNumber: "Номер договора",
    contractDate: "Дата заключения",
    supplierId: "Поставщик",
    buyerId: "Покупатель",
    carrierId: "Перевозчик",
    parentContractId: "Основной договор",
  },
  nomenclature: {
    productType: "Тип продукта",
    nomenclatureTypeId: "Вид номенклатуры",
    name: "Наименование",
    unitId: "Единица измерения",
    isDefault: "Выбор по умолчанию",
  },
  nomenclature_types: { code: "Код", name: "Вид номенклатуры" },
  units_of_measure: {
    shortName: "Наименование краткое",
    fullName: "Наименование полное",
    conversionFactor: "Кратность",
    referenceNomenclatureId: "Прежняя связь номенклатуры",
    referenceUnitId: "Единица для пересчёта",
  },

  // ── ПОСТАВЩИКИ ────────────────────────────────────────────────────────────────
  suppliers: {
    name: "Название",
    fullName: "Полное название",
    inn: "ИНН",
    contractNumber: "Номер договора",
    contactPerson: "Контактное лицо",
    phone: "Телефон",
    email: "Email",
    description: "Описание",
    isActive: "Активен",
    isWarehouse: "Является складом",
    storageCost: "Стоимость хранения (руб./т)",
    // Базисы, привязанный склад и базисные цены — показываем (разрешено в ENTITY_SPECIFIC_SHOW)
    baseIds: "Базисы",
    warehouseId: "Привязанный склад",
    basisPrices: "Базисные цены (услуги)",
  },

  // ── ПОКУПАТЕЛИ ────────────────────────────────────────────────────────────────
  customers: {
    name: "Название",
    fullName: "Полное название",
    inn: "ИНН",
    contractNumber: "Номер договора",
    contactPerson: "Контактное лицо",
    phone: "Телефон",
    email: "Email",
    description: "Описание",
    isActive: "Активен",
    // Базисы — показываем (разрешено в ENTITY_SPECIFIC_SHOW)
    baseIds: "Базисы",
  },

  // ── ПОЛЬЗОВАТЕЛИ ─────────────────────────────────────────────────────────────
  users: {
    email: "Email",
    firstName: "Имя",
    lastName: "Фамилия",
    roleId: "Роль",
    isActive: "Активен",
    lastLoginAt: "Последний вход",
  },

  // ── РОЛИ ─────────────────────────────────────────────────────────────────────
  roles: {
    name: "Название",
    description: "Описание",
    permissions: "Права доступа",
    isSystem: "Системная роль",
    isDefault: "По умолчанию",
  },

  // ── БАЗЫ ─────────────────────────────────────────────────────────────────────
  bases: {
    name: "Название",
    baseType: "Тип базы",
    location: "Местоположение",
    iataCode: "Код ИАТА",
    isActive: "Активна",
  },

  // ── ПЕРЕВОЗЧИКИ ───────────────────────────────────────────────────────────────
  logistics_carriers: {
    name: "Название",
    inn: "ИНН",
    contactPerson: "Контактное лицо",
    phone: "Телефон",
    email: "Email",
    description: "Описание",
    isActive: "Активен",
  },

  // ── МЕСТА ДОСТАВКИ ────────────────────────────────────────────────────────────
  logistics_delivery_locations: {
    name: "Название",
    address: "Адрес",
    city: "Город",
    isActive: "Активно",
    notes: "Примечания",
    code: "Код",
  },

  // ── ТРАНСПОРТНЫЕ СРЕДСТВА ─────────────────────────────────────────────────────
  logistics_vehicles: {
    licensePlate: "Гос. номер",
    model: "Модель",
    brand: "Марка",
    year: "Год выпуска",
    capacity: "Грузоподъёмность",
    carrierId: "Перевозчик",
    isActive: "Активно",
    notes: "Примечания",
    type: "Тип ТС",
  },

  // ── ПРИЦЕПЫ ──────────────────────────────────────────────────────────────────
  logistics_trailers: {
    licensePlate: "Гос. номер",
    model: "Модель",
    capacity: "Объём (л)",
    carrierId: "Перевозчик",
    isActive: "Активен",
    notes: "Примечания",
    type: "Тип прицепа",
  },

  // ── ВОДИТЕЛИ ─────────────────────────────────────────────────────────────────
  logistics_drivers: {
    firstName: "Имя",
    lastName: "Фамилия",
    phone: "Телефон",
    licenseNumber: "Номер прав",
    carrierId: "Перевозчик",
    isActive: "Активен",
    notes: "Примечания",
    schedule: "График работы",
  },

  // ── ТАРИФЫ ДОСТАВКИ ──────────────────────────────────────────────────────────
  delivery_cost: {
    contractId: "Договор перевозчика",
    carrierId: "Перевозчик",
    fromLocation: "Откуда",
    toLocation: "Куда",
    costPerKg: "Цена за т",
    distance: "Расстояние (км)",
    transitDays: "Сутки в пути",
    priority: "Приоритет",
    isActive: "Активен",
  },

  // ── СРЕДСТВА ЗАПРАВКИ (ОБОРУДОВАНИЕ) ─────────────────────────────────────────
  equipment: {
    name: "Название",
    isActive: "Активно",
  },

  // ── ПЕРЕМЕЩЕНИЕ ОБОРУДОВАНИЯ ─────────────────────────────────────────────────
  equipment_movement: {
    nomenclatureId: "Номенклатура",
    movementDate: "Дата перемещения",
    movementType: "Тип перемещения",
    productType: "Тип топлива",
    quantityKg: "Количество (т)",
    quantityLiters: "Количество (л)",
    density: "Плотность",
    inputMode: "Единица ввода",
    costPerKg: "Себестоимость за т",
    totalCost: "Итоговая стоимость",
    fromWarehouseId: "Склад-источник",
    toWarehouseId: "Склад-получатель",
    fromEquipmentId: "Откуда (СЗ)",
    toEquipmentId: "Куда (СЗ)",
    basis: "Базис",
    isDraft: "Черновик",
    notes: "Примечания",
  },

  // ── ПЕРЕВОЗКИ ОП ─────────────────────────────────────────────────────────────
  transportation: {
    dealDate: "Дата сделки",
    productType: "Тип топлива",
    inputMode: "Единица ввода",
    basisId: "Базис погрузки",
    basis: "Базис",
    customerBasis: "Базис покупателя",
    quantityKg: "Количество (т)",
    quantityLiters: "Количество (л)",
    density: "Плотность",
    buyerId: "Покупатель",
    supplierId: "Поставщик",
    carrierId: "Перевозчик",
    deliveryLocationId: "Место доставки",
    purchasePrice: "Цена покупки",
    purchasePriceIndex: "Индекс цены покупки",
    salePrice: "Цена продажи",
    salePriceIndex: "Индекс цены продажи",
    purchaseAmount: "Сумма покупки",
    saleAmount: "Сумма продажи",
    profit: "Прибыль",
    deliveryCost: "Стоимость доставки",
    deliveryTariff: "Тариф доставки",
    contractNumber: "Номер договора",
    notes: "Примечания",
    isDraft: "Черновик",
  },

  // ── Ж/Д СТАНЦИИ ──────────────────────────────────────────────────────────────
  railway_stations: {
    name: "Название",
    code: "Код станции",
    city: "Город",
    isActive: "Активна",
    region: "Регион",
  },

  // ── Ж/Д ТАРИФЫ ───────────────────────────────────────────────────────────────
  railway_tariffs: {
    costPerTon: "Цена за тонну",
    minCost: "Мин. стоимость",
    isActive: "Активен",
    validFrom: "Действует с",
    validTo: "Действует до",
    notes: "Примечания",
  },

  // ── ОБМЕННЫЕ СДЕЛКИ ──────────────────────────────────────────────────────────
  exchange_deals: {
    dealNumber: "Номер сделки",
    dealDate: "Дата сделки",
    buyerId: "Покупатель",
    sellerId: "Продавец",
    buyerSupplierId: "Покупатель/Поставщик",
    paymentDate: "Дата оплаты",
    pricePerTon: "Цена за тонну",
    tariffPricePerTon: "Тариф за тонну",
    weightTon: "Вес (т), плановый",
    actualWeightTon: "Вес (т), фактический",
    wagonDepartureDate: "Дата отправки вагонов",
    plannedDeliveryDate: "Плановая дата доставки",
    wagonNumbers: "Номера вагонов",
    railwayInvoice: "Ж/д накладная",
    isReceivedAtWarehouse: "Принято на склад",
    isDraft: "Черновик",
    notes: "Примечания",
    productType: "Тип топлива",
    // Денормализованные имена (хранятся как строки)
    sellerName: "Продавец (название)",
    buyerSupplierName: "Покупатель/Поставщик (название)",
    tariffZoneName: "Тарифная зона",
    departureName: "Отправление",
    destinationName: "Назначение",
  },

  // ── АВАНСОВЫЕ КАРТЫ ──────────────────────────────────────────────────────────
  exchange_advance_cards: {
    sellerId: "Продавец",
    currentBalance: "Баланс",
    notes: "Примечания",
    isActive: "Активна",
  },

  // ── КАРТЫ ХРАНЕНИЯ ───────────────────────────────────────────────────────────
  storage_cards: {
    name: "Название",
    cardType: "Тип карты",
    currency: "Валюта",
    supplierId: "Поставщик",
    buyerId: "Покупатель",
    notes: "Примечания",
    isActive: "Активна",
  },

  // ── ДВИЖЕНИЕ ДС ──────────────────────────────────────────────────────────────
  cashflow_transactions: {
    transactionDate: "Дата транзакции",
    category: "Категория",
    subcategory: "Подкатегория",
    amount: "Сумма",
    currency: "Валюта",
    description: "Описание",
    counterparty: "Контрагент",
    paymentMethod: "Способ оплаты",
    isPlanned: "Планируемый",
    notes: "Примечания",
  },

  // ── ПЛАТЁЖНЫЙ КАЛЕНДАРЬ ──────────────────────────────────────────────────────
  payment_calendar: {
    dueDate: "Срок оплаты",
    title: "Название",
    description: "Описание",
    amount: "Сумма",
    currency: "Валюта",
    category: "Категория",
    counterparty: "Контрагент",
    status: "Статус",
    paidDate: "Дата оплаты",
    paidAmount: "Оплаченная сумма",
    isRecurring: "Повторяющийся",
    recurringPeriod: "Период повторения",
    notes: "Примечания",
  },

  // ── РАСЧЁТ ЦЕН ───────────────────────────────────────────────────────────────
  price_calculations: {
    name: "Название",
    productType: "Тип топлива",
    baseCost: "Базовая стоимость",
    additionalCosts: "Дополнительные расходы",
    totalCost: "Общая себестоимость",
    sellingPrice: "Цена продажи",
    margin: "Маржа",
    marginPercentage: "Маржа %",
    isTemplate: "Шаблон",
    notes: "Примечания",
  },

  // ── ПЛАНОВЫЕ ЗАПИСИ ──────────────────────────────────────────────────────────
  plan_entries: {
    date: "Дата",
    type: "Тип",
    warehouseId: "Склад",
    volume: "Объём",
    volumeTonnes: "Объём (т)",
    balanceAfterTonnes: "Остаток после (т)",
    isManualBalance: "Ручной остаток",
    counterpartyId: "Контрагент",
    basisId: "Базис",
    notes: "Примечания",
  },

  // ── СВОБОДНЫЕ ОБЪЁМЫ ─────────────────────────────────────────────────────────
  free_volume_allocations: {
    date: "Дата",
    volumeTonnes: "Объём (т)",
    fromCounterpartyId: "От кого",
    toCounterpartyId: "Кому",
    allocDate: "Дата",
    warehouseId: "Склад",
    productType: "Тип топлива",
    quantityKg: "Количество (т)",
    quantityLiters: "Количество (л)",
    basisId: "Базис",
    notes: "Примечания",
  },
  supplier_allocated_volumes: {
    supplierId: "Поставщик", periodFrom: "Начало месяца", periodTo: "Конец месяца",
    volumeTonnes: "Выделенный объём (т)",
  },
  planning_top_level_volumes: {
    supplierId: "Поставщик", warehouseId: "Склад", type: "Тип",
    periodFrom: "Начало месяца", periodTo: "Конец месяца", volumeTonnes: "Объём (т)", notes: "Примечания",
  },
  planning_comments: { text: "Комментарий", isHighPriority: "Высокий приоритет", fieldKey: "Поле" },
  planning_scenarios: { name: "Название", description: "Описание", periodFrom: "Начало месяца", periodTo: "Конец месяца" },
  warehouse_supply_tags: { label: "Метка", type: "Тип", color: "Цвет", supplierId: "Поставщик", warehouseId: "Склад" },

  // ── ТРАНСПОРТНЫЕ ЕДИНИЦЫ ─────────────────────────────────────────────────────
  logistics_transport_units: {
    carrierId: "Перевозчик",
    vehicleId: "ТС",
    trailerId: "Прицеп",
    driverId: "Водитель",
    trailerCapacityM3: "Объём прицепа (м³)",
    notes: "Примечания",
    isActive: "Активна",
  },

  // ── МАРШРУТЫ ─────────────────────────────────────────────────────────────────
  logistics_plan_routes: {
    scenarioId: "Сценарий",
    transportUnitId: "Транспортная единица",
    deliveryCostId: "Тариф доставки",
    cargoVolumeTonnes: "Объём груза (т)",
    fromEntityName: "Откуда",
    toEntityName: "Куда",
    dateStart: "Дата начала",
    dateEnd: "Дата завершения",
    periodFrom: "Период: с",
    periodTo: "Период: по",
    priority: "Приоритет",
    status: "Статус",
    type: "Тип",
    notes: "Примечания",
    isDeadline: "Дедлайн",
    isUnplanned: "Внеплановый маршрут",
    isOptimal: "Оптимальный маршрут",
    isLate: "С опозданием",
    unavailabilityReason: "Причина недоступности",
  },

  // ── РЕСУРС ПЛАНИРОВАНИЯ ──────────────────────────────────────────────────────
  planning_resource: {
    supplierId: "Поставщик",
    notes: "Примечания",
  },

  // ── КУРСЫ ВАЛЮТ ──────────────────────────────────────────────────────────────
  exchange_rates: {
    currency: "Валюта",
    rate: "Курс",
    date: "Дата",
    source: "Источник",
  },
};

// ─── Динамический реестр меток из Zod-схем форм ──────────────────────────────
// Заполняется через registerZodSchema() при загрузке форм-схем.
// getFieldLabel() проверяет его ДО статического FIELD_LABELS.
const _zodRegistry: Record<string, Record<string, string>> = {};

/**
 * Извлекает description из Zod-поля, проходя сквозь обёртки
 * ZodOptional / ZodNullable / ZodEffects.
 */
function _extractZodDescription(field: any): string | undefined {
  if (!field?._def) return undefined;
  if (field._def.description) return field._def.description;
  // Unwrap optional / nullable
  if (field._def.innerType) return _extractZodDescription(field._def.innerType);
  // Unwrap effects (superRefine, transform, refine)
  if (field._def.schema) return _extractZodDescription(field._def.schema);
  return undefined;
}

/**
 * Регистрирует Zod-схему формы как источник меток для аудита.
 *
 * Вызывается один раз при инициализации в form-schema-registry.ts.
 * Поля без .describe() игнорируются и для них остаётся fallback
 * из статического FIELD_LABELS.
 *
 * @param entityType  Ключ сущности (напр. "opt", "movement")
 * @param schema      Zod-схема формы (z.object или z.object + superRefine)
 *
 * @example
 * // В form-schema-registry.ts:
 * registerZodSchema("opt", optFormSchema);
 *
 * // В schemas.ts при добавлении нового поля достаточно написать:
 * newField: z.string().optional().describe("Новое поле"),
 * // — и метка автоматически появится в аудите без правки field-labels.ts
 */
export function registerZodSchema(entityType: string, schema: any): void {
  // Поддержка ZodEffects (superRefine/transform) — берём вложенный ZodObject
  const zodObject = schema?.shape ? schema : schema?._def?.schema;
  if (!zodObject?.shape) return;

  const labels: Record<string, string> = {};
  for (const [fieldName, fieldSchema] of Object.entries(zodObject.shape)) {
    const desc = _extractZodDescription(fieldSchema);
    if (desc) labels[fieldName] = desc;
  }

  if (Object.keys(labels).length > 0) {
    _zodRegistry[entityType] = { ...(_zodRegistry[entityType] ?? {}), ...labels };
  }
}

/**
 * Проверяет, есть ли явная метка для поля — в Zod-реестре ИЛИ в статическом FIELD_LABELS.
 * Используется в isFieldVisible() для фильтрации неизвестных *Id-полей.
 */
export function hasFieldLabel(entityType: string, fieldName: string): boolean {
  return !!(
    _zodRegistry[entityType]?.[fieldName] ||
    FIELD_LABELS[entityType]?.[fieldName]
  );
}

/**
 * Проверяет, есть ли у поля явная метка в Zod-реестре форм (не в статическом FIELD_LABELS).
 * Используется в isFieldVisible() для разрешения ALWAYS_SKIP-полей, явно описанных
 * разработчиком через .describe() в форм-схеме (напр. counterpartyId в prices).
 */
export function hasZodRegistryLabel(entityType: string, fieldName: string): boolean {
  return !!_zodRegistry[entityType]?.[fieldName];
}

// ─── Получить метку поля ──────────────────────────────────────────────────────
export function getFieldLabel(entityType: string, fieldName: string): string {
  // These old keys may occur in audit history, but are not current data fields.
  if (fieldName === "quantityKg") return "Количество (т)";
  if (fieldName === "agentFeeRate") return "Ставка агентского сбора (₽/т)";
  if (fieldName === "costPerKg") {
    return entityType === "delivery_cost" ? "Цена за т" : "Себестоимость за т";
  }

  // 1. Zod-реестр (из форм-схем через registerZodSchema)
  const zodLabel = _zodRegistry[entityType]?.[fieldName];
  if (zodLabel) return zodLabel;

  // 2. Статический реестр (FIELD_LABELS — для вычисляемых и DB-only полей)
  const staticLabel = FIELD_LABELS[entityType]?.[fieldName];
  if (staticLabel) return staticLabel;

  // 3. camelCase → читаемый fallback
  return fieldName
    .replace(/([A-Z])/g, " $1")
    .replace(/_/g, " ")
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
