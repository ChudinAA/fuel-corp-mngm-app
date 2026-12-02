export interface AuditAuthorContext {
  userId?: string;
  userName?: string;
  userEmail?: string;
  ipAddress?: string;
  userAgent?: string;
}

export interface AuditUserIdentity {
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
}

export const SYSTEM_AUDIT_USER_NAME = "Система";

/**
 * Ensure each audit entry has a readable author, resolving user names when a
 * caller only supplied the authenticated user's ID.
 */
export async function resolveAuditAuthor(
  context: AuditAuthorContext | null | undefined,
  findUser: (userId: string) => Promise<AuditUserIdentity | null | undefined>,
): Promise<AuditAuthorContext> {
  const resolved: AuditAuthorContext = { ...(context ?? {}) };
  const userId = typeof resolved.userId === "string" ? resolved.userId.trim() : "";
  const suppliedName = typeof resolved.userName === "string" ? resolved.userName.trim() : "";

  if (suppliedName) {
    resolved.userName = suppliedName;
    return resolved;
  }

  if (!userId) {
    resolved.userName = SYSTEM_AUDIT_USER_NAME;
    return resolved;
  }

  try {
    const user = await findUser(userId);
    const fullName = [user?.firstName, user?.lastName]
      .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
      .map((part) => part.trim())
      .join(" ");
    if (fullName) resolved.userName = fullName;
    if (!resolved.userEmail && user?.email) resolved.userEmail = user.email;
  } catch {
    // Keep the audit write available even if the user lookup is temporarily unavailable.
  }

  resolved.userName = resolved.userName || `Пользователь (${userId})`;
  return resolved;
}
