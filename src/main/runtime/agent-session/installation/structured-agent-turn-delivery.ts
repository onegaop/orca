import { writeStructuredAgentSessionOrcaNote } from '../../../native-chat/agent-session-wire/structured-agent-session-orca-note'
import { subscribeTurnContextFeeds } from './structured-agent-session-turn-context-feeds'
import type { StructuredAgentSessionHost } from '../../../native-chat/agent-session-wire/host/structured-agent-session-host'
import type { StructuredAgentSessionRuntimeDeps } from './structured-agent-session-runtime-contract'

export function installStructuredAgentTurnDelivery(
  host: StructuredAgentSessionHost,
  deps: Pick<StructuredAgentSessionRuntimeDeps, 'attentionDelivery' | 'turnContext'>
): void {
  if (deps.attentionDelivery) {
    const installed = host
    const delivery = deps.attentionDelivery
    installed.subscribeTurnCompletions({
      id: 'host-attention-delivery',
      includePrompts: true,
      emit: (event) => {
        if (event.type === 'end') {
          return
        }
        const sessionId =
          event.type === 'prompt' ? event.prompt.sessionId : event.completion.sessionId
        delivery.deliver(event, installed.readStatusSummary(sessionId))
      },
      onState: delivery.reconcile
    })
  }
  subscribeTurnContextFeeds(host, deps.turnContext, (sessionId, clientMessageId, body) =>
    writeStructuredAgentSessionOrcaNote(host, sessionId, clientMessageId, body)
  )
}
