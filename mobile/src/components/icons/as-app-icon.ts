import type { AppIcon, NativeIconSymbol } from './app-icon-types'

export function asAppIcon(component: AppIcon, nativeSymbol?: NativeIconSymbol): AppIcon {
  return nativeSymbol ? Object.assign(component, { nativeSymbol }) : component
}
