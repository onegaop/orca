import type { ProviderRateLimits } from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { NetworkProxySettings } from '../../../shared/network/network-proxy'
import type { InactiveCodexAccountInfo, InactiveCodexHome } from './service-types'

export async function fetchInactiveCodexForHome(
  account: InactiveCodexAccountInfo,
  home: Extract<InactiveCodexHome, { kind: 'ready' }>,
  signal: AbortSignal,
  backendUsageOnly: boolean,
  resolveNetworkProxySettings: () => NetworkProxySettings | undefined
): Promise<ProviderRateLimits | null> {
  const { fetchCodexRateLimits } = await import('../providers/codex/codex-fetcher')
  if (signal.aborted) {
    return null
  }
  return fetchCodexRateLimits({
    codexHomePath: home.managedHomePath,
    readingAccount: account.readingAccount,
    ...(backendUsageOnly ? { backendUsageOnly: true } : {}),
    networkProxySettings: resolveNetworkProxySettings(),
    signal
  })
}
