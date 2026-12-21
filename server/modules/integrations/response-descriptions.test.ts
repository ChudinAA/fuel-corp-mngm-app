import assert from "node:assert/strict";
import test from "node:test";
import { describeIntegrationError, describeSyncResult } from "./response-descriptions";

test("counterparty conflict and missing-INN responses have actionable Russian descriptions", () => {
  assert.equal(
    describeSyncResult({ outcome: "conflict", code: "ambiguous_inn" }).description,
    "По ИНН найдено несколько записей. Сопоставьте запись вручную в приложении.",
  );
  assert.equal(
    describeSyncResult({ outcome: "error", code: "inn_required_for_create" }).description,
    "Для создания записи требуется ИНН.",
  );
  assert.equal(
    describeSyncResult({ outcome: "error", code: "counterparty_not_linked" }).description,
    "Контрагент из 1С не найден или удалён. Сначала синхронизируйте контрагента, затем повторите передачу договора.",
  );
});

test("every integration sync outcome receives a Russian description", () => {
  const errors = [
    "ambiguous_inn", "inn_required_for_create", "inn_linked_to_other_id_1c",
    "duplicate_id_1c", "duplicate_id_1c_or_unique_field", "duplicate_item_in_batch",
    "unsupported_status", "delete_for_unknown_entity", "record_linked_to_other_id_1c",
    "warehouse_id_used_by_other_type", "warehouse_name_requires_manual_link",
    "mobile_tank_requires_manual_base_link", "mobile_tank_requires_base_warehouse",
    "warehouse_counterparty_mismatch", "warehouse_counterparty_ambiguous",
    "warehouse_counterparty_deleted", "warehouse_counterparty_in_use",
    "catalog_record_in_use", "unsupported_counterparty_type", "counterparty_not_linked",
    "parent_contract_not_found", "invalid_parent_contract", "unit_reference_cycle",
    "reference_unit_not_found", "unit_not_found", "ambiguous_unit_international_code", "nomenclature_type_not_found",
    "currency_not_found", "target_currency_not_found", "same_currency_pair", "database_error",
  ];
  for (const code of errors) {
    const description = describeSyncResult({ outcome: "error", code }).description;
    assert.match(description, /[А-Яа-яЁё]/, `${code} must have a Russian description`);
  }

  for (const outcome of ["created", "updated", "deleted", "skipped", "conflict", "error"]) {
    const description = describeSyncResult({ outcome }).description;
    assert.match(description, /[А-Яа-яЁё]/, `${outcome} must have a Russian description`);
  }
});

test("known top-level integration errors have user-facing Russian descriptions", () => {
  const codes = [
    "missing_bearer_token", "invalid_bearer_token", "authentication_unavailable",
    "integration_internal_error", "invalid_payload", "export_failed", "invalid_pagination",
    "malformed_json", "payload_too_large", "endpoint_not_found", "method_not_allowed",
  ];
  for (const code of codes) {
    assert.match(describeIntegrationError(code), /[А-Яа-яЁё]/, `${code} must have a Russian description`);
  }
});
