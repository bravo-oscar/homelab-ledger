import { z } from 'zod';

export const serviceInputSchema = z.object({
  host_id: z.number().int().nullable().optional(),
  name: z.string().trim().min(1),
  kind: z.string().trim().default('app'),
  url: z.string().trim().optional(),
  port: z.number().int().nullable().optional(),
  criticality: z.string().trim().default('normal'),
  backup_policy: z.string().trim().default(''),
  backup_method: z.string().trim().default(''),
  snapshot_policy: z.string().trim().default(''),
  rollback_plan: z.string().trim().default(''),
  runbook: z.string().trim().default(''),
  desired_hostname: z.string().trim().default(''),
  exposure: z.string().trim().default('lan'),
  proxy_mode: z.string().trim().default('caddy'),
  tls_mode: z.string().trim().default('caddy_public_cert'),
  target_scheme: z.string().trim().default(''),
  target_host: z.string().trim().default(''),
  target_port: z.number().int().nullable().optional(),
  tags: z.string().trim().default(''),
  notes: z.string().trim().default('')
});

export type ServiceInput = z.infer<typeof serviceInputSchema>;
