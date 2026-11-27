import { eq, asc, sql, isNull, and, inArray } from "drizzle-orm";
import { db } from "server/db";
import {
  normalizeSupplierBasisPriceRates,
} from "../supplier-basis-price-rates";
import {
  suppliers,
  supplierBases,
  storageCards,
  supplierBasisPrices,
  counterparty1cMappings,
  type Supplier,
  type InsertSupplier,
  type SupplierBasisPrice,
  insertSupplierBasisPriceSchema,
  currencies,
} from "@shared/schema";
import type { ISupplierStorage } from "./types";

export type SupplierBasisPriceInput = {
  basisId: string;
  servicePricePerTonne?: string | number | null;
  pvkjPricePerTonne?: string | number | null;
  agentFeePerTonne?: string | number | null;
  otherServiceType?: string | null;
  otherServiceValue?: string | number | null;
  otherServiceName?: string | null;
  otherServiceQuantity?: string | number | null;
};

function decimalOrNull(value: unknown): string | null {
  return value == null ? null : String(value);
}

export class SupplierStorage implements ISupplierStorage {
  private async loadBasisPrices(supplierIds: string[]): Promise<SupplierBasisPrice[]> {
    if (supplierIds.length === 0) return [];
    return db
      .select()
      .from(supplierBasisPrices)
      .where(inArray(supplierBasisPrices.supplierId, supplierIds))
      .then((rows) => rows);
  }

  async getAllSuppliers(): Promise<Supplier[]> {
    const suppliersList = await db.query.suppliers.findMany({
      where: isNull(suppliers.deletedAt),
      orderBy: (suppliers, { asc }) => [asc(suppliers.name)],
      with: {
        supplierBases: {
          with: {
            base: true,
          },
        },
        warehouse: {
          columns: {
            id: true,
            name: true,
          },
        },
      },
    });

    const allBasisPrices = await this.loadBasisPrices(suppliersList.map((s) => s.id));
    const basisPricesBySupplier = new Map<string, SupplierBasisPrice[]>();
    for (const bp of allBasisPrices) {
      if (!basisPricesBySupplier.has(bp.supplierId)) {
        basisPricesBySupplier.set(bp.supplierId, []);
      }
      basisPricesBySupplier.get(bp.supplierId)!.push(bp);
    }

    const mappingIds = [...new Set(suppliersList.map((supplier) => supplier.integrationMappingId).filter((id): id is string => Boolean(id)))];
    const mappingRows = mappingIds.length
      ? await db.select().from(counterparty1cMappings).where(inArray(counterparty1cMappings.id, mappingIds))
      : [];
    const id1cByMapping = new Map(mappingRows.map((mapping) => [mapping.id, mapping.external1cId]));

    return suppliersList.map((s) => ({
      ...s,
      integration1cId: s.external1cId ?? (s.integrationMappingId ? id1cByMapping.get(s.integrationMappingId) ?? null : null),
      baseIds: s.supplierBases?.map((sb) => sb.baseId) || [],
      basisPrices: basisPricesBySupplier.get(s.id) || [],
    }));
  }

  async getSupplier(id: string): Promise<Supplier | undefined> {
    const supplier = await db.query.suppliers.findFirst({
      where: and(eq(suppliers.id, id), isNull(suppliers.deletedAt)),
      with: {
        supplierBases: {
          with: {
            base: true,
          },
        },
        warehouse: {
          columns: {
            id: true,
            name: true,
          },
        },
      },
    });

    if (!supplier) return undefined;

    const basisPrices = await this.loadBasisPrices([id]);
    const [mapping] = supplier.integrationMappingId
      ? await db.select().from(counterparty1cMappings).where(eq(counterparty1cMappings.id, supplier.integrationMappingId)).limit(1)
      : [];

    return {
      ...supplier,
      integration1cId: supplier.external1cId ?? mapping?.external1cId ?? null,
      baseIds: supplier.supplierBases?.map((sb) => sb.baseId) || [],
      basisPrices,
    } as Supplier;
  }

  async createSupplier(
    data: InsertSupplier & { baseIds?: string[]; basisPrices?: SupplierBasisPriceInput[] },
  ): Promise<Supplier> {
    const { baseIds, basisPrices, ...supplierData } = data;

    // Check for duplicates
    const existing = await db.query.suppliers.findFirst({
      where: and(
        eq(suppliers.name, supplierData.name),
        isNull(suppliers.deletedAt),
      ),
    });

    if (existing) {
      throw new Error("Такая запись уже существует");
    }

    return await db.transaction(async (tx) => {
      // Create supplier
      const [created] = await tx
        .insert(suppliers)
        .values(supplierData)
        .returning();

      // Auto-create storage card for foreign suppliers
      if (created.isForeign && !created.isIntermediary) {
        const defaultCurrency = await tx.query.currencies.findFirst({
          where: eq(currencies.code, "USD"),
        });

        const [card] = await tx
          .insert(storageCards)
          .values({
            name: created.name,
            currency: defaultCurrency?.code,
            currencySymbol: defaultCurrency?.symbol,
            currencyId: defaultCurrency?.id,
            supplierId: created.id,
          })
          .returning();

        // Link card to supplier
        await tx
          .update(suppliers)
          .set({ storageCardId: card.id })
          .where(eq(suppliers.id, created.id));

        created.storageCardId = card.id;
      }

      // Create supplier-base relations
      if (baseIds && baseIds.length > 0) {
        await tx.insert(supplierBases).values(
          baseIds.map((baseId) => ({
            supplierId: created.id,
            baseId,
          })),
        );
      }

      // Create supplier-basis price relations
      if (basisPrices && basisPrices.length > 0) {
        const pricesToInsert = basisPrices
          .filter((bp) => bp.basisId)
          .map((bp) => {
            const parsed = insertSupplierBasisPriceSchema.parse({
              ...bp,
              supplierId: created.id,
            });
            const rates = normalizeSupplierBasisPriceRates(parsed);
            return {
              supplierId: created.id,
              basisId: parsed.basisId,
              servicePricePerTonne: decimalOrNull(rates.servicePricePerTonne),
              pvkjPricePerTonne: decimalOrNull(rates.pvkjPricePerTonne),
              agentFeePerTonne: decimalOrNull(rates.agentFeePerTonne),
              otherServiceType: parsed.otherServiceType || null,
              otherServiceValue: decimalOrNull(parsed.otherServiceValue),
              otherServiceName: parsed.otherServiceName || null,
              otherServiceQuantity: decimalOrNull(parsed.otherServiceQuantity),
            };
          });
        if (pricesToInsert.length > 0) {
          await tx.insert(supplierBasisPrices).values(pricesToInsert);
        }
      }

      return {
        ...created,
        baseIds: baseIds || [],
        basisPrices: [],
      };
    });
  }

  async updateSupplier(
    id: string,
    data: Partial<InsertSupplier> & { baseIds?: string[]; basisPrices?: SupplierBasisPriceInput[] },
  ): Promise<Supplier | undefined> {
    const { baseIds, basisPrices, ...supplierData } = data;

    return await db.transaction(async (tx) => {
      const currentSupplier = await tx.query.suppliers.findFirst({
        where: eq(suppliers.id, id),
      });

      if (!currentSupplier) {
        throw new Error("Такая запись не найдена");
      }

      // Auto-create storage card for foreign suppliers if its empty
      if (
        currentSupplier.storageCardId === null &&
        data.isForeign &&
        !data.isIntermediary
      ) {
        const defaultCurrency = await tx.query.currencies.findFirst({
          where: eq(currencies.code, "USD"),
        });

        const [card] = await tx
          .insert(storageCards)
          .values({
            name: data.name || currentSupplier.name,
            currency: defaultCurrency?.code,
            currencySymbol: defaultCurrency?.symbol,
            currencyId: defaultCurrency?.id,
            supplierId: currentSupplier.id,
          })
          .returning();

        // Link card to supplier
        supplierData.storageCardId = card.id;
      }

      // Update supplier
      const [updated] = await tx
        .update(suppliers)
        .set({
          ...supplierData,
          updatedAt: sql`NOW()`,
        })
        .where(eq(suppliers.id, id))
        .returning();

      if (!updated) return undefined;

      // Update supplier-base relations if baseIds provided
      if (baseIds !== undefined) {
        // Delete existing relations
        await tx.delete(supplierBases).where(eq(supplierBases.supplierId, id));

        // Create new relations
        if (baseIds.length > 0) {
          await tx.insert(supplierBases).values(
            baseIds.map((baseId) => ({
              supplierId: id,
              baseId,
            })),
          );
        }
      }

      // Update supplier-basis price relations if basisPrices provided
      if (basisPrices !== undefined) {
        const currentBasisPrices = await tx
          .select()
          .from(supplierBasisPrices)
          .where(eq(supplierBasisPrices.supplierId, id));
        const currentBasisPricesByBasis = new Map(
          currentBasisPrices.map((price) => [price.basisId, price]),
        );
        await tx.delete(supplierBasisPrices).where(eq(supplierBasisPrices.supplierId, id));
        if (basisPrices.length > 0) {
          const pricesToInsert = basisPrices
            .filter((bp) => bp.basisId)
            .map((bp) => {
              const parsed = insertSupplierBasisPriceSchema.parse({
                ...bp,
                supplierId: id,
              });
              const rates = normalizeSupplierBasisPriceRates(
                parsed,
                currentBasisPricesByBasis.get(parsed.basisId),
              );
              return {
                supplierId: id,
                basisId: parsed.basisId,
                servicePricePerTonne: decimalOrNull(rates.servicePricePerTonne),
                pvkjPricePerTonne: decimalOrNull(rates.pvkjPricePerTonne),
                agentFeePerTonne: decimalOrNull(rates.agentFeePerTonne),
                otherServiceType: parsed.otherServiceType || null,
                otherServiceValue: decimalOrNull(parsed.otherServiceValue),
                otherServiceName: parsed.otherServiceName || null,
                otherServiceQuantity: decimalOrNull(parsed.otherServiceQuantity),
              };
            });
          if (pricesToInsert.length > 0) {
            await tx.insert(supplierBasisPrices).values(pricesToInsert);
          }
        }
      }

      return {
        ...updated,
        baseIds: baseIds || [],
        basisPrices: [],
      };
    });
  }

  async deleteSupplier(id: string, userId?: string): Promise<boolean> {
    const currentSupplier = await db.query.suppliers.findFirst({
      where: eq(suppliers.id, id),
    });

    if (!currentSupplier) {
      throw new Error("Такая запись не найдена");
    }
    // Soft delete
    await db
      .update(suppliers)
      .set({
        deletedAt: sql`NOW()`,
        deletedById: userId,
      })
      .where(eq(suppliers.id, id));

    if (currentSupplier.storageCardId) {
      await db
        .update(storageCards)
        .set({
          deletedAt: sql`NOW()`,
          deletedById: userId,
        })
        .where(eq(storageCards.id, currentSupplier.storageCardId));
    }

    return true;
  }

  async restoreSupplier(id: string, userId?: string, transaction: any = db): Promise<boolean> {
    const currentSupplier = await transaction.query.suppliers.findFirst({
      where: eq(suppliers.id, id),
    });

    if (!currentSupplier) {
      throw new Error("Такая запись не найдена");
    }
    await transaction
      .update(suppliers)
      .set({
        deletedAt: null,
        deletedById: null,
      })
      .where(eq(suppliers.id, id));

    if (currentSupplier.storageCardId) {
      await transaction
        .update(storageCards)
        .set({
          deletedAt: null,
          deletedById: null,
        })
        .where(eq(storageCards.id, currentSupplier.storageCardId));
    }
    return true;
  }
}
