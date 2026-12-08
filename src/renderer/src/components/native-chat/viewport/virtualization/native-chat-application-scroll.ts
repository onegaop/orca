import { elementScroll } from '@tanstack/react-virtual'
import { geometryOf, type ScrollGeometry } from '../scroll/native-chat-autoscroll'

export function createNativeChatApplicationScroll(
  marks: { mark: (offset: number) => void },
  pendingGeometry: { current: ScrollGeometry | null }
): typeof elementScroll {
  return (offset, options, instance) => {
    const element = instance.scrollElement
    const previous = element?.scrollTop
    elementScroll(offset, options, instance)
    // Capture the actual clamped landing before later content changes the height and the event arrives.
    if (element && previous !== undefined && element.scrollTop !== previous) {
      marks.mark(element.scrollTop)
      pendingGeometry.current = geometryOf(element)
    }
  }
}
