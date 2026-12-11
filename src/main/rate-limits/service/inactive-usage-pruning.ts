import type { ProviderRateLimits } from '../../../shared/agent-usage/rate-limits/rate-limit-types'

export function pruneInactiveMap(
  ids: readonly { id: string }[] | undefined,
  cache: Map<string, ProviderRateLimits>,
  fetching: Set<string>
): void {
  const currentIds = new Set((ids ?? []).map((account) => account.id))
  for (const accountId of cache.keys()) {
    if (!currentIds.has(accountId)) {
      cache.delete(accountId)
    }
  }
  for (const accountId of fetching) {
    if (!currentIds.has(accountId)) {
      fetching.delete(accountId)
    }
  }
}
