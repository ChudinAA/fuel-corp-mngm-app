import type { Request, Response, NextFunction } from "express";
import { storage } from "../storage/index";
import { AuditContext } from "../modules/audit/services/audit-service";
import { roleHasPermission } from "@shared/planning-permissions";

declare module "express-session" {
  interface SessionData {
    userId: string;
  }
}

declare global {
  namespace Express {
    interface Request {
      auditContext?: AuditContext;
    }
  }
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.session.userId) {
    return res.status(401).json({ message: "Необходима авторизация" });
  }
  next();
}

export function requireAdministrator(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  if (!req.session.userId) {
    return res.status(401).json({ message: "Необходима авторизация" });
  }

  const userId = req.session.userId;
  void (async () => {
    try {
      const user = await storage.users.getUser(userId);
      if (!user?.roleId) {
        return res.status(403).json({ message: "Недостаточно прав доступа" });
      }

      const role = await storage.roles.getRole(user.roleId);
      if (role?.name !== "Админ" && role?.name !== "Ген.дир") {
        return res.status(403).json({ message: "Недостаточно прав доступа" });
      }

      next();
    } catch {
      res.status(500).json({ message: "Ошибка проверки прав доступа" });
    }
  })();
}

export function requirePermission(module: string, action: string) {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!req.session.userId) {
      return res.status(401).json({ message: "Необходима авторизация" });
    }

    try {
      const user = await storage.users.getUser(req.session.userId);
      if (!user) {
        return res.status(401).json({ message: "Пользователь не найден" });
      }

      if (!user.roleId) {
        return res.status(403).json({ message: "Нет назначенной роли" });
      }

      const role = await storage.roles.getRole(user.roleId);
      if (!role) {
        return res.status(403).json({ message: "Роль не найдена" });
      }

      if (role.name === "Админ" || role.name === "Ген.дир") {
        return next();
      }

      const requiredPermission = `${module}.${action}`;
      const hasPermission = roleHasPermission(role.permissions, requiredPermission);

      if (!hasPermission) {
        return res.status(403).json({ message: "Недостаточно прав доступа" });
      }

      next();
    } catch (error) {
      return res.status(500).json({ message: "Ошибка проверки прав доступа" });
    }
  };
}

export function requireAnyPermission(modules: string[], action: string) {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!req.session.userId) {
      return res.status(401).json({ message: "Необходима авторизация" });
    }

    try {
      const user = await storage.users.getUser(req.session.userId);
      if (!user) {
        return res.status(401).json({ message: "Пользователь не найден" });
      }

      if (!user.roleId) {
        return res.status(403).json({ message: "Нет назначенной роли" });
      }

      const role = await storage.roles.getRole(user.roleId);
      if (!role) {
        return res.status(403).json({ message: "Роль не найдена" });
      }

      if (role.name === "Админ" || role.name === "Ген.дир") {
        return next();
      }

      const hasPermission = modules.some(module =>
        roleHasPermission(role.permissions, `${module}.${action}`)
      );

      if (!hasPermission) {
        return res.status(403).json({ message: "Недостаточно прав доступа" });
      }

      next();
    } catch (error) {
      return res.status(500).json({ message: "Ошибка проверки прав доступа" });
    }
  };
}