import { z } from "zod";

export const activityRetentionLimits = {
  minDays: 1,
  maxDays: 3650,
  batchSize: 500,
} as const;

export const activityRetentionUpdateSchema = z.object({
  retentionDays: z.number().int()
    .min(activityRetentionLimits.minDays)
    .max(activityRetentionLimits.maxDays)
    .nullable(),
  enabled: z.boolean(),
}).refine((settings) => !settings.enabled || settings.retentionDays !== null, {
  message: "Перед включением автоочистки укажите срок хранения",
  path: ["retentionDays"],
});

export type ActivityRetentionPolicy = z.infer<typeof activityRetentionUpdateSchema>;

export type ActivityRetentionLastRun = {
  at: string;
  deletedCount: number;
};

export function parseActivityRetentionPolicy(value: string | null): ActivityRetentionPolicy {
  if (!value) return { retentionDays: null, enabled: false };

  try {
    const parsed = JSON.parse(value);
    const result = activityRetentionUpdateSchema.safeParse(parsed);
    return result.success ? result.data : { retentionDays: null, enabled: false };
  } catch {
    return { retentionDays: null, enabled: false };
  }
}

export function activityRetentionCutoff(now: Date, retentionDays: number): string {
  return new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 19)
    .replace("T", " ");
}
