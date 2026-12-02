import type { ComponentProps } from 'react'
import type { NativeChatStructuredViewProps } from './native-chat-view-types'
import { NativeChatSubagentTranscripts } from './subagents/NativeChatSubagentTranscripts'
import { NativeChatRowActionsProvider } from './messages/actions/NativeChatRowActionsProvider'
import { NativeChatOrcaStopContext } from './messages/notices/native-chat-orca-stop-context'
import { NativeChatHostSetupContext } from './host-access/native-chat-host-setup'
import {
  NativeChatWorkerApprovalTimeline,
  nativeChatWorkerApprovalParty
} from './worker-approvals/NativeChatWorkerApprovals'

type TranscriptProps = ComponentProps<typeof NativeChatSubagentTranscripts>
type RowActionsProps = ComponentProps<typeof NativeChatRowActionsProvider>
type HostSetupValue = ComponentProps<typeof NativeChatHostSetupContext.Provider>['value']

export function NativeChatStructuredTranscriptProviders({
  pane,
  chat,
  forks,
  view,
  setup,
  messageListRef,
  transcriptKey,
  transcriptProps
}: {
  pane: Omit<NativeChatStructuredViewProps, 'mode'>
  chat: RowActionsProps['chat']
  forks: RowActionsProps['forks']
  view: ComponentProps<typeof NativeChatOrcaStopContext.Provider>['value']
  setup: HostSetupValue
  messageListRef: TranscriptProps['ref']
  transcriptKey: number
  transcriptProps: Omit<TranscriptProps, 'timedRows'>
}): React.JSX.Element {
  return (
    <NativeChatRowActionsProvider pane={pane} chat={chat} forks={forks}>
      <NativeChatOrcaStopContext.Provider value={view}>
        <NativeChatHostSetupContext.Provider value={setup}>
          <NativeChatWorkerApprovalTimeline
            party={nativeChatWorkerApprovalParty(pane)}
            target={pane.target}
          >
            {(timedRows) => (
              <NativeChatSubagentTranscripts
                key={transcriptKey}
                ref={messageListRef}
                {...transcriptProps}
                timedRows={timedRows}
              />
            )}
          </NativeChatWorkerApprovalTimeline>
        </NativeChatHostSetupContext.Provider>
      </NativeChatOrcaStopContext.Provider>
    </NativeChatRowActionsProvider>
  )
}
