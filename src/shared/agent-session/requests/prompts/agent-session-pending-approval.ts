import type { AgentJournalRenderItem } from '../../journal/agent-session-journal-types'
import { isCommandToolName } from '../../../native-chat/tools/native-chat-tool-activity'

/** What a chat agent waits on a person to approve, as `worktree ps` and `bot chats` list it. */
export type AgentPendingApproval = {
  tool: string
  /** An approval category safe for process listings. */
  summary: string
  /** Host clock (ms) when the prompt was recorded. */
  requestedAt: number
}

/** The oldest approval among a chat's actionable prompts; null when none waits. */
export function agentPendingApproval(
  prompts: readonly AgentJournalRenderItem[] | undefined
): AgentPendingApproval | null {
  let item: AgentJournalRenderItem | undefined
  for (const prompt of prompts ?? []) {
    if (
      prompt.body.kind === 'approval' &&
      prompt.body.resolution.state === 'pending' &&
      (!item || prompt.observedAt < item.observedAt)
    ) {
      item = prompt
    }
  }
  if (!item || item.body.kind !== 'approval') {
    return null
  }
  const name = item.body.toolName?.trim()
  const tool = name && /^[A-Za-z][A-Za-z0-9_.-]{0,79}$/.test(name) ? name : 'Approval'
  return {
    tool,
    summary: isCommandToolName(tool) ? 'Run a shell command' : 'Approve a tool request',
    requestedAt: item.observedAt
  }
}
