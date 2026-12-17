import { agentSubagentsEqual } from '../agent-status/contracts/agent-status-subagent-snapshot'
import type { AgentHookSource } from './transport/agent-hook-relay'
import type { AgentHookEventPayload } from './listener-event'
import type { HookListenerState } from './listener-state'
import { hasCodexTranscriptSubagents } from './providers/codex/codex-state'
import { hasMuseSessionLog } from './providers/muse/muse-events'
import { hasPendingCodexSubagentIdentity } from './providers/codex/codex-subagent-roster'
import { parseHookEnvelope } from './hook-envelope'
import {
  readCodexTranscriptPoll,
  type CodexTranscriptPollReads
} from './providers/codex/codex-transcript-poll'
import {
  projectAntigravityTerminalRoster,
  readAntigravityTerminalMembers
} from './providers/antigravity/antigravity-terminal-roster'

export function currentTranscriptPoll<T>(
  original: T,
  current: T | undefined,
  owns: (poll: T) => boolean
): T | undefined {
  return owns(original) ? original : current && owns(current) ? current : undefined
}

export function replaceTranscriptPollOriginal<T extends AgentHookEventPayload>(
  previous: T,
  next: T,
  ...polls: ({ original: T } | undefined)[]
): void {
  if (next.paneKey !== previous.paneKey) {
    return
  }
  for (const poll of polls) {
    if (poll?.original === previous) {
      poll.original = next
    }
  }
}

export async function readAsyncHookTranscriptPoll<
  T extends { source: AgentHookSource; original: AgentHookEventPayload }
>(
  state: HookListenerState,
  poll: T,
  owner: () => T | undefined,
  apply: (poll: T, codexReads?: CodexTranscriptPollReads, antigravityPoll?: T['original']) => void
): Promise<void> {
  const paneKey = poll.original.paneKey
  if (poll.source === 'codex') {
    const reads = await readCodexTranscriptPoll(state, paneKey)
    try {
      const latest = owner()
      if (latest?.source === 'codex') {
        apply(latest, reads)
      }
    } finally {
      reads.batch.release()
    }
    return
  }
  const work = state.antigravityChildWorkByPaneKey.get(paneKey)
  const roster = work?.terminalRoster
  if (!work || !roster) {
    return
  }
  const members = await readAntigravityTerminalMembers(roster.brainDir, roster.rootId)
  if (owner() === poll && work.terminalRoster === roster) {
    roster.members = members
    apply(poll, undefined, projectAntigravityTerminalRoster<T['original']>(poll.original, work))
  }
}

export function shouldPollHookTranscript(
  state: HookListenerState,
  source: AgentHookSource,
  event: AgentHookEventPayload
): boolean {
  if (source === 'codex') {
    return (
      hasCodexTranscriptSubagents(state, event.paneKey) ||
      hasPendingCodexSubagentIdentity(state.codexSubagentRosterByPaneKey.get(event.paneKey)) ||
      (state.codexLeadStateByPaneKey.get(event.paneKey)?.state !== 'done' &&
        Boolean(state.codexSubagentTranscriptByPaneKey.get(event.paneKey)?.parent.filePath))
    )
  }
  if (source === 'muse') {
    // Muse question waits/answers exist only in the session log.
    return event.payload.state !== 'done' && hasMuseSessionLog(state, event.paneKey)
  }
  if (source === 'antigravity') {
    const work = state.antigravityChildWorkByPaneKey.get(event.paneKey)
    return (
      event.payload.state !== 'done' &&
      work?.terminalRoster?.rootId === event.providerSession?.id &&
      Boolean(
        work?.subagentParent || work?.swarmWaitParked || work?.terminalRoster?.members?.length
      )
    )
  }
  return false
}

const MUSE_POLL_MS = 1_000
// Why: a Muse session killed before Stop leaves a log nobody writes. Silence cannot prove exit (a
// live quiet session may still log a question), so back off to one stat per 5s instead of stopping.
const MUSE_QUIET_POLL_MAX_MS = 5_000

/** Log growth, a status change, or any hook for the session restores the 1s cadence. */
export function nextMusePollDelay(previousMs?: number, quiet = false): number {
  return quiet ? Math.min((previousMs ?? MUSE_POLL_MS) * 2, MUSE_QUIET_POLL_MAX_MS) : MUSE_POLL_MS
}

export function museLogOffset(state: HookListenerState, paneKey: string): number | undefined {
  return state.musePaneStateByPaneKey.get(paneKey)?.log?.cursor.offset
}

/** The pane of an ignored hook (e.g. PermissionRequest) from the active Muse session, whose poll it re-arms. */
export function museHookPollPane(
  state: HookListenerState,
  body: unknown,
  env: string
): string | undefined {
  const hook = parseHookEnvelope(state, 'muse', body, env)
  if (!hook) {
    return undefined
  }
  const row = state.lastStatusByPaneKey.get(hook.paneKey)
  const session = hook.hookPayloadRecord.session_id
  return row?.payload.agentType === 'muse' &&
    row.payload.state !== 'done' &&
    row.worktreeId === hook.worktreeId &&
    typeof session === 'string' &&
    session === row.providerSession?.id
    ? hook.paneKey
    : undefined
}

/** Child rollout discovery keeps its existing cadence; only a root-only pane can use one file watch. */
export function hookTranscriptWatchPath(
  state: HookListenerState,
  source: AgentHookSource,
  paneKey: string
): string | undefined {
  return source === 'codex' && !hasCodexTranscriptSubagents(state, paneKey)
    ? state.codexSubagentTranscriptByPaneKey.get(paneKey)?.parent.filePath
    : undefined
}

export function retainLeadTimestamp<T extends AgentHookEventPayload>(
  incoming: T,
  previous?: AgentHookEventPayload
): T {
  const lead = incoming.payload.mainAgent
  const prior = previous?.payload.mainAgent
  if (
    !lead ||
    !prior ||
    incoming.payload.agentType !== previous?.payload.agentType ||
    lead.state !== prior.state ||
    lead.outcome !== prior.outcome ||
    lead.stateStartedAt === prior.stateStartedAt
  ) {
    return incoming
  }
  const mainAgent = { ...lead, stateStartedAt: prior.stateStartedAt }
  return { ...incoming, payload: { ...incoming.payload, mainAgent } }
}

export function transcriptPollUpdate<T extends AgentHookEventPayload>(
  source: AgentHookSource,
  original: T,
  polled: T
): T | undefined {
  if (original === polled) {
    return undefined
  }
  if (source === 'muse') {
    const changed =
      polled.payload.state !== original.payload.state ||
      polled.payload.interactivePrompt !== original.payload.interactivePrompt
    // Replayed prompt bodies cannot create new prompt or turn boundaries.
    return changed
      ? { ...polled, hasExplicitPrompt: undefined, hookEventName: undefined }
      : undefined
  }
  const subagentsChanged = !agentSubagentsEqual(
    polled.payload.subagents,
    original.payload.subagents
  )
  const leadChanged =
    polled.payload.mainAgent?.state !== original.payload.mainAgent?.state ||
    polled.payload.mainAgent?.outcome !== original.payload.mainAgent?.outcome
  if (
    !subagentsChanged &&
    !leadChanged &&
    (source !== 'antigravity' || original.payload.state === polled.payload.state)
  ) {
    return undefined
  }
  // Keep root Stop for remote turn-end derivation, but unlabel failures so clients cannot derive success.
  const replayedStop =
    polled.hookEventName === 'Stop' &&
    original.payload.mainAgent?.state !== 'done' &&
    polled.payload.mainAgent?.outcome !== 'failure'
  return {
    ...retainLeadTimestamp(polled, original),
    hasExplicitPrompt: undefined,
    hookEventName: replayedStop ? 'Stop' : undefined
  }
}
