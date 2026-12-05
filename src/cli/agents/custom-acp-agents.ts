import { getOptionalJsonFlag, getRequiredStringFlag } from '../arguments/flags'
import type { CommandHandler } from '../dispatch/dispatch'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'
import type { RuntimeClient } from '../runtime/client'

function requireLocalClient(client: RuntimeClient): void {
  if (client.isRemote && client.environmentSelector !== 'local') {
    throw new RuntimeClientError(
      'forbidden',
      'Run this command with the local Orca CLI on the execution host.'
    )
  }
}

export const CUSTOM_ACP_AGENT_HANDLERS: Record<string, CommandHandler> = {
  'agent custom-acp register': async ({ flags, client, json }) => {
    requireLocalClient(client)
    let args: unknown
    try {
      args = JSON.parse(getOptionalJsonFlag(flags, 'args-json') ?? '[]')
    } catch (error) {
      if (error instanceof RuntimeClientError) {
        throw error
      }
      throw new RuntimeClientError('invalid_argument', '--args-json must be a JSON string array')
    }
    const response = await client.call<{ id: string; name: string }>(
      'settings.mutateCustomAcpAgent',
      {
        action: 'register',
        id: getRequiredStringFlag(flags, 'id'),
        name: getRequiredStringFlag(flags, 'name'),
        command: getRequiredStringFlag(flags, 'command'),
        args,
        ...(flags.get('account-quota') === true && { accountQuota: true })
      }
    )
    printResult(response, json, ({ id, name }) => `Registered ${name} (${id}) with Ask permission`)
  },
  'agent custom-acp unregister': async ({ flags, client, json }) => {
    requireLocalClient(client)
    const response = await client.call<{ id: string; name: string }>(
      'settings.mutateCustomAcpAgent',
      { action: 'unregister', id: getRequiredStringFlag(flags, 'id') }
    )
    printResult(response, json, ({ id, name }) => `Unregistered ${name} (${id})`)
  }
}
