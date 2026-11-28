import {
  ComposerUsageSlot,
  ComposerUsageStrip,
  useComposerUsageSource,
  type ComposerUsageSource
} from '../../../composer-usage/ComposerUsageMeter'
import { useComposerUsagePosition } from '../../../composer-usage/composer-usage-position-preference'
import { MobileNativeChatWidthToggle } from './MobileNativeChatWidthToggle'
import type { ChatWidthToggle } from './use-chat-bottom-fit'

/** The action row's flexible middle (usage meter), the context ring, and the Duo width toggle that closes it. */
export function MobileNativeChatActionGap({
  usage,
  ring,
  toggle
}: {
  usage: ComposerUsageSource | null
  ring: React.ReactNode
  toggle: ChatWidthToggle | null
}): React.JSX.Element {
  return (
    <>
      <ComposerUsageSlot source={usage} />
      {ring}
      {toggle ? <MobileNativeChatWidthToggle {...toggle} /> : null}
    </>
  )
}

export function useMobileNativeChatComposerUsage(
  agent: string | null,
  enabled: boolean,
  toggle: ChatWidthToggle | null
) {
  const source = useComposerUsageSource(agent, enabled)
  const above = useComposerUsagePosition() === 'above'
  return {
    gap: { usage: above ? null : source, ring: null, toggle },
    strip: above && source ? <ComposerUsageStrip source={source} /> : null
  }
}
