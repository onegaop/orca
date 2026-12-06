import { useState } from 'react'
import { useNativeChatNotesDelivery } from './use-native-chat-notes-delivery'
import { useNativeChatSavedNotesDelivery } from './use-native-chat-saved-notes-delivery'
import { nativeChatNotesScopeKey } from './native-chat-saved-notes-handoff'
import { nativeChatNotesMediaKey, readHeldNativeChatNotes } from './native-chat-held-notes'

export function useNativeChatMediaDelivery(
  args: Parameters<typeof useNativeChatSavedNotesDelivery>[0]
) {
  const { opener, replacesAttachmentId, source, title } = args
  // Previously kept notes still use their original custody path until edited or handed off.
  const [useSavedNotes] = useState(() => {
    const scopeKey = nativeChatNotesScopeKey(opener.current)
    return Boolean(
      replacesAttachmentId ||
      (scopeKey &&
        readHeldNativeChatNotes(scopeKey, nativeChatNotesMediaKey(source, title))?.length)
    )
  })
  const messageNotes = useNativeChatNotesDelivery({ ...args, enabled: !useSavedNotes })
  const savedNotes = useNativeChatSavedNotesDelivery({ ...args, enabled: useSavedNotes })
  return useSavedNotes ? savedNotes : messageNotes
}
