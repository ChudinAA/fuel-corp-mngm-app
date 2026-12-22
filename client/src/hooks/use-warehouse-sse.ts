import { useEffect, useRef } from "react";
import { queryClient } from "@/lib/queryClient";
import { CLIENT_ID } from "@/lib/client-id";
import {
  dashboardWidgetFilterQueryKeysForEntity,
  dashboardWidgetQueryKeysForEntity,
} from "@/pages/dashboard/dashboard-realtime";

interface SSEEventData {
  warehouseId: string;
  productType: string;
}

interface EquipmentSSEEventData {
  equipmentId: string;
  productType: string;
}

interface EntityChangedData {
  entity: string;
}

/**
 * Maps SSE entity name → all queryKeys that client A invalidates on mutation.
 * Must stay in sync with onSuccess handlers in each entity's hook/page.
 *
 * Rules:
 * - Dashboard widget query prefixes are listed beside every entity they depend on.
 * - /api/warehouses balance changes also arrive via warehouse_recalculated
 *   (fired by the background recalculation worker).
 * - /api/warehouses/equipment-map IS included for equipment-movement and refueling
 *   because we want immediate invalidation, not waiting for the worker (up to 5s).
 * - Note: invalidateQueries({ queryKey: ["/api/opt"] }) uses prefix matching and
 *   will match ["/api/opt", filters] etc. — but NOT ["/api/opt/contract-used"]
 *   because that is a different first array element. Hence both are listed.
 */
const ENTITY_QUERY_KEYS: Record<string, string[][]> = {
  opt: [
    ["/api/opt"],
    ["/api/opt/contract-used"],
    ...dashboardWidgetQueryKeysForEntity("opt"),
  ],
  refueling: [
    ["/api/refueling"],
    ["/api/refueling/contract-used"],
    ["/api/warehouses/equipment-map"],
    ...dashboardWidgetQueryKeysForEntity("refueling"),
  ],
  movement: [
    ["/api/movement"],
    ["/api/opt/contract-used"],
    ...dashboardWidgetQueryKeysForEntity("movement"),
  ],
  "exchange-deals": [
    ["/api/exchange-deals"],
    ["/api/exchange-advances"],
    ["/api/exchange-advances/by-seller"],
    ["/api/movement"],
    ...dashboardWidgetQueryKeysForEntity("exchange-deals"),
  ],
  "exchange-advances": [
    ["/api/exchange-advances"],
    ...dashboardWidgetQueryKeysForEntity("exchange-advances"),
  ],
  "refueling-abroad": [
    ["/api/refueling-abroad"],
    ["/api/refueling-abroad/contract-used"],
    ["/api/storage-cards/advances"],
    ["/api/settings/beneficiary"],
    ...dashboardWidgetQueryKeysForEntity("refueling-abroad"),
  ],
  transportation: [
    ["/api/transportation"],
    ...dashboardWidgetQueryKeysForEntity("transportation"),
  ],
  planning: [
    ["/api/planning"],
    ...dashboardWidgetQueryKeysForEntity("planning"),
  ],
  "plan-entries": [
    ["/api/planning"],
    ...dashboardWidgetQueryKeysForEntity("plan-entries"),
  ],
  "equipment-movement": [
    ["/api/equipment-movement"],
    ["/api/warehouses/equipment-map"],
    ["/api/warehouses/lik"],
    ["/api/warehouses-equipment"],
    ...dashboardWidgetQueryKeysForEntity("equipment-movement"),
  ],
  prices: [
    ["/api/prices"],
    ["/api/prices/list"],
    ["/api/prices/find-active"],
    ["/api/storage-cards/advances"],
    ["/api/prices/last-contract-info"],
  ],
  // Warehouse/equipment CRUD (not recalculation — that comes via warehouse_recalculated)
  "warehouses-crud": [
    ["/api/warehouses"],
    // Refueling readiness depends on the warehouse's assigned VAT rate and 1C ID.
    ["/api/refueling"],
    ...dashboardWidgetQueryKeysForEntity("warehouses-crud"),
  ],
  "integration-change-logs": [
    ["/api/admin/integrations/1c/changes"],
  ],
  "integration-request-logs": [
    ["/api/admin/integrations/1c/logs"],
  ],
  "warehouses-equipment-crud": [
    ["/api/warehouses-equipment"],
    ["/api/warehouses/equipment-map"],
    ...dashboardWidgetQueryKeysForEntity("warehouses-equipment-crud"),
  ],
  // Reference directories
  customers: [
    ["/api/customers"],
    ...dashboardWidgetQueryKeysForEntity("customers"),
  ],
  suppliers: [
    ["/api/suppliers"],
    ...dashboardWidgetQueryKeysForEntity("suppliers"),
  ],
  bases: [
    ["/api/bases"],
    ...dashboardWidgetFilterQueryKeysForEntity("bases"),
    ...dashboardWidgetQueryKeysForEntity("bases"),
  ],
  "logistics-directories": [
    ["/api/logistics/carriers"],
    ["/api/logistics/vehicles"],
    ["/api/logistics/drivers"],
    ["/api/logistics/trailers"],
    ["/api/logistics/delivery-locations"],
  ],
  "logistics-plan": [
    ...dashboardWidgetQueryKeysForEntity("logistics-plan"),
  ],
  directories: [
    ["/api/contracts"],
    ["/api/nomenclature"],
    ["/api/nomenclature-types"],
    ["/api/units-of-measure"],
    ["/api/currencies"],
    ["/api/exchange-rates"],
  ],
  "exchange-rates": [
    ["/api/exchange-rates"],
  ],
};

export function useWarehouseSSE(isAuthenticated: boolean) {
  const eventSourceRef = useRef<EventSource | null>(null);

  useEffect(() => {
    if (!isAuthenticated) {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
      return;
    }

    if (eventSourceRef.current) {
      eventSourceRef.current.close();
    }

    const url = `/api/warehouses/sse/events?clientId=${encodeURIComponent(CLIENT_ID)}`;
    const eventSource = new EventSource(url, { withCredentials: true });

    eventSource.onopen = () => {
      console.log("[SSE] Connected");
    };

    // Warehouse recalculation — fired by background worker after balance recompute
    eventSource.addEventListener("warehouse_recalculated", (event) => {
      try {
        const data: SSEEventData = JSON.parse(event.data);
        console.log("[SSE] Warehouse recalculated:", data);

        queryClient.invalidateQueries({ queryKey: ["/api/warehouses", data.warehouseId, "balance"] });
        queryClient.invalidateQueries({ queryKey: ["/api/warehouses", data.warehouseId, "transactions"] });
        queryClient.invalidateQueries({ queryKey: ["/api/warehouses", data.warehouseId] });
        queryClient.invalidateQueries({ queryKey: ["/api/warehouses"] });
        queryClient.invalidateQueries({ queryKey: ["/api/opt"] });
        queryClient.invalidateQueries({ queryKey: ["/api/refueling"] });
        queryClient.invalidateQueries({ queryKey: ["/api/movement"] });
        queryClient.invalidateQueries({ queryKey: ["/api/equipment-movement"] });
        queryClient.invalidateQueries({ queryKey: ["/api/warehouses/equipment-map"] });
        queryClient.invalidateQueries({ queryKey: ["/api/dashboard/widget/warehouse_balances"] });
        queryClient.invalidateQueries({ queryKey: ["/api/dashboard/widget/warehouse_alerts"] });
        queryClient.invalidateQueries({ queryKey: ["/api/dashboard/widget/opt_summary"] });
        queryClient.invalidateQueries({ queryKey: ["/api/dashboard/widget/refueling_summary"] });
        queryClient.invalidateQueries({ queryKey: ["/api/dashboard/widget/profit_month"] });
        queryClient.invalidateQueries({ queryKey: ["/api/dashboard/widget/week_stats"] });
        queryClient.invalidateQueries({ queryKey: ["/api/dashboard/custom-widget-data", "warehouse"] });
        queryClient.invalidateQueries({ queryKey: ["/api/dashboard/custom-widget-data", "planning"] });
      } catch (error) {
        console.error("[SSE] Failed to parse warehouse_recalculated:", error);
      }
    });

    eventSource.addEventListener("equipment_recalculated", (event) => {
      try {
        const data: EquipmentSSEEventData = JSON.parse(event.data);
        console.log("[SSE] Equipment recalculated:", data);

        queryClient.invalidateQueries({ queryKey: ["/api/equipment-movement"] });
        queryClient.invalidateQueries({ queryKey: ["/api/refueling"] });
        queryClient.invalidateQueries({ queryKey: ["/api/warehouses/equipment-map"] });
        queryClient.invalidateQueries({ queryKey: ["/api/warehouses/lik"] });
        queryClient.invalidateQueries({ queryKey: ["/api/warehouses-equipment"] });
        queryClient.invalidateQueries({ queryKey: ["/api/dashboard/widget/warehouse_balances"] });
        queryClient.invalidateQueries({ queryKey: ["/api/dashboard/widget/refueling_summary"] });
        queryClient.invalidateQueries({ queryKey: ["/api/dashboard/widget/profit_month"] });
        queryClient.invalidateQueries({ queryKey: ["/api/dashboard/widget/week_stats"] });
        queryClient.invalidateQueries({ queryKey: ["/api/dashboard/custom-widget-data", "warehouse"] });
      } catch (error) {
        console.error("[SSE] Failed to parse equipment_recalculated:", error);
      }
    });

    // Generic entity change — fired immediately after any mutation
    eventSource.addEventListener("entity_changed", (event) => {
      try {
        const data: EntityChangedData = JSON.parse(event.data);
        console.log("[SSE] Entity changed:", data.entity);

        const keys = ENTITY_QUERY_KEYS[data.entity];
        if (keys) {
          keys.forEach((key) => queryClient.invalidateQueries({ queryKey: key }));
        }
      } catch (error) {
        console.error("[SSE] Failed to parse entity_changed:", error);
      }
    });

    // Auth error — close permanently (session gone)
    eventSource.addEventListener("auth_error", () => {
      console.warn("[SSE] Auth error, closing connection");
      eventSource.close();
      eventSourceRef.current = null;
    });

    // Network/server error — do NOT close; browser auto-reconnects EventSource
    eventSource.onerror = (err) => {
      console.warn("[SSE] Connection error (will auto-reconnect):", err);
    };

    eventSourceRef.current = eventSource;

    return () => {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
    };
  }, [isAuthenticated]);
}
