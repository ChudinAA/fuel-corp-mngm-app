import { EQUIPMENT_TYPE, WAREHOUSE_1C_TYPE } from "@shared/constants";

export type WarehouseSyncTarget = "warehouses";

export function getWarehouseSyncTarget(_warehouseType: string): WarehouseSyncTarget {
  return "warehouses";
}

export function getMobileTankLinkConflict(
  warehouseType: string,
  currentWarehouse?: { equipmentType?: string | null } | null,
): { code: string; message: string } | null {
  if (warehouseType !== WAREHOUSE_1C_TYPE.MOBILE_TANK) return null;
  if (!currentWarehouse) {
    return {
      code: "mobile_tank_requires_manual_base_link",
      message: "Для mobile_tank вручную свяжите ID 1С со складом типа «Базовый склад (ОП)»",
    };
  }
  if (currentWarehouse.equipmentType !== EQUIPMENT_TYPE.LIK) {
    return {
      code: "mobile_tank_requires_base_warehouse",
      message: "Запись mobile_tank связана не с базовым складом; текущую связь оставили без изменений",
    };
  }
  return null;
}

export function canSyncMobileTankOverLegacyEquipmentLink(
  warehouseType: string,
  currentWarehouse?: { equipmentType?: string | null } | null,
): boolean {
  return warehouseType === WAREHOUSE_1C_TYPE.MOBILE_TANK
    && currentWarehouse?.equipmentType === EQUIPMENT_TYPE.LIK;
}
