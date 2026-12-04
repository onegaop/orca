import type {
  ProviderRateLimits,
  RateLimitWindow
} from '../../../shared/agent-usage/rate-limits/rate-limit-types'

export function hasUsageWindows(limits: ProviderRateLimits): boolean {
  return Boolean(
    limits.session ||
    limits.weekly ||
    limits.fableWeekly ||
    limits.monthly ||
    (limits.buckets && limits.buckets.length > 0) ||
    limits.prepaidBalance
  )
}

// Why: a window past its reset no longer describes the account, and 0% would hide use on another device.
export function withoutResetWindows(limits: ProviderRateLimits, now: number): ProviderRateLimits {
  const isCurrent = (window: RateLimitWindow): boolean =>
    typeof window.resetsAt !== 'number' || window.resetsAt > now
  const current = (window: RateLimitWindow | null | undefined): RateLimitWindow | null =>
    window && isCurrent(window) ? window : null
  return {
    ...limits,
    session: current(limits.session),
    weekly: current(limits.weekly),
    ...(limits.fableWeekly ? { fableWeekly: current(limits.fableWeekly) } : {}),
    ...(limits.monthly ? { monthly: current(limits.monthly) } : {}),
    ...(limits.buckets ? { buckets: limits.buckets.filter(isCurrent) } : {})
  }
}
