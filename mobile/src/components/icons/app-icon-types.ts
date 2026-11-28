import type { FunctionComponent } from 'react'
import type { MobileIconProps } from './mobile-icon'

export type NativeIconSymbol = { ios: string; android: string; iosFill?: string }
export type AppIconProps = MobileIconProps

/** Native menus read the platform symbols without rendering the icon. */
export type AppIcon = FunctionComponent<AppIconProps> & { nativeSymbol?: NativeIconSymbol }
