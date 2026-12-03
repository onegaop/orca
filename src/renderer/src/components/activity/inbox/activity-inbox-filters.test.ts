import { describe, expect, it } from 'vitest'
import { makeWorktree } from '@/store/slices/worktrees/worktree.test-fixture'
import { makeTestBot } from '../../../../../shared/bots/bot.test-fixture'
import { makeTestBotItem } from '../../../../../shared/bots/bot-item.test-fixture'
import type { AgentPaneThread } from '../threads/activity-thread-types'
import type { ActivityInboxEntry } from './activity-inbox-entries'
import {
  matchesActivityInboxSearch,
  matchesActivityInboxStatusFilter
} from './activity-inbox-filters'

function makeAgentEntry(
  overrides: {
    state?: 'done' | 'waiting' | 'blocked'
    outcome?: 'success' | 'failure'
    paneTitle?: string
    responsePreview?: string
    branch?: string
    displayName?: string
    ask?: boolean
    todo?: true
    read?: boolean
    botName?: string
  } = {}
): ActivityInboxEntry {
  const state = overrides.state ?? 'done'
  const paneEntry = {
    state,
    prompt: 'Check build logs',
    updatedAt: 1_000,
    stateStartedAt: 900,
    agentType: 'claude' as const,
    paneKey: 'tab-1:leaf-1',
    terminalTitle: 'claude',
    stateHistory: [],
    ...(overrides.outcome
      ? {
          mainAgent: {
            state: 'done' as const,
            outcome: overrides.outcome,
            stateStartedAt: 900
          }
        }
      : {})
  }
  const thread: AgentPaneThread = {
    paneKey: 'tab-1:leaf-1',
    paneTitle: overrides.paneTitle ?? 'PR 55196 stable QA lead',
    worktree: makeWorktree({
      id: 'repo::wt',
      repoId: 'repo',
      branch: overrides.branch ?? 'qa-pr-55196-mac-stable-qg',
      displayName: overrides.displayName ?? 'qa-pr-55196-mac-stable-qg'
    }),
    repo: null,
    tab: {
      id: 'tab-1',
      ptyId: 'pty-tab-1',
      worktreeId: 'repo::wt',
      title: overrides.paneTitle ?? 'PR 55196 stable QA lead',
      customTitle: null,
      color: null,
      isPinned: false,
      sortOrder: 0,
      createdAt: 800
    },
    agentType: 'claude',
    currentAgentState: state === 'done' ? null : state,
    currentAgentEntry: state === 'done' ? null : paneEntry,
    paneEntry,
    responsePreview: overrides.responsePreview ?? 'The seeded chat is running on the Linux host.',
    latestTimestamp: 1_000,
    latestEvent: null,
    events: [],
    unread: !(overrides.read ?? false)
  }

  return {
    kind: 'agent',
    key: 'agent:tab-1:leaf-1',
    at: 1_000,
    thread,
    ask: overrides.ask ?? false,
    read: overrides.read ?? false,
    ...(overrides.todo ? { todo: true } : {}),
    bot: overrides.botName ? makeTestBot({ name: overrides.botName }) : null
  }
}

describe('matchesActivityInboxStatusFilter', () => {
  it('matches all entries for "all"', () => {
    const done = makeAgentEntry({ state: 'done' })
    const failed = makeAgentEntry({ state: 'done', outcome: 'failure' })
    const waiting = makeAgentEntry({ state: 'waiting', ask: true, todo: true })
    expect(matchesActivityInboxStatusFilter(done, 'all')).toBe(true)
    expect(matchesActivityInboxStatusFilter(failed, 'all')).toBe(true)
    expect(matchesActivityInboxStatusFilter(waiting, 'all')).toBe(true)
  })

  it('distinguishes done, failed, and attention agent rows', () => {
    const done = makeAgentEntry({ state: 'done' })
    const failed = makeAgentEntry({ state: 'done', outcome: 'failure' })
    const waiting = makeAgentEntry({ state: 'waiting', ask: true, todo: true })

    expect(matchesActivityInboxStatusFilter(done, 'done')).toBe(true)
    expect(matchesActivityInboxStatusFilter(done, 'failed')).toBe(false)
    expect(matchesActivityInboxStatusFilter(done, 'attention')).toBe(false)

    expect(matchesActivityInboxStatusFilter(failed, 'failed')).toBe(true)
    expect(matchesActivityInboxStatusFilter(failed, 'done')).toBe(false)
    expect(matchesActivityInboxStatusFilter(failed, 'attention')).toBe(false)

    expect(matchesActivityInboxStatusFilter(waiting, 'attention')).toBe(true)
    expect(matchesActivityInboxStatusFilter(waiting, 'done')).toBe(false)
    expect(matchesActivityInboxStatusFilter(waiting, 'failed')).toBe(false)
  })

  it('classifies bot items and access requests under attention', () => {
    const itemEntry: ActivityInboxEntry = {
      kind: 'item',
      key: 'item:1',
      at: 1_000,
      read: false,
      bot: makeTestBot({ name: 'Eng - Jeff Dean' }),
      item: makeTestBotItem(42, { uid: 'u1', title: 'Review PR #42', lastActivityAt: 1_000 })
    }
    const accessEntry: ActivityInboxEntry = {
      kind: 'access',
      key: 'access:1',
      at: 1_000,
      bot: null,
      request: {
        hostId: 'local',
        requestId: 'r1',
        botId: 'bot-1',
        source: 'slack',
        workspaceId: 'slack-1',
        workspaceName: 'Build team',
        createdAt: 1_000,
        expiresAt: 2_000,
        requester: { id: 'user-1', name: 'Brennan', handle: 'brennan', detail: 'Brennan' }
      }
    }

    expect(matchesActivityInboxStatusFilter(itemEntry, 'attention')).toBe(true)
    expect(matchesActivityInboxStatusFilter(itemEntry, 'done')).toBe(false)
    expect(matchesActivityInboxStatusFilter(accessEntry, 'attention')).toBe(true)
    expect(matchesActivityInboxStatusFilter(accessEntry, 'failed')).toBe(false)
  })
})

describe('matchesActivityInboxSearch', () => {
  it('matches case-insensitively across title, preview, branch, and bot name', () => {
    const entry = makeAgentEntry({
      paneTitle: 'PR 55196 stable QA lead',
      responsePreview: 'The seeded chat is running on the Linux host.',
      branch: 'qa-pr-55196-mac-stable-qg',
      botName: 'QA Bot'
    })

    expect(matchesActivityInboxSearch(entry, '')).toBe(true)
    expect(matchesActivityInboxSearch(entry, '55196')).toBe(true)
    expect(matchesActivityInboxSearch(entry, 'linux host')).toBe(true)
    expect(matchesActivityInboxSearch(entry, 'mac-stable')).toBe(true)
    expect(matchesActivityInboxSearch(entry, 'qa bot')).toBe(true)
    expect(matchesActivityInboxSearch(entry, 'unrelated-term')).toBe(false)
  })
})
