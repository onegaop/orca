import {
  type ModifierDoubleTapDetector,
  toModifierDoubleTapEvent
} from '../../../../shared/keybindings/modifier-double-tap-detector'
import { textInputOwnsComposition } from '../../../../shared/keybindings/text-input-shortcut-policy'

export function detectAppModifierDoubleTap(
  doubleTapDetector: ModifierDoubleTapDetector,
  e: KeyboardEvent,
  type: 'keyDown' | 'keyUp'
) {
  if (textInputOwnsComposition(e)) {
    doubleTapDetector.reset()
    return null
  }
  return doubleTapDetector.process(
    toModifierDoubleTapEvent({
      type,
      code: e.code,
      key: e.key,
      shift: e.shiftKey,
      control: e.ctrlKey,
      alt: e.altKey,
      meta: e.metaKey,
      isAutoRepeat: e.repeat
    }),
    Date.now()
  )
}
