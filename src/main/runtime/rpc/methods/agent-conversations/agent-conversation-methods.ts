import { defineMethod } from '../../core'
import {
  AgentListParams,
  AgentReadParams,
  AgentReplyParams,
  AgentRespondParams,
  AgentSendParams,
  AgentShowParams,
  AgentWaitParams
} from '../../../../../shared/rpc-contract/agent-conversation-params'
import type {
  AgentListResult,
  AgentReadResult,
  AgentReplyResult,
  AgentRequestsResult,
  AgentRespondResult,
  AgentSendResult,
  AgentShowResult,
  AgentWaitResult
} from '../../../../../shared/agent-conversations/agent-conversation-contracts'
import {
  agentConversationPlaces,
  projectAgentConversationList
} from '../../../agent-conversations/agent-conversation-list'
import { resolveAgentConversation } from '../../../agent-conversations/agent-conversation-address'
import {
  readAgentPendingRequests,
  replyToAgentConversation,
  respondToAgentConversationPrompt
} from '../../../agent-conversations/agent-conversation-actions'
import { readAgentConversation } from '../../../agent-conversations/agent-conversation-read'
import { sendToAgentConversation } from '../../../agent-conversations/agent-conversation-send'
import { waitForAgentSend } from '../../../agent-conversations/agent-conversation-wait'

// Listing reads every workspace's open agents, so no workspace page may hide one.
const AGENT_LIST_WORKTREE_LIMIT = 10_000

export const AGENT_CONVERSATION_METHODS = [
  defineMethod({
    name: 'agent.list',
    permission: 'workspace',
    share: 'not-shared',
    params: AgentListParams,
    handler: async (params, { runtime }): Promise<AgentListResult> =>
      projectAgentConversationList(
        await runtime.getWorktreePs(AGENT_LIST_WORKTREE_LIMIT, true, false, params.worktreeId, {
          includeSidebarHidden: true
        }),
        params
      )
  }),
  defineMethod({
    name: 'agent.show',
    permission: 'workspace',
    share: 'not-shared',
    params: AgentShowParams,
    handler: async (params, { runtime }): Promise<AgentShowResult> => {
      const resolved = await resolveAgentConversation(runtime, params.id)
      return {
        orcaSessionId: resolved.orcaSessionId,
        kind: resolved.kind,
        places: await agentConversationPlaces(runtime, resolved)
      }
    }
  }),
  defineMethod({
    name: 'agent.read',
    permission: 'workspace',
    share: 'not-shared',
    params: AgentReadParams,
    handler: async (params, ctx): Promise<AgentReadResult> =>
      readAgentConversation(ctx, await resolveAgentConversation(ctx.runtime, params.id), params)
  }),
  defineMethod({
    name: 'agent.send',
    permission: 'workspace',
    share: 'not-shared',
    params: AgentSendParams,
    handler: async (params, ctx): Promise<AgentSendResult> => sendToAgentConversation(ctx, params)
  }),
  defineMethod({
    name: 'agent.wait',
    permission: 'workspace',
    share: 'not-shared',
    params: AgentWaitParams,
    handler: async (params, ctx): Promise<AgentWaitResult> => waitForAgentSend(ctx, params)
  }),
  defineMethod({
    name: 'agent.requests',
    permission: 'workspace',
    share: 'not-shared',
    params: AgentShowParams,
    handler: async (params, ctx): Promise<AgentRequestsResult> =>
      readAgentPendingRequests(ctx, await resolveAgentConversation(ctx.runtime, params.id))
  }),
  defineMethod({
    name: 'agent.reply',
    permission: 'workspace',
    share: 'not-shared',
    params: AgentReplyParams,
    handler: async (params, ctx): Promise<AgentReplyResult> =>
      replyToAgentConversation(
        ctx,
        await resolveAgentConversation(ctx.runtime, params.id),
        params.text
      )
  }),
  defineMethod({
    name: 'agent.respond',
    permission: 'workspace',
    share: 'not-shared',
    params: AgentRespondParams,
    handler: async (params, ctx): Promise<AgentRespondResult> =>
      respondToAgentConversationPrompt(
        ctx,
        await resolveAgentConversation(ctx.runtime, params.id),
        params
      )
  })
]
