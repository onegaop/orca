import { readFirstString } from '../../interactive-tool'
import type { AntigravityChildWork, ToolSnapshot } from '../../listener-event'
import type { HookListenerState } from '../../listener-state'

const MAX_OPEN_FEEDBACK_TOOLS = 32

export function isAntigravityFeedbackTool(toolName: string | undefined): boolean {
  return toolName === 'ask_question' || toolName === 'ask_permission'
}

/** Prefer an open ask_question over ask_permission so bypass-mode permission auto-approval cannot hide a question. */
export function activeAntigravityFeedbackTool(
  open: AntigravityChildWork['openFeedbackTools']
): ToolSnapshot | undefined {
  if (!open || open.size === 0) {
    return undefined
  }
  let chosen: { toolName: string; toolInput?: string } | undefined
  for (const entry of open.values()) {
    if (entry.toolName === 'ask_question' || chosen?.toolName !== 'ask_question') {
      chosen = entry
    }
  }
  return (
    chosen && {
      toolName: chosen.toolName,
      toolInput: chosen.toolInput,
      hasToolUpdate: true,
      hasToolInputField: true
    }
  )
}

export function readAntigravityStepIdx(hookPayload: Record<string, unknown>): number | undefined {
  const stepIdx = hookPayload.stepIdx ?? hookPayload.step_idx
  return typeof stepIdx === 'number' ? stepIdx : undefined
}

function antigravityFeedbackCallKey(
  hookPayload: Record<string, unknown>,
  conversationId: string | undefined,
  toolName: string,
  toolCallId: string | undefined,
  stepIdx: number | undefined
): string {
  const callId =
    toolCallId ?? readFirstString(hookPayload, ['toolUseId', 'tool_use_id', 'callId', 'call_id'])
  if (callId) {
    return `${conversationId ?? ''}:id:${callId}`
  }
  if (stepIdx !== undefined) {
    return `${conversationId ?? ''}:step:${stepIdx}:${toolName}`
  }
  return `${conversationId ?? ''}:tool:${toolName}`
}

/** Track open ask_question/ask_permission calls so unrelated background PostToolUse cannot clear waiting. */
export function trackAntigravityFeedbackTool(
  state: HookListenerState,
  paneKey: string,
  eventName: unknown,
  conversationId: string | undefined,
  toolName: string | undefined,
  toolCallId: string | undefined,
  toolInput: string | undefined,
  hookPayload: Record<string, unknown>
): void {
  if (eventName === 'PreInvocation' || eventName === 'Stop') {
    delete state.antigravityChildWorkByPaneKey.get(paneKey)?.openFeedbackTools
    return
  }
  const stepIdx = readAntigravityStepIdx(hookPayload)
  // A later model step starting a new tool proves earlier synchronous feedback prompts already closed.
  if (eventName === 'PreToolUse' && stepIdx !== undefined) {
    const work = state.antigravityChildWorkByPaneKey.get(paneKey)
    const open = work?.openFeedbackTools
    if (open) {
      for (const [entryKey, entry] of open) {
        if (entry.stepIdx !== undefined && entry.stepIdx < stepIdx) {
          open.delete(entryKey)
        }
      }
      if (open.size === 0) {
        delete work.openFeedbackTools
      }
    }
  }
  if (!isAntigravityFeedbackTool(toolName) || !toolName) {
    return
  }
  const key = antigravityFeedbackCallKey(hookPayload, conversationId, toolName, toolCallId, stepIdx)
  if (eventName === 'PreToolUse') {
    let work = state.antigravityChildWorkByPaneKey.get(paneKey)
    if (!work) {
      work = {}
      state.antigravityChildWorkByPaneKey.set(paneKey, work)
    }
    const open = (work.openFeedbackTools ??= new Map())
    open.delete(key)
    open.set(key, {
      toolName,
      ...(stepIdx !== undefined ? { stepIdx } : {}),
      ...(toolInput !== undefined ? { toolInput } : {})
    })
    while (open.size > MAX_OPEN_FEEDBACK_TOOLS) {
      const oldest = open.keys().next().value
      if (oldest === undefined) {
        break
      }
      open.delete(oldest)
    }
    return
  }
  if (eventName === 'PostToolUse') {
    const work = state.antigravityChildWorkByPaneKey.get(paneKey)
    const open = work?.openFeedbackTools
    if (!open) {
      return
    }
    if (!open.delete(key)) {
      for (const [entryKey, entry] of open) {
        if (entry.toolName === toolName) {
          open.delete(entryKey)
          break
        }
      }
    }
    if (open.size === 0) {
      delete work.openFeedbackTools
    }
  }
}
