import {
  normalizeAgentStatusPayload,
  type ParsedAgentStatusPayload
} from '../../../agent-status/contracts/agent-status-types'
// Antigravity lifecycle predicates shared by normalization, prefetch and result discovery.
import { readFirstString } from '../../interactive-tool'
import type { AntigravityChildWork } from '../../listener-event'
import type { HookListenerState } from '../../listener-state'
import type { AntigravityTranscriptOrigin } from './antigravity-transcript-prefetch-scope'
import { readAntigravityStepIdx } from './antigravity-feedback-tools'
export {
  activeAntigravityFeedbackTool,
  isAntigravityFeedbackTool,
  trackAntigravityFeedbackTool
} from './antigravity-feedback-tools'

export function readAntigravityToolCall(hookPayload: Record<string, unknown>): {
  toolName?: string
  callId?: string
  toolInputSource?: unknown
} {
  const toolCall = hookPayload.toolCall
  if (typeof toolCall !== 'object' || toolCall === null) {
    return {}
  }
  const record = toolCall as Record<string, unknown>
  return {
    toolName: readFirstString(record, ['name', 'toolName', 'tool_name']),
    callId: readFirstString(record, ['id', 'callId', 'call_id', 'toolCallId', 'tool_call_id']),
    toolInputSource: record.args
  }
}

export const ANTIGRAVITY_TUI_CONVERSATION_EVENT = 'TuiConversationChanged'
const ANTIGRAVITY_CONVERSATION_UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i

export const isAntigravityConversationUuid = (value: string | undefined): value is string =>
  value !== undefined && ANTIGRAVITY_CONVERSATION_UUID.test(value)

/** Rejects non-root hooks and strips agy's desktop-shaped TUI transcript_path. */
export function resolveAntigravityPaneSession<T extends { key: string; id: string }>(
  eventName: unknown,
  origin: AntigravityTranscriptOrigin,
  providerSession: T
): T | { key: T['key']; id: string } | null {
  if (eventName === ANTIGRAVITY_TUI_CONVERSATION_EVENT) {
    return isAntigravityConversationUuid(providerSession.id)
      ? { key: providerSession.key, id: providerSession.id }
      : null
  }
  return origin === 'root' ? providerSession : null
}

export function resolveAntigravityKnownRootId(
  state: HookListenerState,
  paneKey: string
): string | undefined {
  const existingWork = state.antigravityChildWorkByPaneKey.get(paneKey)
  const lastStatus = state.lastStatusByPaneKey.get(paneKey)
  return (
    (!existingWork?.subagentParentProvisional ? existingWork?.subagentParent : undefined) ??
    (lastStatus?.payload.agentType === 'antigravity' ? lastStatus.providerSession?.id : undefined)
  )
}

export function isAntigravityChildConversationHook(
  hookPayload: Record<string, unknown>,
  conversationId: string | undefined,
  knownRootId: string | undefined,
  existingWork: AntigravityChildWork | undefined,
  transcriptOrigin: AntigravityTranscriptOrigin
): boolean {
  const parentConversationId = readFirstString(hookPayload, [
    'parentConversationId',
    'parent_conversation_id'
  ])
  if (parentConversationId && parentConversationId !== conversationId) {
    return true
  }
  const rootConversationId = readFirstString(hookPayload, [
    'rootConversationId',
    'root_conversation_id'
  ])
  if (rootConversationId && conversationId && rootConversationId !== conversationId) {
    return true
  }
  if (conversationId && existingWork?.openSubagents?.has(conversationId)) {
    return true
  }
  if (knownRootId && conversationId && conversationId === knownRootId) {
    return false
  }
  if (transcriptOrigin === 'child') {
    return true
  }
  if (transcriptOrigin === 'root') {
    return false
  }
  return Boolean(
    knownRootId &&
    conversationId &&
    conversationId !== knownRootId &&
    !readFirstString(hookPayload, ['lastUserInput'])
  )
}

export function isAntigravityStopStillBusy(hookPayload: Record<string, unknown>): boolean {
  return hookPayload.fullyIdle === false || hookPayload.fully_idle === false
}

/** agy ends a turn on a provider error (quota, auth) with terminationReason ERROR; callers check idle. */
export function isAntigravityStopFailed(hookPayload: Record<string, unknown>): boolean {
  return (
    readFirstString(hookPayload, ['terminationReason', 'termination_reason'])?.toLowerCase() ===
    'error'
  )
}

export function isAntigravityStopCanceled(hookPayload: Record<string, unknown>): boolean {
  return (
    readFirstString(hookPayload, ['terminationReason', 'termination_reason'])?.toLowerCase() ===
    'user_canceled'
  )
}

export function isAntigravitySubagentTool(toolName: string | undefined): boolean {
  return (
    toolName === 'invoke_subagent' ||
    toolName === 'send_message' ||
    toolName === 'manage_subagents' ||
    toolName === 'swarm' ||
    toolName === 'swarm_wait' ||
    toolName === 'post_message' ||
    toolName === 'read_board' ||
    toolName === 'run_workflow'
  )
}

export function isAntigravitySwarmWaitTool(toolName: string | undefined): boolean {
  return toolName === 'swarm_wait'
}

/** agy sends a backgrounded run_command's PostToolUse only when the command ends; daemons are never expected to. */
export function trackAntigravityBackgroundCommand(
  state: HookListenerState,
  paneKey: string,
  eventName: unknown,
  conversationId: string | undefined,
  toolName: string | undefined,
  toolInputSource: unknown,
  hookPayload: Record<string, unknown>
): boolean {
  const stepIdx = readAntigravityStepIdx(hookPayload)
  if (
    toolName !== 'run_command' ||
    !conversationId ||
    stepIdx === undefined ||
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
  let work = state.antigravityChildWorkByPaneKey.get(paneKey)
  if (!work) {
    work = {}
    state.antigravityChildWorkByPaneKey.set(paneKey, work)
  }
  work.commands = (work.commands ?? new Set()).add(key)
  return false
}

/** Recover subagentParent from a child hook on an open run; parent-only fallback stays provisional so an unknown-origin root Stop is not misclassified as child traffic. */
export function recoverAntigravityChildSubagentParent(
  work: AntigravityChildWork,
  hookPayload: Record<string, unknown>,
  knownRootId: string | undefined
): void {
  if (work.subagentParent && !work.subagentParentProvisional) {
    return
  }
  const authoritativeRoot =
    readFirstString(hookPayload, ['rootConversationId', 'root_conversation_id']) ?? knownRootId
  if (authoritativeRoot) {
    work.subagentParent = authoritativeRoot
    delete work.subagentParentProvisional
    return
  }
  if (!work.subagentParent) {
    const parentId = readFirstString(hookPayload, [
      'parentConversationId',
      'parent_conversation_id'
    ])
    if (parentId) {
      work.subagentParent = parentId
      work.subagentParentProvisional = true
    }
  }
}

export function updateAntigravityChildActivity(
  work: AntigravityChildWork,
  conversationId: string,
  eventName: unknown,
  hookPayload: Record<string, unknown>
): void {
  const open = (work.openSubagents ??= new Set())
  const childToolName = readAntigravityToolCall(hookPayload).toolName
  if (eventName === 'PreInvocation') {
    work.swarmWaitParkedChildren?.delete(conversationId)
  } else if (isAntigravitySwarmWaitTool(childToolName)) {
    if (eventName === 'PreToolUse') {
      ;(work.swarmWaitParkedChildren ??= new Set()).add(conversationId)
    } else if (eventName === 'PostToolUse') {
      if (readFirstString(hookPayload, ['error'])) {
        work.swarmWaitParkedChildren?.delete(conversationId)
      } else {
        ;(work.swarmWaitParkedChildren ??= new Set()).add(conversationId)
      }
    }
  }
  if (eventName === 'Stop' && !isAntigravityStopStillBusy(hookPayload)) {
    open.delete(conversationId)
    const childParkedBySwarmWait =
      work.swarmWaitParkedChildren?.delete(conversationId) === true &&
      !isAntigravityStopFailed(hookPayload) &&
      !isAntigravityStopCanceled(hookPayload)
    // A parked child or parked coordinator is waiting on the board, not ending the run; opening
    // helpersIdleAt here would let OSC 7501 done settle the coordinator after the grace.
    if (
      !childParkedBySwarmWait &&
      work.swarmWaitParked !== true &&
      open.size === 0 &&
      (work.commands?.size ?? 0) === 0
    ) {
      work.helpersIdleAt = Date.now()
    } else {
      delete work.helpersIdleAt
    }
  } else {
    open.add(conversationId)
    delete work.helpersIdleAt
  }
}

export function normalizeAntigravityTuiConversation(
  state: HookListenerState,
  paneKey: string,
  hookPayload: Record<string, unknown>,
  conversationId: string | undefined
): ParsedAgentStatusPayload | null {
  const lastStatus = state.lastStatusByPaneKey.get(paneKey)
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
