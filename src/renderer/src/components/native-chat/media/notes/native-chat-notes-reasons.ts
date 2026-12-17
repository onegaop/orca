import type { Translate } from '@/i18n/use-translate'

/** Sources above this many pixels are view-only: drawing notes on them would hold too large a
 *  decoded image while the marked copy is made. */
export const NATIVE_CHAT_NOTES_MAX_SOURCE_PIXELS = 33_000_000

/** Why notes can't be drawn on this media, shown on its Annotate button; null when they can. */
export function nativeChatAnnotateReason(
  t: Translate,
  annotatable: boolean,
  size: { width: number; height: number } | undefined
): string | null {
  if (!annotatable) {
    return t(
      'components.native-chat.notes.annotateUnavailable',
      'Notes can’t be drawn on this image.'
    )
  }
  if (size && size.width * size.height > NATIVE_CHAT_NOTES_MAX_SOURCE_PIXELS) {
    return t(
      'components.native-chat.notes.annotateTooLarge',
      'This image is too large to draw notes on (over 33 megapixels).'
    )
  }
  return null
}

export const notePlacement = {
  label: (t: Translate) =>
    t(
      'components.native-chat.notes.mediaLabel',
      'Media. Click to pin a spot or drag to box an area; Enter pins the center.'
    ),
  locked(t: Translate, original: string | null, failed: boolean, draftOnly: boolean): string {
    if (failed) {
      return t(
        'components.native-chat.notes.annotateUnavailable',
        'Notes can’t be drawn on this image.'
      )
    }
    if (original && draftOnly) {
      return t(
        'components.native-chat.notes.imageChangedDraft',
        'Image changed. Discard this note to see the new image.'
      )
    }
    return original
      ? t(
          'components.native-chat.notes.imageChanged',
          'Image changed. Clear notes to add new ones.'
        )
      : t('components.native-chat.notes.imageNotReady', 'The image isn’t ready yet.')
  }
}

/** Why the chat's message box can't take notes now; null when it can. */
export type NativeChatNotesBlocked =
  | 'unavailable'
  | 'images'
  | 'editing'
  | 'goal'
  | 'command'
  | null

/** Why Close can't add the notes now: short, as it sits beside Discard on a narrow window too. */
export function nativeChatNotesCloseBlockedText(
  t: Translate,
  blocked: Exclude<NativeChatNotesBlocked, null>
): string {
  switch (blocked) {
    case 'unavailable':
      return t('components.native-chat.notes.closeNoMessageBox', 'No message box to add notes to.')
    case 'images':
      return t('components.native-chat.notes.closeNoImages', 'This chat takes no images.')
    case 'editing':
      return t('components.native-chat.notes.closeEditingQueued', 'Finish the queued edit first.')
    case 'goal':
      return t('components.native-chat.notes.closeGoal', 'Goals can’t include images.')
    case 'command':
      return t('components.native-chat.notes.closeCommand', 'Message box has a command.')
  }
}

/** Why Send is off for a blocked message box. */
export function nativeChatNotesBlockedReason(
  t: Translate,
  blocked: Exclude<NativeChatNotesBlocked, null>
): string {
  switch (blocked) {
    case 'unavailable':
      return t(
        'components.native-chat.notes.noMessageBox',
        'This chat’s message box isn’t available right now.'
      )
    case 'images':
      return t('components.native-chat.notes.closeNoImages', 'This chat takes no images.')
    case 'editing':
      return t(
        'components.native-chat.notes.editingQueued',
        'Finish editing the queued message first.'
      )
    case 'goal':
      return t(
        'components.native-chat.notes.goalHeld',
        'Your message box is setting a goal, which can’t include images. Finish or leave it first.'
      )
    case 'command':
      return t(
        'components.native-chat.notes.commandHeld',
        'Your message box holds a command. Send or clear it first.'
      )
  }
}

/** What Close says when it keeps the notes because the message box can't take them, by its reason. */
export function nativeChatNotesKeptText(
  t: Translate,
  blocked: Exclude<NativeChatNotesBlocked, null>,
  name: string
): string {
  switch (blocked) {
    case 'unavailable':
      return t(
        'components.native-chat.notes.keptNoMessageBox',
        'Notes kept with {{name}}. This chat’s message box isn’t available right now.',
        { name }
      )
    case 'images':
      return t(
        'components.native-chat.notes.keptNoMessageBox',
        'Notes kept with {{name}}. This chat’s message box isn’t available right now.',
        { name }
      )
    case 'editing':
      return t(
        'components.native-chat.notes.keptWhileEditing',
        'Notes kept with {{name}}. Finish editing the queued message to add them.',
        { name }
      )
    case 'goal':
      return t(
        'components.native-chat.notes.keptWhileGoal',
        'Notes kept with {{name}}. Your message box is setting a goal.',
        { name }
      )
    case 'command':
      return t(
        'components.native-chat.notes.keptWithImage',
        'Notes kept with {{name}}. Your message box holds a command.',
        { name }
      )
  }
}

/** Undo of a removed or cleared marked image couldn't put it back with its notes. */
export function undoRemoveFailedText(t: Translate): string {
  return t(
    'components.native-chat.notes.undoRemoveFailed',
    'Couldn’t put the image back with its notes. Try Undo again.'
  )
}
