import { useEffect } from 'react'
import { editorModelRegistry } from '@/lib/editor/monaco/editor-model-registry'
import {
  disposeUnattachedMonacoModelsByPathPrefixes,
  forgetDiffViewerModelPaths,
  getDiffViewerMonacoModelPathPrefixes
} from './diff-monaco-model-disposal'
export function useTransientDiffModelCleanup(modelKey: string, enabled: boolean): void {
  useEffect(() => {
    if (!enabled) {
      return
    }
    return () => {
      forgetDiffViewerModelPaths(modelKey)
      const { originalModelPathPrefix, modifiedModelPathPrefix } =
        getDiffViewerMonacoModelPathPrefixes(modelKey)
      queueMicrotask(() => {
        const registry = editorModelRegistry.get()
        if (!registry) {
          return
        }
        disposeUnattachedMonacoModelsByPathPrefixes(registry, [
          originalModelPathPrefix,
          modifiedModelPathPrefix
        ])
      })
    }
  }, [enabled, modelKey])
}
