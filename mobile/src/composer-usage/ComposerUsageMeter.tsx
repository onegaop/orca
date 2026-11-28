import { getProviderDisplayName } from '../../../src/shared/agent-usage/display/usage-provider-windows'
import { useContext, useEffect, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import {
  COMPOSER_COMPACT_CONTROL_SIZE,
  composerInputStylesSheet,
  MESSAGE_TEXT_INSET
} from '../components/composer-input/composer-input-styles'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useKeyboardPersistingTaps } from '../platform/keyboard/keyboard-persisting-taps'
import { radii, spacing, typography } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import type { AccountsSnapshot } from '../accounts/accounts-snapshot'
import { useAccountsSnapshot } from './accounts-snapshot-store'
import {
  formatUsageWindowLength,
  pickComposerUsageWindow,
  selectAgentUsage,
  usageProviderForAgent,
  type AgentUsage,
  type UsageWindowEntry
} from './agent-usage-provider'
import {
  ComposerUsageClientContext,
  ComposerUsagePaneWidthContext,
  ComposerUsageTabAgentContext
} from './composer-usage-client-context'
import { useComposerUsageDisplay } from './composer-usage-display-preference'
import {
  composerUsageMeterReadout,
  type ComposerUsageMeterReadout
} from './composer-usage-meter-readout'
import { useComposerUsageWindow } from './composer-usage-window-preference'
import { useComposerUsageSheetOpener } from './ComposerUsageSheetHost'
import {
  composerUsagePaneAllowsWideMeter,
  composerUsageWideMeterLayout
} from './composer-usage-wide-meter'
import { ComposerUsageTrack, TRACK_MIN_WIDTH } from './ComposerUsageTrack'
import {
  COMPOSER_USAGE_WIDE_GAP,
  ComposerUsageWideMeasure,
  ComposerUsageWideMeter
} from './ComposerUsageWideMeter'
import { usageWindowPaceColor } from './usage-pace-color'
import { useUsagePaceColorThresholds } from './usage-pace-color-preference'
import { usageResetLabel } from './usage-reset-label'
import { useResetCountdownNow } from './use-reset-countdown-now'
import { usagePaceMarkerPercent } from './usage-window-pace'

export type ComposerUsageSource = {
  usage: AgentUsage
  snapshot: AccountsSnapshot
  entry: UsageWindowEntry
}

type ComposerUsageReading = {
  readout: ComposerUsageMeterReadout
  /** The bar's fill, by pace like the pop-up. */
  color: string
  /** Where an even burn would put the wide bar's fill. */
  paceMarkerPercent: number | null
  /** Time left until reset ("3d 2h"), and its largest unit alone ("3d") for a tight row. */
  resetsIn: string
  resetsInCompact: string
  provider: string
  percentLabel: string
  accessibilityLabel: string
}

export function useComposerUsageSource(
  agent: string | null | undefined,
  enabled: boolean
): ComposerUsageSource | null {
  const client = useContext(ComposerUsageClientContext)
  const tabAgent = useContext(ComposerUsageTabAgentContext)
  const usageAgent = enabled ? (agent ?? tabAgent) : null
  const snapshot = useAccountsSnapshot(usageProviderForAgent(usageAgent) ? client : null)
  const choice = useComposerUsageWindow()
  const usage = selectAgentUsage(snapshot, usageAgent)
  const entry = usage ? pickComposerUsageWindow(usage.windows, choice) : null
  return snapshot && usage && entry ? { snapshot, usage, entry } : null
}

function useComposerUsageReading({ usage, entry }: ComposerUsageSource): ComposerUsageReading {
  const t = useMobileTranslation()
  const colors = useMobileColors()
  const thresholds = useUsagePaceColorThresholds()
  const display = useComposerUsageDisplay()
  const now = useResetCountdownNow(usage.windows.flatMap((window) => window.window.resetsAt ?? []))
  const readout = composerUsageMeterReadout(entry.window.usedPercent, display)
  const length = formatUsageWindowLength(entry.window.windowMinutes)
  const provider = getProviderDisplayName(usage.provider)
  const vars = { provider, window: length, percent: readout.shown }
  const remaining = display === 'remaining'
  return {
    readout,
    color: usageWindowPaceColor(entry.window, now, thresholds, colors),
    paceMarkerPercent: usagePaceMarkerPercent(entry.window, now, display),
    resetsIn: usageResetLabel(entry.window, now),
    resetsInCompact: usageResetLabel(entry.window, now, 'compact'),
    provider,
    percentLabel: remaining
      ? t('composerUsage.meter.left', '{{percent}}% left', { percent: readout.shown })
      : `${readout.shown}%`,
    accessibilityLabel: remaining
      ? t(
          'composerUsage.meter.labelRemaining',
          '{{provider}} {{window}} usage: {{percent}}% left. Show details',
          vars
        )
      : t(
          'composerUsage.meter.label',
          '{{provider}} {{window}} usage: {{percent}}% used. Show details',
          vars
        )
  }
}

/** The composer action row's flexible gap, with the agent's usage meter centered in it unless it sits above. */
export function ComposerUsageSlot({
  source
}: {
  source: ComposerUsageSource | null
}): React.JSX.Element {
  const styles = useThemedStyles(stylesSheet)
  const composerInputStyles = useThemedStyles(composerInputStylesSheet)

  const paneWidth = useContext(ComposerUsagePaneWidthContext)
  const widePane = composerUsagePaneAllowsWideMeter(paneWidth)
  const [room, setRoom] = useState<number | null>(null)
  // The full meter's width, whatever part of it shows, so the row never re-splits as parts drop.
  const [basis, setBasis] = useState<number | null>(null)
  if (!source) {
    return <View style={[composerInputStyles.actionSpacer, styles.emptySlot]} />
  }
  return (
    <View
      style={
        widePane
          ? [composerInputStyles.actionSpacer, styles.slot, basis !== null && { flexBasis: basis }]
          : styles.compactSlot
      }
      onLayout={(event) => {
        const width = event.nativeEvent.layout.width
        setRoom((current) => (current === width ? current : width))
      }}
    >
      <ComposerUsageMeter
        source={source}
        room={widePane ? room : null}
        paneWidth={paneWidth}
        onFullWidth={setBasis}
      />
    </View>
  )
}

/** One line of usage, with the reset time added on wide panes. */
function ComposerUsageMeter({
  source,
  room = null,
  paneWidth,
  onFullWidth
}: {
  source: ComposerUsageSource
  /** The slot's width determines whether the wide meter fits. */
  room?: number | null
  /** Live chat pane width. Omit to read it from the session host. */
  paneWidth?: number | null
  onFullWidth?: (width: number | null) => void
}): React.JSX.Element {
  const styles = useThemedStyles(stylesSheet)
  const composerInputStyles = useThemedStyles(composerInputStylesSheet)

  const keepsFocus = useKeyboardPersistingTaps('always')
  const reading = useComposerUsageReading(source)
  const sheet = useComposerUsageSheetOpener(source.usage, source.snapshot, true)
  const [percentWidth, setPercentWidth] = useState<number | null>(null)
  // The same two at the wide meter's size, so it keeps the full reset label and shortens the bar.
  const [wideResetWidth, setWideResetWidth] = useState<number | null>(null)
  const [widePercentWidth, setWidePercentWidth] = useState<number | null>(null)
  const fullWidth =
    percentWidth === null ? null : percentWidth + LABEL_GAP + TRACK_MIN_WIDTH + 2 * METER_INSET
  useEffect(() => onFullWidth?.(fullWidth), [fullWidth, onFullWidth])
  const contextPaneWidth = useContext(ComposerUsagePaneWidthContext)
  const resolvedPaneWidth = paneWidth === undefined ? contextPaneWidth : paneWidth
  const widePane = composerUsagePaneAllowsWideMeter(resolvedPaneWidth)
  const wide = widePane
    ? composerUsageWideMeterLayout({
        room,
        paneWidth: resolvedPaneWidth,
        fullLabelWidth: wideResetWidth,
        percentWidth: widePercentWidth,
        gap: COMPOSER_USAGE_WIDE_GAP
      })
    : null
  const compactFits = !widePane || room === null || fullWidth === null || room >= fullWidth
  return (
    <>
      {wide !== null ? (
        <ComposerUsageWideMeter
          layout={wide}
          accessibilityLabel={reading.accessibilityLabel}
          resetsIn={reading.resetsIn}
          resetsInCompact={reading.resetsInCompact}
          percentLabel={reading.percentLabel}
          readout={reading.readout}
          color={reading.color}
          paceMarkerPercent={reading.paceMarkerPercent}
          onPress={sheet.open}
        />
      ) : compactFits ? (
        <Pressable
          ref={keepsFocus}
          accessibilityRole="button"
          accessibilityLabel={reading.accessibilityLabel}
          hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
          onPress={sheet.open}
          style={({ pressed }) => [styles.meter, pressed && composerInputStyles.pressed]}
          testID="composer-usage-meter"
        >
          <View style={styles.compactTrack}>
            <ComposerUsageTrack readout={reading.readout} color={reading.color} />
          </View>
          <Text style={[styles.text, styles.percent]} numberOfLines={1}>
            {reading.percentLabel}
          </Text>
        </Pressable>
      ) : null}
      <View
        style={styles.measure}
        pointerEvents="none"
        aria-hidden
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Text
          style={[styles.text, styles.percent]}
          onLayout={(event) => setPercentWidth(event.nativeEvent.layout.width)}
        >
          {reading.percentLabel}
        </Text>
        <ComposerUsageWideMeasure
          resetsIn={reading.resetsIn}
          percentLabel={reading.percentLabel}
          onResetWidth={setWideResetWidth}
          onPercentWidth={setWidePercentWidth}
        />
      </View>
      {sheet.inlineSheet}
    </>
  )
}

/** The meter as one full-width line over the composer text, when the owner moves it out of the controls row. */
export function ComposerUsageStrip({ source }: { source: ComposerUsageSource }): React.JSX.Element {
  const styles = useThemedStyles(stylesSheet)
  const composerInputStyles = useThemedStyles(composerInputStylesSheet)

  const keepsFocus = useKeyboardPersistingTaps('always')
  const reading = useComposerUsageReading(source)
  const sheet = useComposerUsageSheetOpener(source.usage, source.snapshot, true)
  return (
    <>
      <Pressable
        ref={keepsFocus}
        accessibilityRole="button"
        accessibilityLabel={reading.accessibilityLabel}
        hitSlop={4}
        onPress={sheet.open}
        style={({ pressed }) => [styles.strip, pressed && composerInputStyles.pressed]}
        testID="composer-usage-strip"
      >
        <Text style={[styles.text, styles.window]} numberOfLines={1}>
          {`${reading.provider} · ${reading.resetsIn}`}
        </Text>
        <ComposerUsageTrack
          readout={reading.readout}
          color={reading.color}
          wide
          paceMarkerPercent={reading.paceMarkerPercent}
        />
        <Text style={styles.text} numberOfLines={1}>
          {reading.percentLabel}
        </Text>
      </Pressable>
      {sheet.inlineSheet}
    </>
  )
}

const LABEL_GAP = spacing.xs
const METER_INSET = spacing.sm

const stylesSheet = themedStyleSheet((colors) => ({
  // Basis is the meter's width, not 0, so the model pill gives way first and the meter keeps its labels.
  slot: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 'auto',
    alignItems: 'center',
    minWidth: 0
  },
  // Cancels one row gap, so an empty spacer squeezed to nothing hands the model pill all its room.
  emptySlot: {
    marginLeft: -spacing.sm
  },
  // Hugs the compact meter so the model pill keeps the leftover width on a narrow pane.
  compactSlot: {
    flexGrow: 0,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center'
  },
  meter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: LABEL_GAP,
    minHeight: COMPOSER_COMPACT_CONTROL_SIZE,
    maxWidth: '100%',
    paddingHorizontal: METER_INSET,
    borderRadius: radii.pill,
    backgroundColor: colors.translucentFill
  },
  compactTrack: {
    width: TRACK_MIN_WIDTH,
    flexDirection: 'row'
  },
  percent: {
    fontWeight: '600',
    color: colors.textPrimary
  },
  // Inset like the message text below it, so the two share a left edge.
  strip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 20,
    paddingHorizontal: MESSAGE_TEXT_INSET,
    marginBottom: spacing.xs,
    borderRadius: radii.pill
  },
  // Zero-height and clipped, but wide, so a two-word label measures on one line without showing.
  measure: {
    position: 'absolute',
    width: 1000,
    height: 0,
    overflow: 'hidden',
    flexDirection: 'row'
  },
  text: {
    fontSize: typography.metaSize,
    color: colors.textSecondary,
    flexShrink: 0,
    fontVariant: ['tabular-nums']
  },
  window: {
    color: colors.textMuted
  }
}))
