import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  ilike,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "server/db";
import {
  counterpartyContracts,
  contractNomenclature,
  nomenclature,
  nomenclatureTypes,
  unitsOfMeasure,
  vatRates,
  suppliers,
  customers,
  logisticsCarriers,
} from "@shared/schema";

const supplierGroupOwner = alias(suppliers, "contract_supplier_group_owner");
const supplierGroupMember = alias(suppliers, "contract_supplier_group_member");
const customerGroupOwner = alias(customers, "contract_customer_group_owner");
const customerGroupMember = alias(customers, "contract_customer_group_member");
const carrierGroupOwner = alias(logisticsCarriers, "contract_carrier_group_owner");
const carrierGroupMember = alias(logisticsCarriers, "contract_carrier_group_member");

export class CatalogStorage {
  async getVatRates() {
    return db.select().from(vatRates)
      .where(isNull(vatRates.deletedAt))
      .orderBy(asc(vatRates.rate), asc(vatRates.name));
  }

  async getVatRate(id: string) {
    const [row] = await db.select().from(vatRates)
      .where(and(eq(vatRates.id, id), isNull(vatRates.deletedAt)))
      .limit(1);
    return row;
  }

  async updateVatRate(id: string, data: { name?: string; rate?: string; updatedById?: string }) {
    const [row] = await db.update(vatRates)
      .set({ ...data, updatedAt: new Date().toISOString() })
      .where(and(eq(vatRates.id, id), isNull(vatRates.deletedAt)))
      .returning();
    return row;
  }

  async setVatRateDefault(id: string, isDefault: boolean, updatedById?: string) {
    return db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('vat-rate-defaults'))`);
      const [current] = await tx.select().from(vatRates)
        .where(and(eq(vatRates.id, id), isNull(vatRates.deletedAt)))
        .limit(1)
        .for("update");
      if (!current) return undefined;
      if (isDefault) {
        await tx.update(vatRates).set({ isDefault: false })
          .where(and(eq(vatRates.isDefault, true), isNull(vatRates.deletedAt)));
      }
      const [updated] = await tx.update(vatRates).set({
        isDefault,
        updatedAt: new Date().toISOString(),
        updatedById,
      }).where(eq(vatRates.id, id)).returning();
      return updated;
    });
  }

  private async getCounterpartyGroupIds(
    type: "supplier" | "buyer" | "carrier",
    partyId: string,
  ): Promise<string[]> {
    switch (type) {
      case "supplier": {
        const [party] = await db.select({
          id: suppliers.id,
          mappingId: suppliers.integrationMappingId,
        }).from(suppliers).where(eq(suppliers.id, partyId)).limit(1);
        if (!party?.mappingId) return party ? [party.id] : [partyId];
        const members = await db.select({ id: suppliers.id }).from(suppliers)
          .where(eq(suppliers.integrationMappingId, party.mappingId));
        return members.map((member) => member.id);
      }
      case "buyer": {
        const [party] = await db.select({
          id: customers.id,
          mappingId: customers.integrationMappingId,
        }).from(customers).where(eq(customers.id, partyId)).limit(1);
        if (!party?.mappingId) return party ? [party.id] : [partyId];
        const members = await db.select({ id: customers.id }).from(customers)
          .where(eq(customers.integrationMappingId, party.mappingId));
        return members.map((member) => member.id);
      }
      case "carrier": {
        const [party] = await db.select({
          id: logisticsCarriers.id,
          mappingId: logisticsCarriers.integrationMappingId,
        }).from(logisticsCarriers).where(eq(logisticsCarriers.id, partyId)).limit(1);
        if (!party?.mappingId) return party ? [party.id] : [partyId];
        const members = await db.select({ id: logisticsCarriers.id }).from(logisticsCarriers)
          .where(eq(logisticsCarriers.integrationMappingId, party.mappingId));
        return members.map((member) => member.id);
      }
    }
  }

  async counterpartyMatches(
    type: "supplier" | "buyer" | "carrier",
    firstPartyId: string | null | undefined,
    secondPartyId: string | null | undefined,
  ): Promise<boolean> {
    if (!firstPartyId || !secondPartyId) return false;
    if (firstPartyId === secondPartyId) return true;
    const groupIds = await this.getCounterpartyGroupIds(type, firstPartyId);
    return groupIds.length > 1 && groupIds.includes(secondPartyId);
  }

  async getContracts(filters: {
    supplierId?: string;
    buyerId?: string;
    carrierId?: string;
    contractIds?: string[];
  } = {}) {
    if (filters.contractIds && filters.contractIds.length === 0) return [];
    const conditions: any[] = [isNull(counterpartyContracts.deletedAt)];
    if (filters.contractIds) conditions.push(inArray(counterpartyContracts.id, filters.contractIds));
    if (filters.supplierId) {
      const ids = await this.getCounterpartyGroupIds("supplier", filters.supplierId);
      conditions.push(ids.length > 1
        ? inArray(counterpartyContracts.supplierId, ids)
        : eq(counterpartyContracts.supplierId, filters.supplierId));
    }
    if (filters.buyerId) {
      const ids = await this.getCounterpartyGroupIds("buyer", filters.buyerId);
      conditions.push(ids.length > 1
        ? inArray(counterpartyContracts.buyerId, ids)
        : eq(counterpartyContracts.buyerId, filters.buyerId));
    }
    if (filters.carrierId) {
      const ids = await this.getCounterpartyGroupIds("carrier", filters.carrierId);
      conditions.push(ids.length > 1
        ? inArray(counterpartyContracts.carrierId, ids)
        : eq(counterpartyContracts.carrierId, filters.carrierId));
    }

    const rows = await db
      .select()
      .from(counterpartyContracts)
      .where(and(...conditions))
      .orderBy(asc(counterpartyContracts.contractDate), asc(counterpartyContracts.contractNumber));

    const supplierIds = rows.flatMap((row) => row.supplierId ? [row.supplierId] : []);
    const buyerIds = rows.flatMap((row) => row.buyerId ? [row.buyerId] : []);
    const carrierIds = rows.flatMap((row) => row.carrierId ? [row.carrierId] : []);
    const [supplierRows, buyerRows, carrierRows] = await Promise.all([
      supplierIds.length ? db.select({
        id: suppliers.id,
        name: suppliers.name,
        external1cId: suppliers.external1cId,
        mappingId: suppliers.integrationMappingId,
      }).from(suppliers).where(inArray(suppliers.id, [...new Set(supplierIds)])) : [],
      buyerIds.length ? db.select({
        id: customers.id,
        name: customers.name,
        external1cId: customers.external1cId,
        mappingId: customers.integrationMappingId,
      }).from(customers).where(inArray(customers.id, [...new Set(buyerIds)])) : [],
      carrierIds.length ? db.select({
        id: logisticsCarriers.id,
        name: logisticsCarriers.name,
        external1cId: logisticsCarriers.external1cId,
        mappingId: logisticsCarriers.integrationMappingId,
      }).from(logisticsCarriers).where(inArray(logisticsCarriers.id, [...new Set(carrierIds)])) : [],
    ]);
    const partyRows = [
      ...supplierRows.map((row) => ({ ...row, type: "supplier" as const })),
      ...buyerRows.map((row) => ({ ...row, type: "customer" as const })),
      ...carrierRows.map((row) => ({ ...row, type: "carrier" as const })),
    ];
    const partiesById = new Map(partyRows.map((row) => [`${row.type}:${row.id}`, row]));
    const names = new Map(partyRows.map((row) => [row.id, row.name]));
    const supplierMappingIds = [...new Set(supplierRows.flatMap((row) => row.mappingId ? [row.mappingId] : []))];
    const buyerMappingIds = [...new Set(buyerRows.flatMap((row) => row.mappingId ? [row.mappingId] : []))];
    const carrierMappingIds = [...new Set(carrierRows.flatMap((row) => row.mappingId ? [row.mappingId] : []))];
    const [supplierGroupRows, buyerGroupRows, carrierGroupRows] = await Promise.all([
      supplierMappingIds.length ? db.select({
        id: suppliers.id,
        name: suppliers.name,
        mappingId: suppliers.integrationMappingId,
      }).from(suppliers).where(inArray(suppliers.integrationMappingId, supplierMappingIds)).orderBy(asc(suppliers.name)) : [],
      buyerMappingIds.length ? db.select({
        id: customers.id,
        name: customers.name,
        mappingId: customers.integrationMappingId,
      }).from(customers).where(inArray(customers.integrationMappingId, buyerMappingIds)).orderBy(asc(customers.name)) : [],
      carrierMappingIds.length ? db.select({
        id: logisticsCarriers.id,
        name: logisticsCarriers.name,
        mappingId: logisticsCarriers.integrationMappingId,
      }).from(logisticsCarriers).where(inArray(logisticsCarriers.integrationMappingId, carrierMappingIds)).orderBy(asc(logisticsCarriers.name)) : [],
    ]);
    const namesByGroup = new Map<string, string[]>();
    const memberIdsByGroup = new Map<string, string[]>();
    for (const [type, groupRows] of [
      ["supplier", supplierGroupRows],
      ["customer", buyerGroupRows],
      ["carrier", carrierGroupRows],
    ] as const) {
      for (const groupRow of groupRows) {
        if (!groupRow.mappingId) continue;
        const key = `${type}:${groupRow.mappingId}`;
        namesByGroup.set(key, [...(namesByGroup.get(key) ?? []), groupRow.name]);
        memberIdsByGroup.set(key, [...(memberIdsByGroup.get(key) ?? []), groupRow.id]);
      }
    }
    const contractRows = rows.map((contract) => {
      const sharedGroup = (() => {
        const ownerType = contract.supplierId ? "supplier" : contract.buyerId ? "customer" : "carrier";
        const ownerId = contract.supplierId || contract.buyerId || contract.carrierId || "";
        const owner = partiesById.get(`${ownerType}:${ownerId}`);
        const linkedTypeMatches = contract.counterpartyType === ownerType;
        if (
          !owner?.mappingId
          || !linkedTypeMatches
          || contract.counterparty1cId?.toLowerCase() !== owner.external1cId?.toLowerCase()
        ) return undefined;
        const key = `${ownerType}:${owner.mappingId}`;
        const groupNames = namesByGroup.get(key) ?? [];
        const groupMemberIds = memberIdsByGroup.get(key) ?? [];
        return groupNames.length > 1 ? { groupNames, groupMemberIds } : undefined;
      })();
      return {
        ...contract,
        counterpartyName: names.get(contract.supplierId || contract.buyerId || contract.carrierId || "")
          || (contract.counterparty1cId ? "Контрагент из 1С не найден" : ""),
        counterpartyType: contract.supplierId
          ? "supplier"
          : contract.buyerId
            ? "buyer"
            : contract.carrierId
              ? "carrier"
              : contract.counterpartyType === "customer"
                ? "buyer"
                : contract.counterpartyType,
        counterpartyGroupNames: sharedGroup?.groupNames,
        counterpartyGroupMemberIds: sharedGroup?.groupMemberIds,
      };
    });
    const contractIds = rows.map((row) => row.id);
    const selections = contractIds.length ? await db.select({
      contractId: contractNomenclature.contractId,
      nomenclatureId: contractNomenclature.nomenclatureId,
      productType: contractNomenclature.productType,
      isDefault: contractNomenclature.isDefault,
      name: nomenclature.name,
      unitId: nomenclature.unitId,
      unitShortName: unitsOfMeasure.shortName,
      unitInternationalCode: unitsOfMeasure.internationalCode,
    }).from(contractNomenclature)
      .innerJoin(nomenclature, eq(nomenclature.id, contractNomenclature.nomenclatureId))
      .leftJoin(unitsOfMeasure, eq(unitsOfMeasure.id, nomenclature.unitId))
      .where(inArray(contractNomenclature.contractId, contractIds))
      .orderBy(asc(contractNomenclature.productType), asc(nomenclature.name)) : [];
    const selectionsByContract = new Map<string, typeof selections>();
    for (const selection of selections) {
      selectionsByContract.set(selection.contractId, [
        ...(selectionsByContract.get(selection.contractId) ?? []),
        selection,
      ]);
    }
    return contractRows.map((contract) => ({
      ...contract,
      nomenclatureSelections: selectionsByContract.get(contract.id) ?? [],
    }));
  }

  async getContractsPage(filters: {
    limit: number;
    offset: number;
    search?: string;
    recordType?: "all" | "contract" | "appendix";
    partyType?: "all" | "supplier" | "buyer" | "carrier";
    detailsFilter?: "all" | "missing-number" | "missing-date" | "missing-either" | "missing-both";
  }) {
    const conditions: any[] = [isNull(counterpartyContracts.deletedAt)];
    const searchText = filters.search?.trim();

    if (filters.recordType === "contract") {
      conditions.push(isNull(counterpartyContracts.parentContractId));
    } else if (filters.recordType === "appendix") {
      conditions.push(isNotNull(counterpartyContracts.parentContractId));
    }

    const noLocalCounterparty = and(
      isNull(counterpartyContracts.supplierId),
      isNull(counterpartyContracts.buyerId),
      isNull(counterpartyContracts.carrierId),
    );
    if (filters.partyType === "supplier") {
      conditions.push(or(
        isNotNull(counterpartyContracts.supplierId),
        and(noLocalCounterparty, eq(counterpartyContracts.counterpartyType, "supplier")),
      ));
    } else if (filters.partyType === "buyer") {
      conditions.push(or(
        isNotNull(counterpartyContracts.buyerId),
        and(noLocalCounterparty, eq(counterpartyContracts.counterpartyType, "customer")),
      ));
    } else if (filters.partyType === "carrier") {
      conditions.push(or(
        isNotNull(counterpartyContracts.carrierId),
        and(noLocalCounterparty, eq(counterpartyContracts.counterpartyType, "carrier")),
      ));
    }

    const missingNumber = or(
      isNull(counterpartyContracts.contractNumber),
      sql`btrim(${counterpartyContracts.contractNumber}) = ''`,
    );
    const missingDate = isNull(counterpartyContracts.contractDate);
    if (filters.detailsFilter === "missing-number") {
      conditions.push(missingNumber);
    } else if (filters.detailsFilter === "missing-date") {
      conditions.push(missingDate);
    } else if (filters.detailsFilter === "missing-either") {
      conditions.push(or(missingNumber, missingDate));
    } else if (filters.detailsFilter === "missing-both") {
      conditions.push(and(missingNumber, missingDate));
    }

    if (searchText) {
      const pattern = `%${searchText.replace(/[\\%_]/g, "\\$&")}%`;
      const directPartyName = or(
        exists(db.select({ id: suppliers.id }).from(suppliers).where(and(
          eq(suppliers.id, counterpartyContracts.supplierId),
          ilike(suppliers.name, pattern),
        ))),
        exists(db.select({ id: customers.id }).from(customers).where(and(
          eq(customers.id, counterpartyContracts.buyerId),
          ilike(customers.name, pattern),
        ))),
        exists(db.select({ id: logisticsCarriers.id }).from(logisticsCarriers).where(and(
          eq(logisticsCarriers.id, counterpartyContracts.carrierId),
          ilike(logisticsCarriers.name, pattern),
        ))),
      );
      const groupPartyName = or(
        exists(db.select({ id: supplierGroupMember.id })
          .from(supplierGroupMember)
          .innerJoin(supplierGroupOwner, eq(supplierGroupMember.integrationMappingId, supplierGroupOwner.integrationMappingId))
          .where(and(
            eq(supplierGroupOwner.id, counterpartyContracts.supplierId),
            isNotNull(supplierGroupOwner.integrationMappingId),
            eq(counterpartyContracts.counterpartyType, "supplier"),
            sql`lower(${counterpartyContracts.counterparty1cId}::text) = lower(${supplierGroupOwner.external1cId})`,
            ilike(supplierGroupMember.name, pattern),
          ))),
        exists(db.select({ id: customerGroupMember.id })
          .from(customerGroupMember)
          .innerJoin(customerGroupOwner, eq(customerGroupMember.integrationMappingId, customerGroupOwner.integrationMappingId))
          .where(and(
            eq(customerGroupOwner.id, counterpartyContracts.buyerId),
            isNotNull(customerGroupOwner.integrationMappingId),
            eq(counterpartyContracts.counterpartyType, "customer"),
            sql`lower(${counterpartyContracts.counterparty1cId}::text) = lower(${customerGroupOwner.external1cId})`,
            ilike(customerGroupMember.name, pattern),
          ))),
        exists(db.select({ id: carrierGroupMember.id })
          .from(carrierGroupMember)
          .innerJoin(carrierGroupOwner, eq(carrierGroupMember.integrationMappingId, carrierGroupOwner.integrationMappingId))
          .where(and(
            eq(carrierGroupOwner.id, counterpartyContracts.carrierId),
            isNotNull(carrierGroupOwner.integrationMappingId),
            eq(counterpartyContracts.counterpartyType, "carrier"),
            sql`lower(${counterpartyContracts.counterparty1cId}::text) = lower(${carrierGroupOwner.external1cId})`,
            ilike(carrierGroupMember.name, pattern),
          ))),
      );
      conditions.push(or(
        ilike(counterpartyContracts.contractName, pattern),
        ilike(counterpartyContracts.contractNumber, pattern),
        sql`${counterpartyContracts.counterparty1cId}::text ILIKE ${pattern}`,
        directPartyName,
        groupPartyName,
        and(
          isNull(counterpartyContracts.supplierId),
          isNull(counterpartyContracts.buyerId),
          isNull(counterpartyContracts.carrierId),
          isNotNull(counterpartyContracts.counterparty1cId),
          sql`'Контрагент из 1С не найден' ILIKE ${pattern}`,
        ),
      ));
    }

    const where = and(...conditions);
    const [totalResult, pageRows] = await Promise.all([
      db.select({ total: count() }).from(counterpartyContracts).where(where),
      db.select({
        id: counterpartyContracts.id,
        parentContractId: counterpartyContracts.parentContractId,
      }).from(counterpartyContracts)
        .where(where)
        .orderBy(
          asc(counterpartyContracts.contractDate),
          asc(counterpartyContracts.contractNumber),
          asc(counterpartyContracts.id),
        )
        .limit(filters.limit)
        .offset(filters.offset),
    ]);

    const total = totalResult[0]?.total ?? 0;
    const matchingIds = pageRows.map((row) => row.id);
    const matchingIdSet = new Set(matchingIds);
    const contextParentIds = [...new Set(pageRows.flatMap((row) =>
      row.parentContractId && !matchingIdSet.has(row.parentContractId) ? [row.parentContractId] : [],
    ))];
    const parentIds = [...new Set([
      ...contextParentIds,
      ...pageRows.flatMap((row) => !row.parentContractId ? [row.id] : []),
    ])];
    const [records, appendixCounts] = await Promise.all([
      this.getContracts({ contractIds: [...matchingIds, ...contextParentIds] }),
      parentIds.length
        ? db.select({
            parentContractId: counterpartyContracts.parentContractId,
            total: count(),
          }).from(counterpartyContracts)
            .where(and(
              isNull(counterpartyContracts.deletedAt),
              inArray(counterpartyContracts.parentContractId, parentIds),
            ))
            .groupBy(counterpartyContracts.parentContractId)
        : Promise.resolve([]),
    ]);
    const recordsById = new Map(records.map((record) => [record.id, record]));
    const appendixCountByParent = new Map(
      appendixCounts.map((row) => [row.parentContractId, row.total]),
    );
    const data: Array<Record<string, any>> = [];
    const addedContextParents = new Set<string>();

    for (const row of pageRows) {
      if (row.parentContractId && !matchingIdSet.has(row.parentContractId) && !addedContextParents.has(row.parentContractId)) {
        const parent = recordsById.get(row.parentContractId);
        if (parent) {
          data.push({
            ...parent,
            contextOnly: true,
            appendixCount: appendixCountByParent.get(parent.id) ?? 0,
          });
          addedContextParents.add(parent.id);
        }
      }
      const record = recordsById.get(row.id);
      if (record) {
        data.push({
          ...record,
          contextOnly: false,
          appendixCount: appendixCountByParent.get(record.id) ?? 0,
        });
      }
    }

    return {
      data,
      total,
      limit: filters.limit,
      offset: filters.offset,
      matchingCount: pageRows.length,
      hasMore: filters.offset + pageRows.length < total,
    };
  }

  async getContract(id: string) {
    const [row] = await db
      .select()
      .from(counterpartyContracts)
      .where(and(eq(counterpartyContracts.id, id), isNull(counterpartyContracts.deletedAt)))
      .limit(1);
    return row;
  }

  async createContract(data: any) {
    return db.transaction(async (tx) => {
      const owner = this.getOwner(data);
      if (owner) {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('contract-default'), hashtext(${`${owner.type}:${owner.id}`}))`);
      }
      const [row] = await tx.insert(counterpartyContracts).values(data).returning();
      if (owner && data.isDefault) {
        await this.clearOtherContractDefaults(tx, owner, row.id);
      } else if (owner) {
        const active = await tx.select({
          id: counterpartyContracts.id,
          isDefault: counterpartyContracts.isDefault,
        })
          .from(counterpartyContracts)
          .where(and(eq(this.ownerColumn(owner.type), owner.id), isNull(counterpartyContracts.deletedAt)));
        if (active.length === 1 || !active.some((contract) => contract.isDefault)) {
          const [updated] = await tx.update(counterpartyContracts)
            .set({ isDefault: true })
            .where(eq(counterpartyContracts.id, row.id))
            .returning();
          return updated;
        }
      }
      return row;
    });
  }

  async updateContract(id: string, data: any) {
    return db.transaction(async (tx) => {
      const [current] = await tx.select().from(counterpartyContracts)
        .where(and(eq(counterpartyContracts.id, id), isNull(counterpartyContracts.deletedAt)))
        .limit(1).for("update");
      if (!current) return undefined;
      const effective = { ...current, ...data };
      const owner = this.getOwner(effective);
      if (owner) {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('contract-default'), hashtext(${`${owner.type}:${owner.id}`}))`);
      }
      const updateData = { ...data };
      if (owner && data.isDefault === false) {
        const active = await tx.select({ id: counterpartyContracts.id })
          .from(counterpartyContracts)
          .where(and(eq(this.ownerColumn(owner.type), owner.id), isNull(counterpartyContracts.deletedAt)));
        if (active.length <= 1) {
          updateData.isDefault = true;
        } else if (current.isDefault) {
          const otherContracts = await tx.select({
            id: counterpartyContracts.id,
            isDefault: counterpartyContracts.isDefault,
          }).from(counterpartyContracts)
            .where(and(
              eq(this.ownerColumn(owner.type), owner.id),
              ne(counterpartyContracts.id, id),
              isNull(counterpartyContracts.deletedAt),
            ))
            .orderBy(desc(counterpartyContracts.contractDate), desc(counterpartyContracts.createdAt));
          const nextDefault = otherContracts.find((contract: { isDefault: boolean }) => contract.isDefault) ?? otherContracts[0];
          if (nextDefault) {
            await tx.update(counterpartyContracts).set({ isDefault: true })
              .where(eq(counterpartyContracts.id, nextDefault.id));
          }
          updateData.isDefault = false;
        }
      }
      if (owner && updateData.isDefault === true) {
        await this.clearOtherContractDefaults(tx, owner, id);
      }
      const [row] = await tx.update(counterpartyContracts)
        .set({ ...updateData, updatedAt: new Date().toISOString() })
        .where(eq(counterpartyContracts.id, id))
        .returning();
      return row;
    });
  }

  async setContractNomenclature(
    contractId: string,
    selections: Array<{ nomenclatureId: string; productType: string; isDefault: boolean }>,
    userId: string,
  ) {
    return db.transaction(async (tx) => {
      await tx.delete(contractNomenclature).where(eq(contractNomenclature.contractId, contractId));
      if (selections.length) {
        await tx.insert(contractNomenclature).values(selections.map((selection) => ({
          ...selection,
          contractId,
          createdById: userId,
          updatedById: userId,
        })));
      }
      return selections;
    });
  }

  async applyContractNomenclatureTemplate(
    isForeign: boolean,
    selections: Array<{ nomenclatureId: string; productType: string; isDefault: boolean }>,
    userId: string,
  ) {
    const noLocalCounterparty = and(
      isNull(counterpartyContracts.supplierId),
      isNull(counterpartyContracts.buyerId),
      isNull(counterpartyContracts.carrierId),
    );
    const partyForeignCondition = (column: typeof suppliers.isForeign | typeof customers.isForeign) =>
      isForeign ? eq(column, true) : or(eq(column, false), isNull(column));
    const [supplierContracts, buyerContracts, carrierContracts, unlinkedContracts] = await Promise.all([
      db.select({ id: counterpartyContracts.id })
        .from(counterpartyContracts)
        .innerJoin(suppliers, or(
          eq(suppliers.id, counterpartyContracts.supplierId),
          and(
            noLocalCounterparty,
            eq(counterpartyContracts.counterpartyType, "supplier"),
            sql`lower(${suppliers.external1cId}) = lower(${counterpartyContracts.counterparty1cId}::text)`,
          ),
        ))
        .where(and(
          partyForeignCondition(suppliers.isForeign),
          isNull(suppliers.deletedAt),
          isNull(counterpartyContracts.deletedAt),
        )),
      db.select({ id: counterpartyContracts.id })
        .from(counterpartyContracts)
        .innerJoin(customers, or(
          eq(customers.id, counterpartyContracts.buyerId),
          and(
            noLocalCounterparty,
            eq(counterpartyContracts.counterpartyType, "customer"),
            sql`lower(${customers.external1cId}) = lower(${counterpartyContracts.counterparty1cId}::text)`,
          ),
        ))
        .where(and(
          partyForeignCondition(customers.isForeign),
          isNull(customers.deletedAt),
          isNull(counterpartyContracts.deletedAt),
        )),
      isForeign
        ? Promise.resolve([])
        : db.select({ id: counterpartyContracts.id })
          .from(counterpartyContracts)
          .leftJoin(logisticsCarriers, eq(logisticsCarriers.id, counterpartyContracts.carrierId))
          .where(and(
            isNull(counterpartyContracts.deletedAt),
            or(
              and(
                isNotNull(counterpartyContracts.carrierId),
                isNull(logisticsCarriers.deletedAt),
              ),
              and(
                noLocalCounterparty,
                eq(counterpartyContracts.counterpartyType, "carrier"),
              ),
            ),
          )),
      db.select({
        id: counterpartyContracts.id,
        counterpartyType: counterpartyContracts.counterpartyType,
      })
        .from(counterpartyContracts)
        .where(and(
          noLocalCounterparty,
          isNotNull(counterpartyContracts.counterparty1cId),
          inArray(counterpartyContracts.counterpartyType, ["supplier", "customer"]),
          isNull(counterpartyContracts.deletedAt),
        )),
    ]);
    const ids = [...new Set([
      ...supplierContracts,
      ...buyerContracts,
      ...carrierContracts,
    ].map((row) => row.id))];
    const classifiedUnlinkedIds = new Set([...supplierContracts, ...buyerContracts].map((row) => row.id));
    const unclassifiedContracts = unlinkedContracts.filter((row) => !classifiedUnlinkedIds.has(row.id)).length;
    if (!ids.length) return { updatedContracts: 0, unclassifiedContracts };
    await db.transaction(async (tx) => {
      await tx.delete(contractNomenclature).where(inArray(contractNomenclature.contractId, ids));
      if (selections.length) {
        const rows = ids.flatMap((contractId) => selections.map((selection) => ({
          ...selection,
          contractId,
          createdById: userId,
          updatedById: userId,
        })));
        await tx.insert(contractNomenclature).values(rows);
      }
    });
    return { updatedContracts: ids.length, unclassifiedContracts };
  }

  private getOwner(contract: { supplierId?: string | null; buyerId?: string | null; carrierId?: string | null }) {
    if (contract.supplierId) return { type: "supplier" as const, id: contract.supplierId };
    if (contract.buyerId) return { type: "buyer" as const, id: contract.buyerId };
    if (contract.carrierId) return { type: "carrier" as const, id: contract.carrierId };
    return null;
  }

  private ownerColumn(type: "supplier" | "buyer" | "carrier") {
    return type === "supplier" ? counterpartyContracts.supplierId
      : type === "buyer" ? counterpartyContracts.buyerId
        : counterpartyContracts.carrierId;
  }

  private async clearOtherContractDefaults(
    transaction: any,
    owner: { type: "supplier" | "buyer" | "carrier"; id: string },
    excludeId: string,
  ) {
    await transaction.update(counterpartyContracts).set({ isDefault: false })
      .where(and(
        eq(this.ownerColumn(owner.type), owner.id),
        ne(counterpartyContracts.id, excludeId),
        eq(counterpartyContracts.isDefault, true),
        isNull(counterpartyContracts.deletedAt),
      ));
  }

  async deleteContract(id: string, userId: string) {
    return db.transaction(async (tx) => {
      const [current] = await tx.select().from(counterpartyContracts)
        .where(and(eq(counterpartyContracts.id, id), isNull(counterpartyContracts.deletedAt)))
        .limit(1).for("update");
      if (!current) return undefined;
      const owner = this.getOwner(current);
      if (owner) {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('contract-default'), hashtext(${`${owner.type}:${owner.id}`}))`);
      }
      const [row] = await tx.update(counterpartyContracts)
        .set({ deletedAt: new Date().toISOString(), deletedById: userId, isDefault: false })
        .where(eq(counterpartyContracts.id, id))
        .returning();
      if (owner) {
        const remaining = await tx.select({
          id: counterpartyContracts.id,
          isDefault: counterpartyContracts.isDefault,
        })
          .from(counterpartyContracts)
          .where(and(eq(this.ownerColumn(owner.type), owner.id), isNull(counterpartyContracts.deletedAt)))
          .orderBy(desc(counterpartyContracts.contractDate), desc(counterpartyContracts.createdAt));
        if (remaining.length > 0 && !remaining.some((contract) => contract.isDefault)) {
          await tx.update(counterpartyContracts).set({ isDefault: true })
            .where(eq(counterpartyContracts.id, remaining[0].id));
        }
      }
      return row;
    });
  }

  async restoreContract(id: string, _oldData?: any, userId?: string, transaction: any = db) {
    const [row] = await transaction
      .update(counterpartyContracts)
      .set({ deletedAt: null, deletedById: null, updatedAt: new Date().toISOString(), updatedById: userId, isDefault: false })
      .where(eq(counterpartyContracts.id, id))
      .returning();
    const owner = row ? this.getOwner(row) : null;
    if (owner) {
      const active = await transaction.select({
        id: counterpartyContracts.id,
        isDefault: counterpartyContracts.isDefault,
      })
        .from(counterpartyContracts)
        .where(and(eq(this.ownerColumn(owner.type), owner.id), isNull(counterpartyContracts.deletedAt)))
        .orderBy(desc(counterpartyContracts.contractDate), desc(counterpartyContracts.createdAt));
      if (active.length > 0 && !active.some((contract: { isDefault: boolean }) => contract.isDefault)) {
        await transaction.update(counterpartyContracts).set({ isDefault: true })
          .where(eq(counterpartyContracts.id, active[0].id));
      }
    }
    return row;
  }

  async getNomenclatureTypes() {
    return db.select().from(nomenclatureTypes)
      .where(isNull(nomenclatureTypes.deletedAt))
      .orderBy(asc(nomenclatureTypes.name));
  }

  async getNomenclatureType(id: string) {
    const [row] = await db.select().from(nomenclatureTypes)
      .where(and(eq(nomenclatureTypes.id, id), isNull(nomenclatureTypes.deletedAt))).limit(1);
    return row;
  }

  async getUnits() {
    return db.select().from(unitsOfMeasure)
      .where(isNull(unitsOfMeasure.deletedAt))
      .orderBy(asc(unitsOfMeasure.shortName));
  }

  async getUnit(id: string) {
    const [row] = await db.select().from(unitsOfMeasure)
      .where(and(eq(unitsOfMeasure.id, id), isNull(unitsOfMeasure.deletedAt))).limit(1);
    return row;
  }

  async getNomenclature(typeCode?: string) {
    const conditions: any[] = [isNull(nomenclature.deletedAt)];
    if (typeCode) {
      conditions.push(eq(nomenclature.productType, typeCode), isNotNull(unitsOfMeasure.id));
    }
    const rows = await db
      .select({
        item: nomenclature,
        typeCode: nomenclature.productType,
        typeName: nomenclatureTypes.name,
        unitShortName: unitsOfMeasure.shortName,
        unitFullName: unitsOfMeasure.fullName,
        unitInternationalCode: unitsOfMeasure.internationalCode,
      })
      .from(nomenclature)
      .leftJoin(nomenclatureTypes, eq(nomenclature.nomenclatureTypeId, nomenclatureTypes.id))
      .leftJoin(unitsOfMeasure, and(
        eq(nomenclature.unitId, unitsOfMeasure.id),
        isNull(unitsOfMeasure.deletedAt),
      ))
      .where(and(...conditions))
      .orderBy(asc(nomenclature.productType), asc(nomenclature.name));
    return rows.map(({ item, ...details }) => ({ ...item, ...details }));
  }

  async getNomenclatureItem(id: string) {
    const [row] = await db.select().from(nomenclature)
      .where(and(eq(nomenclature.id, id), isNull(nomenclature.deletedAt))).limit(1);
    return row;
  }

  async getNomenclatureUnitInfo(id: string) {
    const [row] = await db.select({
      id: nomenclature.id,
      productType: nomenclature.productType,
      unitId: nomenclature.unitId,
      unitInternationalCode: unitsOfMeasure.internationalCode,
    }).from(nomenclature)
      .leftJoin(unitsOfMeasure, and(
        eq(unitsOfMeasure.id, nomenclature.unitId),
        isNull(unitsOfMeasure.deletedAt),
      ))
      .where(and(eq(nomenclature.id, id), isNull(nomenclature.deletedAt)))
      .limit(1);
    return row;
  }

  async createNomenclature(data: any) {
    return db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('catalog-nomenclature-defaults'))`);
      if (data.isDefault) {
        await tx.update(nomenclature).set({ isDefault: false })
          .where(and(eq(nomenclature.productType, data.productType), isNull(nomenclature.deletedAt)));
      }
      const [row] = await tx.insert(nomenclature).values(data).returning();
      return row;
    });
  }

  async updateNomenclature(id: string, data: any) {
    return db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('catalog-nomenclature-defaults'))`);
      const [current] = await tx.select().from(nomenclature)
        .where(and(eq(nomenclature.id, id), isNull(nomenclature.deletedAt))).limit(1);
      if (!current) return undefined;
      const productType = data.productType ?? current.productType;
      if (!["kerosene", "pvkj", "service"].includes(productType || "")) throw new Error("Выберите тип продукта");
      if (data.isDefault ?? current.isDefault) {
        await tx.update(nomenclature).set({ isDefault: false })
          .where(and(eq(nomenclature.productType, productType!), isNull(nomenclature.deletedAt)));
      }
      const [row] = await tx.update(nomenclature)
        .set({ ...data, isDefault: data.isDefault ?? current.isDefault, updatedAt: new Date().toISOString() })
        .where(eq(nomenclature.id, id)).returning();
      return row;
    });
  }

  async deleteNomenclature(id: string, userId: string) {
    const old = await this.getNomenclatureItem(id);
    if (!old) return undefined;
    const [row] = await db.update(nomenclature)
      .set({ deletedAt: new Date().toISOString(), deletedById: userId, isDefault: false })
      .where(eq(nomenclature.id, id)).returning();
    if (old.isDefault && old.productType) {
      const [next] = await db.select().from(nomenclature)
        .where(and(eq(nomenclature.productType, old.productType!), isNull(nomenclature.deletedAt)))
        .orderBy(asc(nomenclature.createdAt)).limit(1);
      if (next) await db.update(nomenclature).set({ isDefault: true }).where(eq(nomenclature.id, next.id));
    }
    return row;
  }

  async restoreNomenclature(id: string, oldData?: any, userId?: string, transaction: any = db) {
    const [current] = await transaction.select().from(nomenclature).where(eq(nomenclature.id, id)).limit(1);
    if (!current) return undefined;
    if (oldData?.isDefault && current.productType) {
      await transaction.update(nomenclature).set({ isDefault: false })
        .where(and(eq(nomenclature.productType, current.productType!), isNull(nomenclature.deletedAt)));
    }
    const [row] = await transaction.update(nomenclature)
      .set({ deletedAt: null, deletedById: null, updatedAt: new Date().toISOString(), updatedById: userId, isDefault: !!oldData?.isDefault })
      .where(eq(nomenclature.id, id)).returning();
    return row;
  }

  private async getNomenclatureItemEvenDeleted(id: string) {
    const [row] = await db.select().from(nomenclature).where(eq(nomenclature.id, id)).limit(1);
    return row;
  }

  async createType(data: any) {
    const [row] = await db.insert(nomenclatureTypes).values(data).returning();
    return row;
  }
  async updateType(id: string, data: any) {
    const [row] = await db.update(nomenclatureTypes).set({ ...data, updatedAt: new Date().toISOString() })
      .where(and(eq(nomenclatureTypes.id, id), isNull(nomenclatureTypes.deletedAt))).returning();
    return row;
  }
  async deleteType(id: string, userId: string) {
    const [used] = await db.select({ id: nomenclature.id }).from(nomenclature)
      .where(and(eq(nomenclature.nomenclatureTypeId, id), isNull(nomenclature.deletedAt))).limit(1);
    if (used) throw new Error("Сначала удалите или перенесите номенклатуру этого вида");
    const [row] = await db.update(nomenclatureTypes).set({ deletedAt: new Date().toISOString(), deletedById: userId })
      .where(and(eq(nomenclatureTypes.id, id), isNull(nomenclatureTypes.deletedAt))).returning();
    return row;
  }
  async restoreType(id: string, _oldData?: any, userId?: string, transaction: any = db) {
    const [row] = await transaction.update(nomenclatureTypes).set({ deletedAt: null, deletedById: null, updatedAt: new Date().toISOString(), updatedById: userId })
      .where(eq(nomenclatureTypes.id, id)).returning();
    return row;
  }

  async createUnit(data: any) {
    await this.validateUnitConversion(data);
    const [row] = await db.insert(unitsOfMeasure).values(data).returning();
    return row;
  }
  async updateUnit(id: string, data: any) {
    const current = await this.getUnit(id);
    if (!current) return undefined;
    await this.validateUnitConversion({ ...current, ...data }, id);
    const [row] = await db.update(unitsOfMeasure).set({ ...data, updatedAt: new Date().toISOString() })
      .where(and(eq(unitsOfMeasure.id, id), isNull(unitsOfMeasure.deletedAt))).returning();
    return row;
  }
  async deleteUnit(id: string, userId: string) {
    const [reference] = await db.select({ id: unitsOfMeasure.id }).from(unitsOfMeasure)
      .where(and(eq(unitsOfMeasure.referenceUnitId, id), isNull(unitsOfMeasure.deletedAt))).limit(1);
    if (reference) throw new Error("Единица используется для пересчёта других единиц измерения");
    const [used] = await db.select({ id: nomenclature.id }).from(nomenclature)
      .where(and(eq(nomenclature.unitId, id), isNull(nomenclature.deletedAt))).limit(1);
    if (used) throw new Error("Единица измерения используется в номенклатуре");
    const [row] = await db.update(unitsOfMeasure).set({ deletedAt: new Date().toISOString(), deletedById: userId })
      .where(and(eq(unitsOfMeasure.id, id), isNull(unitsOfMeasure.deletedAt))).returning();
    return row;
  }
  async restoreUnit(id: string, _oldData?: any, userId?: string, transaction: any = db) {
    const [row] = await transaction.update(unitsOfMeasure).set({ deletedAt: null, deletedById: null, updatedAt: new Date().toISOString(), updatedById: userId })
      .where(eq(unitsOfMeasure.id, id)).returning();
    return row;
  }

  private async validateUnitConversion(data: any, id?: string) {
    if (!!data.referenceUnitId !== !!data.conversionFactor) {
      throw new Error("Для пересчёта укажите единицу измерения и положительную кратность либо очистите оба поля");
    }
    const visited = new Set<string>(id ? [id] : []);
    let referenceId = data.referenceUnitId;
    while (referenceId) {
      if (visited.has(referenceId)) throw new Error("Единица не может ссылаться на себя или образовывать цикл пересчёта");
      visited.add(referenceId);
      const unit = await this.getUnit(referenceId);
      if (!unit) throw new Error("Единица для пересчёта не найдена");
      referenceId = unit.referenceUnitId;
    }
  }
}
