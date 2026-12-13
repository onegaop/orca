import type { TextStyle } from 'react-native'
import { codeFontFamily } from './mobile-code-font'
import { darkPalette, lightPalette } from './mobile-palette'
import type { MobilePalette as PlatformPalette } from './mobile-palette-roles'

// Desktop's main.css tokens per scheme; keep mobile on these instead of introducing inline colors.

export type MobileColorScheme = 'light' | 'dark'

export const materialSeedColor = '#3276f2'

export type MobilePalette = PlatformPalette &
  Record<
    | 'separator'
    | 'agentWorking'
    | 'agentWorkingTrack'
    | 'agentDone'
    | 'statusAmberText'
    | 'onAgentQuestion'
    | 'answerCardSurface'
    | 'answerCardBorder'
    | 'answerCardInset'
    | 'answerCardRow'
    | 'answerCardTextSecondary'
    | 'answerCardDestructiveText',
    string
  >

const palettes: Record<MobileColorScheme, MobilePalette> = {
  dark: {
    ...darkPalette,
    answerCardSurface: '#2e2e2e',
    answerCardBorder: '#4d4d4d',
    answerCardInset: '#1f1f1f',
    answerCardRow: '#3c3c3c',
    answerCardTextSecondary: '#cdcdcd',
    answerCardDestructiveText: '#ff8080',
    separator: 'rgba(255, 255, 255, 0.07)',
    agentWorking: '#eab308',
    agentWorkingTrack: 'rgba(234, 179, 8, 0.25)',
    agentDone: '#10b981',
    statusAmberText: '#eab308',
    onAgentQuestion: '#0a0a0a'
  },
  light: {
    ...lightPalette,
    answerCardSurface: '#ffffff',
    answerCardBorder: 'rgba(10, 10, 10, 0.22)',
    answerCardInset: '#f5f5f5',
    answerCardRow: '#ececec',
    answerCardTextSecondary: '#404040',
    answerCardDestructiveText: '#c10012',
    separator: '#d4d4d4',
    agentWorking: '#a16207',
    agentWorkingTrack: 'rgba(161, 98, 7, 0.25)',
    agentDone: '#147638',
    statusAmberText: '#a16207',
    onAgentQuestion: '#0a0a0a'
  }
}

export function paletteForScheme(scheme: MobileColorScheme): MobilePalette {
  return palettes[scheme]
}

let currentScheme: MobileColorScheme = 'dark'
const schemeListeners = new Set<() => void>()

export function getMobileColorScheme(): MobileColorScheme {
  return currentScheme
}

// For event handlers and effects; render code reads useMobileColors() so React Compiler sees the dependency.
export function getMobilePalette(): MobilePalette {
  return palettes[currentScheme]
}

export function applyMobileColorScheme(scheme: MobileColorScheme): void {
  if (scheme === currentScheme) {
    return
  }
  currentScheme = scheme
  for (const listener of schemeListeners) {
    listener()
  }
}

export function subscribeMobileColorScheme(listener: () => void): () => void {
  schemeListeners.add(listener)
  return () => {
    schemeListeners.delete(listener)
  }
}

export const spacing = {
  /** Between quiet lines that read as one list (item lines in a chat). */
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  xsm: 6,
  lg: 16,
  lgx: 20,
  xl: 24,
  xxl: 32
} as const

// Pages and grouped lists share one left edge: text in a group sits at groupInset + the row's padding.
export const layout = {
  screenInset: spacing.lg,
  groupInset: spacing.lg
} as const

// Three shape types: one radius for what you tap, one for what holds content, and concentric nesting.
export const radii = {
  /** Everything you tap: buttons, icon buttons, text fields, pickers, segmented controls, key caps. */
  control: 12,
  /** Labels and round buttons: badges, chips, status pills, dots, avatars, and the composer's own buttons. */
  pill: 999,
  /** Everything that holds content: cards, groups, sheets, banners, code boxes, multi-line boxes, menus. */
  surface: 16,
  /** Layers floating over content: the composer box and dialogs. */
  floating: 24,
  /** Square icon tiles. */
  tile: 10,
  /** Inline code, check squares and tiny icons. */
  mark: 4
} as const

/** A shape inside another keeps its curve parallel to the parent's: the parent radius minus the gap between them. */
export function concentricRadius(parentRadius: number, inset: number): number {
  return Math.max(radii.mark, parentRadius - inset)
}

// One size, leading and weight per text role; colour stays at the call site. rowTitle's weight comes from the row.
export const type = {
  pageTitle: { fontSize: 25, lineHeight: 31, fontWeight: '700', letterSpacing: -0.3 },
  homeTabTitle: { fontSize: 23, lineHeight: 27, fontWeight: '600', letterSpacing: -0.35 },
  detailTitle: { fontSize: 19, lineHeight: 25, fontWeight: '600', letterSpacing: -0.2 },
  navTitle: { fontSize: 17, lineHeight: 21, fontWeight: '600' },
  navSubtitle: { fontSize: 13, lineHeight: 17, fontWeight: '400' },
  /** Done takes fontWeight 600. */
  navAction: { fontSize: 17, lineHeight: 21, fontWeight: '400' },
  sectionHeader: { fontSize: 14, lineHeight: 19, fontWeight: '500' },
  sectionHeaderProminent: { fontSize: 17, lineHeight: 23, fontWeight: '600' },
  rowTitle: { fontSize: 16, lineHeight: 21 },
  rowSubtitle: { fontSize: 14, lineHeight: 19, fontWeight: '400' },
  rowValue: { fontSize: 16, lineHeight: 21, fontWeight: '400' },
  meta: { fontSize: 13, lineHeight: 17, fontWeight: '400', fontVariant: ['tabular-nums'] },
  body: { fontSize: 16, lineHeight: 23, fontWeight: '400' },
  chatBody: { fontSize: 17, lineHeight: 24, fontWeight: '400' },
  /** Update, mail, tool and working rows in a chat. */
  chatRow: { fontSize: 15, lineHeight: 21, fontWeight: '400' },
  chatMeta: { fontSize: 14, lineHeight: 19, fontWeight: '400' },
  /** Chat Markdown headings; `##` is detailTitle. */
  chatHeading1: { fontSize: 21, lineHeight: 27, fontWeight: '600', letterSpacing: -0.2 },
  chatHeading3: { fontSize: 17, lineHeight: 23, fontWeight: '600' },
  /** Who spoke, on a turn's header line; the status beside it is chatMeta. */
  chatAuthor: { fontSize: 14, lineHeight: 19, fontWeight: '600' },
  footnote: { fontSize: 14, lineHeight: 19, fontWeight: '400' },
  badge: { fontSize: 11, lineHeight: 13, fontWeight: '600', letterSpacing: 0.1 },
  tabLabel: { fontSize: 11, lineHeight: 13, fontWeight: '500' },
  button: { fontSize: 16, lineHeight: 21, fontWeight: '600' },
  buttonCompact: { fontSize: 14, lineHeight: 19, fontWeight: '600' },
  /** Placeholders take the same role. */
  field: { fontSize: 17, lineHeight: 23, fontWeight: '400' },
  code: { fontSize: 15, lineHeight: 21, fontFamily: codeFontFamily },
  codeDense: { fontSize: 13, lineHeight: 19, fontFamily: codeFontFamily },
  emptyTitle: { fontSize: 18, lineHeight: 23, fontWeight: '600', letterSpacing: -0.2 },
  emptyBody: { fontSize: 16, lineHeight: 21, fontWeight: '400' }
} as const satisfies Record<string, TextStyle>

/** @deprecated use type.* */
export const typography = {
  titleSize: 19,
  bodySize: 15,
  metaSize: 13,
  monoFamily: codeFontFamily
} as const

// One press and one disabled look for every control; fills on press use colors.translucentFill.
export const feedback = {
  pressedOpacity: 0.7,
  disabledOpacity: 0.4
} as const

/** The pressed look for a button: `style={({ pressed }) => [styles.button, pressed && pressedStyle]}`. */
export const pressedStyle = { opacity: feedback.pressedOpacity } as const
