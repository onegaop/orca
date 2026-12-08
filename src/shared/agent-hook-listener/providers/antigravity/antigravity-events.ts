import {
  normalizeAgentStatusPayload,
  type ParsedAgentStatusPayload
} from '../../../agent-status/contracts/agent-status-types'
import { isAgentStatusHeldOpenByChildWork } from '../../../agent-status/lifecycle/agent-lead-status-fold'
import { readFirstString } from '../../interactive-tool'
import type { AntigravityChildWork } from '../../listener-event'
import type { HookListenerState } from '../../listener-state'
import type { AntigravityTranscriptOrigin } from '../../pane-provider-session'
import { resolvePrompt, resolveToolState } from '../../prompt-fields'
import { extractToolFields, isNewTurnEvent } from '../../provider-event-routing'
import { readLastUserPromptFromTranscript } from '../../transcript-lines'
import {
  antigravityTranscriptReadsPrefetched,
  markAntigravityTerminalRosterUpdated,
  prefetchedAntigravityTerminalRoster,
  prefetchedAntigravityUserPrompt
} from './antigravity-transcript-prefetch-scope'
import {
  activeAntigravityTerminalMembers,
  recordAntigravityTerminalChild
} from './antigravity-terminal-roster'
import { readAntigravityToolCall } from './antigravity-tool-fields'
import {
  ANTIGRAVITY_TUI_CONVERSATION_EVENT,
  isAntigravityChildConversationHook,
  isAntigravityConversationUuid,
  isAntigravityStopCanceled,
  isAntigravityStopFailed,
  isAntigravityStopStillBusy,
  isAntigravitySubagentTool,
  isAntigravitySwarmWaitTool,
  recoverAntigravityChildSubagentParent,
  updateAntigravityChildActivity
} from './antigravity-event-rules'

export function isAntigravityFeedbackTool(toolName: string | undefined): boolean {
  return toolName === 'ask_question' || toolName === 'ask_permission'
}

/** agy sends a backgrounded run_command's PostToolUse only when the command ends; daemons are never expected to. */
function trackAntigravityBackgroundCommand(
  state: HookListenerState,
  paneKey: string,
  eventName: unknown,
  conversationId: string | undefined,
  hookPayload: Record<string, unknown>
): boolean {
  const { toolName, toolInputSource } = readAntigravityToolCall(hookPayload)
  const stepIdx = hookPayload.stepIdx
  if (
    toolName !== 'run_command' ||
    !conversationId ||
    typeof stepIdx !== 'number' ||
    (eventName !== 'PreToolUse' && eventName !== 'PostToolUse')
  ) {
    return false
  }
  const key = `${conversationId}:${stepIdx}`
  if (eventName === 'PostToolUse') {
    return state.antigravityChildWorkByPaneKey.get(paneKey)?.commands?.delete(key) === true
  }
  const args =
    typeof toolInputSource === 'object' && toolInputSource !== null ? toolInputSource : {}
  if ('IsDaemon' in args && args.IsDaemon === true) {
    return false
  }
  const work = antigravityChildWork(state, paneKey)
  work.commands = (work.commands ?? new Set()).add(key)
  return false
}

function antigravityChildWork(state: HookListenerState, paneKey: string): AntigravityChildWork {
  let work = state.antigravityChildWorkByPaneKey.get(paneKey)
  if (!work) {
    work = {}
    state.antigravityChildWorkByPaneKey.set(paneKey, work)
  }
  return work
}

export function normalizeAntigravityEvent(
  state: HookListenerState,
  eventName: unknown,
  promptText: string,
  paneKey: string,
  hookPayload: Record<string, unknown>,
  transcriptOrigin: AntigravityTranscriptOrigin = 'unknown'
): ParsedAgentStatusPayload | null {
  const transcriptPath = readFirstString(hookPayload, ['transcriptPath', 'transcript_path'])
  const conversationId = readFirstString(hookPayload, ['conversationId', 'conversation_id'])
  const existingWork = state.antigravityChildWorkByPaneKey.get(paneKey)
  const lastStatus = state.lastStatusByPaneKey.get(paneKey)
  if (eventName === ANTIGRAVITY_TUI_CONVERSATION_EVENT) {
    const agentState = readFirstString(hookPayload, ['agent_state', 'agentState'])
    if (
      agentState !== 'idle' ||
      !isAntigravityConversationUuid(conversationId) ||
      (lastStatus?.source === 'antigravity' && lastStatus.providerSession?.id === conversationId)
    ) {
      return null
    }
    state.antigravityChildWorkByPaneKey.delete(paneKey)
    state.lastPromptByPaneKey.delete(paneKey)
    return normalizeAgentStatusPayload({
      agentType: 'antigravity',
      state: 'done',
      prompt: '',
      sessionBoundary: true
    })
  }
  const rosterReads = prefetchedAntigravityTerminalRoster(paneKey)
  const knownRootId =
    (!existingWork?.subagentParentProvisional ? existingWork?.subagentParent : undefined) ??
    (lastStatus?.payload.agentType === 'antigravity' ? lastStatus.providerSession?.id : undefined)

  if (
    isAntigravityChildConversationHook(
      hookPayload,
      conversationId,
      knownRootId,
      existingWork,
      transcriptOrigin
    )
  ) {
    if (conversationId) {
      const work = antigravityChildWork(state, paneKey)
      if (lastStatus?.payload.state !== 'done') {
        recoverAntigravityChildSubagentParent(work, hookPayload, knownRootId)
      }
      updateAntigravityChildActivity(work, conversationId, eventName, hookPayload)
      const roster = work.terminalRoster
      if (
        roster &&
        lastStatus?.payload.agentType === 'antigravity' &&
        lastStatus.payload.state !== 'done' &&
        lastStatus.providerSession?.id === roster.rootId
      ) {
        if (rosterReads?.rootId === roster.rootId && rosterReads.brainDir === roster.brainDir) {
          roster.members = rosterReads.members
        }
        recordAntigravityTerminalChild(roster, conversationId, eventName, hookPayload)
        markAntigravityTerminalRosterUpdated(paneKey)
      }
    }
    return null
  }
  if (
    existingWork?.subagentParent &&
    conversationId &&
    conversationId !== existingWork.subagentParent
  ) {
    delete existingWork.subagentParent
    delete existingWork.subagentParentProvisional
    delete existingWork.openSubagents
    delete existingWork.swarmWaitParked
    delete existingWork.swarmWaitParkedChildren
    delete existingWork.terminalRoster
  }
  // Recover helper ownership across restarts when the restored row was held open by subagents.
  if (
    conversationId &&
    !state.antigravityChildWorkByPaneKey.get(paneKey)?.subagentParent &&
    lastStatus?.payload.agentType === 'antigravity' &&
    lastStatus.providerSession?.id === conversationId &&
    lastStatus.payload.workingMode !== 'monitoring' &&
    isAgentStatusHeldOpenByChildWork(lastStatus.payload)
  ) {
    const work = antigravityChildWork(state, paneKey)
    work.subagentParent = conversationId
    delete work.subagentParentProvisional
  }
  const pendingHelpersIdle = state.antigravityChildWorkByPaneKey.get(paneKey)
  // The parent's busy or swarm_wait Stop may land after its last subagent's; only other parent work reopens the run.
  if (
    pendingHelpersIdle &&
    !(
      eventName === 'Stop' &&
      (isAntigravityStopStillBusy(hookPayload) || pendingHelpersIdle.swarmWaitParked === true)
    )
  ) {
    delete pendingHelpersIdle.helpersIdleAt
  }
  if (eventName === 'PreInvocation') {
    state.antigravityCompletedTranscriptByPaneKey.delete(paneKey)
    if (pendingHelpersIdle) {
      delete pendingHelpersIdle.swarmWaitParked
    }
  } else if (
    transcriptPath &&
    eventName !== 'Stop' &&
    state.antigravityCompletedTranscriptByPaneKey.get(paneKey) === transcriptPath
  ) {
    // Ignore bookkeeping PostToolUse after Stop so finished rows do not resurrect.
    return null
  }

  const toolName = readAntigravityToolCall(hookPayload).toolName
  if (
    conversationId &&
    (eventName === 'PreToolUse' || eventName === 'PostToolUse') &&
    isAntigravitySubagentTool(toolName)
  ) {
    const work = antigravityChildWork(state, paneKey)
    work.subagentParent = conversationId
    delete work.subagentParentProvisional
  }
  if (isAntigravitySwarmWaitTool(toolName)) {
    if (eventName === 'PreToolUse') {
      antigravityChildWork(state, paneKey).swarmWaitParked = true
    } else if (eventName === 'PostToolUse') {
      const work = antigravityChildWork(state, paneKey)
      // A failed or invalid swarm_wait lets the turn continue instead of parking on Stop.
      if (readFirstString(hookPayload, ['error'])) {
        delete work.swarmWaitParked
      } else {
        work.swarmWaitParked = true
      }
    }
  }
  const commandEnded = trackAntigravityBackgroundCommand(
    state,
    paneKey,
    eventName,
    conversationId,
    hookPayload
  )
  if (rosterReads && rosterReads.rootId === conversationId) {
    const work = antigravityChildWork(state, paneKey)
    const previous =
      work.terminalRoster?.rootId === conversationId ? work.terminalRoster : undefined
    work.terminalRoster = {
      rootId: rosterReads.rootId,
      brainDir: rosterReads.brainDir,
      startedAt: previous?.startedAt ?? Date.now(),
      observed: previous?.observed ?? new Map(),
      members: rosterReads.members
    }
  }

  const stopStillBusy = eventName === 'Stop' && isAntigravityStopStillBusy(hookPayload)
  const stopFailed = eventName === 'Stop' && isAntigravityStopFailed(hookPayload)
  const childWork = state.antigravityChildWorkByPaneKey.get(paneKey)
  // swarm_wait ends the coordinator's turn via TERMINAL_CUSTOM_HOOK while waiting for swarm posts;
  // it can report fullyIdle=true even though the swarm is not finished.
  const stopParkedBySwarmWait =
    eventName === 'Stop' &&
    childWork?.swarmWaitParked === true &&
    !stopFailed &&
    !isAntigravityStopCanceled(hookPayload)
  const stopContinuesRun = stopStillBusy || stopParkedBySwarmWait
  // agy ends the parent's turn with fullyIdle=false while its helpers run, or on swarm_wait while
  // parked for swarm posts; either way helpers hold the pane open.
  const heldOpenByHelpers =
    stopParkedBySwarmWait ||
    (stopStillBusy && !stopFailed && childWork?.subagentParent !== undefined)
  // A backgrounded command holds it the same way, as monitoring so silence can still bound it.
  const heldOpenByCommands =
    stopStillBusy && !stopFailed && !heldOpenByHelpers && (childWork?.commands?.size ?? 0) > 0
  const roster = childWork?.terminalRoster
  const subagents =
    roster && (eventName !== 'Stop' || stopContinuesRun)
      ? activeAntigravityTerminalMembers(roster)
      : []
  const leadAfterCommand =
    commandEnded &&
    lastStatus?.providerSession?.id === conversationId &&
    lastStatus?.payload.mainAgent?.state === 'done'
      ? lastStatus.payload.mainAgent
      : undefined
  const stateName =
    eventName === 'PreToolUse' && isAntigravityFeedbackTool(toolName)
      ? 'waiting'
      : eventName === 'Stop'
        ? stopContinuesRun
          ? 'working'
          : 'done'
        : eventName === 'PreInvocation' ||
            eventName === 'PostInvocation' ||
            eventName === 'PreToolUse' ||
            eventName === 'PostToolUse'
          ? 'working'
          : null

  if (!stateName) {
    return null
  }

  const failed = stateName === 'done' && stopFailed
  const resetsTurn = isNewTurnEvent('antigravity', eventName)
  // Cache prompts per turn instead of rescanning large transcripts per hook.
  const cachedPrompt = resetsTurn ? undefined : state.lastPromptByPaneKey.get(paneKey)
  const effectivePrompt =
    promptText ||
    cachedPrompt ||
    (transcriptPath
      ? antigravityTranscriptReadsPrefetched()
        ? prefetchedAntigravityUserPrompt(transcriptPath)?.prompt
        : readLastUserPromptFromTranscript(transcriptPath)
      : undefined) ||
    ''
  const snapshot = resolveToolState(
    state,
    paneKey,
    stopContinuesRun ? {} : extractToolFields('antigravity', eventName, hookPayload),
    { resetOnNewTurn: resetsTurn }
  )

  const payload = normalizeAgentStatusPayload({
    state: subagents.some((agent) => agent.state === 'waiting') ? 'waiting' : stateName,
    prompt: resolvePrompt(state, paneKey, effectivePrompt, {
      resetOnNewTurn: resetsTurn
    }),
    agentType: 'antigravity',
    model:
      readFirstString(hookPayload, ['modelName', 'model']) ??
      (lastStatus?.providerSession?.id === conversationId ? lastStatus?.payload.model : undefined),
    subagents: subagents.length ? subagents : undefined,
    toolName: snapshot.toolName,
    toolInput: snapshot.toolInput,
    interactivePrompt: snapshot.interactivePrompt,
    lastAssistantMessage: snapshot.lastAssistantMessage,
    lastAssistantMessageIsToolOutput: snapshot.lastAssistantMessageIsToolOutput,
    ...(heldOpenByCommands ? { workingMode: 'monitoring' as const } : {}),
    mainAgent:
      leadAfterCommand ??
      (failed || heldOpenByHelpers || heldOpenByCommands
        ? { state: 'done', stateStartedAt: Date.now(), outcome: failed ? 'failure' : undefined }
        : undefined)
  })
  // Stop between tools or after swarm_wait keeps the run open; only a non-parked idle Stop is terminal.
  if (eventName === 'Stop' && !stopContinuesRun) {
    state.antigravityChildWorkByPaneKey.delete(paneKey)
    if (transcriptPath) {
      state.antigravityCompletedTranscriptByPaneKey.set(paneKey, transcriptPath)
    }
  }
  return payload
}
