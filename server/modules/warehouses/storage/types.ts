import { InsertWarehouse, Warehouse } from "@shared/schema";

export interface WarehouseDashboardStat {
  name: string;
  currentTonnes: number;
}

export interface IWarehouseStorage {
  getAllWarehouses(): Promise<Warehouse[]>;
  getWarehouse(id: string): Promise<Warehouse | undefined>;
  createWarehouse(data: InsertWarehouse): Promise<Warehouse>;
  updateWarehouse(
    id: string,
    data: Partial<InsertWarehouse> & { vatRate?: string | null; vatRateAssigned?: boolean },
    options?: { requireVatRateUnassigned?: boolean },
  ): Promise<Warehouse | undefined>;
  deleteWarehouse(id: string): Promise<boolean>;
  getWarehouseTransactions(warehouseId: string): Promise<any[]>;
  getWarehouseBalanceAtDate(warehouseId: string, date: Date, productType: string): Promise<{
    balanceTonnes: string;
    averageCostPerTonne: string;
    averageVatPerTonne: string;
  }>;
  getWarehouseStatsForDashboard(): Promise<WarehouseDashboardStat[]>;
}
