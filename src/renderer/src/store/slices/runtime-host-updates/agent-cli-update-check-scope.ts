import {
  AGENT_CLI_UPDATE_AGENTS,
  type AgentCliChannelLag,
  type AgentCliUpdate,
  type AgentCliUpdateAgent
} from '../../../../../shared/agent-launch/installation/agent-cli-update'
import {
  agentCliUpdateRunsAfterCheck,
  sameAgentCliUpdates,
  type AgentCliUpdateHost
} from '../../../../../shared/agent-launch/installation/agent-cli-update-runs'

export const FULL_CHECK_SCOPE = ''

export const agentCliCheckScopeKey = (
  agents: readonly AgentCliUpdateAgent[] | undefined,
  refresh: boolean
): string => `${agents ? [...new Set(agents)].sort().join(',') : ''}${refresh ? '|refresh' : ''}`

function mergeByAgent<T extends { agent: AgentCliUpdateAgent }>(
  existing: readonly T[],
  incoming: readonly T[],
  eligible: ReadonlySet<AgentCliUpdateAgent>
): T[] {
  const byAgent = new Map(existing.map((e) => [e.agent, e]))
  eligible.forEach((a) => byAgent.delete(a))
  incoming.forEach((e) => eligible.has(e.agent) && byAgent.set(e.agent, e))
  return AGENT_CLI_UPDATE_AGENTS.flatMap((a) => (byAgent.has(a) ? [byAgent.get(a)!] : []))
}

export function applyAgentCliCheckAnswer(
  host: AgentCliUpdateHost,
  updates: readonly AgentCliUpdate[],
  channelLags: readonly AgentCliChannelLag[],
  atLatest: readonly AgentCliUpdateAgent[] | undefined,
  eligible: ReadonlySet<AgentCliUpdateAgent>,
  sentAt: number,
  unavailable: NonNullable<AgentCliUpdateHost['unavailable']> = []
): AgentCliUpdateHost {
  const nextUpdates = mergeByAgent(host.updates, updates, eligible)
  const nextLags = mergeByAgent(host.channelLags ?? [], channelLags, eligible)
  const eligibleAtLatest = atLatest?.filter((agent) => eligible.has(agent))
  const previousUnavailable = host.unavailable ?? []
  const nextUnavailable = mergeByAgent(previousUnavailable, unavailable, eligible)
  const sameUnavailable =
    previousUnavailable.length === nextUnavailable.length &&
    nextUnavailable.every(
      (item, index) =>
        item.agent === previousUnavailable[index].agent &&
        item.managedVersion === previousUnavailable[index].managedVersion
    )
  const runs = agentCliUpdateRunsAfterCheck(
    host.runs,
    eligibleAtLatest,
    sentAt,
    unavailable.filter(({ agent }) => eligible.has(agent))
  )
  const stale = host.updated !== undefined && nextUpdates.some((u) => host.updated?.[u.agent])
  if (
    sameUnavailable &&
    runs === host.runs &&
    !stale &&
    sameAgentCliUpdates(host.updates, nextUpdates, host.channelLags, nextLags)
  ) {
    return host
  }
  const updated = host.updated ? { ...host.updated } : undefined
  if (updated) {
    nextUpdates.forEach((u) => delete updated[u.agent])
  }
  return {
    updates: nextUpdates,
    ...(nextUnavailable.length ? { unavailable: nextUnavailable } : {}),
    ...(nextLags.length > 0 ? { channelLags: nextLags } : {}),
    runs,
    ...(updated && Object.keys(updated).length > 0 ? { updated } : {})
  }
}

export function setScopedEntry<K, V>(
  outer: Map<string, Map<K, V>>,
  hostKey: string,
  key: K,
  value: V
): void {
  const inner = outer.get(hostKey) ?? new Map<K, V>()
  outer.set(hostKey, inner)
  inner.set(key, value)
}
