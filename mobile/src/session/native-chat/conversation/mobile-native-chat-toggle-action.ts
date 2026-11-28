import { MessageSquare, SquareTerminal, Waypoints } from '../../../components/icons/app-icons'
import type { ActionSheetAction } from '../../../components/sheets/ActionSheetModal'
import type { Translate } from '../../../i18n/mobile-i18n'
import { resolveMobileNativeChat, type MobileNativeChatTab } from './mobile-native-chat-eligibility'

type ToggleTab = MobileNativeChatTab & {
  id: string
  terminal: string | null
}

export function getMobileNativeChatToggleActions(args: {
  terminalHandle: string | null
  tabs: readonly ToggleTab[]
  isTabChatView: (tabId: string) => boolean
  isTabMapView: (tabId: string) => boolean
  nativeChatTranscriptIsLocalReadable: boolean
  onClose: () => void
  onToggle: (tabId: string) => void
  onToggleMap: (tabId: string) => void
  t: Translate
}): ActionSheetAction[] {
  const { terminalHandle, tabs, isTabChatView, isTabMapView, onClose, onToggle, onToggleMap } = args
  const tab = terminalHandle
    ? tabs.find((candidate) => candidate.terminal === terminalHandle)
    : null
  if (!tab || !resolveMobileNativeChat(tab, args.nativeChatTranscriptIsLocalReadable)) {
    return []
  }
  const isChat = isTabChatView(tab.id)
  const isMap = isTabMapView(tab.id)
  return [
    {
      id: 'toggleChatView',
      label: isChat
        ? args.t('session.nativeChatToggleAction.switchToTerminalView', 'Switch to terminal')
        : args.t('session.nativeChatToggleAction.switchToChatView', 'Switch to chat'),
      icon: isChat ? SquareTerminal : MessageSquare,
      onPress: () => {
        onClose()
        onToggle(tab.id)
      }
    },
    {
      id: 'toggleAgentMapView',
      label: isMap
        ? args.t('session.nativeChatToggleAction.switchToTerminalView', 'Switch to terminal')
        : args.t('session.nativeChatToggleAction.showAgentMap', 'Show agent map'),
      icon: Waypoints,
      onPress: () => {
        onClose()
        onToggleMap(tab.id)
      }
    }
  ]
}
