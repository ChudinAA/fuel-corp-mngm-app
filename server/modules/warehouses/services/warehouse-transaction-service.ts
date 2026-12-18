import { eq, and, gt, sql, isNull, desc, asc, inArray } from "drizzle-orm";
import { movement, warehouses, warehouseTransactions } from "@shared/schema";
import { PRODUCT_TYPE, SOURCE_TYPE, TRANSACTION_TYPE } from "@shared/constants";
import { RecalculationQueueService } from "./recalculation-queue-service";
import { format } from "date-fns";
import { restoreStockMovement } from "./stock-transaction-calculations";
import {
  getWarehouseVatRateMismatchMessage,
  vatRateIdentityKey,
  WarehouseVatRateError,
  type VatRateIdentity,
} from "./warehouse-vat-rate";

type TonneStockState = {
  balanceTonnes: number;
  averageCostPerTonne: number;
  averageVatPerTonne: number;
};

export type VatTransactionSnapshot = {
  vatRateId?: string | null;
  vatRate?: number | string | null;
  vatPerTonne?: number | string | null;
};

function readTonneStockState(
  warehouse: typeof warehouses.$inferSelect,
  isPvkj: boolean,
): TonneStockState {
  const balanceTonnes = isPvkj
    ? warehouse.pvkjBalanceTonnes
    : warehouse.currentBalanceTonnes;
  const averageCostPerTonne = isPvkj
    ? warehouse.pvkjAverageCostPerTonne
    : warehouse.averageCostPerTonne;
  const averageVatPerTonne = isPvkj
    ? warehouse.pvkjAverageVatPerTonne
    : warehouse.averageVatPerTonne;
  if (balanceTonnes == null || averageCostPerTonne == null) {
    throw new Error(
      `Warehouse ${warehouse.id} is missing authoritative tonne stock state`,
    );
  }
  const parsedBalance = Number.parseFloat(balanceTonnes);
  const parsedCost = Number.parseFloat(averageCostPerTonne);
  const parsedVat = Number.parseFloat(String(averageVatPerTonne ?? "0"));
  if (!Number.isFinite(parsedBalance) || !Number.isFinite(parsedCost) || !Number.isFinite(parsedVat)) {
    throw new Error(
      `Warehouse ${warehouse.id} has invalid authoritative tonne stock state`,
    );
  }
  return {
    balanceTonnes: parsedBalance,
    averageCostPerTonne: parsedCost,
    averageVatPerTonne: parsedVat,
  };
}

async function writeTonneStockState(
  tx: any,
  warehouseId: string,
  isPvkj: boolean,
  state: TonneStockState,
  updatedById?: string,
) {
  const balanceTonnes = state.balanceTonnes.toFixed(5);
  await tx
    .update(warehouses)
    .set(
      isPvkj
        ? {
            pvkjBalanceTonnes: balanceTonnes,
            pvkjAverageCostPerTonne: state.averageCostPerTonne.toFixed(6),
            pvkjAverageVatPerTonne: state.averageVatPerTonne.toFixed(6),
            updatedAt: sql`NOW()`,
            updatedById,
          }
        : {
            currentBalanceTonnes: balanceTonnes,
            averageCostPerTonne: state.averageCostPerTonne.toFixed(6),
            averageVatPerTonne: state.averageVatPerTonne.toFixed(6),
            updatedAt: sql`NOW()`,
            updatedById,
          },
    )
    .where(eq(warehouses.id, warehouseId));
}

export class WarehouseTransactionService {
  static async lockWarehouseVatRates(tx: any, warehouseIds: Array<string | null | undefined>) {
    const ids = [...new Set(warehouseIds.filter((id): id is string => Boolean(id)))].sort();
    for (const warehouseId of ids) {
      await tx
        .select({ id: warehouses.id })
        .from(warehouses)
        .where(eq(warehouses.id, warehouseId))
        .for("update");
    }
  }

  private static async getHistoricalVatRate(
    tx: any,
    warehouseId: string,
    visitedWarehouseIds = new Set<string>(),
  ): Promise<VatRateIdentity | null> {
    if (visitedWarehouseIds.has(warehouseId)) return null;
    visitedWarehouseIds.add(warehouseId);
    const rows = await tx
      .select({
        vatRateId: warehouseTransactions.vatRateId,
        vatRate: warehouseTransactions.vatRate,
        vatPerTonne: warehouseTransactions.vatPerTonne,
        sourceType: warehouseTransactions.sourceType,
        sourceId: warehouseTransactions.sourceId,
      })
      .from(warehouseTransactions)
      .where(and(
        eq(warehouseTransactions.warehouseId, warehouseId),
        isNull(warehouseTransactions.deletedAt),
        inArray(warehouseTransactions.transactionType, [
          TRANSACTION_TYPE.RECEIPT,
          TRANSACTION_TYPE.TRANSFER_IN,
        ]),
        sql`CAST(${warehouseTransactions.quantityTonnes} AS NUMERIC) > 0`,
      ));
    const unique = new Map<string, VatRateIdentity>();
    for (const row of rows) {
      let identity: VatRateIdentity = row;
      if (
        row.vatRateId == null &&
        row.vatRate == null &&
        Number(row.vatPerTonne ?? 0) > 0
      ) {
        if (row.sourceType === SOURCE_TYPE.MOVEMENT && row.sourceId) {
          const sourceMovement = await tx.query.movement.findFirst({
            where: eq(movement.id, row.sourceId),
          });
          if (sourceMovement?.vatRateId || sourceMovement?.vatRate != null) {
            identity = {
              vatRateId: sourceMovement.vatRateId,
              vatRate: sourceMovement.vatRate,
            };
          } else if (sourceMovement?.fromWarehouseId) {
            const sourceWarehouse = await tx.query.warehouses.findFirst({
              where: eq(warehouses.id, sourceMovement.fromWarehouseId),
            });
            if (sourceWarehouse?.vatRateAssigned) {
              identity = {
                vatRateId: sourceWarehouse.vatRateId,
                vatRate: sourceWarehouse.vatRate,
              };
            } else {
              const inheritedRate = await this.getHistoricalVatRate(
                tx,
                sourceMovement.fromWarehouseId,
                new Set(visitedWarehouseIds),
              );
              if (inheritedRate) identity = inheritedRate;
            }
          }
        }
        if (identity.vatRateId == null && identity.vatRate == null) {
          throw new WarehouseVatRateError(
            "На складе есть остаток с НДС, но ставку нельзя определить по старым операциям. Новый приход заблокирован, чтобы не смешать ставки.",
          );
        }
      }
      unique.set(vatRateIdentityKey(identity), identity);
    }
    if (unique.size > 1) {
      throw new WarehouseVatRateError(
        "На складе уже обнаружены приходы с разными ставками НДС. Новый приход заблокирован, чтобы не увеличивать смешанный остаток.",
      );
    }
    return unique.values().next().value ?? null;
  }

  static async getWarehouseVatRateSnapshot(
    tx: any,
    warehouseId: string,
  ): Promise<VatRateIdentity> {
    await this.lockWarehouseVatRates(tx, [warehouseId]);
    const warehouse = await tx.query.warehouses.findFirst({
      where: eq(warehouses.id, warehouseId),
    });
    if (!warehouse) throw new Error(`Warehouse ${warehouseId} not found`);
    if (warehouse.vatRateAssigned) {
      return { vatRateId: warehouse.vatRateId, vatRate: warehouse.vatRate };
    }

    const historicalRate = await this.getHistoricalVatRate(tx, warehouseId);
    if (historicalRate) {
      await tx.update(warehouses).set({
        vatRateId: historicalRate.vatRateId ?? null,
        vatRate: historicalRate.vatRate == null ? null : String(historicalRate.vatRate),
        vatRateAssigned: true,
      }).where(eq(warehouses.id, warehouseId));
      return historicalRate;
    }
    if (Number(warehouse.currentBalanceTonnes) > 0 || Number(warehouse.pvkjBalanceTonnes) > 0) {
      if (
        Number(warehouse.averageVatPerTonne) > 0 ||
        Number(warehouse.pvkjAverageVatPerTonne) > 0
      ) {
        throw new WarehouseVatRateError(
          `Не удалось определить ставку НДС для остатка склада «${warehouse.name}». Внутреннее перемещение заблокировано, чтобы не смешать ставки.`,
        );
      }
      await tx.update(warehouses).set({
        vatRateId: null,
        vatRate: null,
        vatRateAssigned: true,
      }).where(eq(warehouses.id, warehouseId));
    }
    return { vatRateId: null, vatRate: null };
  }

  private static async ensureWarehouseVatRate(
    tx: any,
    warehouse: typeof warehouses.$inferSelect,
    incoming: VatRateIdentity,
    updatedById?: string,
  ) {
    if (warehouse.vatRateAssigned) {
      const mismatch = getWarehouseVatRateMismatchMessage(
        warehouse.name,
        { vatRateId: warehouse.vatRateId, vatRate: warehouse.vatRate },
        incoming,
      );
      if (mismatch) throw new WarehouseVatRateError(mismatch);
      return;
    }

    const historicalRate = await this.getHistoricalVatRate(tx, warehouse.id);
    if (historicalRate) {
      const mismatch = getWarehouseVatRateMismatchMessage(
        warehouse.name,
        historicalRate,
        incoming,
      );
      if (mismatch) throw new WarehouseVatRateError(mismatch);
      await tx.update(warehouses).set({
        vatRateId: historicalRate.vatRateId ?? null,
        vatRate: historicalRate.vatRate == null ? null : String(historicalRate.vatRate),
        vatRateAssigned: true,
        updatedAt: sql`NOW()`,
        updatedById,
      }).where(eq(warehouses.id, warehouse.id));
      return;
    }

    if (
      (Number(warehouse.currentBalanceTonnes) > 0 || Number(warehouse.pvkjBalanceTonnes) > 0) &&
      (Number(warehouse.averageVatPerTonne) > 0 || Number(warehouse.pvkjAverageVatPerTonne) > 0)
    ) {
      throw new WarehouseVatRateError(
        `Для склада «${warehouse.name}» есть остаток с НДС, но ставку определить нельзя. Приход заблокирован, чтобы не смешать ставки.`,
      );
    }

    await tx.update(warehouses).set({
      vatRateId: incoming.vatRateId ?? null,
      vatRate: incoming.vatRate == null ? null : String(incoming.vatRate),
      vatRateAssigned: true,
      updatedAt: sql`NOW()`,
      updatedById,
    }).where(eq(warehouses.id, warehouse.id));
  }

  static async getAverageVatPerTonne(tx: any, warehouseId: string, productType: string) {
    const warehouse = await tx.query.warehouses.findFirst({
      where: eq(warehouses.id, warehouseId),
    });
    if (!warehouse) throw new Error(`Warehouse ${warehouseId} not found`);
    return readTonneStockState(warehouse, productType === PRODUCT_TYPE.PVKJ).averageVatPerTonne;
  }

  private static async getLatestTransactionDate(
    tx: any,
    warehouseId: string,
    productType: string
  ): Promise<string | null> {
    const latest = await tx
      .select()
      .from(warehouseTransactions)
      .where(
        and(
          eq(warehouseTransactions.warehouseId, warehouseId),
          eq(warehouseTransactions.productType, productType),
          isNull(warehouseTransactions.deletedAt)
        )
      )
      .orderBy(
        desc(sql`COALESCE(${warehouseTransactions.transactionDate}, ${warehouseTransactions.createdAt})`),
        desc(warehouseTransactions.id)
      )
      .limit(1);

    if (latest.length > 0) {
      return latest[0].transactionDate || latest[0].createdAt;
    }
    return null;
  }

  private static async needsRecalculation(
    tx: any,
    warehouseId: string,
    productType: string,
    dealDate?: string
  ): Promise<boolean> {
    if (!dealDate) return false;
    
    const latestDate = await this.getLatestTransactionDate(tx, warehouseId, productType);
    if (!latestDate) return false;
    
    return new Date(dealDate) < new Date(latestDate);
  }

  static async createTransactionAndUpdateWarehouse(
    tx: any,
    warehouseId: string,
    transactionType: string,
    productType: string,
    sourceType: string,
    sourceId: string,
    quantityTonnes: number,
    totalCost: number,
    createdById?: string,
    dealDate?: string,
    vatSnapshot?: VatTransactionSnapshot,
  ) {
    const isPvkj = productType === PRODUCT_TYPE.PVKJ;

    const isReceipt =
      transactionType === TRANSACTION_TYPE.RECEIPT ||
      transactionType === TRANSACTION_TYPE.TRANSFER_IN;
    if (isReceipt) await this.lockWarehouseVatRates(tx, [warehouseId]);

    const warehouse = await tx.query.warehouses.findFirst({
      where: eq(warehouses.id, warehouseId),
    });

    if (!warehouse) {
      throw new Error(`Warehouse ${warehouseId} not found`);
    }

    if (!Number.isFinite(quantityTonnes) || quantityTonnes < 0) {
      throw new TypeError("Transaction quantity must be a non-negative tonne value");
    }
    const currentStock = readTonneStockState(warehouse, isPvkj);
    const currentBalance = currentStock.balanceTonnes;
    const currentCost = currentStock.averageCostPerTonne;
    const currentVat = currentStock.averageVatPerTonne;
    let newBalance: number;
    let newAverageCost: number;
    let sum: number;
    let price: number;
    const isVatReceipt = isReceipt;
    if (isReceipt) {
      await this.ensureWarehouseVatRate(
        tx,
        warehouse,
        {
          vatRateId: vatSnapshot?.vatRateId ?? null,
          vatRate: vatSnapshot?.vatRate ?? null,
        },
        createdById,
      );
    }
    const transactionVatPerTonne = isVatReceipt
      ? Number(vatSnapshot?.vatPerTonne ?? 0)
      : currentVat;
    if (!Number.isFinite(transactionVatPerTonne) || transactionVatPerTonne < 0) {
      throw new TypeError("VAT per tonne must be a non-negative finite value");
    }

    if (isReceipt) {
      newBalance = currentBalance + quantityTonnes;
      const totalCurrentCost = currentBalance * currentCost;
      newAverageCost =
        newBalance > 0 ? (totalCurrentCost + totalCost) / newBalance : 0;
    } else {
      newBalance = Math.max(0, currentBalance - quantityTonnes);
      newAverageCost = currentCost;
    }
    const newAverageVat = isReceipt
      ? newBalance > 0
        ? (currentBalance * currentVat + quantityTonnes * transactionVatPerTonne) / newBalance
        : 0
      : currentVat;

    await writeTonneStockState(
      tx,
      warehouseId,
      isPvkj,
      { balanceTonnes: newBalance, averageCostPerTonne: newAverageCost, averageVatPerTonne: newAverageVat },
      createdById,
    );

    if (totalCost === 0) {
      sum = quantityTonnes * currentCost;
      price = currentCost;
    } else {
      sum = totalCost;
      price = quantityTonnes > 0 ? totalCost / quantityTonnes : 0;
    }

    const needsRecalc = await this.needsRecalculation(tx, warehouseId, productType, dealDate);
    const txDate = needsRecalc && dealDate ?
      format(new Date(dealDate).setHours(23, 59, 0, 0), "yyyy-MM-dd'T'HH:mm:ss") :
      dealDate

    const [transaction] = await tx
      .insert(warehouseTransactions)
      .values({
        warehouseId,
        transactionType,
        productType,
        sourceType,
        sourceId,
        quantityTonnes: (isReceipt ? quantityTonnes : -quantityTonnes).toFixed(5),
        sum: sum.toString(),
        balanceBeforeTonnes: currentBalance.toFixed(5),
        balanceAfterTonnes: newBalance.toFixed(5),
        averageCostBeforePerTonne: currentCost.toFixed(6),
        averageCostAfterPerTonne: newAverageCost.toFixed(6),
        pricePerTonne: price.toFixed(6),
        vatRateId: isVatReceipt ? vatSnapshot?.vatRateId ?? null : null,
        vatRate: isVatReceipt && vatSnapshot?.vatRate != null ? String(vatSnapshot.vatRate) : null,
        vatPerTonne: transactionVatPerTonne.toFixed(6),
        averageVatPerTonneBefore: currentVat.toFixed(6),
        averageVatPerTonneAfter: newAverageVat.toFixed(6),
        createdById,
        transactionDate: txDate,
      })
      .returning();

    if (needsRecalc && txDate) {
      console.log(`[WarehouseTransactionService] Backdated transaction detected, queuing recalculation for ${warehouseId}`);
      await RecalculationQueueService.addToQueue(
        warehouseId,
        productType,
        txDate,
        createdById,
        1,
        tx,
      );
    }

    return {
      transaction,
      newAverageCostPerTonne: newAverageCost,
      newAverageVatPerTonne: newAverageVat,
      newBalanceTonnes: newBalance,
    };
  }

  static async updateTransactionAndRecalculateWarehouse(
    tx: any,
    transactionId: string,
    warehouseId: string,
    oldQuantityTonnes: number,
    oldTotalCost: number,
    newQuantityTonnes: number,
    newTotalCost: number,
    productType: string,
    updatedById?: string,
    dealDate?: string,
    vatSnapshot?: VatTransactionSnapshot,
  ) {
    const isPvkj = productType === PRODUCT_TYPE.PVKJ;

    const transaction = await tx.query.warehouseTransactions.findFirst({
      where: eq(warehouseTransactions.id, transactionId),
    });

    if (!transaction) {
      throw new Error(`Transaction ${transactionId} not found`);
    }

    const isReceipt =
      transaction.transactionType === TRANSACTION_TYPE.RECEIPT ||
      transaction.transactionType === TRANSACTION_TYPE.TRANSFER_IN;

    if (isReceipt) await this.lockWarehouseVatRates(tx, [warehouseId]);
    const warehouse = await tx.query.warehouses.findFirst({
      where: eq(warehouses.id, warehouseId),
    });

    if (!warehouse) {
      throw new Error(`Warehouse ${warehouseId} not found`);
    }
    if (isReceipt) {
      await this.ensureWarehouseVatRate(
        tx,
        warehouse,
        {
          vatRateId: vatSnapshot?.vatRateId ?? transaction.vatRateId ?? null,
          vatRate: vatSnapshot?.vatRate ?? transaction.vatRate ?? null,
        },
        updatedById,
      );
    }

    if (
      !Number.isFinite(oldQuantityTonnes) ||
      oldQuantityTonnes < 0 ||
      !Number.isFinite(newQuantityTonnes) ||
      newQuantityTonnes < 0
    ) {
      throw new TypeError("Transaction quantities must be non-negative tonne values");
    }
    const currentStock = readTonneStockState(warehouse, isPvkj);
    const currentBalance = currentStock.balanceTonnes;
    const currentCost = currentStock.averageCostPerTonne;
    const currentVat = currentStock.averageVatPerTonne;
    const oldVatPerTonne = Number(transaction.vatPerTonne ?? 0);
    const newVatPerTonne = isReceipt
      ? Number(vatSnapshot?.vatPerTonne ?? transaction.vatPerTonne ?? 0)
      : currentVat;

    let balanceBeforeOldOperation: number;
    let totalCostBeforeOldOperation: number;
    let newBalance: number;
    let newTotalCostInWarehouse: number;
    let newAverageCost: number;
    let sum: number;
    let price: number;
    let newAverageVat: number;

    if (isReceipt) {
      balanceBeforeOldOperation = currentBalance - oldQuantityTonnes;
      totalCostBeforeOldOperation = currentBalance * currentCost - oldTotalCost;

      newBalance = balanceBeforeOldOperation + newQuantityTonnes;
      newTotalCostInWarehouse = totalCostBeforeOldOperation + newTotalCost;
      newAverageCost =
        newBalance > 0 ? newTotalCostInWarehouse / newBalance : 0;
    } else {
      balanceBeforeOldOperation = currentBalance + oldQuantityTonnes;
      totalCostBeforeOldOperation = balanceBeforeOldOperation * currentCost;

      newBalance = Math.max(0, balanceBeforeOldOperation - newQuantityTonnes);
      newTotalCostInWarehouse = totalCostBeforeOldOperation;
      newAverageCost = currentCost;
    }
    if (isReceipt) {
      const vatBeforeOldOperation = currentBalance * currentVat - oldQuantityTonnes * oldVatPerTonne;
      newAverageVat = newBalance > 0
        ? (vatBeforeOldOperation + newQuantityTonnes * newVatPerTonne) / newBalance
        : 0;
    } else {
      newAverageVat = currentVat;
    }

    if (newTotalCost === 0) {
      sum = newQuantityTonnes * currentCost;
      price = currentCost;
    } else {
      sum = newTotalCost;
      price = newQuantityTonnes > 0 ? newTotalCost / newQuantityTonnes : 0;
    }

    await writeTonneStockState(
      tx,
      warehouseId,
      isPvkj,
      { balanceTonnes: newBalance, averageCostPerTonne: newAverageCost, averageVatPerTonne: newAverageVat },
      updatedById,
    );

    const oldTxDate = transaction.transactionDate || transaction.createdAt;

    // Always move transaction date to the new deal date (both forward and backward).
    // Previously only backward moves were applied; forward moves left the transaction
    // on the old date causing warehouse history desync.
    const newEffectiveDate = dealDate
      ? format(new Date(dealDate).setHours(23, 59, 0, 0), "yyyy-MM-dd'T'HH:mm:ss")
      : oldTxDate;

    // Recalculation must start from the EARLIER of old and new dates so that
    // both the day the transaction left and the day it moved to are recalculated.
    const recalcStartDate =
      new Date(newEffectiveDate) <= new Date(oldTxDate) ? newEffectiveDate : oldTxDate;

    const needsRecalc = await this.needsRecalculation(tx, warehouseId, productType, recalcStartDate);
    
    await tx
      .update(warehouseTransactions)
      .set({
        quantityTonnes: (isReceipt ? newQuantityTonnes : -newQuantityTonnes).toFixed(5),
        sum: sum.toString(),
        pricePerTonne: price.toFixed(6),
        balanceAfterTonnes: newBalance.toFixed(5),
        averageCostAfterPerTonne: newAverageCost.toFixed(6),
        vatRateId: isReceipt ? vatSnapshot?.vatRateId ?? transaction.vatRateId : null,
        vatRate: isReceipt
          ? vatSnapshot?.vatRate == null ? transaction.vatRate : String(vatSnapshot.vatRate)
          : null,
        vatPerTonne: newVatPerTonne.toFixed(6),
        averageVatPerTonneBefore: currentVat.toFixed(6),
        averageVatPerTonneAfter: newAverageVat.toFixed(6),
        updatedAt: sql`NOW()`,
        updatedById,
        transactionDate: newEffectiveDate,
      })
      .where(eq(warehouseTransactions.id, transactionId));

    if (needsRecalc) {
      console.log(`[WarehouseTransactionService] Transaction update requires recalculation for ${warehouseId} from ${recalcStartDate}`);
      await RecalculationQueueService.addToQueue(
        warehouseId,
        productType,
        recalcStartDate,
        updatedById,
        1,
        tx,
      );
    }

    return {
      newAverageCostPerTonne: newAverageCost,
      newBalanceTonnes: newBalance,
    };
  }

  /**
   * Updates only the transaction date when a deal's date changes without a quantity change.
   * Enqueues recalculation from the earlier of old and new dates so both days are corrected.
   */
  static async updateTransactionDateAndRecalculate(
    tx: any,
    transactionId: string,
    warehouseId: string,
    productType: string,
    oldDealDate: string,
    newDealDate: string,
    updatedById?: string,
  ) {
    const oldNormalized = format(
      new Date(oldDealDate).setHours(23, 59, 0, 0),
      "yyyy-MM-dd'T'HH:mm:ss",
    );
    const newNormalized = format(
      new Date(newDealDate).setHours(23, 59, 0, 0),
      "yyyy-MM-dd'T'HH:mm:ss",
    );

    if (oldNormalized === newNormalized) {
      // Dates resolve to the same end-of-day timestamp — nothing to do
      return;
    }

    await tx
      .update(warehouseTransactions)
      .set({
        transactionDate: newNormalized,
        updatedAt: sql`NOW()`,
        updatedById,
      })
      .where(eq(warehouseTransactions.id, transactionId));

    // Always recalculate from the earlier of old and new dates
    const recalcStartDate =
      new Date(newNormalized) <= new Date(oldNormalized) ? newNormalized : oldNormalized;

    console.log(
      `[WarehouseTransactionService] Date-only change: tx ${transactionId} moved from ${oldNormalized} to ${newNormalized}, recalc from ${recalcStartDate}`,
    );

    await RecalculationQueueService.addToQueue(
      warehouseId,
      productType,
      recalcStartDate,
      updatedById,
      1,
      tx,
    );
  }

  static async deleteTransactionAndRevertWarehouse(
    tx: any,
    transactionId: string,
    updatedById?: string,
  ) {
    const transaction = await tx.query.warehouseTransactions.findFirst({
      where: eq(warehouseTransactions.id, transactionId),
    });

    if (!transaction) {
      throw new Error(`Transaction ${transactionId} not found`);
    }

    const isPvkj = transaction.productType === PRODUCT_TYPE.PVKJ;

    const warehouse = await tx.query.warehouses.findFirst({
      where: eq(warehouses.id, transaction.warehouseId),
    });

    if (!warehouse) {
      throw new Error(`Warehouse ${transaction.warehouseId} not found`);
    }

    if (transaction.quantityTonnes == null) {
      throw new Error(
        `Warehouse transaction ${transactionId} has no authoritative tonne quantity`,
      );
    }
    const quantityTonnes = Number.parseFloat(transaction.quantityTonnes);
    if (!Number.isFinite(quantityTonnes)) {
      throw new Error(
        `Warehouse transaction ${transactionId} has an invalid tonne quantity`,
      );
    }
    const totalCost = parseFloat(transaction.sum || "0");
    const currentStock = readTonneStockState(warehouse, isPvkj);
    const currentBalance = currentStock.balanceTonnes;
    const currentCost = currentStock.averageCostPerTonne;
    const currentVat = currentStock.averageVatPerTonne;
    const newBalance = Math.max(0, currentBalance - quantityTonnes);
    let newAverageCost = currentCost;

    if (
      transaction.averageCostBeforePerTonne == null ||
      transaction.averageCostAfterPerTonne == null
    ) {
      throw new Error(
        `Warehouse transaction ${transactionId} is missing authoritative tonne rates`,
      );
    }
    const averageCostBeforePerTonne = Number.parseFloat(
      transaction.averageCostBeforePerTonne,
    );
    const averageCostAfterPerTonne = Number.parseFloat(
      transaction.averageCostAfterPerTonne,
    );
    if (averageCostBeforePerTonne !== averageCostAfterPerTonne) {
      const totalCostBeforeRemoval = currentBalance * currentCost;
      const newTotalCost = Math.max(0, totalCostBeforeRemoval - totalCost);
      newAverageCost = newBalance > 0 ? newTotalCost / newBalance : 0;
    }
    const vatPerTonne = Number(transaction.vatPerTonne ?? 0);
    const isReceipt =
      transaction.transactionType === TRANSACTION_TYPE.RECEIPT ||
      transaction.transactionType === TRANSACTION_TYPE.TRANSFER_IN;
    const newAverageVat = isReceipt
      ? newBalance > 0
        ? Math.max(0, currentBalance * currentVat - Math.abs(quantityTonnes) * vatPerTonne) / newBalance
        : 0
      : currentVat;

    await writeTonneStockState(
      tx,
      transaction.warehouseId,
      isPvkj,
      { balanceTonnes: newBalance, averageCostPerTonne: newAverageCost, averageVatPerTonne: newAverageVat },
      updatedById,
    );

    await tx
      .update(warehouseTransactions)
      .set({
        deletedAt: sql`NOW()`,
        deletedById: updatedById,
      })
      .where(eq(warehouseTransactions.id, transactionId));

    const txDate = transaction.transactionDate || transaction.createdAt;
    const needsRecalc = await this.needsRecalculation(
      tx, 
      transaction.warehouseId, 
      transaction.productType || "kerosene", 
      txDate
    );
    
    if (needsRecalc) {
      console.log(`[WarehouseTransactionService] Transaction deletion requires recalculation for ${transaction.warehouseId}`);
      await RecalculationQueueService.addToQueue(
        transaction.warehouseId,
        transaction.productType || "kerosene",
        txDate,
        updatedById,
        1,
        tx,
      );
    }

    return {
      newAverageCostPerTonne: newAverageCost,
      newBalanceTonnes: newBalance,
    };
  }

  static async restoreTransactionAndRecalculateWarehouse(
    tx: any,
    transactionId: string,
    updatedById?: string,
  ) {
    const transaction = await tx.query.warehouseTransactions.findFirst({
      where: eq(warehouseTransactions.id, transactionId),
    });

    if (!transaction) {
      throw new Error(`Transaction ${transactionId} not found`);
    }

    const isPvkj = transaction.productType === PRODUCT_TYPE.PVKJ;

    const warehouse = await tx.query.warehouses.findFirst({
      where: eq(warehouses.id, transaction.warehouseId),
    });

    if (!warehouse) {
      throw new Error(`Warehouse ${transaction.warehouseId} not found`);
    }

    if (transaction.quantityTonnes == null) {
      throw new Error(
        `Warehouse transaction ${transactionId} has no authoritative tonne quantity`,
      );
    }
    const quantityTonnes = Number.parseFloat(transaction.quantityTonnes);
    const totalCost = parseFloat(transaction.sum || "0");
    const currentStock = readTonneStockState(warehouse, isPvkj);
    const currentBalance = currentStock.balanceTonnes;
    const currentCost = currentStock.averageCostPerTonne;
    const currentVat = currentStock.averageVatPerTonne;

    const { balance: newBalance, averageCost: newAverageCost } =
      restoreStockMovement(
        { balance: currentBalance, averageCost: currentCost },
        {
          ...transaction,
          quantity: quantityTonnes,
          averageCostBefore: transaction.averageCostBeforePerTonne,
          averageCostAfter: transaction.averageCostAfterPerTonne,
        },
      );

    await writeTonneStockState(
      tx,
      transaction.warehouseId,
      isPvkj,
      {
        balanceTonnes: newBalance,
        averageCostPerTonne: newAverageCost,
        averageVatPerTonne:
          transaction.quantityTonnes && Number(transaction.quantityTonnes) > 0
            ? newBalance > 0
              ? (currentBalance * currentVat + Number(transaction.quantityTonnes) * Number(transaction.vatPerTonne ?? 0)) / newBalance
              : 0
            : currentVat,
      },
      updatedById,
    );

    await tx
      .update(warehouseTransactions)
      .set({
        deletedAt: null,
        deletedById: null,
      })
      .where(eq(warehouseTransactions.id, transactionId));

    const txDate = transaction.transactionDate || transaction.createdAt;
    const needsRecalc = await this.needsRecalculation(
      tx, 
      transaction.warehouseId, 
      transaction.productType || "kerosene", 
      txDate
    );
    
    if (needsRecalc) {
      console.log(`[WarehouseTransactionService] Transaction restore requires recalculation for ${transaction.warehouseId}`);
      await RecalculationQueueService.addToQueue(
        transaction.warehouseId,
        transaction.productType || "kerosene",
        txDate,
        updatedById,
        1,
        tx,
      );
    }

    return {
      newAverageCostPerTonne: newAverageCost,
      newBalanceTonnes: newBalance,
    };
  }
}
