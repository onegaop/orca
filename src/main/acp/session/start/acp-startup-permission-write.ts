import type { AcpStructuredConnection } from '../../process/acp-structured-connection'
import type { AcpStructuredOptions } from '../../options/acp-structured-options'

export async function enforceStartupPermissionMode(
  connection: AcpStructuredConnection,
  options: AcpStructuredOptions,
  configId: string,
  requested: string,
  maySkipWrite: boolean,
  assertStarting: () => void
): Promise<void> {
  const current = (configOptions: typeof options.configOptions) =>
    configOptions.find((option) => option.id === configId)?.currentValue
  // A reopen already enforcing the mode needs no write, which an agent mid-turn can refuse.
  if (!maySkipWrite || current(options.configOptions) !== requested) {
    await connection.setConfigOption(configId, requested, undefined, ({ configOptions }) => {
      assertStarting()
      if (current(configOptions) !== requested) {
        throw new Error('Permission mode could not be confirmed')
      }
      options.adoptConfigOptions(configOptions)
    })
    assertStarting()
  }
}
