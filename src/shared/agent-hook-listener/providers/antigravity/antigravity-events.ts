import {
  normalizeAgentStatusPayload,
  type ParsedAgentStatusPayload
} from '../../../agent-status/contracts/agent-status-types'
import type { AgentSubagentSnapshot } from '../../../agent-status/contracts/agent-status-subagent-snapshot'
import type { AgentChildWorkLiveness } from '../../../agent-status/child-work/agent-status-child-work-liveness'
import {
  continueMainAgentStatus,
  foldAgentLeadStatus
} from '../../../agent-status/lifecycle/agent-lead-status-fold'
import { readFirstString } from '../../interactive-tool'
import type { AntigravityTranscriptOrigin } from './antigravity-brain-metadata'
import type { HookListenerState } from '../../listener-state'
import { resolvePrompt, resolveToolState } from '../../prompt-fields'
import { extractToolFields, isNewTurnEvent } from '../../provider-event-routing'
import { readLastUserPromptFromTranscript } from '../../transcript-lines'
import {
  isAntigravityFeedbackTool,
  isAntigravityHelperSpawnTool,
  isAntigravityStopCanceled,
  isAntigravityStopFailed,
  isAntigravityStopStillBusy,
  isAntigravitySubagentTool,
  isRecognizedAntigravityEvent,
  resolveSimpleAntigravityEventState
} from './antigravity-event-rules'
import {
  classifyAntigravityTranscriptOrigin,
  normalizeAntigravityModel,
  readAntigravityTranscriptModel,
  resolveAntigravityBrainDirectory
} from './antigravity-brain-metadata'
import {
  getOrCreateAntigravityPaneState,
  reconcileAntigravityActiveSubagents,
  recordAntigravityChildHook,
  type AntigravityPaneChildState
} from './antigravity-subagent-roster'
import { trackAntigravityBackgroundCommand } from './antigravity-pane-state'
import { readAntigravityToolCall } from './antigravity-tool-fields'

export { isAntigravityFeedbackTool }

export function isAntigravityInSessionChildHook(
  state: HookListenerState,
  paneKey: string,
  hookPayload: Record<string, unknown>,
  transcriptOrigin?: AntigravityTranscriptOrigin
): boolean {
  const rootConversationId = state.antigravityChildWorkByPaneKey.get(paneKey)?.rootConversationId
  const conversationId = readFirstString(hookPayload, ['conversationId', 'conversation_id'])
  const reportedParent = readFirstString(hookPayload, [
    'parentConversationId',
    'parent_conversation_id',
    'rootConversationId',
    'root_conversation_id'
  ])
  if (reportedParent && conversationId && reportedParent !== conversationId) {
    return true
  }
  if (!rootConversationId || !conversationId || conversationId === rootConversationId) {
    return false
  }
  const transcriptPath = readFirstString(hookPayload, ['transcriptPath', 'transcript_path'])
  return (transcriptOrigin ?? classifyAntigravityTranscriptOrigin(transcriptPath)) !== 'root'
}

export function buildAntigravityFoldedStatusPayload(
  state: HookListenerState,
  paneKey: string,
  paneState: AntigravityPaneChildState,
  now: number,
  options?: { subagents?: AgentSubagentSnapshot[]; failed?: boolean }
): ParsedAgentStatusPayload | null {
  const subagents = options?.subagents ?? reconcileAntigravityActiveSubagents(paneState, now)
  const leadState = paneState.leadState ?? 'working'
  const leadStateStartedAt = paneState.leadStateStartedAt ?? now
  const hasWaitingSubagent = subagents.some((subagent) => subagent.state === 'waiting')
  const hasCommands = (paneState.commands?.size ?? 0) > 0
  const liveness: AgentChildWorkLiveness = hasWaitingSubagent
    ? 'waiting'
    : paneState.swarmWaitParked === true ||
        subagents.length > 0 ||
        (leadState === 'done' && paneState.awaitingInitialHelperDiscovery === true)
      ? 'working'
      : hasCommands
        ? 'monitoring'
        : null
  const folded = foldAgentLeadStatus({ leadState, childWorkLiveness: liveness })
  const snapshot = state.lastToolByPaneKey.get(paneKey)
  const prompt = state.lastPromptByPaneKey.get(paneKey) ?? ''
  const mainAgent =
    liveness !== null || options?.failed
      ? {
          state: leadState,
          stateStartedAt: leadStateStartedAt,
          ...(options?.failed ? { outcome: 'failure' as const } : {})
        }
      : undefined

  return normalizeAgentStatusPayload({
    state: folded.stateName,
    ...(folded.workingMode ? { workingMode: folded.workingMode } : {}),
    prompt,
    agentType: 'antigravity',
    model: paneState.leadModel,
    toolName: snapshot?.toolName,
    toolInput: snapshot?.toolInput,
    interactivePrompt: snapshot?.interactivePrompt,
    lastAssistantMessage: snapshot?.lastAssistantMessage,
    lastAssistantMessageIsToolOutput: snapshot?.lastAssistantMessageIsToolOutput,
    subagents: subagents.length > 0 ? subagents : undefined,
    ...(mainAgent ? { mainAgent } : {})
  })
}

function normalizeColdChildAntigravityEvent(
  state: HookListenerState,
  eventName: unknown,
  promptText: string,
  paneKey: string,
  hookPayload: Record<string, unknown>,
  transcriptPath: string | undefined
): ParsedAgentStatusPayload | null {
  const toolName = readAntigravityToolCall(hookPayload).toolName
  const stopStillBusy = eventName === 'Stop' && isAntigravityStopStillBusy(hookPayload)
  const stateName = resolveSimpleAntigravityEventState(eventName, toolName, stopStillBusy)
  if (!stateName) {
    return null
  }
  const failed = stateName === 'done' && isAntigravityStopFailed(hookPayload)
  const resetsTurn = isNewTurnEvent('antigravity', eventName)
  const cachedPrompt = resetsTurn ? undefined : state.lastPromptByPaneKey.get(paneKey)
  const effectivePrompt =
    promptText || cachedPrompt || readLastUserPromptFromTranscript(transcriptPath) || ''
  const snapshot = resolveToolState(
    state,
    paneKey,
    extractToolFields('antigravity', eventName, hookPayload),
    { resetOnNewTurn: resetsTurn }
  )
  return normalizeAgentStatusPayload({
    state: stateName,
    prompt: resolvePrompt(state, paneKey, effectivePrompt, { resetOnNewTurn: resetsTurn }),
    agentType: 'antigravity',
    model: normalizeAntigravityModel(
      readFirstString(hookPayload, ['modelName', 'model', 'model_name'])
    ),
    toolName: snapshot.toolName,
    toolInput: snapshot.toolInput,
    interactivePrompt: snapshot.interactivePrompt,
    lastAssistantMessage: snapshot.lastAssistantMessage,
    lastAssistantMessageIsToolOutput: snapshot.lastAssistantMessageIsToolOutput,
    ...(failed
      ? {
          mainAgent: {
            state: 'done' as const,
            stateStartedAt: Date.now(),
            outcome: 'failure' as const
          }
        }
      : {})
  })
}

export function normalizeAntigravityEvent(
  state: HookListenerState,
  eventName: unknown,
  promptText: string,
  paneKey: string,
  hookPayload: Record<string, unknown>,
  transcriptOrigin?: AntigravityTranscriptOrigin
): ParsedAgentStatusPayload | null {
  if (!isRecognizedAntigravityEvent(eventName)) {
    return null
  }
  const now = Date.now()
  const transcriptPath = readFirstString(hookPayload, ['transcriptPath', 'transcript_path'])
  const conversationId = readFirstString(hookPayload, ['conversationId', 'conversation_id'])
  const origin = transcriptOrigin ?? classifyAntigravityTranscriptOrigin(transcriptPath)
  const existingPaneState = state.antigravityChildWorkByPaneKey.get(paneKey)

  // Cold child hooks after a restart must carry no root resume/child ownership.
  const childHook = isAntigravityInSessionChildHook(state, paneKey, hookPayload, origin)
  if (!existingPaneState?.rootConversationId && (origin === 'child' || childHook)) {
    // A finished local root still owns the pane after its live roster has been removed.
    if (state.antigravityCompletedTranscriptByPaneKey.has(paneKey)) {
      return null
    }
    return normalizeColdChildAntigravityEvent(
      state,
      eventName,
      promptText,
      paneKey,
      hookPayload,
      transcriptPath
    )
  }

  if (existingPaneState?.rootConversationId && conversationId && childHook) {
    // A monitor that first appears after the coordinator finished must not reopen the pane.
    if (
      existingPaneState.leadState === 'done' &&
      !existingPaneState.swarmWaitParked &&
      !existingPaneState.awaitingInitialHelperDiscovery &&
      !existingPaneState.children.has(conversationId)
    ) {
      return null
    }
    trackAntigravityBackgroundCommand(existingPaneState, eventName, conversationId, hookPayload)
    recordAntigravityChildHook(
      existingPaneState,
      conversationId,
      eventName,
      hookPayload,
      transcriptPath,
      now
    )
    return buildAntigravityFoldedStatusPayload(state, paneKey, existingPaneState, now)
  }

  if (
    conversationId &&
    existingPaneState?.rootConversationId &&
    existingPaneState.rootConversationId !== conversationId &&
    origin === 'root'
  ) {
    state.antigravityChildWorkByPaneKey.delete(paneKey)
    state.antigravityCompletedTranscriptByPaneKey.delete(paneKey)
  }

  const isCompletedBookkeeping = Boolean(
    transcriptPath &&
    eventName !== 'Stop' &&
    state.antigravityCompletedTranscriptByPaneKey.get(paneKey) === transcriptPath
  )
  if (eventName === 'PreInvocation') {
    state.antigravityCompletedTranscriptByPaneKey.delete(paneKey)
  } else if (isCompletedBookkeeping) {
    const active = existingPaneState
      ? reconcileAntigravityActiveSubagents(existingPaneState, now)
      : []
    if (active.length === 0) {
      // Ignore bookkeeping PostToolUse after Stop so finished rows do not resurrect.
      return null
    }
  }

  const paneState = getOrCreateAntigravityPaneState(state, paneKey)
  const toolName = readAntigravityToolCall(hookPayload).toolName
  const brainDir = resolveAntigravityBrainDirectory(hookPayload, transcriptPath)
  if (
    conversationId &&
    !paneState.rootConversationId &&
    (origin === 'root' ||
      (!transcriptPath &&
        (Boolean(promptText || readFirstString(hookPayload, ['lastUserInput'])) ||
          isAntigravitySubagentTool(toolName))))
  ) {
    paneState.rootConversationId = conversationId
  }
  if (brainDir && (!conversationId || paneState.rootConversationId === conversationId)) {
    paneState.rootBrainDir = brainDir
  }

  const resetsTurn = isNewTurnEvent('antigravity', eventName)
  if (resetsTurn) {
    delete paneState.swarmWaitParked
  } else if (toolName === 'swarm_wait') {
    if (eventName === 'PreToolUse') {
      paneState.swarmWaitParked = true
    } else if (eventName === 'PostToolUse') {
      paneState.swarmWaitParked = !readFirstString(hookPayload, ['error'])
    }
  }
  const stopParkedBySwarmWait =
    eventName === 'Stop' &&
    paneState.swarmWaitParked === true &&
    !isAntigravityStopFailed(hookPayload) &&
    !isAntigravityStopCanceled(hookPayload)
  if (eventName === 'Stop' && !stopParkedBySwarmWait) {
    delete paneState.swarmWaitParked
  }
  const stopStillBusy = eventName === 'Stop' && isAntigravityStopStillBusy(hookPayload)
  if (resetsTurn || (eventName === 'Stop' && !stopStillBusy && !stopParkedBySwarmWait)) {
    paneState.awaitingInitialHelperDiscovery = false
  }
  if (eventName === 'PreToolUse' && isAntigravityHelperSpawnTool(toolName)) {
    paneState.awaitingInitialHelperDiscovery = true
  }
  const finishedBackgroundCommand = trackAntigravityBackgroundCommand(
    paneState,
    eventName,
    conversationId,
    hookPayload
  )
  const hookModel = normalizeAntigravityModel(readFirstString(hookPayload, ['modelName', 'model']))
  paneState.leadModel =
    hookModel ?? paneState.leadModel ?? readAntigravityTranscriptModel(transcriptPath)

  const subagents = reconcileAntigravityActiveSubagents(paneState, now)
  const hasBackgroundHold =
    subagents.length > 0 ||
    paneState.awaitingInitialHelperDiscovery === true ||
    (paneState.commands?.size ?? 0) > 0
  const preservesDoneLead =
    paneState.leadState === 'done' &&
    !resetsTurn &&
    eventName === 'PostToolUse' &&
    (isCompletedBookkeeping || finishedBackgroundCommand)
  // Stop between tools reports fullyIdle=false without background work; stay working until truly idle or held.
  const leadState = preservesDoneLead
    ? 'done'
    : eventName === 'PreToolUse' && isAntigravityFeedbackTool(toolName)
      ? 'waiting'
      : eventName === 'Stop'
        ? stopStillBusy && !hasBackgroundHold && !stopParkedBySwarmWait
          ? 'working'
          : 'done'
        : 'working'

  const previousLead =
    paneState.leadState && paneState.leadStateStartedAt !== undefined
      ? { state: paneState.leadState, stateStartedAt: paneState.leadStateStartedAt }
      : undefined
  const nextLead = continueMainAgentStatus(previousLead, { state: leadState }, now)
  paneState.leadState = nextLead.state
  paneState.leadStateStartedAt = nextLead.stateStartedAt

  const cachedPrompt = resetsTurn ? undefined : state.lastPromptByPaneKey.get(paneKey)
  const effectivePrompt =
    promptText || cachedPrompt || readLastUserPromptFromTranscript(transcriptPath) || ''
  resolvePrompt(state, paneKey, effectivePrompt, { resetOnNewTurn: resetsTurn })
  resolveToolState(state, paneKey, extractToolFields('antigravity', eventName, hookPayload), {
    resetOnNewTurn: resetsTurn
  })

  const failed = leadState === 'done' && isAntigravityStopFailed(hookPayload)
  const payload = buildAntigravityFoldedStatusPayload(state, paneKey, paneState, now, {
    subagents,
    failed
  })
  if (
    ((eventName === 'Stop' && !stopStillBusy && !stopParkedBySwarmWait) || preservesDoneLead) &&
    subagents.length === 0 &&
    (paneState.commands?.size ?? 0) === 0
  ) {
    state.antigravityChildWorkByPaneKey.delete(paneKey)
    if (transcriptPath) {
      state.antigravityCompletedTranscriptByPaneKey.set(paneKey, transcriptPath)
    }
  }
  return payload
}
