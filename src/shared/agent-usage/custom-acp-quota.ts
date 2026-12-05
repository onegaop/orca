import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

export const CustomAcpQuota = lazyZodSchema(() => {
  const count = z.number()
  const label = z.string().min(1).max(128)
  return z.object({
    used: count,
    limit: count,
    remaining: count,
    month: z.string().min(1).max(32),
    regime: label,
    models: z
      .array(z.object({ id: label, label, weight: count, quotaTokens: count, tokens: count }))
      .max(128),
    pool: z.object({ used: count, total: count }).optional()
  })
})

export type CustomAcpQuota = z.infer<typeof CustomAcpQuota>
export type CustomAcpQuotaUnavailable =
  | 'unsupported'
  | 'loginRequired'
  | 'accessDenied'
  | 'temporary'
  | 'rateLimited'
  | 'timeout'
  | 'busy'
  | 'unavailable'

export type CustomAcpQuotaResult =
  | { status: 'quota'; quota: CustomAcpQuota }
  | { status: 'quota-unavailable'; reason: CustomAcpQuotaUnavailable }
