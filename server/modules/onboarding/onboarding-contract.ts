import { z } from "zod";

export const onboardingProgressInputSchema = z.object({
  tourKey: z.string().min(1).max(80),
  version: z.number().int().positive(),
  accessSignature: z.string().min(16).max(64),
  status: z.enum(["in_progress", "completed", "skipped"]),
  currentStepId: z.string().min(1).max(80).nullable(),
}).strict();

export const onboardingScenarioStepSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/),
  target: z.string().regex(/^\[data-tour="[a-z0-9-]+"\]$/),
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(1000),
  requiredPermission: z.string().regex(/^[a-z0-9-]+\.view$/).optional(),
  requiredPermissions: z.array(z.string().regex(/^[a-z0-9-]+\.view$/)).max(20).optional(),
}).strict();

export const onboardingScenarioInputSchema = z.object({
  title: z.string().trim().min(1).max(120),
  intro: z.string().trim().min(1).max(1000),
  steps: z.array(onboardingScenarioStepSchema).min(1).max(40),
}).strict().superRefine((scenario, context) => {
  const ids = new Set<string>();
  for (const [index, step] of scenario.steps.entries()) {
    if (ids.has(step.id)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Идентификаторы шагов должны быть уникальными",
        path: ["steps", index, "id"],
      });
    }
    ids.add(step.id);
  }
});
