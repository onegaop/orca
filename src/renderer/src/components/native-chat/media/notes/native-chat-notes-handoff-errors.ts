// Why handing notes off failed, and what the viewer says for each; the words stay in the viewer.

import type { Translate } from '@/i18n/use-translate'
import {
  nativeChatNotesCloseBlockedText,
  type NativeChatNotesBlocked
} from './native-chat-notes-reasons'

/** The frame to draw on is over the size notes are drawn on (a video frame can be). */
export class NativeChatNotesTooLargeError extends Error {
  constructor() {
    super('The image is too large to draw notes on.')
  }
}

/** Other notes being added or kept open in this window hold the room drawn images need now; it
 *  frees as they finish. */
export class NativeChatNotesBusyError extends Error {
  constructor() {
    super('Other notes are using the room for drawn images.')
  }
}

/** The message box stopped taking notes while they were being added; nothing was kept there. */
export class NativeChatNotesBlockedError extends Error {
  constructor(readonly blocked: Exclude<NativeChatNotesBlocked, null>) {
    super(`The message box can't take notes now (${blocked}).`)
  }
}

/** What Close says when handing the notes off failed, beside Discard: short, so a refused image
 *  reads as not added. */
export function nativeChatNotesCloseErrorText(t: Translate, error: unknown): string {
  if (error instanceof NativeChatNotesBlockedError) {
    return nativeChatNotesCloseBlockedText(t, error.blocked)
  }
  if (error instanceof NativeChatNotesBusyError) {
    return t(
      'components.native-chat.notes.closeBusy',
      'Busy adding other notes. Close again in a moment.'
    )
  }
  return error instanceof NativeChatNotesTooLargeError
    ? t('components.native-chat.notes.closeTooLarge', 'Too large to draw notes on.')
    : t('components.native-chat.notes.closeFailed', 'Couldn’t add the marked image.')
}

export class NativeChatNotesUnsavedError extends Error {
  constructor() {
    super('The notes could not be saved.')
  }
}

/** What the notes replace left the draft while they were prepared. */
export class NativeChatNotesSupersededError extends Error {
  constructor() {
    super('The image these notes replace is no longer in the draft.')
  }
}

/** Another viewer of the same held notes already added them to the message. */
export class NativeChatNotesAlreadyAddedError extends Error {
  constructor() {
    super('These held notes were already added from another viewer.')
  }
}

/** The media grew past what notes are drawn on since they were made (a held image changed). */

/** Another viewer still has the chip these notes would replace open for editing. */
export class NativeChatNotesEditedElsewhereError extends Error {
  constructor() {
    super('The image is open for editing in another viewer.')
  }
}

/** What the viewer says when handing its notes off failed, by why; the words stay in the viewer. */
export function nativeChatNotesHandOffErrorText(t: Translate, error: unknown): string {
  if (error instanceof NativeChatNotesUnsavedError) {
    return t(
      'components.native-chat.notes.saveFailed',
      'Couldn’t save your notes. They’re still here.'
    )
  }
  if (error instanceof NativeChatNotesEditedElsewhereError) {
    return t(
      'components.native-chat.notes.editedElsewhere',
      'This image is open for editing elsewhere. Finish there first; your notes are still here.'
    )
  }
  if (error instanceof NativeChatNotesAlreadyAddedError) {
    return t(
      'components.native-chat.notes.alreadyAdded',
      'These notes were already added to your message from another window.'
    )
  }
  if (error instanceof NativeChatNotesTooLargeError) {
    return t(
      'components.native-chat.notes.annotateTooLarge',
      'This image is too large to draw notes on (over 33 megapixels).'
    )
  }
  if (error instanceof NativeChatNotesSupersededError) {
    return t(
      'components.native-chat.notes.imageLeftComposer',
      'This image left the message box. Your notes are still here.'
    )
  }
  return t(
    'components.native-chat.notes.prepareFailed',
    'Couldn’t prepare the marked image. Your notes are still here.'
  )
}
