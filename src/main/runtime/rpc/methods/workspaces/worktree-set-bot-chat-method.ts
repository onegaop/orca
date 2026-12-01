import { WorktreeSetBotChat } from '../../../../../shared/rpc-contract/workspaces/worktree-params'
import { defineMethod, InvalidArgumentError } from '../../core'
import { folderWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import { botChatTakingMail } from '../bots-chats'

export const WORKTREE_SET_BOT_CHAT_METHOD = defineMethod({
  name: 'worktree.setBotChat',
  permission: 'workspace',
  params: WorktreeSetBotChat,
  handler: async (params, { runtime }) => {
    if (!params.worktree.startsWith('identity:')) {
      throw new InvalidArgumentError('A durable worktree identity is required.')
    }
    const placement = params.botChat
    if (
      placement.chatId &&
      placement.homeInstallationId === (await runtime.readStoreInstallationId())
    ) {
      const bot = runtime.bots
        .list()
        .find((entry) => folderWorkspaceKey(entry.folderWorkspaceId) === placement.homeWorkspaceId)
      if (!bot || !(await botChatTakingMail(runtime, bot, placement.chatId))) {
        throw new InvalidArgumentError('Name an open chat of this bot from `orca bot chats`.')
      }
    }
    return {
      worktree: await runtime.updateManagedWorktreeMeta(params.worktree, {
        botChat: params.botChat
      })
    }
  }
})
