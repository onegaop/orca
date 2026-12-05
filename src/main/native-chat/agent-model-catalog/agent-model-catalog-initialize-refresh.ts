import {
  isAbortSignalReason,
  waitForPromiseWithSignal
} from '../../../shared/concurrency/abort-signal-reason'
import type { AgentSessionModelCatalogResult } from '../../../shared/agent-session/agent-session-wire'
import { ACP_MODEL_CATALOG_PREVIEW_HOST_TIMEOUT_MS } from '../../../shared/agent-session/options/model-catalog/agent-model-catalog-request-timeout'
import { providerRequestTimeoutOf } from '../../provider-process/provider-request-timeout'
import type { AgentModelCatalogServiceDeps } from './agent-model-catalog-service-contract'
import type { AgentModelCatalogProbe } from './agent-model-catalog-discovery'
import { agentModelCatalogFingerprint } from './agent-model-catalog-fingerprint'
import { agentModelCatalogProbeUnavailability } from './agent-model-catalog-failures'
import { AgentModelCatalogProbeError } from './agent-model-catalog-probe-runner'

/** Coalesce explicit, session-free reads without joining a session-starting catalogue probe. */
export function createAgentModelCatalogInitializeRefresh(
  deps: AgentModelCatalogServiceDeps,
  lifetime: AbortSignal
) {
  const pending = new Map<string, Promise<AgentSessionModelCatalogResult>>()
  return async (
    agent: string,
    callerSignal?: AbortSignal
  ): Promise<AgentSessionModelCatalogResult> => {
    callerSignal?.throwIfAborted()
    const probe = deps.probes?.[agent]?.readInitializeOnly
    if (!probe || lifetime.aborted) {
      return { origin: 'unknown' }
    }
    const revision = deps.store.retirementRevision(agent)
    const key = JSON.stringify([agent, revision])
    const read =
      pending.get(key) ??
      readInitializePreview(deps, agent, probe, revision, lifetime).finally(() =>
        pending.delete(key)
      )
    pending.set(key, read)
    return callerSignal ? await waitForPromiseWithSignal(read, callerSignal) : await read
  }
}

async function readInitializePreview(
  deps: AgentModelCatalogServiceDeps,
  agent: string,
  probe: NonNullable<AgentModelCatalogProbe['readInitializeOnly']>,
  revision: number,
  lifetime: AbortSignal
): Promise<AgentSessionModelCatalogResult> {
  const deadline = AbortSignal.timeout(ACP_MODEL_CATALOG_PREVIEW_HOST_TIMEOUT_MS)
  const signal = AbortSignal.any([lifetime, deps.store.retirements.signal(agent), deadline])
  try {
    const accountHome = await waitForPromiseWithSignal(deps.resolveAccountHome(agent), signal)
    const fingerprint = agentModelCatalogFingerprint({ agent, accountHome, wslDistro: null })
    const previous = deps.store.get(fingerprint)
    const result = await waitForPromiseWithSignal(probe(accountHome, signal), signal)
    if (
      deps.store.retirementRevision(agent) !== revision ||
      deps.probes?.[agent]?.readInitializeOnly !== probe
    ) {
      return { origin: 'unknown' }
    }
    if (
      result.models.length > 0 &&
      !result.unavailable &&
      deps.store.get(fingerprint) === previous
    ) {
      deps.store.recordSuccess(fingerprint, agent, result, 'discovery')
    }
    return {
      origin: 'probe',
      fetchedAt: Date.now(),
      models: result.models,
      ...(result.previewReportedEmpty ? { previewReportedEmpty: true as const } : {}),
      unavailable: result.unavailable,
      listingNamesConfiguredModel: false
    }
  } catch (error) {
    const unavailable = agentModelCatalogProbeUnavailability(error)
    if (unavailable) {
      return { origin: 'unknown', unavailable }
    }
    const reason = error instanceof AgentModelCatalogProbeError ? error.reason : undefined
    if (
      isAbortSignalReason(deadline, error) ||
      providerRequestTimeoutOf(error)?.method === 'initialize' ||
      reason === 'timeout'
    ) {
      return { origin: 'unknown', previewError: 'timeout' }
    }
    if (reason === 'unavailable' || reason === 'invalid-response') {
      return {
        origin: 'unknown',
        previewError: reason === 'unavailable' ? 'unavailable' : 'invalid_response'
      }
    }
    throw error
  }
}
