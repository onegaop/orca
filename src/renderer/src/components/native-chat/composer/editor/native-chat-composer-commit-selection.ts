import type { EditorView } from '@tiptap/pm/view'
import { TextSelection } from '@tiptap/pm/state'

function edgeTextNode(node: Node | null, side: 'first' | 'last'): Node | null {
  let current = node
  while (current) {
    if (current.nodeType === Node.TEXT_NODE) {
      return current
    }
    if (!(current instanceof Element) || current.getAttribute('contenteditable') === 'false') {
      return null
    }
    current = side === 'first' ? current.firstChild : current.lastChild
  }
  return null
}

function domTextMatchesDoc(view: EditorView, node: Node): boolean {
  const text = node.nodeValue ?? ''
  // ProseMirror never holds empty text nodes; an empty DOM #text is always an unflushed artifact.
  if (text.length === 0) {
    return false
  }
  const start = view.posAtDOM(node, 0, 1)
  const end = view.posAtDOM(node, text.length, 1)
  if (
    start < 0 ||
    end > view.state.doc.content.size ||
    end - start !== text.length ||
    view.state.doc.textBetween(start, end) !== text
  ) {
    return false
  }
  // Reject prefix-shortened TextViewDescs, unclamped CompositionViewDescs spilling into neighbors, and unmapped nodes.
  return (
    view.domAtPos(end, 1).node !== node &&
    (view.domAtPos(end - 1, 1).node === node || view.domAtPos(end, -1).node === node)
  )
}

function resolveDomPoint(view: EditorView, node: Node, offset: number): number | null {
  if (node.nodeType === Node.TEXT_NODE) {
    if (!domTextMatchesDoc(view, node)) {
      return null
    }
  } else {
    const pos = view.posAtDOM(node, offset, 1)
    if (pos < 0 || pos > view.state.doc.content.size) {
      return null
    }
    const parentHasContent = view.state.doc.resolve(pos).parent.content.size > 0
    if (
      parentHasContent &&
      (node.childNodes.length === 0 ||
        (offset === 0 && node.childNodes.length === 1 && node.firstChild?.nodeName === 'BR'))
    ) {
      return null
    }
    const previousText = edgeTextNode(offset > 0 ? node.childNodes[offset - 1] : null, 'last')
    if (previousText && !domTextMatchesDoc(view, previousText)) {
      return null
    }
    const nextText = edgeTextNode(node.childNodes[offset] ?? null, 'first')
    if (nextText && !domTextMatchesDoc(view, nextText)) {
      return null
    }
    return pos
  }
  // Bias 1 matches ProseMirror's selectionFromDOM, so its later selectionchange read agrees.
  const pos = view.posAtDOM(node, offset, 1)
  return pos >= 0 && pos <= view.state.doc.content.size ? pos : null
}

// An IME commit moves the caret, but ProseMirror reads it only on a later selectionchange; any
// props update before then would write the stale converted-clause selection back (#66451, #67801).
export function readCommittedSelection(view: EditorView): boolean {
  const domSelection = view.dom.ownerDocument.getSelection()
  const anchor = domSelection?.anchorNode
  const focus = domSelection?.focusNode
  if (
    !domSelection ||
    !anchor ||
    !focus ||
    !view.dom.contains(anchor) ||
    !view.dom.contains(focus)
  ) {
    return false
  }
  const anchorPos = resolveDomPoint(view, anchor, domSelection.anchorOffset)
  const focusPos = resolveDomPoint(view, focus, domSelection.focusOffset)
  if (anchorPos === null || focusPos === null) {
    return false
  }
  const { doc } = view.state
  const selection = TextSelection.between(doc.resolve(anchorPos), doc.resolve(focusPos))
  if (!selection.eq(view.state.selection)) {
    view.dispatch(view.state.tr.setSelection(selection))
  }
  return true
}
