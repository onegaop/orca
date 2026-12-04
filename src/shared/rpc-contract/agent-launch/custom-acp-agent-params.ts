import * as z from 'zod'
import {
  CUSTOM_ACP_AGENT_LIMITS,
  isCustomAcpAgentId,
  type CustomAcpAgentId
} from '../../agent-launch/custom-acp/custom-acp-agent'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

export const CustomAcpAgentMutation = lazyZodSchema(() => {
  const id = z.custom<CustomAcpAgentId>(isCustomAcpAgentId, 'Use a custom-acp-<slug> agent ID')
  return z.discriminatedUnion('action', [
    z.strictObject({
      action: z.literal('register'),
      id,
      name: z.string().trim().min(1).max(CUSTOM_ACP_AGENT_LIMITS.name),
      command: z.string().trim().min(1).max(CUSTOM_ACP_AGENT_LIMITS.command),
      accountQuota: z.literal(true).optional(),
      args: z
        .array(
          z
            .string()
            .max(CUSTOM_ACP_AGENT_LIMITS.arg)
            .refine((arg) => !arg.includes('\0'))
        )
        .max(CUSTOM_ACP_AGENT_LIMITS.args)
    }),
    z.strictObject({ action: z.literal('unregister'), id })
  ])
})

export type CustomAcpAgentMutation = z.infer<typeof CustomAcpAgentMutation>
