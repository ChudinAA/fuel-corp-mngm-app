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
const dealReadOperation = (operationType?: string) => ({
  get: {
    tags: ["Сделки"],
    summary: operationType
      ? `Получить готовые сделки: ${operationType}`
      : "Получить готовые сделки по ключу операции",
    description: operationType
      ? "Устаревший адрес для совместимости. Предпочтительный вариант — GET /deals с operation_key."
      : "Источник данных — приложение. Возвращаются только сделки, готовые к загрузке и ещё не выгруженные. Элементы содержат operation_key и version, которые нужно передать в POST /deals/status.",
    ...(operationType ? { deprecated: true } : {}),
    security: [{ bearerAuth: [] }],
    parameters: [
      ...(!operationType ? [{
        name: "operation_key",
        in: "query",
        required: true,
        schema: { type: "string", enum: ["opt", "refueling", "lik_refueling", "abroad"] },
      }] : []),
      { name: "limit", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: 500, default: 100 } },
      { name: "offset", in: "query", required: false, schema: { type: "integer", minimum: 0, default: 0 } },
    ],
    responses: {
      "200": { description: "Страница сделок получена; элементы содержат ссылки на справочники 1С, цены без НДС и количество в единице номенклатуры." },
      "400": errorResponse("Параметры страницы не прошли проверку."),
      "401": errorResponse("Неверный API-ключ"),
      "404": errorResponse("Неизвестный тип сделки"),
      "405": errorResponse("Метод не поддерживается для этого эндпоинта"),
    },
  },
});
const dealStatusOperation = (legacy = false) => ({
  post: {
    tags: ["Сделки"],
    summary: legacy
      ? "Обновить статус сделки (устаревший адрес)"
      : "Обновить статус сделки после обработки в 1С",
    description: legacy
      ? "Устаревший адрес сохранён для совместимости. Предпочтительный вариант — POST /deals/status с operation_key и id_web."
      : "Передайте operation_key и id_web. После загрузки укажите status=exported и номер/дату документа 1С. После проведения передайте status=posted. Версия должна совпадать с версией, полученной при GET; проведённая сделка блокируется от редактирования.",
    ...(legacy ? { deprecated: true } : {}),
    security: [{ bearerAuth: [] }],
    ...(legacy ? {
      parameters: [{ name: "dealId", in: "path", required: true, schema: uuid }],
    } : {}),
    requestBody: {
      required: true,
      content: {
        "application/json": {
          schema: {
            type: "object",
            required: legacy
              ? ["status", "version"]
              : ["operation_key", "id_web", "status", "version"],
            properties: {
              ...(!legacy ? {
                operation_key: { type: "string", enum: ["opt", "refueling", "lik_refueling", "abroad"] },
                id_web: uuid,
              } : {}),
              status: { type: "string", enum: ["exported", "posted"] },
              version: { type: "integer", minimum: 0 },
              document_1c: {
                type: "object",
                required: ["number", "date"],
                properties: {
                  number: { type: "string", minLength: 1, maxLength: 120 },
                  date: { type: "string", format: "date" },
                },
              },
            },
          },
        },
      },
    },
    responses: {
      "200": { description: "Статус сделки обновлён" },
      "400": errorResponse("Некорректные данные статуса или документа 1С"),
      "401": errorResponse("Неверный API-ключ"),
      "404": errorResponse("Сделка или тип сделки не найдены"),
      "405": errorResponse("Метод не поддерживается для этого эндпоинта"),
      "409": errorResponse("Версия устарела или статусный переход недопустим"),
    },
  },
});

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
    "/deals/status": dealStatusOperation(),
    "/deals/opt": dealReadOperation("ОПТ"),
    "/deals/refueling": dealReadOperation("Заправка ВС"),
    "/deals/lik_refueling": dealReadOperation("Заправка ВС ОП"),
    "/deals/abroad": dealReadOperation("Заправка ВС Зарубеж"),
    "/deals/opt/{dealId}/status": dealStatusOperation(true),
    "/deals/refueling/{dealId}/status": dealStatusOperation(true),
    "/deals/lik_refueling/{dealId}/status": dealStatusOperation(true),
    "/deals/abroad/{dealId}/status": dealStatusOperation(true),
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
