import { readCommittedSelection } from './native-chat-composer-commit-selection'
import { Editor, type EditorOptions } from '@tiptap/core'
import { redoDepth, undoDepth } from '@tiptap/pm/history'
import {
  isNativeChatViewTabOpenAnywhere,
  type NativeChatViewTab
} from '../../pane/ownership/native-chat-view-memory'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { EditorState, Selection, TextSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import {
  readNativeChatComposerDraft,
  subscribeToNativeChatComposerDraft
} from '../../drafts/native-chat-composer-draft-store'
import {
  ephemeralDrafts,
  isNativeChatEditDraft
} from '../../drafts/native-chat-composer-draft-memory'
import type { NativeChatComposerDraft } from '../../drafts/native-chat-composer-draft-storage'
import {
  buildDelegatedComposerEditorProps,
  syncComposerEditorPropsInLayout
} from './native-chat-composer-editor-props'
import { createNativeChatPastedTextHistory } from './native-chat-pasted-text-history'
import { mountedEditorView } from './native-chat-mounted-editor-view'
import { promptTextOffset, promptTextPosition } from './native-chat-prompt-document'

const MAIN_COMPOSER_SLOT_KEY = '__main__'

type HistoryPaths = ReturnType<typeof createNativeChatPastedTextHistory>
type Options = Omit<Partial<EditorOptions>, 'onTransaction'> & {
  onTransaction?: (
    event: Parameters<EditorOptions['onTransaction']>[0],
    historyPaths: HistoryPaths
  ) => void
}
type OwnedEditor = {
  scope: string
  editor: Editor
  historyPaths: HistoryPaths
  selection: EditorSelection
  options: Options
  appliedEditorProps: EditorOptions['editorProps'] | undefined
  swapping: boolean
  release: () => void
}

class EditorSelection {
  private userOwned = false
  private appliedPosition: unknown
  claim(): void {
    this.userOwned = true
  }
  isUserOwned(): boolean {
    return this.userOwned
  }
  hasApplied(position: unknown): boolean {
    return this.appliedPosition === position
  }
  markApplied(position: unknown): void {
    this.appliedPosition = position
  }
}

// Tiptap reports an unmounted editor as destroyed too; only these may never mount a view again.
const disposedEditors = new WeakSet<Editor>()

/** True once `editor.destroy()` has run (unlike `editor.isDestroyed`, which is also true while unmounted). */
export function isNativeChatComposerEditorDisposed(editor: Editor | null | undefined): boolean {
  return !editor || disposedEditors.has(editor) || !editor.schema
}

// Text offsets, not document positions: a swapped-in draft is rebuilt with side-chat pills as text.
type SavedSelection = { anchor: number; head: number; selection: EditorSelection }
// Keyed by the draft the caret was left in, so a draft changed while hidden (a quote, a hand-back)
// gets no stale caret. Not in the owner: it unmounts whenever its group shows no chat.
const savedSelections = new WeakMap<NativeChatComposerDraft, SavedSelection>()

function saveSelection(entry: OwnedEditor): void {
  const draft = readNativeChatComposerDraft(entry.scope)
  if (draft.text) {
    const { doc, selection } = entry.editor.state
    savedSelections.set(draft, {
      anchor: promptTextOffset(doc, selection.anchor),
      head: promptTextOffset(doc, selection.head),
      selection: entry.selection
    })
  }
}

function restoredSelection(doc: ProseMirrorNode, saved: SavedSelection | undefined): Selection {
  if (!saved) {
    return Selection.atEnd(doc)
  }
  return TextSelection.between(
    doc.resolve(promptTextPosition(doc, saved.anchor)),
    doc.resolve(promptTextPosition(doc, saved.head))
  )
}

function selectRestored(editor: Editor, saved: SavedSelection | undefined): void {
  editor.commands.command(({ tr }) => {
    tr.setSelection(restoredSelection(tr.doc, saved))
    return true
  })
}

class ComposerEditors {
  private editors = new Map<string, OwnedEditor>()
  private generation = 0

  retain = (release?: {
    keep: (editor: Editor) => boolean
    done: (editors: ComposerEditors) => void
  }): (() => void) => {
    const generation = ++this.generation
    return () => {
      // StrictMode reconnects the owner before this disposal; Activity never disconnects it.
      queueMicrotask(() => {
        if (generation !== this.generation) {
          return
        }
        for (const [scope, entry] of this.editors) {
          if (!release?.keep(entry.editor)) {
            this.editors.delete(scope)
            entry.release()
            if (!isNativeChatComposerEditorDisposed(entry.editor)) {
              saveSelection(entry)
              entry.editor.destroy()
            }
          } else {
            // The document and history live here; callbacks must release the evicted React tree.
            entry.options = {}
            entry.editor.setOptions({ editorProps: {}, content: '' })
          }
        }
        release?.done(this)
      })
    }
  }

  get size(): number {
    return this.editors.size
  }

  /** Every kept editor is empty, so only undo history is left to lose. */
  holdsNoText(): boolean {
    return [...this.editors.values()].every((entry) => entry.editor.isEmpty)
  }

  destroyAll(): void {
    for (const entry of this.editors.values()) {
      entry.release()
      entry.editor.destroy()
    }
    this.editors.clear()
  }

  get(scope: string, options: Options): OwnedEditor {
    const slotKey = isNativeChatEditDraft(scope) ? scope : MAIN_COMPOSER_SLOT_KEY
    const existing = this.editors.get(slotKey)
    if (existing && !isNativeChatComposerEditorDisposed(existing.editor)) {
      existing.options = options
      if (existing.scope !== scope) {
        saveSelection(existing)
        const saved = savedSelections.get(readNativeChatComposerDraft(scope))
        existing.scope = scope
        existing.historyPaths = createNativeChatPastedTextHistory(scope)
        // A scope keeps its claim, so an applied draft position does not move a restored caret again.
        existing.selection = saved?.selection ?? new EditorSelection()
        const view = mountedEditorView(existing.editor)
        existing.swapping = true
        try {
          if (view && options.content && typeof options.content === 'object') {
            const nextDoc = existing.editor.schema.nodeFromJSON(options.content)
            view.updateState(
              EditorState.create({
                schema: existing.editor.schema,
                doc: nextDoc,
                plugins: existing.editor.state.plugins,
                selection: restoredSelection(nextDoc, saved)
              })
            )
          } else {
            existing.editor.commands.setContent(options.content ?? '', { emitUpdate: false })
            selectRestored(existing.editor, saved)
          }
        } finally {
          existing.swapping = false
        }
      }
      return existing
    }
    // Something outside the owner destroyed it; a composer that reappears gets a live one.
    existing?.release()
    const saved = savedSelections.get(readNativeChatComposerDraft(scope))
    const entry: OwnedEditor = {
      scope,
      options,
      appliedEditorProps: options.editorProps ?? {},
      swapping: false,
      release: () => {},
      historyPaths: createNativeChatPastedTextHistory(scope),
      selection: saved?.selection ?? new EditorSelection(),
      editor: new Editor({
        ...options,
        editorProps: buildDelegatedComposerEditorProps(
          () => entry.options,
          options.editorProps?.attributes
        ),
        // A view exists only while its composer is shown; see NativeChatComposerEditorView.
        element: null,
        onTransaction: (event) => {
          if (!entry.swapping) {
            entry.options.onTransaction?.(event, entry.historyPaths)
          }
        },
        onUpdate: (...args) => {
          if (!entry.swapping) {
            entry.options.onUpdate?.(...args)
          }
        },
        onSelectionUpdate: (...args) => {
          if (!entry.swapping) {
            entry.options.onSelectionUpdate?.(...args)
          }
        }
      })
    }
    entry.editor.on('destroy', () => disposedEditors.add(entry.editor))
    entry.swapping = true
    try {
      selectRestored(entry.editor, saved)
    } finally {
      entry.swapping = false
    }
    this.editors.set(slotKey, entry)
    if (isNativeChatEditDraft(scope)) {
      entry.release = subscribeToNativeChatComposerDraft(scope, () => {
        if (!ephemeralDrafts.has(scope)) {
          this.editors.delete(slotKey)
          entry.release()
          if (!isNativeChatComposerEditorDisposed(entry.editor)) {
            entry.editor.destroy()
          }
        }
      })
    }
    return entry
  }
}

const ComposerEditorOwner = createContext<ComposerEditors | null>(null)

type PendingCommitSelection = {
  doc: ProseMirrorNode
  selection: Selection
  clear: () => void
}

// Views whose IME commit collapsed the DOM caret before ProseMirror's async selectionchange read it.
const viewsAwaitingCommitSelection = new WeakMap<EditorView, PendingCommitSelection>()

/** Gives the owned editor a view while shown; hidden, it keeps its state but no view or document listeners.
 *  Render before EditorContent so the view exists when EditorContent adopts it. */
export function NativeChatComposerEditorView({ editor }: { editor: Editor }): null {
  useLayoutEffect(() => {
    // One view per editor: Tiptap would replace a live view without destroying it.
    if (isNativeChatComposerEditorDisposed(editor) || !editor.isDestroyed) {
      return
    }
    editor.mount(document.createElement('div'))
    const view = mountedEditorView(editor)
    let attachedDoc: Document | null = null
    const clearPending = (): void => {
      if (view) {
        viewsAwaitingCommitSelection.delete(view)
      }
      attachedDoc?.removeEventListener('selectionchange', clearPending)
      attachedDoc = null
    }
    // Attached after ProseMirror's own listener so markPending runs before deferred flushes and React's onCompositionEnd.
    const markPending = (): void => {
      if (
        view &&
        !isNativeChatComposerEditorDisposed(editor) &&
        !editor.isDestroyed &&
        view.editable &&
        view.hasFocus() &&
        view.state.selection instanceof TextSelection
      ) {
        clearPending()
        viewsAwaitingCommitSelection.set(view, {
          doc: view.state.doc,
          selection: view.state.selection,
          clear: clearPending
        })
        // Read ownerDocument at commit time (after EditorContent adopts view.dom) and listen only until selectionchange.
        attachedDoc = view.dom.ownerDocument
        attachedDoc.addEventListener('selectionchange', clearPending, { once: true })
      }
    }
    view?.dom.addEventListener('compositionstart', clearPending)
    view?.dom.addEventListener('blur', clearPending)
    view?.dom.addEventListener('compositionend', markPending)
    return () => {
      clearPending()
      view?.dom.removeEventListener('compositionstart', clearPending)
      view?.dom.removeEventListener('blur', clearPending)
      view?.dom.removeEventListener('compositionend', markPending)
      if (isNativeChatComposerEditorDisposed(editor)) {
        return
      }
      // Without its stylesheet handle, unmount skips a whole-page `.tiptap` query and leaves the
      // shared stylesheet in place; removing and re-adding it would restyle the page each switch.
      Reflect.set(editor, 'css', null)
      editor.unmount()
    }
  }, [editor])
  return null
}

// Why: a chat view released to bound memory keeps only editors with a draft or undo history, so undo and
// selection survive. Drafts are the user's text and stay; editors left with only undo history are capped.
const keptEditorsByTab = new Map<string, ComposerEditors>()
// Tabs whose kept editors hold no text, oldest first; drafts are the user's text and are never capped.
const undoOnlyTabs = new Set<string>()
const MAX_KEPT_UNDO_ONLY = 8

const keepsEditor = (editor: Editor): boolean =>
  !editor.isEmpty || undoDepth(editor.state) > 0 || redoDepth(editor.state) > 0

function keepEditors(tabId: string, editors: ComposerEditors): void {
  keptEditorsByTab.set(tabId, editors)
  if (!editors.holdsNoText()) {
    return
  }
  undoOnlyTabs.add(tabId)
  if (undoOnlyTabs.size > MAX_KEPT_UNDO_ONLY) {
    for (const oldest of undoOnlyTabs) {
      undoOnlyTabs.delete(oldest)
      keptEditorsByTab.get(oldest)?.destroyAll()
      keptEditorsByTab.delete(oldest)
      break
    }
  }
}

function takeKeptEditors(tabId: string): void {
  keptEditorsByTab.delete(tabId)
  undoOnlyTabs.delete(tabId)
}

/** Closing a chat tab ends the editors its released view kept. */
export function releaseNativeChatComposerEditors(tabIds: Iterable<string>): void {
  for (const tabId of tabIds) {
    keptEditorsByTab.get(tabId)?.destroyAll()
    takeKeptEditors(tabId)
  }
}

/** The tab owns editors and their state; only a shown composer gives one a view. */
export function NativeChatComposerEditorOwner({
  viewTab,
  children
}: {
  /** Set for a chat view that can be released while its tab stays open. */
  viewTab?: NativeChatViewTab
  children: React.ReactNode
}) {
  const [owner] = useState(
    () => (viewTab ? keptEditorsByTab.get(viewTab.tabId) : undefined) ?? new ComposerEditors()
  )
  useEffect(() => {
    if (viewTab && keptEditorsByTab.get(viewTab.tabId) === owner) {
      takeKeptEditors(viewTab.tabId)
    }
    return owner.retain(
      viewTab
        ? {
            // A closed tab's editors end with it; a released view of an open tab keeps what it can't rebuild.
            keep: (editor) => isNativeChatViewTabOpenAnywhere(viewTab) && keepsEditor(editor),
            done: (editors) => {
              if (editors.size > 0) {
                keepEditors(viewTab.tabId, editors)
              }
            }
          }
        : undefined
    )
  }, [owner, viewTab])
  return <ComposerEditorOwner value={owner}>{children}</ComposerEditorOwner>
}

function syncCommittedSelectionBeforeOptions(editor: Editor): void {
  const view = mountedEditorView(editor)
  const pending = view ? viewsAwaitingCommitSelection.get(view) : undefined
  if (!view || !pending) {
    return
  }
  // Any doc/selection change (transaction, scope swap, domObserver flush) or focus/editability loss supersedes the pending commit.
  if (
    view.state.doc !== pending.doc ||
    !view.state.selection.eq(pending.selection) ||
    !view.editable ||
    !view.hasFocus() ||
    !(view.state.selection instanceof TextSelection)
  ) {
    pending.clear()
    return
  }
  if (readCommittedSelection(view)) {
    pending.clear()
  }
}

export function syncEditorEditable(editor: Editor | null, editable: boolean): void {
  if (editor && !isNativeChatComposerEditorDisposed(editor) && editor.isEditable !== editable) {
    syncCommittedSelectionBeforeOptions(editor)
    if (!editable) {
      const view = mountedEditorView(editor)
      if (view) {
        viewsAwaitingCommitSelection.get(view)?.clear()
      }
    }
    editor.setEditable(editable, false)
  }
}

export function useNativeChatComposerEditor(
  scope: string,
  options: Options
): Pick<OwnedEditor, 'editor' | 'historyPaths' | 'selection'> {
  const owner = useContext(ComposerEditorOwner)
  const local = useMemo(() => ({ scope, editors: new ComposerEditors() }), [scope])
  const entry = (owner ?? local.editors).get(scope, options)
  useEffect(() => (owner ? undefined : local.editors.retain()), [local, owner])
  useLayoutEffect(() =>
    syncComposerEditorPropsInLayout(
      entry,
      isNativeChatComposerEditorDisposed,
      syncCommittedSelectionBeforeOptions
    )
  )
  return entry
}
