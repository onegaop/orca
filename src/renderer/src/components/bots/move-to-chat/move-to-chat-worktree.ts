import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import { botTarget, callBotRpc } from '@/lib/bot-hosts'
import { routeForOwner } from '@/lib/workspace/ownership/worktree-owner-route'
import { buildWorktreeMetaStateUpdate } from '@/store/slices/worktrees/metadata/worktree-meta-state-update'
import type { RuntimeWorktreeSetResult } from '../../../../../shared/worktree/catalog/runtime-worktree-contracts'
import type { MoveToChatRequest } from './move-to-chat-open'

export async function worktreeChatPlacement(
  { bot, worktree }: MoveToChatRequest,
  ...assignment: [] | [string | null]
): Promise<RuntimeWorktreeSetResult> {
  const route = routeForOwner(worktree)
  const identityKey = worktree.identity?.key
  if (!identityKey || !route) {
    throw new Error(
      translate(
        'bots.moveToChat.identityUnavailable',
        'The workspace host identity is unavailable.'
      )
    )
  }
  const target = botTarget(bot)
  const sameRuntime =
    target.kind === 'environment'
      ? route.runtimeEnvironmentId === target.environmentId
      : !route.runtimeEnvironmentId
  if (!sameRuntime && target.kind !== 'local') {
    throw new Error(
      translate(
        'bots.moveToChat.hostUnavailable',
        'This workspace cannot be assigned from the bot host.'
      )
    )
  }
  const result = await callBotRpc<RuntimeWorktreeSetResult>(bot, 'bots.worktreeChat', {
    botId: bot.id,
    worktree: `identity:${identityKey}`,
    ...(!sameRuntime ? { worktreeEnvironmentId: route.runtimeEnvironmentId } : {}),
    ...(assignment.length ? { chatId: assignment[0] } : {})
  })
  if (assignment.length) {
    useAppStore.setState((state) => {
      const current = selectWorktreesByRepo(state)[worktree.repoId]?.find(
        (row) => row.identity?.key === identityKey
      )
      return current
        ? buildWorktreeMetaStateUpdate(state, {
            worktreeId: current.id,
            executionHostId: current.hostId,
            updates: { botChat: result.worktree.botChat }
          })
        : state
    })
  }
  return result
}
