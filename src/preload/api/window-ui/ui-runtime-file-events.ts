import type {
  RuntimeEditorTabReveal,
  RuntimeFileOpenPosition
} from '../../../shared/file-access/runtime-editor-file-open'
import type { RuntimeNavigationTarget } from '../../../shared/remote-runtime/session-graph/runtime-navigation'

export type UiRuntimeFileEvents = {
  onOpenFileFromMobile: (
    callback: (data: {
      worktreeId: string
      filePath: string
      relativePath: string
      runtimeEnvironmentId?: string | null
      navigation?: RuntimeNavigationTarget
      position?: RuntimeFileOpenPosition
    }) => void
  ) => () => void
  onRevealEditorTabFromRuntime: (callback: (data: RuntimeEditorTabReveal) => void) => () => void
  onOpenDiffFromMobile: (
    callback: (data: {
      worktreeId: string
      filePath: string
      relativePath: string
      staged: boolean
      oldPath?: string
      runtimeEnvironmentId?: string | null
      navigation?: RuntimeNavigationTarget
    }) => void
  ) => () => void
}
