import { WorktreeSetBotChat } from '../../../../../shared/rpc-contract/workspaces/worktree-params'
import { defineMethod, InvalidArgumentError } from '../../core'
import { folderWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import { botChatTakingMail } from '../bots-chats'

export const WORKTREE_SET_BOT_CHAT_METHOD = defineMethod({
  name: 'worktree.setBotChat',
  permission: 'workspace',
  share: 'not-shared',
  params: WorktreeSetBotChat,
  handler: async (params, { runtime, callerScope }) => {
    if (!params.worktree.startsWith('identity:')) {
      throw new InvalidArgumentError('A durable worktree identity is required.')
    }
    const placement = params.botChat
    const installationId = await runtime.readStoreInstallationId()
    if (!installationId) {
      throw new InvalidArgumentError('The workspace host installation identity is unavailable.')
    }
    if (placement.homeInstallationId === installationId) {
      if (placement.chatId !== null) {
        const bot = runtime.bots
          .list()
          .find(
            (entry) => folderWorkspaceKey(entry.folderWorkspaceId) === placement.homeWorkspaceId
          )
        if (!bot || !(await botChatTakingMail(runtime, bot, placement.chatId))) {
          throw new InvalidArgumentError('Name an open chat of this bot from `orca bot chats`.')
        }
      }
    } else {
      if (callerScope?.kind !== 'runtime-paired') {
        throw new InvalidArgumentError(
          'Only a paired bot host can assign a chat in another installation.'
        )
      }
      const worktree = await runtime.showManagedWorktree(params.worktree)
      const lineage = worktree.crossStoreLineage
      if (
        !worktree.instanceId ||
        lineage?.childInstanceId !== worktree.instanceId ||
        lineage.parent.installationId !== placement.homeInstallationId ||
        lineage.parent.workspaceKey !== placement.homeWorkspaceId ||
        folderWorkspaceKey(lineage.parent.instanceId) !== placement.homeWorkspaceId
      ) {
        throw new InvalidArgumentError(
          'This workspace is no longer attached to the specified bot home.'
        )
      }
    }
    return {
      worktree: await runtime.updateManagedWorktreeMeta(
        params.worktree,
        {
          botChat: params.botChat
        },
        callerScope
      )
    }
  }
})
