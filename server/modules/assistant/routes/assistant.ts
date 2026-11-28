import type { Express, Request, Response } from "express";
import { requireAuth, requirePermission } from "../../../middleware/middleware";
import { assistantQuestionSchema } from "../assistant-contract";
import {
  assistantErrorMessage,
  assistantModulesForUser,
  AssistantServiceError,
  runAssistantQuestion,
} from "../services/assistant-service";
import { checkOllamaModel } from "../services/ollama-client";

function writeEvent(res: Response, event: string, data: unknown): void {
  if (res.destroyed || res.writableEnded) return;
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export function registerAssistantRoutes(app: Express): void {
  app.get(
    "/api/assistant/status",
    requireAuth,
    requirePermission("reports", "view"),
    async (req, res) => {
      const userId = req.session.userId;
      if (!userId) return res.status(401).json({ message: "Необходима авторизация" });

      const allowedModules = await assistantModulesForUser(userId);
      if (!allowedModules.length) {
        return res.json({
          enabled: false,
          configured: false,
          available: false,
          message: "Нет разрешённого раздела аналитики",
        });
      }

      const modelStatus = await checkOllamaModel();
      res.json({
        enabled: modelStatus.configured && modelStatus.available,
        configured: modelStatus.configured,
        available: modelStatus.available,
        model: modelStatus.model,
      });
    },
  );

  app.post(
    "/api/assistant/chat",
    requireAuth,
    requirePermission("reports", "view"),
    async (req: Request, res: Response) => {
      const userId = req.session.userId;
      if (!userId) return res.status(401).json({ message: "Необходима авторизация" });

      const parsed = assistantQuestionSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Введите вопрос длиной от 3 до 2000 символов" });
      }

      const allowedModules = await assistantModulesForUser(userId);
      if (!allowedModules.length) {
        return res.status(403).json({ message: "У вас нет доступа к разделам аналитики помощника" });
      }

      const modelStatus = await checkOllamaModel();
      if (!modelStatus.configured) {
        return res.status(503).json({ message: "Локальная модель не настроена. Обратитесь к администратору." });
      }
      if (!modelStatus.available) {
        return res.status(503).json({ message: "Локальная модель не отвечает или не загружена." });
      }

      const abortController = new AbortController();
      res.on("close", () => {
        if (!res.writableEnded) abortController.abort();
      });

      res.status(200);
      res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("Connection", "keep-alive");
      res.setHeader("X-Accel-Buffering", "no");
      res.flushHeaders();

      try {
        await runAssistantQuestion({
          userId,
          question: parsed.data.question,
          signal: abortController.signal,
          onDelta: (content) => writeEvent(res, "delta", { content }),
          onSources: (sources) => writeEvent(res, "sources", { sources }),
        });
        writeEvent(res, "done", {});
      } catch (error) {
        const serviceError = error instanceof AssistantServiceError
          ? error
          : new AssistantServiceError("model_unavailable");
        writeEvent(res, "error", {
          code: serviceError.code,
          message: assistantErrorMessage(serviceError.code),
        });
      } finally {
        if (!res.writableEnded && !res.destroyed) res.end();
      }
    },
  );
}
