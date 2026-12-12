import { registerFileSearchSelectedTextProvider } from '@/lib/files/search/file-search-selection'
import type { OnMount } from '@monaco-editor/react'

export function registerMonacoSearchSelection(editorInstance: Parameters<OnMount>[0]): () => void {
  return registerFileSearchSelectedTextProvider(() => {
    if (!editorInstance.hasTextFocus()) {
      return null
    }
    const model = editorInstance.getModel()
    const selection = editorInstance.getSelection()
    if (!model || !selection || selection.isEmpty()) {
      return null
    }
    // Why: Monaco selections live in its text model, not the DOM selection API that app shortcuts read.
    return model.getValueInRange(selection)
  })
}
