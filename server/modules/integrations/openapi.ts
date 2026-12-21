const schemaRef = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const uuid = { type: "string", format: "uuid" };
const nullableUuid = { type: "string", format: "uuid", nullable: true };

const errorResponse = (description: string) => ({
  description,
  content: {
    "application/json": {
      schema: {
        type: "object",
        required: ["description"],
        properties: {
          code: { type: "string" },
          message: { type: "string" },
          description: { type: "string" },
        },
      },
    },
  },
});

const batchResponse = {
  type: "object",
  properties: {
    request_id: schemaRef("Id1c"),
    count: { type: "integer" },
    counts: { type: "object", additionalProperties: { type: "integer" } },
    results: {
      type: "array",
      items: {
        type: "object",
        required: ["description"],
        properties: {
          id_1c: schemaRef("Id1c"),
          type: schemaRef("IntegrationEntityType"),
          outcome: { type: "string", enum: ["created", "updated", "deleted", "skipped", "error", "conflict"] },
          code: { type: "string" },
          description: { type: "string", description: "Понятное описание результата или причины ошибки на русском языке." },
          entity_id: schemaRef("Id1c"),
        },
      },
    },
  },
};
const syncRequest = (schemaName: string) => ({
  required: ["items"],
  type: "object",
  properties: { items: { type: "array", minItems: 1, maxItems: 500, items: schemaRef(schemaName) } },
});
const syncOperation = (
  summary: string,
  tag: string,
  schemaName: string,
  description = "Пакет до 500 элементов и 2 МБ. Результат и аудит возвращаются отдельно по каждому Id_1c; повторный Id_1c в одном пакете считается ошибкой.",
) => ({
  post: {
    tags: [tag],
    summary,
    description,
    security: [{ bearerAuth: [] }],
    requestBody: { required: true, content: { "application/json": { schema: syncRequest(schemaName) } } },
    responses: {
      "200": { description: "Обработка пакета завершена", content: { "application/json": { schema: batchResponse } } },
      "400": errorResponse("Некорректная структура запроса; описание причины возвращается в поле description."),
      "401": errorResponse("Ключ отсутствует, неверен или отозван; описание причины возвращается в поле description."),
      "405": errorResponse("Метод не поддерживается для этого эндпоинта; описание причины возвращается в поле description."),
    },
  },
});
const readOperation = (summary: string, tag: string) => ({
  get: {
    tags: [tag],
    summary,
    description: "Возвращает только активные записи, уже связанные с Id_1c.",
    security: [{ bearerAuth: [] }],
    responses: {
      "200": { description: "Справочник получен" },
      "401": errorResponse("Неверный API-ключ"),
      "405": errorResponse("Метод не поддерживается для этого эндпоинта"),
    },
  },
});
const pagedReadOperation = (summary: string, tag: string, description = "Постраничная выгрузка записей. Параметры limit и offset; максимальный limit — 500.") => ({
  get: {
    tags: [tag],
    summary,
    description,
    security: [{ bearerAuth: [] }],
    parameters: [
      { name: "limit", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: 500, default: 100 } },
      { name: "offset", in: "query", required: false, schema: { type: "integer", minimum: 0, default: 0 } },
    ],
    responses: {
      "200": { description: "Страница справочника получена" },
      "400": errorResponse("Некорректные параметры страницы"),
      "401": errorResponse("Неверный API-ключ"),
      "405": errorResponse("Метод не поддерживается для этого эндпоинта"),
    },
  },
});
const dealReadOperation = () => ({
  get: {
    tags: ["Сделки"],
    summary: "Получить готовые сделки по ключу операции",
    description: [
      "Источник данных — приложение. Возвращаются только сделки в состоянии «Документ готов к выгрузке», которые ещё не выгружены. Это состояние вычисляется приложением и не передаётся в POST.",
      "Каждый элемент содержит version — номер редакции этой сделки. Сохраните его и передайте без изменений в POST /deals/status. Это не версия API.",
      "Для продолжения выгрузки после 409 stale_deal_version снова запросите сделку через GET: вероятно, её изменили в приложении после предыдущей выгрузки.",
    ].join("\n\n"),
    security: [{ bearerAuth: [] }],
    parameters: [
      {
        name: "operation_key",
        in: "query",
        required: true,
        schema: { type: "string", enum: ["opt", "refueling", "lik_refueling", "abroad"] },
      },
      { name: "limit", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: 500, default: 100 } },
      { name: "offset", in: "query", required: false, schema: { type: "integer", minimum: 0, default: 0 } },
    ],
    responses: {
      "200": {
        description: "Страница сделок получена; поля сделки описаны в DealExportItem.",
        content: { "application/json": { schema: schemaRef("DealExportResponse") } },
      },
      "400": errorResponse("Параметры страницы не прошли проверку."),
      "401": errorResponse("Неверный API-ключ"),
      "404": errorResponse("Неизвестный тип сделки"),
      "405": errorResponse("Метод не поддерживается для этого эндпоинта"),
    },
  },
});
const dealStatusOperation = {
  post: {
    tags: ["Сделки"],
    summary: "Обновить статус сделки после обработки в 1С",
    description: [
      "Передайте operation_key, id_web и version из ответа GET /deals. version обязательна: сервер сравнивает её с текущей редакцией сделки и отклоняет устаревший ответ с 409 stale_deal_version. Это защищает от подтверждения выгрузки или проведения по данным, которые пользователь уже изменил.",
      "При status=exported обязательно передайте document_1c.number и document_1c.date. При status=posted документ можно не передавать: приложение сверит статус с ранее сохранённым документом.",
      "Допустимые значения status: exported — документ создан в 1С; posted — документ проведён в 1С. Проведённая сделка закрывается для редактирования.",
    ].join("\n\n"),
    security: [{ bearerAuth: [] }],
    requestBody: {
      required: true,
      content: {
        "application/json": {
          schema: schemaRef("DealStatusUpdateRequest"),
        },
      },
    },
    responses: {
      "200": {
        description: "Статус сделки обновлён.",
        content: { "application/json": { schema: schemaRef("DealStatusUpdateResponse") } },
      },
      "400": errorResponse("Некорректные данные статуса или документа 1С"),
      "401": errorResponse("Неверный API-ключ"),
      "404": errorResponse("Сделка или тип сделки не найдены"),
      "405": errorResponse("Метод не поддерживается для этого эндпоинта"),
      "409": errorResponse("Версия устарела или статусный переход недопустим"),
    },
  },
};

export const openApiSpec = {
  openapi: "3.0.3",
  info: {
    title: "Авиасервис - API интеграции с 1С",
    version: "1.3.0",
    description: [
      "API предназначен для серверного обмена данными между 1С и приложением.",
      "Все `/v1` методы требуют `Authorization: Bearer <key>`.",
      "Сначала синхронизируйте валюты до курсов, контрагентов до договоров, а виды номенклатуры и единицы измерения до номенклатуры.",
      "Id_1c должен быть UUID. Удаление в 1С выполняется мягко, история и связанные операции в приложении сохраняются.",
    ].join("\n\n"),
  },
  servers: [{ url: "/api/integrations/1c/v1", description: "Текущий сервер приложения" }],
  tags: [
    { name: "Служебные" },
    { name: "Контрагенты" },
    { name: "Договоры" },
    { name: "Номенклатура" },
    { name: "Валюты и курсы" },
    { name: "Базисы и Цены" },
    { name: "Склады и СЗ" },
    { name: "Сделки" },
  ],
  components: {
    securitySchemes: {
      bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "API key" },
    },
    schemas: {
      Id1c: uuid,
      CounterpartyType: {
        type: "string",
        description: "Вид контрагента. Используется в поле type и в паре с counterparty_id_1c.",
        enum: ["supplier", "customer", "carrier"],
      },
      ProductType: {
        type: "string",
        description: "Тип продукта приложения: kerosene — керосин, pvkj — ПВКЖ, service — услуга.",
        enum: ["kerosene", "pvkj", "service"],
      },
      Status: {
        type: "string",
        nullable: true,
        description: "Состояние записи: active/updated обрабатываются как действующая запись; deleted выполняет мягкое удаление.",
        enum: ["active", "updated", "deleted"],
      },
      IntegrationEntityType: {
        type: "string",
        description: "Тип сущности в результате обработки пакета.",
        enum: ["supplier", "customer", "carrier", "counterparty_contracts", "nomenclature_types", "units_of_measure", "nomenclature", "currencies", "exchange_rates", "warehouses", "equipment"],
      },
      CounterpartySyncItem: {
        type: "object",
        required: ["type", "id_1c", "name"],
        properties: {
          type: schemaRef("CounterpartyType"),
          id_1c: schemaRef("Id1c"),
          inn: { type: "string", nullable: true, maxLength: 255 },
          name: { type: "string", maxLength: 255 },
          full_name: { type: "string", nullable: true, maxLength: 500 },
          status: schemaRef("Status"),
        },
      },
      ContractSyncItem: {
        type: "object",
        required: ["id_1c", "contract_name", "counterparty_type", "counterparty_id_1c"],
        properties: {
          id_1c: schemaRef("Id1c"),
          contract_name: { type: "string", maxLength: 500 },
          contract_number: { type: "string", nullable: true, maxLength: 120, description: "Optional; null or blank values are stored as null." },
          contract_date: { type: "string", format: "date", nullable: true, description: "Optional; null or blank values are stored as null." },
          counterparty_type: schemaRef("CounterpartyType"),
          counterparty_id_1c: {
            ...schemaRef("Id1c"),
            description: "Id_1c активного контрагента, который уже синхронизирован в приложение. Если он не найден или удалён, договор не сохраняется и получает outcome=error, code=counterparty_not_linked.",
          },
          parent_contract_id_1c: nullableUuid,
          status: schemaRef("Status"),
        },
      },
      NomenclatureTypeSyncItem: {
        type: "object",
        required: ["id_1c", "code", "name"],
        properties: {
          id_1c: schemaRef("Id1c"),
          code: { type: "string", maxLength: 100 },
          name: { type: "string", maxLength: 255 },
          status: schemaRef("Status"),
        },
      },
      UnitSyncItem: {
        type: "object",
        required: ["id_1c", "short_name", "full_name"],
        properties: {
          id_1c: schemaRef("Id1c"),
          short_name: { type: "string", maxLength: 80 },
          full_name: { type: "string", maxLength: 255 },
          international_code: {
            type: "string",
            nullable: true,
            minLength: 3,
            maxLength: 3,
            pattern: "^[A-Z0-9]{3}$",
            description: "Необязательно. Международный код из трёх латинских букв или цифр; регистр и внешние пробелы нормализуются.",
          },
          conversion_factor: { type: "number", exclusiveMinimum: 0, nullable: true },
          reference_unit_id_1c: nullableUuid,
          status: schemaRef("Status"),
        },
      },
      NomenclatureSyncItem: {
        type: "object",
        required: ["id_1c", "name"],
        properties: {
          id_1c: schemaRef("Id1c"),
          nomenclature_type_id_1c: nullableUuid,
          name: { type: "string", maxLength: 255 },
          unit_international_code: {
            type: "string",
            nullable: true,
            minLength: 3,
            maxLength: 3,
            pattern: "^[A-Z0-9]{3}$",
            description: "Необязательно. Международное сокращение единицы измерения; код сопоставляется без учёта регистра и внешних пробелов.",
          },
          status: schemaRef("Status"),
        },
      },
      CurrencySyncItem: {
        type: "object",
        required: ["id_1c", "code", "name"],
        properties: {
          id_1c: schemaRef("Id1c"),
          code: { type: "string", maxLength: 10 },
          name: { type: "string", maxLength: 255 },
          status: schemaRef("Status"),
        },
      },
      ExchangeRateSyncItem: {
        type: "object",
        required: ["id_1c", "currency_code", "target_currency_code", "rate", "rate_date"],
        properties: {
          id_1c: schemaRef("Id1c"),
          currency_code: { type: "string", maxLength: 10 },
          target_currency_code: { type: "string", maxLength: 10 },
          rate: { type: "number", exclusiveMinimum: 0 },
          rate_date: { type: "string", format: "date" },
          status: schemaRef("Status"),
        },
      },
      VatRateSyncItem: {
        type: "object",
        required: ["id_1c", "name", "rate"],
        properties: {
          id_1c: schemaRef("Id1c"),
          name: { type: "string", minLength: 1, maxLength: 255 },
          rate: { type: "number", minimum: 0, maximum: 100, description: "Ставка в процентах, например 20 для 20%" },
          status: schemaRef("Status"),
        },
      },
      WarehouseSyncItem: {
        type: "object",
        required: ["id_1c", "warehouse_type", "name"],
        properties: {
          id_1c: schemaRef("Id1c"),
          warehouse_type: {
            type: "string",
            enum: ["supplier_warehouse", "custodian_warehouse", "stationary_warehouse", "mobile_tank"],
          },
          name: { type: "string", maxLength: 255 },
          counterparty_id_1c: nullableUuid,
          responsible_person_name: { type: "string", nullable: true, maxLength: 255 },
          responsible_person_position: { type: "string", nullable: true, maxLength: 255 },
          status: schemaRef("Status"),
        },
      },
      DealOperationKey: {
        type: "string",
        description: "Тип сделки: ОПТ, обычная заправка, заправка на складе хранителя или зарубежная заправка.",
        enum: ["opt", "refueling", "lik_refueling", "abroad"],
      },
      DealLifecycleStatus: {
        type: "string",
        description: "Состояния интеграции: ready — приложение отдаёт сделку через GET /deals; exported — 1С создала документ; posted — документ проведён. В POST /deals/status передаются только exported или posted.",
        enum: ["ready", "exported", "posted"],
      },
      DealStatus: {
        type: "string",
        description: "Допустимое значение для поля status в POST /deals/status. Состояние ready рассчитывается приложением и в этот запрос не передаётся.",
        enum: ["exported", "posted"],
      },
      DealDocument1c: {
        type: "object",
        description: "Идентификатор документа 1С, связанного со сделкой.",
        required: ["number", "date"],
        properties: {
          number: { type: "string", minLength: 1, maxLength: 120, description: "Номер документа в 1С." },
          date: { type: "string", format: "date", description: "Дата документа в формате YYYY-MM-DD." },
        },
      },
      DealExportItem: {
        type: "object",
        description: "Сделка, готовая к выгрузке. Идентификаторы справочников 1С заполнены; идентификаторы базисов остаются внутренними ID приложения.",
        required: [
          "id_web", "operation_type", "operation_key", "deal_date", "aircraft_number", "rt_number",
          "supplier_id_1c", "supplier_contract_id_1c", "warehouse_id_1c", "buyer_id_1c",
          "buyer_contract_id_1c", "nomenclature_id_1c", "nomenclature_type_id_1c",
          "purchase_vat_rate_id_1c", "purchase_currency_id_1c", "sale_vat_rate_id_1c",
          "sale_currency_id_1c", "supplier_basis_id", "buyer_basis_id",
          "purchase_price_without_vat", "sale_price_without_vat", "quantity", "unit_code",
          "document_1c", "deal_url", "version",
        ],
        properties: {
          id_web: { ...uuid, description: "Внутренний ID сделки в приложении; передаётся обратно как id_web." },
          operation_type: { type: "string", enum: ["ОПТ", "Заправка ВС", "Заправка ВС ОП", "Заправка ВС Зарубеж"] },
          operation_key: schemaRef("DealOperationKey"),
          deal_date: { type: "string", format: "date", nullable: true },
          aircraft_number: { type: "string", nullable: true, description: "Бортовой номер." },
          rt_number: { type: "string", nullable: true, description: "Номер РТ." },
          supplier_id_1c: { ...uuid, description: "ID_1C поставщика." },
          supplier_contract_id_1c: { ...uuid, description: "ID_1C договора поставки из выбранной цены." },
          warehouse_id_1c: { ...nullableUuid, description: "ID_1C склада поставщика; null, если для сделки склад не требуется." },
          buyer_id_1c: { ...uuid, description: "ID_1C покупателя." },
          buyer_contract_id_1c: { ...uuid, description: "ID_1C договора покупателя из выбранной цены." },
          nomenclature_id_1c: { ...uuid, description: "ID_1C номенклатуры." },
          nomenclature_type_id_1c: { ...uuid, description: "ID_1C вида номенклатуры (товар/услуга)." },
          purchase_vat_rate_id_1c: { ...uuid, description: "ID_1C ставки НДС для покупки." },
          purchase_currency_id_1c: { ...uuid, description: "ID_1C валюты покупки." },
          sale_vat_rate_id_1c: { ...uuid, description: "ID_1C ставки НДС для продажи." },
          sale_currency_id_1c: { ...uuid, description: "ID_1C валюты продажи." },
          supplier_basis_id: { ...nullableUuid, description: "Внутренний ID базиса поставщика в приложении, не ID_1C." },
          buyer_basis_id: { ...nullableUuid, description: "Внутренний ID базиса покупателя в приложении, не ID_1C." },
          purchase_price_without_vat: { type: "number", nullable: true, description: "Цена покупки без НДС." },
          sale_price_without_vat: { type: "number", nullable: true, description: "Цена продажи без НДС." },
          quantity: { type: "string", nullable: true, description: "Десятичное количество в единице номенклатуры; пересчёт выполняет приложение." },
          unit_code: { type: "string", nullable: true, description: "Код единицы измерения количества." },
          document_1c: {
            allOf: [schemaRef("DealDocument1c")],
            nullable: true,
            description: "Документ 1С для сопоставления при повторной выгрузке; null, если документ ещё не создан.",
          },
          deal_url: { type: "string", format: "uri", description: "Ссылка на сделку в приложении." },
          version: {
            type: "integer",
            minimum: 0,
            description: "Номер редакции сделки. Обязателен в POST /deals/status: передайте это значение без изменений, не вычисляйте и не увеличивайте его самостоятельно.",
          },
        },
      },
      DealExportResponse: {
        type: "object",
        required: ["operation_key", "operation_type", "items", "count", "limit", "offset", "has_more"],
        properties: {
          operation_key: schemaRef("DealOperationKey"),
          operation_type: { type: "string", description: "Человекочитаемое название типа операции." },
          items: { type: "array", items: schemaRef("DealExportItem") },
          count: { type: "integer", description: "Количество элементов в текущей странице." },
          limit: { type: "integer" },
          offset: { type: "integer" },
          has_more: { type: "boolean", description: "Есть ли следующая страница результатов." },
        },
      },
      DealStatusUpdateRequest: {
        type: "object",
        required: ["operation_key", "id_web", "status", "version"],
        properties: {
          operation_key: schemaRef("DealOperationKey"),
          id_web: { ...uuid, description: "Внутренний ID сделки из GET /deals." },
          status: schemaRef("DealStatus"),
          version: {
            type: "integer",
            minimum: 0,
            description: "Обязательная редакция из GET /deals. Если сделку изменили после чтения, сервер вернёт 409 stale_deal_version; повторно запросите актуальную сделку.",
          },
          document_1c: {
            allOf: [schemaRef("DealDocument1c")],
            description: "Обязательно при status=exported; при status=posted поле можно не передавать.",
          },
        },
      },
      DealStatusUpdateResponse: {
        type: "object",
        required: ["operation_key", "id_web", "status", "version", "document_1c"],
        properties: {
          operation_key: schemaRef("DealOperationKey"),
          id_web: uuid,
          status: schemaRef("DealStatus"),
          version: { type: "integer", minimum: 0 },
          document_1c: {
            allOf: [schemaRef("DealDocument1c")],
            nullable: true,
            description: "Сохранённый документ 1С или null, если его нет.",
          },
        },
      },
    },
  },
  paths: {
    "/health": {
      get: {
        summary: "Проверить доступность API",
        tags: ["Служебные"],
        security: [{ bearerAuth: [] }],
        responses: {
          "200": { description: "API доступен" },
          "401": errorResponse("Неверный API-ключ"),
          "405": errorResponse("Метод не поддерживается для этого эндпоинта"),
        },
      },
    },
    "/deals": dealReadOperation(),
    "/deals/status": dealStatusOperation,
    "/counterparties": readOperation("Получить контрагентов", "Контрагенты"),
    "/counterparties/sync": syncOperation("Синхронизировать контрагентов", "Контрагенты", "CounterpartySyncItem"),
    "/contracts": readOperation("Получить договоры контрагентов", "Договоры"),
    "/contracts/sync": syncOperation(
      "Синхронизировать договоры",
      "Договоры",
      "ContractSyncItem",
      "Сначала синхронизируйте активного контрагента. Если контрагент по паре counterparty_type + counterparty_id_1c не найден или удалён, договор не создаётся и не обновляется; результат элемента содержит outcome=error и code=counterparty_not_linked. Пакет до 500 элементов и 2 МБ; остальные элементы обрабатываются независимо.",
    ),
    "/nomenclature-types": readOperation("Получить виды номенклатуры", "Номенклатура"),
    "/nomenclature-types/sync": syncOperation("Синхронизировать виды номенклатуры", "Номенклатура", "NomenclatureTypeSyncItem"),
    "/units-of-measure": readOperation("Получить единицы измерения", "Номенклатура"),
    "/units-of-measure/sync": syncOperation("Синхронизировать единицы измерения", "Номенклатура", "UnitSyncItem"),
    "/nomenclature": readOperation("Получить номенклатуру", "Номенклатура"),
    "/nomenclature/sync": syncOperation("Синхронизировать номенклатуру", "Номенклатура", "NomenclatureSyncItem"),
    "/currencies": readOperation("Получить валюты", "Валюты и курсы"),
    "/currencies/sync": syncOperation("Синхронизировать валюты", "Валюты и курсы", "CurrencySyncItem"),
    "/exchange-rates": pagedReadOperation("Получить курсы валют", "Валюты и курсы"),
    "/exchange-rates/sync": syncOperation("Синхронизировать курсы валют", "Валюты и курсы", "ExchangeRateSyncItem"),
    "/vat-rates": readOperation("Получить ставки НДС", "Ставки НДС"),
    "/vat-rates/sync": syncOperation("Синхронизировать ставки НДС", "Ставки НДС", "VatRateSyncItem",
      "Ставка передаётся числом в процентах (например, 20). Флаг is_default управляется приложением и из 1С не принимается."),
    "/bases": {
      get: {
        tags: ["Базисы и Цены"],
        summary: "Получить базисы приложения",
        description: "Возвращает базисы, не удалённые в приложении. Идентификатор id — UUID приложения.",
        security: [{ bearerAuth: [] }],
        responses: {
          "200": { description: "Базисы получены" },
          "401": errorResponse("Неверный API-ключ"),
          "405": errorResponse("Метод не поддерживается для этого эндпоинта"),
        },
      },
    },
    "/warehouses": {
      get: {
        tags: ["Склады и СЗ"],
        summary: "Получить склады со связанными базисами",
        description: "Возвращает не удалённые склады, включая локальный ID приложения, Id_1c (если он привязан), тип, ответственного и связанные базисы.",
        security: [{ bearerAuth: [] }],
        responses: {
          "200": { description: "Склады и базисы получены" },
          "401": errorResponse("Неверный API-ключ"),
          "405": errorResponse("Метод не поддерживается для этого эндпоинта"),
        },
      },
    },
    "/warehouses/sync": syncOperation("Синхронизировать склады и СЗ", "Склады и СЗ", "WarehouseSyncItem"),
    "/prices": pagedReadOperation(
      "Получить цены приложения",
      "Базисы и Цены",
      "Постраничная выгрузка цен, не удалённых в приложении. Идентификатор id — UUID приложения; limit от 1 до 500, offset от 0.",
    ),
  },
} as const;
