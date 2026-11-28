import { z } from "zod";

export const onboardingProgressInputSchema = z.object({
  tourKey: z.string().min(1).max(80),
  version: z.number().int().positive(),
  status: z.enum(["in_progress", "completed", "skipped"]),
  currentStepId: z.string().min(1).max(80).nullable(),
}).strict();
