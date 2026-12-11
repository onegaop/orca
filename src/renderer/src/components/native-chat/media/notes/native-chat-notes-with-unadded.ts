import type { NativeChatMediaNote } from './native-chat-media-notes'
import type { NativeChatNotesEditor } from './use-native-chat-notes-editor'

/** The viewer's notes with the one still being typed (a new note, or a changed one) as written. */
export function nativeChatNotesWithUnadded(
  editor: Pick<NativeChatNotesEditor, 'notes' | 'pending' | 'editing' | 'draftText' | 'hasUnadded'>
): readonly NativeChatMediaNote[] {
  if (!editor.hasUnadded) {
    return editor.notes
  }
  const text = editor.draftText.trim()
  if (editor.pending) {
    return [...editor.notes, { ...editor.pending, text }]
  }
  const editing = editor.editing
  return editing
    ? editor.notes.map((note) => (note.id === editing.id ? { ...note, text } : note))
    : editor.notes
}
