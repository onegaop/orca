import { SHARE_BY_BOT } from '../../../../shared/bots/bot-share-rpc-methods'
import { BotSessionStart } from '../../../../shared/rpc-contract/bots-params'
import { isCustomAcpAgentId } from '../../../../shared/agent-launch/custom-acp/custom-acp-agent'
import { OWNER_ACTS_FOR } from '../../../../shared/bots/bot-acts-for'
import { botOnAgent, startBotSession } from '../../../bots/bot-chat-session'
import { openEmptyBotChat, runtimeBotChatTreeHost } from '../../../bots/bot-chat-tree-host'
import { botShareScopeOf, emptyChatReusableBy } from '../../../bots/team-share/bot-share-chats'
import { startBotShareSession } from '../../../bots/team-share/bot-share-session-start'
import { defineMethod } from '../core'
import { hostOffersNewChatAgent } from './bots-agent-choices'

export const BOT_SIDE_CHAT_METHOD = defineMethod({
  // A new conversation beside the Chat, started the way the bot's thread sessions are.
  name: 'bots.session.start',
  permission: 'workspace',
  share: SHARE_BY_BOT,
  params: BotSessionStart,
  handler: async (params, context) => {
    const { runtime } = context
    runtime.bots.assertEnabled()
    const bot = runtime.bots.list().find((entry) => entry.id === params.botId)
    if (!bot) {
      throw new Error('bot_not_found')
    }
    const requested = params.agent
    const custom = isCustomAcpAgentId(requested)
    const customAgent = custom ? requested : undefined
    const onAgent = custom ? bot : botOnAgent(bot, requested)
    const share = botShareScopeOf(context)
    const agent = customAgent ?? onAgent.agent
    if (
      (customAgent || (share && agent !== bot.agent)) &&
      !(await hostOffersNewChatAgent(runtime, agent, context))
    ) {
      throw new Error('agent_not_offered')
    }
    if (share) {
      return {
        sessionId: await startBotShareSession(
          runtime,
          onAgent,
          share,
          params.newChatId,
          customAgent
        )
      }
    }
    // Like a blank page: an empty chat already open is the new chat, not one more.
    const empty = await openEmptyBotChat(
      runtimeBotChatTreeHost(runtime),
      onAgent,
      emptyChatReusableBy(runtime, null),
      agent
    ).catch((error: unknown) => {
      console.error('[bots] failed to look for an empty chat to reuse:', error)
      return null
    })
    // The owner's own chat, as Home Chat is: recorded so a /clear never leaves it unattributed.
    const actsFor = { actsFor: [...OWNER_ACTS_FOR] }
    return {
      sessionId: empty ?? (await startBotSession(runtime, onAgent, { actsFor, customAgent }))
    }
  }
})
