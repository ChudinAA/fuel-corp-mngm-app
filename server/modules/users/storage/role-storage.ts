import { eq, asc, isNull, sql, and } from "drizzle-orm";
import { db } from "server/db";
import { roles, type Role, type InsertRole } from "@shared/schema";
import type { IRoleStorage } from "../../../storage/types";

export class RoleStorage implements IRoleStorage {
  async getRole(id: string): Promise<Role | undefined> {
    const [role] = await db
      .select()
      .from(roles)
      .where(and(eq(roles.id, id), isNull(roles.deletedAt)))
      .limit(1);
    return role;
  }

  async getAllRoles(): Promise<Role[]> {
    return db
      .select()
      .from(roles)
      .where(isNull(roles.deletedAt))
      .orderBy(asc(roles.name));
  }

  async createRole(role: InsertRole): Promise<Role> {
    const [created] = await db.insert(roles).values(role).returning();
    return created;
  }

  async updateRole(
    id: string,
    data: Partial<InsertRole>,
  ): Promise<Role | undefined> {
    const existing = await this.getRole(id);
    if (!existing) return undefined;
    const safeData = { ...data } as Partial<InsertRole> & { permissionsRevision?: number };
    delete safeData.permissionsRevision;
    const permissionsChanged = data.permissions !== undefined
      && JSON.stringify([...(data.permissions ?? [])].sort())
        !== JSON.stringify([...(existing.permissions ?? [])].sort());
    const [updated] = await db
      .update(roles)
      .set({
        ...safeData,
        ...(permissionsChanged
          ? { permissionsRevision: sql`${roles.permissionsRevision} + 1` }
          : {}),
      })
      .where(eq(roles.id, id))
      .returning();
    return updated;
  }

  async deleteRole(id: string, deletedById?: string): Promise<boolean> {
    await db
      .update(roles)
      .set({
        deletedAt: sql`NOW()`,
        deletedById: deletedById,
      })
      .where(eq(roles.id, id));
    return true;
  }

  async restoreRole(id: string, userId?: string, transaction: any = db): Promise<boolean> {
    await transaction
      .update(roles)
      .set({
        deletedAt: null,
        deletedById: null,
      })
      .where(eq(roles.id, id));
    return true;
  }
}
