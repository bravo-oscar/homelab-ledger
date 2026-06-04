import { z } from 'zod';

export const recoveryPointInputSchema = z.object({
  service_id: z.number().int().nullable().optional(),
  label: z.string().trim().min(1),
  kind: z.string().trim().default('manual'),
  status: z.string().trim().default('available'),
  artifact_ref: z.string().trim().default(''),
  notes: z.string().trim().default(''),
  verified_at: z.string().trim().optional(),
  review_after_days: z.number().int().nullable().optional()
});

export type RecoveryPointInput = z.infer<typeof recoveryPointInputSchema>;
