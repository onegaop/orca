import { isAbsolute } from 'node:path'
import {
  CUSTOM_ACP_AGENT_LIMITS,
  normalizeCustomAcpAgents
} from '../../../shared/agent-launch/custom-acp/custom-acp-agent'
import type { CustomAcpAgentMutation } from '../../../shared/rpc-contract/agent-launch/custom-acp-agent-params'
import { InvalidArgumentError } from '../../runtime/rpc/core'
import type { RuntimeStore } from '../../runtime/construction/runtime-store-contract'
import { runKeyedSerializedOperation } from '../../../shared/concurrency/keyed-serialized-operations'

type CustomAgentSettingsStore = Pick<RuntimeStore, 'getSettings' | 'updateSettingsAndFlush'>
const writes = new Map<string, Promise<void>>()

export function applyCustomAcpAgentMutation(
  store: CustomAgentSettingsStore,
  mutation: CustomAcpAgentMutation
): Promise<{ id: string; name: string }> {
  return runKeyedSerializedOperation(writes, 'customAcpAgents', () =>
    persistMutation(store, mutation)
  )
}

async function persistMutation(
  store: CustomAgentSettingsStore,
  mutation: CustomAcpAgentMutation
): Promise<{ id: string; name: string }> {
  if (!store.updateSettingsAndFlush) {
    throw new Error('runtime_unavailable')
  }
  const settings = store.getSettings()
  const agents = normalizeCustomAcpAgents(settings.customAcpAgents)
  const existing = agents.find(({ id }) => id === mutation.id)
  if (mutation.action === 'unregister') {
    if (!existing) {
      throw new InvalidArgumentError('Custom ACP agent is not registered')
    }
    await store.updateSettingsAndFlush(
      {
        customAcpAgents: agents.filter(({ id }) => id !== mutation.id),
        ...(settings.defaultCustomAcpAgent === mutation.id ? { defaultCustomAcpAgent: null } : {})
      },
      { notifyListeners: true }
    )
    return { id: existing.id, name: existing.name }
  }
  if (existing) {
    throw new InvalidArgumentError('This custom ACP agent ID is already registered')
  }
  if (agents.length >= CUSTOM_ACP_AGENT_LIMITS.agents) {
    throw new InvalidArgumentError('Custom ACP agent limit reached')
  }
  const { id, name, command, args, accountQuota } = mutation
  if (command.includes('\0') || (!isAbsolute(command) && !/^[\w][\w.+-]*$/.test(command))) {
    throw new InvalidArgumentError('Use an executable name on PATH or an absolute executable path')
  }
  await store.updateSettingsAndFlush(
    {
      customAcpAgents: [
        ...agents,
        {
          id,
          name,
          command,
          args,
          env: {},
          newChatPermission: 'ask',
          ...(accountQuota && { accountQuota })
        }
      ]
    },
    { notifyListeners: true }
  )
  return { id, name }
}
