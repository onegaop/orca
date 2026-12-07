import { Text } from 'react-native'
import { type, type MobilePalette } from '../../../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../../../theme/themed-styles'
import { useMobileColors } from '../../../../theme/use-mobile-color-scheme'
import { useMobileTranslation } from '../../../../i18n/use-mobile-translation'
import type { PrCommentSeverity } from './pr-comment-severity'

export function severityColor(severity: PrCommentSeverity, colors: MobilePalette): string {
  return severity === 'critical'
    ? colors.statusRed
    : severity === 'major'
      ? colors.statusAmberText
      : colors.textSecondary
}

export function SeverityWord({ severity }: { severity: PrCommentSeverity }) {
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  const t = useMobileTranslation()
  const label = {
    critical: t('pullRequest.screens.severityCritical', 'Critical'),
    major: t('pullRequest.screens.severityMajor', 'Major'),
    minor: t('pullRequest.screens.severityMinor', 'Minor'),
    trivial: t('pullRequest.screens.severityTrivial', 'Trivial')
  }[severity]
  return (
    <Text style={[styles.badge, { color: severityColor(severity, colors) }]} numberOfLines={1}>
      {label}
    </Text>
  )
}

const stylesSheet = themedStyleSheet(() => ({ badge: { ...type.badge, flexShrink: 0 } }))
