
import type { SavedReport } from "../../reports/storage/types";

export interface AnalyticsData {
  labels: string[];
  datasets: Array<{
    label: string;
    data: number[];
    backgroundColor?: string;
    borderColor?: string;
  }>;
}

export interface AnalyticsSummary {
  totalRevenue: number;
  totalProfit: number;
  totalVolumeTonnes: number;
  averageMargin: number;
  topSuppliers: Array<{ name: string; volumeTonnes: number; revenue: number }>;
  topBuyers: Array<{ name: string; volumeTonnes: number; revenue: number }>;
  productTypeDistribution: Array<{ type: string; volumeTonnes: number; percentage: number }>;
}

export interface AssistantAnalyticsSummary {
  operationCount?: number;
  totalRevenue?: number;
  totalProfit?: number;
  totalRevenueUsd?: number;
  totalProfitUsd?: number;
  totalVolumeTonnes?: number;
  averageMargin?: number;
  totalAmount?: number;
  averagePricePerTon?: number;
  inflow?: number;
  outflow?: number;
  netCashflow?: number;
  receivedTonnes?: number;
  issuedTonnes?: number;
  netVolumeTonnes?: number;
  plannedIncomeTonnes?: number;
  plannedExpenseTonnes?: number;
  netPlannedTonnes?: number;
  monthCount?: number;
  salesVolumeTonnes?: number;
  totalExpenses?: number;
  netProfit?: number;
}

export interface IAnalyticsStorage {
  getAnalyticsData(
    startDate: string,
    endDate: string,
    module: string,
    groupBy: 'day' | 'week' | 'month'
  ): Promise<AnalyticsData>;
  
  getAnalyticsSummary(
    startDate: string,
    endDate: string,
    module: string
  ): Promise<AnalyticsSummary>;

  getAssistantAnalyticsSummary(
    startDate: string,
    endDate: string,
    module: "opt" | "refueling" | "abroad" | "cashflow" | "warehouse" | "planning" | "budget" | "exchange",
    basisId?: string,
  ): Promise<AssistantAnalyticsSummary>;
  getDashboardSummaryBases(module: "opt" | "refueling"): Promise<Array<{ id: string; name: string }>>;
  
  getSavedAnalytics(userId: string): Promise<SavedReport[]>;
}
