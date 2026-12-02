import { describe, expect, it } from 'vitest'
import type {
  AgentJournalApprovalItem,
  AgentJournalRenderItem,
  AgentJournalResolution
} from '../../journal/agent-session-journal-types'
import { agentPendingApproval } from './agent-session-pending-approval'

const pending: AgentJournalResolution = {
  state: 'pending',
  selectedOptionId: null,
  resolvedBy: null,
  resolvedAt: null
}

function approval(
  itemId: string,
  observedAt: number,
  body: Partial<AgentJournalApprovalItem>
): AgentJournalRenderItem {
  return {
    itemId,
    revision: 1,
    sequence: observedAt,
    observedAt,
    body: {
      kind: 'approval',
      title: 'Run a command?',
      detail: null,
      options: [],
      resolution: pending,
      ...body
    }
  }
}

describe('agentPendingApproval', () => {
  it('never emits command or tool parameters, prompt text, or an unsafe tool label', () => {
    const secret = 'synthetic-token'
    const detail = JSON.stringify({ command: `client --password ${secret}`, env: { KEY: secret } })
    expect(
      agentPendingApproval([
        approval('a1', 1_700, { toolName: 'Bash', title: secret, description: secret, detail })
      ])
    ).toEqual({ tool: 'Bash', summary: 'Run a shell command', requestedAt: 1_700 })
    expect(
      agentPendingApproval([
        approval('a2', 5, {
          toolName: `exec ${secret}`,
          title: secret,
          description: secret,
          detail
        })
      ])
    ).toEqual({ tool: 'Approval', summary: 'Approve a tool request', requestedAt: 5 })
  })

  it('skips questions and settled approvals, and is null when no approval waits', () => {
    const question: AgentJournalRenderItem = {
      itemId: 'q1',
      revision: 1,
      sequence: 1,
      observedAt: 1,
      body: { kind: 'question', question: 'Which one?', options: [], resolution: pending }
    }
    const settled = approval('a1', 2, {
      detail: 'rm -rf build',
      resolution: { ...pending, state: 'resolved', selectedOptionId: 'allow', resolvedAt: 3 }
    })
    expect(agentPendingApproval([question, settled])).toBeNull()
    expect(
      agentPendingApproval([
        question,
        settled,
        approval('later', 8, { detail: 'make clean' }),
        approval('earlier', 4, { detail: 'make' })
      ])
    ).toEqual({ tool: 'Approval', summary: 'Approve a tool request', requestedAt: 4 })
  })
})
