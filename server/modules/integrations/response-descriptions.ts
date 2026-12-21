const syncCodeDescriptions: Record<string, string> = {
  ambiguous_inn: "По ИНН найдено несколько записей. Сопоставьте запись вручную в приложении.",
  inn_required_for_create: "Для создания записи требуется ИНН.",
  inn_linked_to_other_id_1c: "ИНН уже связан с другим Id_1c. Проверьте связь записи в приложении.",
  duplicate_id_1c: "Этот Id_1c уже связан с другой записью.",
  duplicate_id_1c_or_unique_field: "Id_1c или другое уникальное поле уже используется другой записью.",
  duplicate_item_in_batch: "В одном пакете несколько записей с одинаковым Id_1c.",
  unsupported_status: "Указано неподдерживаемое значение статуса.",
  delete_for_unknown_entity: "Удаление пропущено: запись с таким Id_1c не найдена.",
  record_linked_to_other_id_1c: "Найденная запись уже связана с другим Id_1c.",
  catalog_record_in_use: "Запись используется другими данными, поэтому удалить её нельзя.",
  unsupported_counterparty_type: "Указан неизвестный тип контрагента.",
  counterparty_not_linked: "Контрагент из 1С не найден или удалён. Сначала синхронизируйте контрагента, затем повторите передачу договора.",
  parent_contract_not_found: "Основной договор не найден. Сначала синхронизируйте его.",
  invalid_parent_contract: "Приложение должно быть связано с основным договором того же контрагента.",
  warehouse_id_used_by_other_type: "Этот Id_1c уже связан с записью другого типа.",
  warehouse_name_requires_manual_link: "Запись с таким названием уже есть. Привяжите её к Id_1c вручную.",
  mobile_tank_requires_manual_base_link: "Свяжите Id_1c мобильного бака с базовым складом (ОП), прежде чем синхронизировать.",
  mobile_tank_requires_base_warehouse: "Для mobile_tank выберите склад с признаком «Базовый склад (ОП)».",
  warehouse_counterparty_mismatch: "Склад уже связан с другим поставщиком. Текущая связь сохранена; проверьте контрагента из 1С.",
  warehouse_counterparty_ambiguous: "Контрагент из 1С связан с несколькими поставщиками. Проверьте связь вручную.",
  warehouse_counterparty_deleted: "Связанный поставщик помечен удалённым. Проверьте его в приложении.",
  warehouse_counterparty_in_use: "Поставщик из 1С уже связан с другим складом.",
  unit_reference_cycle: "Единица измерения не может ссылаться сама на себя.",
  reference_unit_not_found: "Единица пересчёта не найдена. Сначала синхронизируйте её.",
  unit_not_found: "Единица измерения с таким международным сокращением не найдена. Синхронизируйте единицу или заполните её код.",
  ambiguous_unit_international_code: "Международное сокращение связано с несколькими единицами измерения. Исправьте дубли в справочнике.",
  nomenclature_type_not_found: "Вид номенклатуры не найден. Сначала синхронизируйте его.",
  currency_not_found: "Базовая валюта не найдена. Сначала синхронизируйте её.",
  target_currency_not_found: "Целевая валюта не найдена. Сначала синхронизируйте её.",
  same_currency_pair: "Базовая и целевая валюты должны отличаться.",
  database_error: "Не удалось сохранить запись. Повторите запрос позже или обратитесь к администратору.",
};

const errorDescriptions: Record<string, string> = {
  missing_bearer_token: "Для запроса требуется API-ключ в заголовке Authorization: Bearer.",
  invalid_bearer_token: "API-ключ неверен или отозван. Проверьте настройки интеграции.",
  authentication_unavailable: "Не удалось проверить API-ключ из-за временной ошибки. Повторите запрос позже.",
  integration_internal_error: "Не удалось выполнить операцию интеграции. Повторите запрос позже.",
  invalid_payload: "Проверьте структуру запроса, обязательные поля, форматы и ограничения значений.",
  malformed_json: "Тело запроса содержит некорректный JSON. Проверьте синтаксис и повторите запрос.",
  payload_too_large: "Размер тела запроса превышает допустимый предел. Разделите данные на несколько пакетов.",
  export_failed: "Не удалось выгрузить данные. Повторите запрос позже.",
  invalid_pagination: "Проверьте параметры limit и offset: limit должен быть от 1 до 500, offset — неотрицательным.",
  endpoint_not_found: "Эндпоинт интеграции не найден. Проверьте адрес запроса.",
  method_not_allowed: "Этот HTTP-метод не поддерживается для эндпоинта. Используйте один из указанных в allowed_methods.",
};

const outcomeDescriptions: Record<string, string> = {
  created: "Запись создана.",
  updated: "Запись обновлена.",
  deleted: "Запись помечена как удалённая.",
  skipped: "Запись пропущена.",
  conflict: "Не удалось однозначно сопоставить запись. Проверьте данные и связь с Id_1c.",
  error: "Запись не обработана. Проверьте данные и повторите запрос.",
};

export function describeSyncResult<T extends { outcome: string; code?: string }>(result: T): T & { description: string } {
  if (result.code && syncCodeDescriptions[result.code]) {
    return { ...result, description: syncCodeDescriptions[result.code] };
  }

  if (result.outcome === "created") {
    return { ...result, description: "Запись создана и связана с Id_1c." };
  }
  if (result.outcome === "updated" && result.code === "inn") {
    return { ...result, description: "Запись найдена по ИНН, связана с Id_1c и обновлена." };
  }
  if (result.outcome === "updated" && result.code === "id_1c") {
    return { ...result, description: "Запись найдена по Id_1c и обновлена." };
  }
  if (result.outcome === "deleted" && result.code === "inn") {
    return { ...result, description: "Запись найдена по ИНН, связана с Id_1c и помечена как удалённая." };
  }
  if (result.outcome === "deleted" && result.code === "id_1c") {
    return { ...result, description: "Запись найдена по Id_1c и помечена как удалённая." };
  }

  return { ...result, description: outcomeDescriptions[result.outcome] ?? outcomeDescriptions.error };
}

export function describeIntegrationError(code: string, message?: string) {
  return errorDescriptions[code] ?? message ?? "Не удалось обработать запрос интеграции.";
}
