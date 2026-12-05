import type {
  AgentSessionDispatchOutcome,
  StructuredAgentSessionAdapter,
  StructuredAgentSessionSetOptionInput
} from '../../native-chat/agent-session-wire/providers/structured-agent-session-adapter'
import type { AcpStructuredSession } from '../session/acp-structured-session-contract'
import { witnessAgyQuotaPrompt } from '../session/acp-antigravity-quota-witness'
import { admitAcpDispatch, rejectedAcpDispatch } from './acp-dispatch-rejection'
import { applyAcpMessageOptions, mailModelCommand } from './acp-message-execution-options'
import { acpDispatchPrompt } from './acp-prompt-content'
import { acpControlsSettled, type AcpOptionWriteBound } from '../options/acp-session-option-write'
import { withAcpModelFallback } from './acp-model-command'
import { flushDeferredAcpPermissionMode } from '../options/acp-deferred-permission-mode'

export async function dispatchAcpPrompt(
  session: AcpStructuredSession,
  input: Parameters<StructuredAgentSessionAdapter['dispatch']>[0],
  mail: boolean,
  isCurrent: () => boolean,
  writeBound: AcpOptionWriteBound,
  setOption: (
    input: StructuredAgentSessionSetOptionInput & { confirmProjectModelChange?: true }
  ) => Promise<unknown>,
  now: () => number,
  claimStaleModelRecycle: () => boolean
): Promise<AgentSessionDispatchOutcome> {
  const prompt = await acpDispatchPrompt(input.body, session)
  if (!Array.isArray(prompt)) {
    return { state: 'rejected', ...prompt }
  }
  const { sessionId, fence, signal } = input
  if (!isCurrent()) {
    // Attachment reads may outlive the child; this send never reached it.
    return rejectedAcpDispatch(session)
  }
  signal?.throwIfAborted()
  input.onInputPreparation?.()
  return withAcpModelFallback(session, writeBound, async (fallback) => {
    const optionsApplied = await applyAcpMessageOptions(
      session,
      input.executionOptions,
      (key, value) =>
        setOption({
          sessionId,
          fence,
          key,
          value,
          signal,
          ...(key === 'model' && input.executionOptions?.projectModelChange === value
            ? { confirmProjectModelChange: true as const }
            : {})
        }),
      () => isCurrent() && !session.closeRequested,
      signal,
      mailModelCommand(fallback.command, mail && session.turns.steersMail, session.turns),
      input.admitFreshInput ? claimStaleModelRecycle : undefined
    )
    if (!optionsApplied) {
      return rejectedAcpDispatch(session)
    }
    if (!session.turns.steerCancel.is('recycling')) {
      await acpControlsSettled(session, signal)
      // A mode picked before this send (or deferred mid-turn) must reach the agent before the prompt does.
      await flushDeferredAcpPermissionMode(session, writeBound)
    }
    input.signal?.throwIfAborted()
    await input.beforeDispatch?.()
    input.signal?.throwIfAborted()
    const commit = fallback.admitting(() =>
      witnessAgyQuotaPrompt(session, input.clientMessageId, () =>
        session.turns.dispatch(
          {
            clientMessageId: input.clientMessageId,
            prompt,
            requestedAt: input.requestedAt ?? now(),
            projectModelChange: input.executionOptions?.projectModelChange
          },
          mail ? 'mail' : input.body.from === undefined ? 'steer' : 'cancel'
        )
      )
    )
    return admitAcpDispatch(session, input.admitFreshInput, isCurrent, commit, signal)
  })
}
