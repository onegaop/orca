import { translate } from '@/i18n/i18n'

export function getSideChatPaneEntry() {
  return {
    targetSectionId: 'chat-side-chat-pane',
    title: translate(
      'components.native-chat.currentSideChat.pane',
      'Group side chats in a separate pane'
    ),
    keywords: [translate('components.native-chat.currentSideChat.mark', 'btw')]
  }
}
