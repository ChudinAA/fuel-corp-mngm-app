import type { Request } from "express";
import { AUDIT_OPERATIONS, ENTITY_TYPES } from "../../audit/entities/audit";
import { AuditService } from "../../audit/services/audit-service";
import { storage } from "../../../storage/index";

interface ActivityReportAudit {
  scope: "team_summary" | "user_detail" | "team_export";
  from: string;
  to: string;
  timeZone: string;
  targetUserId?: string;
  roleIds?: string[];
}

export async function auditActivityReportAccess(
  req: Request,
  report: ActivityReportAudit,
): Promise<void> {
  const actorId = req.session.userId;
  if (!actorId) throw new Error("Authenticated actor is missing");
  const actor = await storage.users.getUser(actorId);
  if (!actor) throw new Error("Authenticated actor was not found");

  await AuditService.log({
    entityType: ENTITY_TYPES.USER_ACTIVITY_REPORT,
    entityId: report.targetUserId ?? actorId,
    operation: AUDIT_OPERATIONS.VIEW,
    newData: {
      scope: report.scope,
      from: report.from,
      to: report.to,
      timeZone: report.timeZone,
      ...(report.roleIds ? { roleIds: report.roleIds } : {}),
      ...(report.targetUserId ? { targetUserId: report.targetUserId } : {}),
    },
    context: {
      userId: actor.id,
      userName: `${actor.firstName} ${actor.lastName}`,
      userEmail: actor.email,
      ipAddress: req.ip,
      userAgent: req.get("user-agent"),
    },
  }, undefined, true);
}
