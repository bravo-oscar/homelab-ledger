import { z } from 'zod';
import { criticalitySchema } from './host.js';

export const serviceInputSchema = z.object({
  host_id: z.number().int().nullable().optional(),
  name: z.string().trim().min(1),
  kind: z.string().trim().default('app'),
  url: z.string().trim().optional(),
  port: z.number().int().nullable().optional(),
  criticality: criticalitySchema.default('normal'),
  backup_policy: z.string().trim().default(''),
  backup_method: z.string().trim().default(''),
  snapshot_policy: z.string().trim().default(''),
  rollback_plan: z.string().trim().default(''),
  runbook: z.string().trim().default(''),
  desired_hostname: z.string().trim().default(''),
  exposure: z.enum(['lan', 'vpn', 'public', 'blocked']).default('lan'),
  proxy_mode: z.enum(['caddy', 'direct', 'none']).default('caddy'),
  tls_mode: z.enum(['caddy_public_cert', 'caddy_internal', 'upstream_self_signed', 'none']).default('caddy_public_cert'),
  target_scheme: z.string().trim().default(''),
  target_host: z.string().trim().default(''),
  target_port: z.number().int().nullable().optional(),
  tags: z.string().trim().default(''),
  notes: z.string().trim().default('')
});

export type ServiceInput = z.infer<typeof serviceInputSchema>;
