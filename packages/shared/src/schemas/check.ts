import { z } from 'zod';

export const checkKindSchema = z.enum(['http', 'tcp', 'smtp', 'heartbeat', 'ping', 'dns', 'ssh-disk', 'ssh-systemd']);

export const checkInputSchema = z.object({
  service_id: z.number().int(),
  kind: checkKindSchema.default('http'),
  // Heartbeat checks may omit the target; the API generates a ping token.
  target: z.string().trim().default(''),
  interval_seconds: z.number().int().positive().default(300),
  enabled: z.union([z.boolean(), z.number().int()]).default(true)
}).refine(input => input.kind === 'heartbeat' || input.target.length > 0, { message: 'target is required for non-heartbeat checks' });

export type CheckInput = z.infer<typeof checkInputSchema>;
