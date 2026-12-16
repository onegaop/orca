import { randomV4Uuid } from '../platform/random-v4-uuid'
import * as z from 'zod'
import { isAdmissibleAgentJournalRenderItem } from '../../../src/shared/agent-session/journal/agent-session-journal-schemas'
import type { AgentJournalRenderItem } from '../../../src/shared/agent-session/journal/agent-session-journal-types'
import {
  BotGroupSchema,
  BotGroupMessageSchema,
  BotGroupPostedReplySchema
} from '../../../src/shared/bots/bot-group-schema'
import { BotGroupReplyPosition } from '../../../src/shared/bots/bot-group-command-schemas'
import { markdownPreviewText } from '../../../src/shared/markdown/markdown-plain-line'
import { sliceAtCodeUnitLimit } from '../../../src/shared/text/surrogate-safe-text-slice'
import { bindDeferredRpcOperation, defineRpcOperation } from '../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../transport/rpc/rpc-operation-result-reader'

// Normalize persisted/older-host group previews once on RPC ingest so row renders stay O(1).
const GroupListPayloadSchema = z
  .object({ groups: z.array(BotGroupSchema) })
  .transform(({ groups }) => ({
    groups: groups.map((group) => {
      if (!group.latest || group.latest.plain) {
        return group
      }
      const text = sliceAtCodeUnitLimit(
        markdownPreviewText(group.latest.text, { maxLength: 500 }),
        500
      )
      return { ...group, latest: { ...group.latest, text, plain: true as const } }
    })
  }))

export const groupList = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'bot-groups.list',
    method: 'bots.groups.list',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('groups', GroupListPayloadSchema)
  })
)
export const groupRead = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'bot-groups.read',
    method: 'bots.groups.read',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant(
      'group',
      z.object({
        group: BotGroupSchema,
        messages: z.array(BotGroupMessageSchema),
        replies: z.array(BotGroupPostedReplySchema).optional(),
        nextReply: BotGroupReplyPosition.optional(),
        replyCursor: z.number().int().nonnegative().optional(),
        hasEarlier: z.boolean()
      })
    )
  })
)
export const groupTurnRows = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'bot-groups.turn-rows',
    method: 'bots.groups.turnRows',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant(
      'group-turn-rows',
      z.object({
        items: z.array(z.custom<AgentJournalRenderItem>(isAdmissibleAgentJournalRenderItem))
      })
    )
  })
)
export const groupCreate = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'bot-groups.create',
    method: 'bots.groups.create',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('group-created', z.object({ group: BotGroupSchema }))
  })
)
export const groupUpdate = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'bot-groups.update',
    method: 'bots.groups.update',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('group-updated', z.object({ group: BotGroupSchema }))
  })
)
export const groupSend = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'bot-groups.send',
    method: 'bots.groups.send',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('group-sent', z.object({ message: BotGroupMessageSchema }))
  })
)
export const groupStop = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'bot-groups.stop',
    method: 'bots.groups.stop',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant(
      'group-stopped',
      z.object({
        results: z.array(
          z.object({ ok: z.boolean(), refusal: z.object({ message: z.string() }).optional() })
        )
      })
    )
  })
)
export const groupNewThread = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'bot-groups.new-thread',
    method: 'bots.groups.newThread',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant(
      'group-thread',
      z.object({ group: BotGroupSchema, threadId: z.string().min(1) })
    )
  })
)
/** A group's place among the Bots section's rows, as a drag on the desktop saves it. */
export const groupReorder = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'bot-groups.reorder',
    method: 'bots.groups.reorder',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('group-reordered', z.object({ ok: z.literal(true) }))
  })
)
export const groupDelete = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'bot-groups.delete',
    method: 'bots.groups.delete',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('group-deleted', z.object({}))
  })
)

/** What each bot is for, from its SOUL.md. */
export const botRoster = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'bot-groups.roster',
    method: 'bots.roster',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant(
      'roster',
      z.object({
        bots: z.array(z.object({ id: z.string(), specialty: z.string().nullable() }))
      })
    )
  })
)

export async function sendGroupPost(
  client: Parameters<typeof groupSend.request>[0],
  post: Omit<Parameters<typeof groupSend.request>[1], 'messageId' | 'followUps'> & {
    queueFollowUps: boolean | null
  }
) {
  const { images, queueFollowUps, ...fields } = post
  return groupSend.interpret(
    await groupSend.request(client, {
      ...fields,
      messageId: randomV4Uuid(),
      ...(queueFollowUps === null
        ? {}
        : { followUps: queueFollowUps ? ('queue' as const) : ('steer' as const) }),
      ...(images?.length ? { images } : {})
    })
  )
}
