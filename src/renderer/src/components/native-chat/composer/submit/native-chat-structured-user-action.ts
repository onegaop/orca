import { emitNativeChatMessageSent } from '@/components/native-chat/telemetry/native-chat-telemetry'
import { getAgentLabel } from '@/lib/agent-catalog/agent-catalog'
import { translate } from '@/i18n/i18n'
import type { AgentType } from '../../../../../../shared/agent-status/contracts/agent-status-types'
import { formatAgentTypeLabel } from '../../../../../../shared/agent-status/presentation/agent-type-label'
import { isTuiAgent } from '../../../../../../shared/agent-launch/catalog/tui-agent-config'
import { SkillRefLimitError } from '../../../../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import { MAX_SKILL_REFS } from '../../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-message-params'
import { nativeChatNoticeFromError } from '../controls/native-chat-composer-notice'
import { agentSessionWriteNoticeText } from '../../messages/notices/agent-session-write-notice-text'
import type { NativeChatStructuredComposerTransport } from './native-chat-structured-composer-transport'
import { reopenDoneWorkspaceOnChatSend } from './native-chat-send-reopens-done-workspace'

// User admission owns reveal; draft consumption belongs only to draft submission.
export function completeNativeChatStructuredUserAction(
  agent: AgentType,
  transport: NativeChatStructuredComposerTransport,
  reveal: (() => void) | undefined
): void {
  emitNativeChatMessageSent({ agent, runtime: transport.runtime })
  reopenDoneWorkspaceOnChatSend({ worktreeId: transport.worktreeId })
  reveal?.()
}

export function reportNativeChatStructuredSendError(
  transport: NativeChatStructuredComposerTransport,
  error: unknown,
  agent: AgentType,
  hostCommand: boolean
): void {
  const notice = nativeChatNoticeFromError(
    error,
    error instanceof SkillRefLimitError
      ? translate(
          'components.native-chat.composer.tooManySkills',
          'Your message was not sent to {{agent}}. Keep at most {{limit}} selected skill files and try again.',
          {
            agent: isTuiAgent(agent) ? getAgentLabel(agent) : formatAgentTypeLabel(agent),
            limit: MAX_SKILL_REFS
          }
        )
      : agentSessionWriteNoticeText([hostCommand ? 'notDoneCommand' : 'notDoneSend'])
  )
  transport.onError(notice.text, { errorText: notice.errorText })
}
