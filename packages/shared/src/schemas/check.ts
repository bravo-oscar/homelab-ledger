import { z } from 'zod';

export const checkKindSchema = z.enum(['http', 'tcp', 'smtp']);

export const checkInputSchema = z.object({
  service_id: z.number().int(),
  kind: checkKindSchema.default('http'),
  target: z.string().trim().min(1),
  interval_seconds: z.number().int().positive().default(300),
  enabled: z.union([z.boolean(), z.number().int()]).default(true)
});

export type CheckInput = z.infer<typeof checkInputSchema>;
