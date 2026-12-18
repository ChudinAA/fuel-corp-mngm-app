import { eq, and, gte, sql, or, isNull, desc, asc } from "drizzle-orm";
import {
  warehouses,
  warehouseTransactions,
  opt,
  aircraftRefueling,
  movement,
  equipmentTransactions,
  equipmentMovement,
} from "@shared/schema";
import { PRODUCT_TYPE, TRANSACTION_TYPE, SOURCE_TYPE } from "@shared/constants";
import { EquipmentRecalculationService } from "server/modules/warehouses-equipment/services/equipment-recalculation-service";
import { calculateStockMovement, calculateVatStockMovement } from "./stock-transaction-calculations";
import { amountOfVat } from "@shared/vat";
import { WarehouseTransactionService } from "./warehouse-transaction-service";
import { WarehouseVatRateError } from "./warehouse-vat-rate";
import type { VatRateIdentity } from "./warehouse-vat-rate";

type WarehouseCascade = {
  warehouseId: string;
  afterDate: string;
  productType: string;
};

function requireTonneValue(value: unknown, label: string): number {
  if (value === null || value === undefined || value === "") {
    throw new Error(`${label} is missing its authoritative tonne value`);
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new Error(`${label} has an invalid tonne value`);
  }
  return parsed;
}

export class WarehouseRecalculationService {
  private static deferredWarehouseCascades = new WeakMap<
    Set<string>,
    Map<string, WarehouseCascade>
  >();

  static async recalculateAllAffectedTransactions(
    tx: any,
    affectedWarehouses: Array<{
      warehouseId: string;
      afterDate: string;
      productType: string;
    }>,
    updatedById?: string,
    visitedWarehouses?: Set<string>,
    visitedEquipments?: Set<string>,
  ) {
    console.log(
      "  [WarehouseRecalculationService] recalculateAllAffectedTransactions",
    );
    console.log(
      "    Количество затронутых складов:",
      affectedWarehouses.length,
    );

    const visited = visitedWarehouses || new Set<string>();
    const visitedEq = visitedEquipments || new Set<string>();
    this.getDeferredWarehouseCascades(visited);

    for (let i = 0; i < affectedWarehouses.length; i++) {
      const { warehouseId, afterDate, productType } = affectedWarehouses[i];
      const key = `${warehouseId}:${productType}`;

      if (visited.has(key)) {
        console.log(
          `    Склад ${warehouseId} (${productType}) уже обработан, пропускаем`,
        );
        continue;
      }

      console.log(
        `\n    === Пересчет склада ${i + 1} из ${affectedWarehouses.length} ===`,
      );
      console.log("    Warehouse ID:", warehouseId);
      console.log("    After Date:", afterDate);
      console.log("    Product Type:", productType);

      await this.recalculateWarehouseChain(
        tx,
        warehouseId,
        afterDate,
        productType,
        updatedById,
        visited,
        visitedEq,
      );

      console.log(`    ✓ Склад ${i + 1} пересчитан`);
    }

    await this.flushDeferredWarehouseCascades(
      tx,
      updatedById,
      visited,
      visitedEq,
    );

    console.log("\n  ✓ Все затронутые склады пересчитаны");
  }

  private static getDeferredWarehouseCascades(
    visitedWarehouses: Set<string>,
  ): Map<string, WarehouseCascade> {
    let deferred = this.deferredWarehouseCascades.get(visitedWarehouses);
    if (!deferred) {
      deferred = new Map<string, WarehouseCascade>();
      this.deferredWarehouseCascades.set(visitedWarehouses, deferred);
    }
    return deferred;
  }

  private static async flushDeferredWarehouseCascades(
    tx: any,
    updatedById: string | undefined,
    visitedWarehouses: Set<string>,
    visitedEquipments: Set<string>,
  ) {
    // A nested warehouse recalculation must not re-enter an active warehouse.
    // Its caller will drain the deferred work after the active chain unwinds.
    if (visitedWarehouses.size > 0) return;

    const deferred = this.getDeferredWarehouseCascades(visitedWarehouses);
    let replayCount = 0;
    const maxReplays = 100;
    while (deferred.size > 0) {
      if (replayCount >= maxReplays) {
        throw new Error(
          `Warehouse transfer cycle did not stabilize after ${maxReplays} deferred recalculations`,
        );
      }

      const [key, cascade] = deferred.entries().next().value as [
        string,
        WarehouseCascade,
      ];
      deferred.delete(key);
      replayCount++;
      console.log(
        `\n    → Повторный пересчет склада после завершения цикла (${replayCount}): ${cascade.warehouseId}`,
      );
      await this.recalculateWarehouseChain(
        tx,
        cascade.warehouseId,
        cascade.afterDate,
        cascade.productType,
        updatedById,
        visitedWarehouses,
        visitedEquipments,
      );
    }
  }

  private static async recalculateWarehouseChain(
    tx: any,
    warehouseId: string,
    afterDate: string,
    productType: string,
    updatedById?: string,
    visitedWarehouses?: Set<string>,
    visitedEquipments?: Set<string>,
  ) {
    const visited = visitedWarehouses || new Set<string>();
    const key = `${warehouseId}:${productType}`;
    if (visited.has(key)) return;

    visited.add(key);
    try {
      await this.recalculateWarehouseChainInternal(
        tx,
        warehouseId,
        afterDate,
        productType,
        updatedById,
        visited,
        visitedEquipments,
      );
    } finally {
      visited.delete(key);
    }
  }

  private static async recalculateWarehouseChainInternal(
    tx: any,
    warehouseId: string,
    afterDate: string,
    productType: string,
    updatedById?: string,
    visitedWarehouses?: Set<string>,
    visitedEquipments?: Set<string>,
  ) {
    console.log("      [recalculateWarehouseChain] Начало пересчета цепочки");
    const isPvkj = productType === PRODUCT_TYPE.PVKJ;
    const visited = visitedWarehouses || new Set<string>();
    const visitedEq = visitedEquipments || new Set<string>();

    const initialState = await this.getWarehouseStateBeforeDate(
      tx,
      warehouseId,
      afterDate,
      productType,
    );

    console.log("      Начальное состояние до", afterDate, ":", initialState);

    const transactions = await tx
      .select()
      .from(warehouseTransactions)
      .where(
        and(
          eq(warehouseTransactions.warehouseId, warehouseId),
          eq(warehouseTransactions.productType, productType),
          isNull(warehouseTransactions.deletedAt),
          or(
            gte(warehouseTransactions.transactionDate, afterDate),
            and(
              isNull(warehouseTransactions.transactionDate),
              gte(warehouseTransactions.createdAt, afterDate),
            ),
          ),
        ),
      )
      .orderBy(
        asc(
          sql`COALESCE(${warehouseTransactions.transactionDate}, ${warehouseTransactions.createdAt})`,
        ),
        // At the same business timestamp, apply stock checkpoints and inflows
        // before outflows so a simultaneous transfer receipt can fund a sale.
        asc(sql`CASE
          WHEN ${warehouseTransactions.transactionType} = ${TRANSACTION_TYPE.INVENTORY} THEN 0
          WHEN ${warehouseTransactions.transactionType} IN (${TRANSACTION_TYPE.RECEIPT}, ${TRANSACTION_TYPE.TRANSFER_IN}) THEN 1
          ELSE 2
        END`),
        asc(warehouseTransactions.createdAt),
        asc(warehouseTransactions.id),
      );

    console.log("      Найдено транзакций для пересчета:", transactions.length);

    let currentBalance = initialState.balance;
    let currentAverageCost = initialState.averageCost;
    let currentAverageVatPerTonne = initialState.averageVatPerTonne;

    const cascadeRecalculations: Array<{
      warehouseId: string;
      afterDate: string;
      productType: string;
    }> = [];

    const cascadeEquipmentRecalculations: Array<{
      equipmentId: string;
      afterDate: string;
      productType: string;
    }> = [];

    for (let i = 0; i < transactions.length; i++) {
      const transaction = transactions[i];
      console.log(`\n      --- Транзакция ${i + 1}/${transactions.length} ---`);
      console.log("      ID:", transaction.id);
      console.log("      Type:", transaction.transactionType);
      console.log(
        "      Source:",
        transaction.sourceType,
        transaction.sourceId,
      );
      console.log("      TransactionDate:", transaction.transactionDate);
      console.log("      CreatedAt:", transaction.createdAt);

      if (transaction.quantityTonnes == null) {
        throw new Error(
          `Warehouse transaction ${transaction.id} has no authoritative tonne quantity`,
        );
      }
      const signedQuantityTonnes = Number.parseFloat(
        transaction.quantityTonnes,
      );
      if (!Number.isFinite(signedQuantityTonnes)) {
        throw new Error(
          `Warehouse transaction ${transaction.id} has an invalid tonne quantity`,
        );
      }
      const quantity = Math.abs(signedQuantityTonnes);
      const isReceipt =
        transaction.transactionType === TRANSACTION_TYPE.RECEIPT ||
        transaction.transactionType === TRANSACTION_TYPE.TRANSFER_IN;
      const isInventory =
        transaction.transactionType === TRANSACTION_TYPE.INVENTORY;

      console.log(
        "      Quantity:",
        quantity,
        isInventory ? "(инвентаризация — checkpoint)" : isReceipt ? "(приход)" : "(расход)",
      );
      console.log("      До пересчета:", {
        balance: currentBalance,
        averageCost: currentAverageCost,
      });

      let newBalance: number;
      let newAverageCost: number;
      let newSum: number;
      let newPrice: number;
      let newAverageVatPerTonne: number;

      if (isInventory) {
        // Inventory is a checkpoint: its balanceAfter/averageCostAfter are the
        // user-specified target values and must NOT be recalculated from running state.
        // We only update balanceBefore/averageCostBefore to the current running values.
        if (
          transaction.balanceAfterTonnes == null ||
          transaction.averageCostAfterPerTonne == null
        ) {
          throw new Error(
            `Inventory transaction ${transaction.id} is missing tonne checkpoint values`,
          );
        }
        newBalance = Number.parseFloat(transaction.balanceAfterTonnes);
        newAverageCost = Number.parseFloat(
          transaction.averageCostAfterPerTonne,
        );
        newAverageVatPerTonne = Number(transaction.averageVatPerTonneAfter ?? currentAverageVatPerTonne);
        if (!Number.isFinite(newBalance) || !Number.isFinite(newAverageCost)) {
          throw new Error(
            `Inventory transaction ${transaction.id} has invalid tonne checkpoint values`,
          );
        }
        const delta = newBalance - currentBalance;
        newSum = delta * newAverageCost;
        newPrice = newAverageCost;

        console.log(
          "      INVENTORY checkpoint: сохраняем balanceAfter=", newBalance,
          " averageCostAfter=", newAverageCost,
        );

        await tx
          .update(warehouseTransactions)
          .set({
            balanceBeforeTonnes: currentBalance.toFixed(5),
            balanceAfterTonnes: newBalance.toFixed(5),
            averageCostBeforePerTonne: currentAverageCost.toFixed(6),
            sum: newSum.toFixed(2),
            pricePerTonne: newPrice.toFixed(6),
            averageCostAfterPerTonne: newAverageCost.toFixed(6),
            averageVatPerTonneBefore: currentAverageVatPerTonne.toFixed(6),
            averageVatPerTonneAfter: newAverageVatPerTonne.toFixed(6),
            vatPerTonne: Number(transaction.quantityTonnes) > 0
              ? Number(transaction.vatPerTonne ?? 0).toFixed(6)
              : currentAverageVatPerTonne.toFixed(6),
            updatedAt: sql`NOW()`,
            updatedById,
          })
          .where(eq(warehouseTransactions.id, transaction.id));
      } else {
        let incomingCost = 0;
        if (isReceipt) {
          incomingCost = await this.getTransactionIncomingCost(
            tx,
            transaction.sourceType,
            transaction.sourceId,
            quantity,
          );
          console.log("      Incoming cost:", incomingCost);
        }
        const incomingVatPerTonne = isReceipt
          ? await this.getTransactionIncomingVat(tx, transaction, quantity)
          : 0;

        const result = calculateStockMovement(
          { balance: currentBalance, averageCost: currentAverageCost },
          {
            ...transaction,
            quantity: signedQuantityTonnes,
          },
          incomingCost,
        );
        newBalance = result.balance;
        newAverageCost = result.averageCost;
        newSum = result.sum;
        newPrice = result.price;
        const vatResult = calculateVatStockMovement(
          { balance: currentBalance, averageVatPerTonne: currentAverageVatPerTonne },
          { ...transaction, quantity: signedQuantityTonnes },
          incomingVatPerTonne,
        );
        newAverageVatPerTonne = vatResult.averageVatPerTonne;
        const transactionVatPerTonne = isReceipt ? incomingVatPerTonne : currentAverageVatPerTonne;

        console.log("      После пересчета:", {
          balance: newBalance,
          averageCost: newAverageCost,
          sum: newSum,
          price: newPrice,
        });

        await tx
          .update(warehouseTransactions)
          .set({
            balanceBeforeTonnes: currentBalance.toFixed(5),
            balanceAfterTonnes: newBalance.toFixed(5),
            averageCostBeforePerTonne: currentAverageCost.toFixed(6),
            averageCostAfterPerTonne: newAverageCost.toFixed(6),
            sum: newSum.toFixed(2),
            pricePerTonne: newPrice.toFixed(6),
            vatPerTonne: transactionVatPerTonne.toFixed(6),
            averageVatPerTonneBefore: currentAverageVatPerTonne.toFixed(6),
            averageVatPerTonneAfter: newAverageVatPerTonne.toFixed(6),
            updatedAt: sql`NOW()`,
            updatedById,
          })
          .where(eq(warehouseTransactions.id, transaction.id));
      }

      console.log("      ✓ Транзакция обновлена в БД");

      if (transaction.transactionType === TRANSACTION_TYPE.SALE) {
        console.log("      → Обновление связанной сделки (продажа)");
        await this.updateRelatedDeal(
          tx,
          transaction.sourceType,
          transaction.sourceId,
          currentAverageCost,
          currentAverageVatPerTonne,
          updatedById,
        );
      }

      if (
        transaction.sourceType === SOURCE_TYPE.MOVEMENT &&
        transaction.transactionType === TRANSACTION_TYPE.TRANSFER_OUT
      ) {
        // Каскад на склад (warehouse → warehouse через таблицу movement)
        const warehouseCascade = await this.getMovementCascadeInfo(
          tx,
          transaction.sourceId,
          newAverageCost,
          newAverageVatPerTonne,
          quantity,
          visited,
        );

        if (warehouseCascade) {
          cascadeRecalculations.push(warehouseCascade);
        }

        // Каскад на СЗ (warehouse → СЗ через таблицу equipmentMovement)
        const equipmentCascade = await this.getEquipmentMovementCascadeInfo(
          tx,
          transaction.sourceId,
          newAverageCost,
          quantity,
          visitedEq,
          updatedById,
        );

        if (equipmentCascade) {
          cascadeEquipmentRecalculations.push(equipmentCascade);
        }
      }

      currentBalance = newBalance;
      currentAverageCost = newAverageCost;
      currentAverageVatPerTonne = newAverageVatPerTonne;
    }

    console.log("\n      Финальное состояние склада:", {
      balance: currentBalance,
      averageCost: currentAverageCost,
      averageVatPerTonne: currentAverageVatPerTonne,
    });

    const updateData: any = {
      updatedAt: sql`NOW()`,
      updatedById,
    };

    if (isPvkj) {
      updateData.pvkjBalanceTonnes = currentBalance.toFixed(5);
      updateData.pvkjAverageCostPerTonne = currentAverageCost.toFixed(6);
      updateData.pvkjAverageVatPerTonne = currentAverageVatPerTonne.toFixed(6);
    } else {
      updateData.currentBalanceTonnes = currentBalance.toFixed(5);
      updateData.averageCostPerTonne = currentAverageCost.toFixed(6);
      updateData.averageVatPerTonne = currentAverageVatPerTonne.toFixed(6);
    }

    await tx
      .update(warehouses)
      .set(updateData)
      .where(eq(warehouses.id, warehouseId));

    console.log("      ✓ Склад обновлен с финальными значениями");

    // Каскадный пересчёт складов-получателей (warehouse → warehouse)
    for (const cascade of cascadeRecalculations) {
      const cascadeKey = `${cascade.warehouseId}:${cascade.productType}`;
      if (visited.has(cascadeKey)) {
        console.log(
          `      → Каскадный пересчет ${cascade.warehouseId} уже в процессе, пропускаем`,
        );
        continue;
      }

      console.log(
        `\n      → Каскадный пересчет склада-получателя: ${cascade.warehouseId}`,
      );
      await this.recalculateWarehouseChain(
        tx,
        cascade.warehouseId,
        cascade.afterDate,
        cascade.productType,
        updatedById,
        visited,
        visitedEq,
      );
    }

    // Каскадный пересчёт СЗ, получавших топливо с этого склада
    for (const cascade of cascadeEquipmentRecalculations) {
      const eqKey = `${cascade.equipmentId}:${cascade.productType}`;
      if (visitedEq.has(eqKey)) {
        console.log(
          `      → Каскадный пересчет СЗ ${cascade.equipmentId} уже в процессе, пропускаем`,
        );
        continue;
      }
      console.log(
        `\n      → Каскадный пересчет СЗ-получателя: ${cascade.equipmentId}`,
      );
      await EquipmentRecalculationService.recalculateEquipmentFromDate(
        tx,
        cascade.equipmentId,
        cascade.afterDate,
        cascade.productType,
        updatedById,
        visitedEq,
        visited,
      );
    }
  }

  private static async getWarehouseStateBeforeDate(
    tx: any,
    warehouseId: string,
    beforeDate: string,
    productType: string,
  ): Promise<{ balance: number; averageCost: number; averageVatPerTonne: number }> {
    const lastTransaction = await tx
      .select()
      .from(warehouseTransactions)
      .where(
        and(
          eq(warehouseTransactions.warehouseId, warehouseId),
          eq(warehouseTransactions.productType, productType),
          isNull(warehouseTransactions.deletedAt),
          sql`COALESCE(${warehouseTransactions.transactionDate}, ${warehouseTransactions.createdAt}) < ${beforeDate}`,
        ),
      )
      .orderBy(
        desc(
          sql`COALESCE(${warehouseTransactions.transactionDate}, ${warehouseTransactions.createdAt})`,
        ),
        desc(warehouseTransactions.createdAt),
        desc(warehouseTransactions.id),
      )
      .limit(1);

    if (lastTransaction.length > 0) {
      return {
        balance: requireTonneValue(
          lastTransaction[0].balanceAfterTonnes,
          `Transaction ${lastTransaction[0].id} balanceAfterTonnes`,
        ),
        averageCost: requireTonneValue(
          lastTransaction[0].averageCostAfterPerTonne,
          `Transaction ${lastTransaction[0].id} averageCostAfterPerTonne`,
        ),
        averageVatPerTonne: Number(lastTransaction[0].averageVatPerTonneAfter ?? 0),
      };
    }

    return { balance: 0, averageCost: 0, averageVatPerTonne: 0 };
  }

  private static async getTransactionIncomingVat(
    tx: any,
    transaction: typeof warehouseTransactions.$inferSelect,
    _quantityTonnes: number,
  ): Promise<number> {
    if (transaction.sourceType === SOURCE_TYPE.MOVEMENT && transaction.sourceId) {
      const movementRecord = await tx.query.movement.findFirst({
        where: eq(movement.id, transaction.sourceId),
      });
      if (movementRecord?.vatPerTonne != null) {
        const vat = Number(movementRecord.vatPerTonne);
        return Number.isFinite(vat) ? Math.max(0, vat) : 0;
      }
    }
    const stored = Number(transaction.vatPerTonne ?? 0);
    return Number.isFinite(stored) ? Math.max(0, stored) : 0;
  }

  private static async getTransactionIncomingCost(
    tx: any,
    sourceType: string,
    sourceId: string,
    quantityTonnes: number,
  ): Promise<number> {
    if (sourceType === SOURCE_TYPE.MOVEMENT) {
      const movementRecord = await tx.query.movement.findFirst({
        where: eq(movement.id, sourceId),
      });

      if (movementRecord) {
        return parseFloat(movementRecord.totalCost || "0");
      }

      // Перемещение из топливного оборудования может быть пересчитано до того,
      // как обновлена строка исходной транзакции. Берём стоимость из записи
      // перемещения, которую каскад уже обновил.
      const equipmentMovementRecord =
        await tx.query.equipmentMovement.findFirst({
          where: and(
            eq(equipmentMovement.id, sourceId),
            isNull(equipmentMovement.deletedAt),
          ),
        });
      if (equipmentMovementRecord) {
        const totalCost = parseFloat(equipmentMovementRecord.totalCost || "0");
        if (totalCost > 0) return totalCost;
        if (equipmentMovementRecord.costPerTonne != null) {
          const costPerTonne = Number(equipmentMovementRecord.costPerTonne);
          if (Number.isFinite(costPerTonne)) {
            return costPerTonne * quantityTonnes;
          }
        }
      }

      // Запасной путь для старых перемещений без стоимости в записи движения.
      const equipmentTx = await tx.query.equipmentTransactions.findFirst({
        where: and(
          eq(equipmentTransactions.sourceType, SOURCE_TYPE.MOVEMENT),
          eq(equipmentTransactions.sourceId, sourceId),
          eq(
            equipmentTransactions.transactionType,
            TRANSACTION_TYPE.TRANSFER_OUT,
          ),
          isNull(equipmentTransactions.deletedAt),
        ),
      });
      if (equipmentTx) {
        const averageCostPerTonne = requireTonneValue(
          equipmentTx.averageCostAfterPerTonne,
          `Equipment transaction ${equipmentTx.id} averageCostAfterPerTonne`,
        );
        return quantityTonnes * averageCostPerTonne;
      }
    }

    return 0;
  }

  private static async getMovementCascadeInfo(
    tx: any,
    movementId: string,
    newSourceAverageCostPerTonne: number,
    newSourceAverageVatPerTonne: number,
    quantityTonnes: number,
    visitedWarehouses: Set<string>,
  ): Promise<{
    warehouseId: string;
    afterDate: string;
    productType: string;
  } | null> {
    const movementRecord = await tx.query.movement.findFirst({
      where: eq(movement.id, movementId),
    });

    if (
      !movementRecord ||
      !movementRecord.toWarehouseId ||
      !movementRecord.fromWarehouseId
    ) {
      return null;
    }

    const costChanged =
      Math.abs(
        newSourceAverageCostPerTonne -
          requireTonneValue(
            movementRecord.purchasePricePerTonne,
            `Movement ${movementId} purchasePricePerTonne`,
          ),
      ) > 0.0001;
    const vatChanged =
      Math.abs(newSourceAverageVatPerTonne - Number(movementRecord.vatPerTonne ?? 0)) > 0.0001;
    if (costChanged || vatChanged) {
      let sourceVatRate: VatRateIdentity = {
        vatRateId: movementRecord.vatRateId,
        vatRate: movementRecord.vatRate,
      };
      try {
        sourceVatRate = await WarehouseTransactionService.getWarehouseVatRateSnapshot(
          tx,
          movementRecord.fromWarehouseId,
        );
      } catch (error) {
        if (!(error instanceof WarehouseVatRateError)) throw error;
      }
      console.log(
        `        Обновление цены закупки перемещения: ${movementRecord.purchasePricePerTonne} -> ${newSourceAverageCostPerTonne}`,
      );

      const deliveryCost = parseFloat(movementRecord.deliveryCost || "0");
      const storageCost = parseFloat(movementRecord.storageCost || "0");
      const newTotalCost =
        quantityTonnes * newSourceAverageCostPerTonne +
        deliveryCost +
        storageCost;
      const costPerTonne =
        quantityTonnes > 0 ? newTotalCost / quantityTonnes : 0;

      await tx
        .update(movement)
        .set({
          purchasePricePerTonne: newSourceAverageCostPerTonne.toFixed(6),
          totalCost: newTotalCost.toFixed(2),
          costPerTonne: costPerTonne.toFixed(6),
          vatPerTonne: newSourceAverageVatPerTonne.toFixed(6),
          vatRateId: sourceVatRate.vatRateId ?? null,
          vatRate: sourceVatRate.vatRate == null ? null : String(sourceVatRate.vatRate),
          updatedAt: sql`NOW()`,
        })
        .where(eq(movement.id, movementId));

      const destinationTransaction =
        await tx.query.warehouseTransactions.findFirst({
          where: and(
            eq(warehouseTransactions.sourceType, SOURCE_TYPE.MOVEMENT),
            eq(warehouseTransactions.sourceId, movementId),
            eq(warehouseTransactions.warehouseId, movementRecord.toWarehouseId),
            or(
              eq(
                warehouseTransactions.transactionType,
                TRANSACTION_TYPE.RECEIPT,
              ),
              eq(
                warehouseTransactions.transactionType,
                TRANSACTION_TYPE.TRANSFER_IN,
              ),
            ),
            isNull(warehouseTransactions.deletedAt),
          ),
        });

      if (destinationTransaction) {
        await tx.update(warehouseTransactions).set({
          vatRateId: sourceVatRate.vatRateId ?? null,
          vatRate: sourceVatRate.vatRate == null ? null : String(sourceVatRate.vatRate),
          vatPerTonne: newSourceAverageVatPerTonne.toFixed(6),
          updatedAt: sql`NOW()`,
        }).where(eq(warehouseTransactions.id, destinationTransaction.id));
        const txDate =
          destinationTransaction.transactionDate ||
          destinationTransaction.createdAt;
        const cascade = {
          warehouseId: movementRecord.toWarehouseId,
          afterDate: txDate,
          productType: movementRecord.productType || "kerosene",
        };
        const cascadeKey = `${cascade.warehouseId}:${cascade.productType}`;
        if (visitedWarehouses.has(cascadeKey)) {
          console.log(
            `        Склад-получатель ${cascade.warehouseId} уже пересчитывается, отложенный пересчет`,
          );
          const deferred = this.getDeferredWarehouseCascades(visitedWarehouses);
          const pending = deferred.get(cascadeKey);
          if (
            !pending ||
            new Date(cascade.afterDate).getTime() <
              new Date(pending.afterDate).getTime()
          ) {
            deferred.set(cascadeKey, cascade);
          }
          return null;
        }
        return cascade;
      }
    }

    return null;
  }

  /**
   * Обрабатывает каскад для перемещения Склад → СЗ (через таблицу equipmentMovement).
   * Обновляет цену за тонну и totalCost в записи equipmentMovement,
   * и возвращает данные для пересчёта СЗ-получателя.
   */
  private static async getEquipmentMovementCascadeInfo(
    tx: any,
    movementId: string,
    newSourceAverageCostPerTonne: number,
    quantityTonnes: number,
    visitedEquipments: Set<string>,
    updatedById?: string,
  ): Promise<{
    equipmentId: string;
    afterDate: string;
    productType: string;
  } | null> {
    const moveRecord = await tx.query.equipmentMovement.findFirst({
      where: and(
        eq(equipmentMovement.id, movementId),
        isNull(equipmentMovement.deletedAt),
      ),
    });

    if (!moveRecord || !moveRecord.toEquipmentId) {
      return null;
    }

    const newTotalCost = quantityTonnes * newSourceAverageCostPerTonne;

    console.log(
      `        Обновление стоимости перемещения Склад→СЗ: costPerTonne=${newSourceAverageCostPerTonne.toFixed(5)}, totalCost=${newTotalCost.toFixed(2)}`,
    );

    await tx
      .update(equipmentMovement)
      .set({
        costPerTonne: newSourceAverageCostPerTonne.toFixed(6),
        totalCost: newTotalCost.toFixed(2),
        updatedAt: sql`NOW()`,
        updatedById,
      })
      .where(eq(equipmentMovement.id, movementId));

    const eqKey = `${moveRecord.toEquipmentId}:${moveRecord.productType}`;
    if (visitedEquipments.has(eqKey)) {
      console.log(
        `        СЗ-получатель ${moveRecord.toEquipmentId} уже пересчитывается`,
      );
      return null;
    }

    // Находим приходную транзакцию СЗ-получателя
    const destTx = await tx.query.equipmentTransactions.findFirst({
      where: and(
        eq(equipmentTransactions.sourceType, SOURCE_TYPE.MOVEMENT),
        eq(equipmentTransactions.sourceId, movementId),
        eq(equipmentTransactions.equipmentId, moveRecord.toEquipmentId),
        or(
          eq(equipmentTransactions.transactionType, TRANSACTION_TYPE.RECEIPT),
          eq(
            equipmentTransactions.transactionType,
            TRANSACTION_TYPE.TRANSFER_IN,
          ),
        ),
        isNull(equipmentTransactions.deletedAt),
      ),
    });

    if (destTx) {
      const txDate = destTx.transactionDate || destTx.createdAt;
      return {
        equipmentId: moveRecord.toEquipmentId,
        afterDate: txDate,
        productType: moveRecord.productType,
      };
    }

    return null;
  }

  static async updateRelatedDeal(
    tx: any,
    sourceType: string,
    sourceId: string,
    newAverageCostPerTonne: number,
    newAverageVatPerTonne: number,
    updatedById?: string,
  ) {
    console.log("        [updateRelatedDeal]", sourceType, sourceId);
    console.log("        New average cost per tonne:", newAverageCostPerTonne);

    if (sourceType === SOURCE_TYPE.OPT) {
      const deal = await tx.query.opt.findFirst({
        where: eq(opt.id, sourceId),
      });

      if (deal) {
        const quantityTonnes = requireTonneValue(
          deal.quantityTonnes,
          `OPT deal ${deal.id} quantityTonnes`,
        );
        const saleAmount =
          deal.salePricePerTonne != null
            ? quantityTonnes * Number(deal.salePricePerTonne)
            : deal.saleAmount == null
              ? 0
              : Number(deal.saleAmount);
        const deliveryCost = parseFloat(deal.deliveryCost || "0");
        const purchaseAmount = quantityTonnes * newAverageCostPerTonne;
        const purchaseVatAmount = quantityTonnes * newAverageVatPerTonne;
        const saleVatAmount = Number(deal.saleVatAmount ?? amountOfVat(saleAmount, deal.saleVatRate));
        const profit = saleAmount - saleVatAmount -
          (purchaseAmount - purchaseVatAmount) - deliveryCost;

        console.log("        ОПТ сделка до обновления:", {
          purchasePrice: deal.purchasePrice,
          purchaseAmount: deal.purchaseAmount,
          profit: deal.profit,
        });

        console.log("        ОПТ сделка после обновления:", {
          purchasePricePerTonne: newAverageCostPerTonne.toFixed(6),
          purchaseAmount: purchaseAmount.toFixed(2),
          profit: profit.toFixed(2),
        });

        await tx
          .update(opt)
          .set({
            purchasePricePerTonne: newAverageCostPerTonne.toFixed(6),
            purchaseAmount: purchaseAmount.toFixed(2),
            purchaseVatRateId: null,
            purchaseVatRate: null,
            purchaseVatAmount: purchaseVatAmount.toFixed(2),
            profit: profit.toFixed(2),
            purchasePriceModified: true,
            updatedAt: sql`NOW()`,
            updatedById,
          })
          .where(eq(opt.id, sourceId));

        console.log("        ✓ ОПТ сделка обновлена");
      }
    } else if (sourceType === SOURCE_TYPE.REFUELING) {
      const refuel = await tx.query.aircraftRefueling.findFirst({
        where: eq(aircraftRefueling.id, sourceId),
      });

      if (refuel && refuel.productType !== PRODUCT_TYPE.SERVICE) {
        const quantityTonnes = requireTonneValue(
          refuel.quantityTonnes,
          `Refueling ${refuel.id} quantityTonnes`,
        );
        const purchasePricePerTonne = newAverageCostPerTonne;
        const salePricePerTonne =
          refuel.salePricePerTonne != null
            ? Number(refuel.salePricePerTonne)
            : quantityTonnes > 0
              ? Number(refuel.saleAmount || "0") / quantityTonnes
              : 0;
        // Агентское: используем сохранённую итоговую сумму, учитываем флаг включения
        const agentFeeEnabled = refuel.isAgentFeeEnabled !== false; // null/undefined → включено
        const effectiveAgentFee = agentFeeEnabled ? parseFloat(refuel.agentFee || "0") : 0;
        // Прочие услуги: используем сохранённую итоговую сумму, учитываем флаг включения
        const otherServiceEnabled = refuel.isOtherServiceEnabled !== false; // null/undefined → включено
        const effectiveOtherServiceFee = otherServiceEnabled ? parseFloat((refuel as any).otherServiceFee || "0") : 0;
        const purchaseAmount = quantityTonnes * purchasePricePerTonne;
        const purchaseVatAmount = quantityTonnes * newAverageVatPerTonne;
        const isRechargeActive =
          (refuel.isPriceRecharge && refuel.productType === PRODUCT_TYPE.SERVICE) ||
          (refuel.isPvkjRecharge && refuel.productType === PRODUCT_TYPE.PVKJ);
        const effectiveSalePricePerTonne = isRechargeActive
          ? purchasePricePerTonne
          : salePricePerTonne;
        const baseSaleAmount = quantityTonnes * effectiveSalePricePerTonne;
        const saleAmount =
          baseSaleAmount +
          (isRechargeActive
            ? effectiveAgentFee + effectiveOtherServiceFee
            : 0);
        const saleVatAmount = isRechargeActive
          ? purchaseVatAmount
          : Number(refuel.saleVatAmount ?? amountOfVat(baseSaleAmount, refuel.saleVatRate));
        const rawProfit = saleAmount - saleVatAmount -
          (purchaseAmount - purchaseVatAmount) - effectiveAgentFee - effectiveOtherServiceFee;
        const profit = Math.round(Math.abs(rawProfit) * 100) === 0 ? 0 : rawProfit;

        console.log("        Заправка до обновления:", {
          purchasePrice: refuel.purchasePrice,
          purchaseAmount: refuel.purchaseAmount,
          profit: refuel.profit,
        });

        console.log("        Заправка после обновления:", {
          purchasePricePerTonne: purchasePricePerTonne.toFixed(6),
          purchaseAmount: purchaseAmount.toFixed(2),
          profit: profit.toFixed(2),
        });

        await tx
          .update(aircraftRefueling)
          .set({
            purchasePricePerTonne: purchasePricePerTonne.toFixed(6),
            purchaseAmount: purchaseAmount.toFixed(2),
            purchaseVatRateId: null,
            purchaseVatRate: null,
            purchaseVatAmount: purchaseVatAmount.toFixed(2),
            ...(isRechargeActive
              ? {
                  salePricePerTonne: effectiveSalePricePerTonne.toFixed(6),
                  saleAmount: saleAmount.toFixed(2),
                  saleVatRateId: null,
                  saleVatRate: null,
                  saleVatAmount: saleVatAmount.toFixed(2),
                }
              : {}),
            profit: profit.toFixed(2),
            purchasePriceModified: true,
            updatedAt: sql`NOW()`,
            updatedById,
          })
          .where(eq(aircraftRefueling.id, sourceId));

        console.log("        ✓ Заправка обновлена");
      }
    }
  }
}
