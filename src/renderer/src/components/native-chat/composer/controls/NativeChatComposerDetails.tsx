import type { ComponentProps } from 'react'
import { useAppStore } from '@/store'
import { NativeChatComposerWorkspace } from './NativeChatComposerWorkspace'

export function NativeChatComposerDetails(
  props: ComponentProps<typeof NativeChatComposerWorkspace>
): React.JSX.Element | null {
  const shown = useAppStore((state) => state.settings?.nativeChatComposerDetails === true)
  return shown ? <NativeChatComposerWorkspace {...props} /> : null
}

export function renderNativeChatComposerDetails(
  props: Parameters<typeof NativeChatComposerDetails>[0],
  omit: boolean
) {
  return omit ? undefined : <NativeChatComposerDetails {...props} />
}
