import type { InitializeResponse } from '../generated/acp-protocol.generated'

/** ACP v1 uses the capability object to opt in to appended system instructions. */
export function acpAcceptsSystemPrompt(initialized: InitializeResponse): boolean {
  const support = initialized.agentCapabilities?.sessionCapabilities?.systemPrompt
  return support !== null && typeof support === 'object' && !Array.isArray(support)
}
