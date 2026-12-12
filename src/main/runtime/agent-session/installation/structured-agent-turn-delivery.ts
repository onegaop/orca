import { writeStructuredAgentSessionOrcaNote } from '../../../native-chat/agent-session-wire/structured-agent-session-orca-note'
import { readTurnEndedItems } from '../../../native-chat/agent-session-wire/structured-agent-session-turn-context'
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
  const turnEnded = deps.turnContext?.turnEnded
  if (turnEnded) {
    const installed = host
    installed.subscribeTurnCompletions({
      id: 'host-turn-context',
      emit: (event) => {
        if (event.type === 'completion') {
          const { sessionId, turnId, outcome } = event.completion
          turnEnded(
            sessionId,
            turnId,
            async (since) =>
              readTurnEndedItems(await installed.journalReads(sessionId), turnId, since),
            (clientMessageId, body) =>
              writeStructuredAgentSessionOrcaNote(installed, sessionId, clientMessageId, body),
            { outcome }
          )
        }
      }
    })
  }
  const turnReplied = deps.turnContext?.turnReplied
  if (turnReplied) {
    // Held ends too: a reply is final when its turn ends, even if a later turn supersedes it before its work finishes.
    host.subscribeTurnCompletions({
      id: 'host-turn-replied',
      includeHeld: true,
      emit: (event) => {
        if (event.type === 'completion') {
          turnReplied(event.completion.sessionId, event.completion.turnId)
        }
      }
    })
  }
}
