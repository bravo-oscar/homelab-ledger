import { z } from 'zod';

export const criticalitySchema = z.enum(['low', 'normal', 'high', 'critical']);

export const hostInterfaceSchema = z.object({
  id: z.number().int().optional(),
  host_id: z.number().int(),
  ip_address: z.string().trim().min(1),
  hostname: z.string().trim().optional().nullable(),
  mac_address: z.string().trim().optional().nullable(),
  vlan: z.string().trim().default(''),
  role: z.string().trim().default(''),
  notes: z.string().trim().default('')
});

export const hostInterfaceInputSchema = hostInterfaceSchema.omit({ id: true, host_id: true }).extend({
  ip_address: z.string().trim().min(1)
});

export const hostSchema = z.object({
  id: z.number().int().optional(),
  name: z.string().trim().min(1),
  hostname: z.string().trim().optional().nullable(),
  ip_address: z.string().trim().optional().nullable(),
  kind: z.string().trim().default('unknown'),
  environment: z.string().trim().default('homelab'),
  criticality: criticalitySchema.default('normal'),
  parent_host_id: z.number().int().nullable().optional(),
  tags: z.string().trim().default(''),
  purchase_date: z.string().trim().optional().nullable(),
  warranty_expires_at: z.string().trim().optional().nullable(),
  proxmox_vmid: z.number().int().positive().nullable().optional(),
  backup_tier: z.enum(['', 'tier0', 'tier1', 'tier2', 'tier3']).default(''),
  interfaces: z.array(hostInterfaceSchema).optional(),
  notes: z.string().trim().default('')
});

export const hostInputSchema = hostSchema.omit({ id: true }).partial().extend({
  name: z.string().trim().min(1)
});

export type Host = z.infer<typeof hostSchema>;
export type HostInput = z.infer<typeof hostInputSchema>;
export type HostInterface = z.infer<typeof hostInterfaceSchema>;
export type HostInterfaceInput = z.infer<typeof hostInterfaceInputSchema>;
