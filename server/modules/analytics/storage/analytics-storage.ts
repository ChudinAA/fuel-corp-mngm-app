
import { eq, desc, sql, and, isNull, gte, lte, lt, between } from "drizzle-orm";
import { db } from "server/db";
import {
  opt, aircraftRefueling, savedReports, suppliers, customers, warehouseTransactions, bases,
  cashflowTransactions, planEntries, budgetIncomeExpense, exchangeDeals,
} from "@shared/schema";
import { refuelingAbroad } from "../../refueling-abroad/entities/refueling-abroad";
import { IAnalyticsStorage, AnalyticsData, AnalyticsSummary, AssistantAnalyticsSummary } from "./types";
import type { SavedReport } from "../../reports/storage/types";
import { optMassTonnesSql } from "../../opt/opt-mass-sql";

const dealMassTonnes = (deal: {
  quantityTonnes: string | null;
}) => {
  const tonnes = Number(deal.quantityTonnes ?? 0);
  return Number.isFinite(tonnes) ? tonnes : 0;
};

export class AnalyticsStorage implements IAnalyticsStorage {
  async getAnalyticsData(
    startDate: string,
    endDate: string,
    module: string,
    groupBy: 'day' | 'week' | 'month'
  ): Promise<AnalyticsData> {
    // Implementation will aggregate data based on module and groupBy parameter
    // This is a placeholder for now
    return {
      labels: [],
      datasets: [],
    };
  }

  async getAnalyticsSummary(
    startDate: string,
    endDate: string,
    module: string
  ): Promise<AnalyticsSummary> {
    if (module === 'opt') {
      return this.getOptAnalyticsSummary(startDate, endDate);
    } else if (module === 'refueling') {
      return this.getRefuelingAnalyticsSummary(startDate, endDate);
    }

    // Default empty summary
    return {
      totalRevenue: 0,
      totalProfit: 0,
      totalVolumeTonnes: 0,
      averageMargin: 0,
      topSuppliers: [],
      topBuyers: [],
      productTypeDistribution: [],
    };
  }

  /**
   * Return only aggregate values approved for the local assistant.
   * This intentionally excludes customer/supplier names and individual records.
   */
  async getAssistantAnalyticsSummary(
    startDate: string,
    endDate: string,
    module: "opt" | "refueling" | "abroad" | "cashflow" | "warehouse" | "planning" | "budget" | "exchange",
    basisId?: string,
  ): Promise<AssistantAnalyticsSummary> {
    const endExclusive = new Date(Date.parse(`${endDate}T00:00:00.000Z`) + 86_400_000)
      .toISOString()
      .slice(0, 10);
    if (module === "cashflow") {
      const start = new Date(`${startDate}T00:00:00.000Z`);
      const end = new Date(`${endExclusive}T00:00:00.000Z`);
      const [row] = await db.select({
        operationCount: sql<number>`COUNT(*)`,
        inflow: sql<string>`COALESCE(SUM(CASE WHEN ${cashflowTransactions.category} = 'income' THEN ABS(CAST(${cashflowTransactions.amount} AS NUMERIC)) ELSE 0 END), 0)::text`,
        outflow: sql<string>`COALESCE(SUM(CASE WHEN ${cashflowTransactions.category} = 'expense' THEN ABS(CAST(${cashflowTransactions.amount} AS NUMERIC)) ELSE 0 END), 0)::text`,
      })
        .from(cashflowTransactions)
        .where(and(
          gte(cashflowTransactions.transactionDate, start),
          lt(cashflowTransactions.transactionDate, end),
          isNull(cashflowTransactions.deletedAt),
        ));
      const inflow = Number(row?.inflow ?? 0);
      const outflow = Number(row?.outflow ?? 0);
      return { operationCount: Number(row?.operationCount ?? 0), inflow, outflow, netCashflow: inflow - outflow };
    }

    if (module === "warehouse") {
      const [row] = await db.select({
        operationCount: sql<number>`COUNT(*)`,
        receivedTonnes: sql<string>`COALESCE(SUM(CASE WHEN CAST(${warehouseTransactions.quantityTonnes} AS NUMERIC) > 0 THEN CAST(${warehouseTransactions.quantityTonnes} AS NUMERIC) ELSE 0 END), 0)::text`,
        issuedTonnes: sql<string>`COALESCE(SUM(CASE WHEN CAST(${warehouseTransactions.quantityTonnes} AS NUMERIC) < 0 THEN ABS(CAST(${warehouseTransactions.quantityTonnes} AS NUMERIC)) ELSE 0 END), 0)::text`,
      })
        .from(warehouseTransactions)
        .where(and(
          gte(warehouseTransactions.transactionDate, startDate),
          lt(warehouseTransactions.transactionDate, endExclusive),
          isNull(warehouseTransactions.deletedAt),
        ));
      const receivedTonnes = Number(row?.receivedTonnes ?? 0);
      const issuedTonnes = Number(row?.issuedTonnes ?? 0);
      return {
        operationCount: Number(row?.operationCount ?? 0),
        receivedTonnes,
        issuedTonnes,
        netVolumeTonnes: receivedTonnes - issuedTonnes,
      };
    }

    if (module === "planning") {
      const [row] = await db.select({
        operationCount: sql<number>`COUNT(*)`,
        plannedIncomeTonnes: sql<string>`COALESCE(SUM(CASE WHEN ${planEntries.type} = 'income' THEN ABS(CAST(${planEntries.volumeTonnes} AS NUMERIC)) ELSE 0 END), 0)::text`,
        plannedExpenseTonnes: sql<string>`COALESCE(SUM(CASE WHEN ${planEntries.type} = 'expense' THEN ABS(CAST(${planEntries.volumeTonnes} AS NUMERIC)) ELSE 0 END), 0)::text`,
      })
        .from(planEntries)
        .where(and(
          gte(planEntries.date, startDate),
          lt(planEntries.date, endExclusive),
          isNull(planEntries.deletedAt),
          isNull(planEntries.scenarioId),
        ));
      const plannedIncomeTonnes = Number(row?.plannedIncomeTonnes ?? 0);
      const plannedExpenseTonnes = Number(row?.plannedExpenseTonnes ?? 0);
      return {
        operationCount: Number(row?.operationCount ?? 0),
        plannedIncomeTonnes,
        plannedExpenseTonnes,
        netPlannedTonnes: plannedIncomeTonnes - plannedExpenseTonnes,
      };
    }

    if (module === "budget") {
      const [row] = await db.select({
        monthCount: sql<number>`COUNT(*)`,
        salesVolumeTonnes: sql<string>`COALESCE(SUM(CAST(${budgetIncomeExpense.salesVolumeTonnes} AS NUMERIC)), 0)::text`,
        totalRevenue: sql<string>`COALESCE(SUM(CAST(NULLIF(${budgetIncomeExpense.salesRevenue}, '') AS NUMERIC)), 0)::text`,
        totalExpenses: sql<string>`COALESCE(SUM(CAST(NULLIF(${budgetIncomeExpense.totalExpenses}, '') AS NUMERIC)), 0)::text`,
        netProfit: sql<string>`COALESCE(SUM(CAST(NULLIF(${budgetIncomeExpense.netProfit}, '') AS NUMERIC)), 0)::text`,
      })
        .from(budgetIncomeExpense)
        .where(and(
          gte(budgetIncomeExpense.budgetMonth, startDate),
          lt(budgetIncomeExpense.budgetMonth, endExclusive),
          isNull(budgetIncomeExpense.deletedAt),
        ));
      return {
        monthCount: Number(row?.monthCount ?? 0),
        salesVolumeTonnes: Number(row?.salesVolumeTonnes ?? 0),
        totalRevenue: Number(row?.totalRevenue ?? 0),
        totalExpenses: Number(row?.totalExpenses ?? 0),
        netProfit: Number(row?.netProfit ?? 0),
      };
    }

    if (module === "exchange") {
      const effectiveWeight = sql`COALESCE(
        NULLIF(CAST(${exchangeDeals.actualWeightTon} AS NUMERIC), 0),
        CAST(${exchangeDeals.weightTon} AS NUMERIC),
        0
      )`;
      const [row] = await db.select({
        operationCount: sql<number>`COUNT(*)`,
        totalVolumeTonnes: sql<string>`COALESCE(SUM(${effectiveWeight}), 0)::text`,
        totalAmount: sql<string>`COALESCE(SUM(
          CAST(${exchangeDeals.pricePerTon} AS NUMERIC) * ${effectiveWeight}
        ), 0)::text`,
      })
        .from(exchangeDeals)
        .where(and(
          gte(exchangeDeals.dealDate, startDate),
          lt(exchangeDeals.dealDate, endExclusive),
          isNull(exchangeDeals.deletedAt),
          sql`COALESCE(${exchangeDeals.isDraft}, false) = false`,
        ));
      const totalVolumeTonnes = Number(row?.totalVolumeTonnes ?? 0);
      const totalAmount = Number(row?.totalAmount ?? 0);
      return {
        operationCount: Number(row?.operationCount ?? 0),
        totalVolumeTonnes,
        totalAmount,
        averagePricePerTon: totalVolumeTonnes > 0 ? totalAmount / totalVolumeTonnes : 0,
      };
    }

    if (module === "abroad") {
      const [row] = await db.select({
        operationCount: sql<number>`COUNT(*)`,
        totalRevenueUsd: sql<string>`COALESCE(SUM(CAST(${refuelingAbroad.saleAmountUsd} AS NUMERIC)), 0)::text`,
        totalProfitUsd: sql<string>`COALESCE(SUM(CAST(${refuelingAbroad.profitUsd} AS NUMERIC)), 0)::text`,
        totalVolumeTonnes: sql<string>`COALESCE(SUM(CAST(${refuelingAbroad.quantityTonnes} AS NUMERIC)), 0)::text`,
      })
        .from(refuelingAbroad)
        .where(and(
          gte(refuelingAbroad.refuelingDate, startDate),
          lt(refuelingAbroad.refuelingDate, endExclusive),
          isNull(refuelingAbroad.deletedAt),
          eq(refuelingAbroad.isDraft, false),
        ));
      const totalRevenueUsd = Number(row?.totalRevenueUsd ?? 0);
      const totalProfitUsd = Number(row?.totalProfitUsd ?? 0);
      return {
        operationCount: Number(row?.operationCount ?? 0),
        totalRevenueUsd,
        totalProfitUsd,
        totalVolumeTonnes: Number(row?.totalVolumeTonnes ?? 0),
        averageMargin: totalRevenueUsd > 0 ? (totalProfitUsd / totalRevenueUsd) * 100 : 0,
      };
    }

    const row = module === "opt"
      ? (await db
          .select({
            operationCount: sql<number>`COUNT(*)`,
            totalRevenue: sql<string>`COALESCE(SUM(CAST(${opt.saleAmount} AS NUMERIC)), 0)::text`,
            totalProfit: sql<string>`COALESCE(SUM(CAST(${opt.profit} AS NUMERIC)), 0)::text`,
            totalVolumeTonnes: sql<string>`COALESCE(SUM(${optMassTonnesSql()}), 0)::text`,
          })
          .from(opt)
          .where(and(
            gte(opt.dealDate, startDate),
            lt(opt.dealDate, endExclusive),
            isNull(opt.deletedAt),
            ...(basisId ? [eq(opt.basisId, basisId)] : []),
          )))[0]
      : (await db
          .select({
            operationCount: sql<number>`COUNT(*)`,
            totalRevenue: sql<string>`COALESCE(SUM(CAST(${aircraftRefueling.saleAmount} AS NUMERIC)), 0)::text`,
            totalProfit: sql<string>`COALESCE(SUM(CAST(${aircraftRefueling.profit} AS NUMERIC)), 0)::text`,
            totalVolumeTonnes: sql<string>`COALESCE(SUM(CAST(${aircraftRefueling.quantityTonnes} AS NUMERIC)), 0)::text`,
          })
          .from(aircraftRefueling)
          .where(and(
            gte(aircraftRefueling.refuelingDate, startDate),
            lt(aircraftRefueling.refuelingDate, endExclusive),
            isNull(aircraftRefueling.deletedAt),
            ...(basisId ? [eq(aircraftRefueling.basisId, basisId)] : []),
          )))[0];

    const totalRevenue = Number(row?.totalRevenue ?? 0);
    const totalProfit = Number(row?.totalProfit ?? 0);
    const totalVolumeTonnes = Number(row?.totalVolumeTonnes ?? 0);

    return {
      operationCount: Number(row?.operationCount ?? 0),
      totalRevenue,
      totalProfit,
      totalVolumeTonnes,
      averageMargin: totalRevenue > 0 ? (totalProfit / totalRevenue) * 100 : 0,
    };
  }

  async getDashboardSummaryBases(module: "opt" | "refueling"): Promise<Array<{ id: string; name: string }>> {
    if (module === "opt") {
      return db.selectDistinct({ id: bases.id, name: bases.name })
        .from(opt)
        .innerJoin(bases, eq(opt.basisId, bases.id))
        .where(and(
          isNull(opt.deletedAt),
          isNull(bases.deletedAt),
          eq(bases.isActive, true),
        ))
        .orderBy(bases.name);
    }

    return db.selectDistinct({ id: bases.id, name: bases.name })
      .from(aircraftRefueling)
      .innerJoin(bases, eq(aircraftRefueling.basisId, bases.id))
      .where(and(
        isNull(aircraftRefueling.deletedAt),
        isNull(bases.deletedAt),
        eq(bases.isActive, true),
      ))
      .orderBy(bases.name);
  }

  private async getOptAnalyticsSummary(
    startDate: string,
    endDate: string
  ): Promise<AnalyticsSummary> {
    const deals = await db.query.opt.findMany({
      where: and(
        gte(opt.dealDate, startDate),
        lte(opt.dealDate, endDate),
        isNull(opt.deletedAt)
      ),
      with: {
        supplier: true,
        buyer: true,
      },
    });

    const totalRevenue = deals.reduce((sum, deal) => sum + parseFloat(deal.saleAmount || '0'), 0);
    const totalProfit = deals.reduce((sum, deal) => sum + parseFloat(deal.profit || '0'), 0);
    const totalVolumeTonnes = deals.reduce((sum, deal) => sum + dealMassTonnes(deal), 0);
    const averageMargin = totalRevenue > 0 ? (totalProfit / totalRevenue) * 100 : 0;

    // Group by suppliers
    const supplierMap = new Map<string, { name: string; volumeTonnes: number; revenue: number }>();
    deals.forEach(deal => {
      const supplierId = deal.supplierId;
      const supplierName = deal.supplier?.name || 'Неизвестно';
      const existing = supplierMap.get(supplierId) || { name: supplierName, volumeTonnes: 0, revenue: 0 };
      existing.volumeTonnes += dealMassTonnes(deal);
      existing.revenue += parseFloat(deal.saleAmount || '0');
      supplierMap.set(supplierId, existing);
    });

    // Group by buyers
    const buyerMap = new Map<string, { name: string; volumeTonnes: number; revenue: number }>();
    deals.forEach(deal => {
      const buyerId = deal.buyerId;
      const buyerName = deal.buyer?.name || 'Неизвестно';
      const existing = buyerMap.get(buyerId) || { name: buyerName, volumeTonnes: 0, revenue: 0 };
      existing.volumeTonnes += dealMassTonnes(deal);
      existing.revenue += parseFloat(deal.saleAmount || '0');
      buyerMap.set(buyerId, existing);
    });

    const topSuppliers = Array.from(supplierMap.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5);

    const topBuyers = Array.from(buyerMap.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5);

    return {
      totalRevenue,
      totalProfit,
      totalVolumeTonnes,
      averageMargin,
      topSuppliers,
      topBuyers,
      productTypeDistribution: [],
    };
  }

  private async getRefuelingAnalyticsSummary(
    startDate: string,
    endDate: string
  ): Promise<AnalyticsSummary> {
    const operations = await db.query.aircraftRefueling.findMany({
      where: and(
        gte(aircraftRefueling.refuelingDate, startDate),
        lte(aircraftRefueling.refuelingDate, endDate),
        isNull(aircraftRefueling.deletedAt)
      ),
      with: {
        supplier: true,
        buyer: true,
      },
    });

    const totalRevenue = operations.reduce((sum, op) => sum + parseFloat(op.saleAmount || '0'), 0);
    const totalProfit = operations.reduce((sum, op) => sum + parseFloat(op.profit || '0'), 0);
    const totalVolumeTonnes = operations.reduce((sum, op) => sum + dealMassTonnes(op), 0);
    const averageMargin = totalRevenue > 0 ? (totalProfit / totalRevenue) * 100 : 0;

    // Product type distribution
    const productTypeMap = new Map<string, number>();
    operations.forEach(op => {
      const existing = productTypeMap.get(op.productType) || 0;
      productTypeMap.set(op.productType, existing + dealMassTonnes(op));
    });

    const productTypeDistribution = Array.from(productTypeMap.entries()).map(([type, volume]) => ({
      type,
      volumeTonnes: volume,
      percentage: totalVolumeTonnes > 0 ? (volume / totalVolumeTonnes) * 100 : 0,
    }));

    return {
      totalRevenue,
      totalProfit,
      totalVolumeTonnes,
      averageMargin,
      topSuppliers: [],
      topBuyers: [],
      productTypeDistribution,
    };
  }

  async getComparativeAnalysis(
    periods: Array<{ startDate: string; endDate: string; label: string }>,
    metrics: string[]
  ): Promise<any> {
    const comparativeData: any = {};

    for (const period of periods) {
      const periodData: any = {};

      if (metrics.includes('sales')) {
        const [optSales] = await db
          .select({
            optVolumeTonnes: sql<string>`COALESCE(SUM(${optMassTonnesSql()}), 0)::text`,
            optRevenue: sql<string>`COALESCE(SUM(CAST(${opt.saleAmount} AS NUMERIC)), 0)`,
          })
          .from(opt)
          .where(
            and(
              gte(opt.dealDate, period.startDate),
              lte(opt.dealDate, period.endDate),
              isNull(opt.deletedAt)
            )
          );

        const [refuelingSales] = await db
          .select({
            refuelingVolumeTonnes: sql<string>`COALESCE(SUM(
              CAST(${aircraftRefueling.quantityTonnes} AS NUMERIC)
            ), 0)::text`,
            refuelingRevenue: sql<string>`COALESCE(SUM(CAST(${aircraftRefueling.saleAmount} AS NUMERIC)), 0)`,
          })
          .from(aircraftRefueling)
          .where(
            and(
              gte(aircraftRefueling.refuelingDate, period.startDate),
              lte(aircraftRefueling.refuelingDate, period.endDate),
              isNull(aircraftRefueling.deletedAt),
            ),
          );

        periodData.sales = { ...optSales, ...refuelingSales };
      }

      if (metrics.includes('profit')) {
        const [optProfit] = await db
          .select({
            optProfit: sql<string>`COALESCE(SUM(CAST(${opt.profit} AS NUMERIC)), 0)`,
          })
          .from(opt)
          .where(
            and(
              gte(opt.dealDate, period.startDate),
              lte(opt.dealDate, period.endDate),
              isNull(opt.deletedAt)
            )
          );

        const [refuelingProfit] = await db
          .select({
            refuelingProfit: sql<string>`COALESCE(SUM(CAST(${aircraftRefueling.profit} AS NUMERIC)), 0)`,
          })
          .from(aircraftRefueling)
          .where(
            and(
              gte(aircraftRefueling.refuelingDate, period.startDate),
              lte(aircraftRefueling.refuelingDate, period.endDate),
              isNull(aircraftRefueling.deletedAt),
            ),
          );

        periodData.profit = { ...optProfit, ...refuelingProfit };
      }

      if (metrics.includes('warehouse')) {
        const [warehouseData] = await db
          .select({
            totalBalanceTonnes: sql<string>`COALESCE(SUM(CAST(${warehouseTransactions.quantityTonnes} AS NUMERIC)), 0)::text`,
          })
          .from(warehouseTransactions)
          .where(isNull(warehouseTransactions.deletedAt));

        periodData.warehouse = warehouseData;
      }

      comparativeData[period.label] = periodData;
    }

    return comparativeData;
  }

  async getSavedAnalytics(userId: string): Promise<SavedReport[]> {
    return db.query.savedReports.findMany({
      where: and(
        eq(savedReports.reportType, 'analytics'),
        isNull(savedReports.deletedAt)
      ),
      orderBy: [desc(savedReports.createdAt)],
      with: {
        createdBy: {
          columns: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
          },
        },
      },
    });
  }
}
