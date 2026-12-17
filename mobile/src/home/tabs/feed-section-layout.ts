import { HOME_EASE_OUT } from './home-tabs'
import { withTiming, type LayoutAnimationsValues } from 'react-native-reanimated'
const SECTION_MOVE_MS = 220

// LinearTransition's glide, written out: the native bundle leaves Reanimated's transition presets out.
export function sectionLayout(values: LayoutAnimationsValues) {
  'worklet'
  const timing = { duration: SECTION_MOVE_MS, easing: HOME_EASE_OUT }
  return {
    initialValues: { originY: values.currentOriginY, height: values.currentHeight },
    animations: {
      originY: withTiming(values.targetOriginY, timing),
      height: withTiming(values.targetHeight, timing)
    }
  }
}
