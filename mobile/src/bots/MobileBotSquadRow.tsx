import { Text, View } from 'react-native'
import { AgentSpinner } from '../agents/presentation/AgentSpinner'
import { SectionHeader } from '../components/list/ListGroup'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { spacing } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { MobileBotNeedsYouCount } from './MobileBotRowBadges'
import type { MobileBotSquadRowFacts } from './host-bot-row-facts'

export function MobileBotSquadRow({
  facts,
  divider,
  onToggle
}: {
  facts: MobileBotSquadRowFacts
  divider: boolean
  onToggle: () => void
}) {
  const t = useMobileTranslation()
  const styles = useThemedStyles(stylesSheet)
  const { name, folded, memberCount, attentionCount, workingCount, unreadCount } = facts
  return (
    <View style={divider ? styles.divider : undefined}>
      <SectionHeader
        first
        title={name}
        expanded={!folded}
        onToggle={onToggle}
        trailing={
          <View style={styles.facts}>
            <Text style={styles.count}>{memberCount}</Text>
            {folded && attentionCount > 0 && <MobileBotNeedsYouCount count={attentionCount} />}
            {folded && workingCount > 0 && <AgentSpinner status="working" />}
            {folded && unreadCount > 0 && attentionCount === 0 && (
              <View
                style={styles.unread}
                accessible
                accessibilityRole="image"
                accessibilityLabel={t('bots.squads.unreadCount', '{{count}} unread', {
                  count: unreadCount
                })}
              />
            )}
          </View>
        }
      />
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  divider: { borderTopWidth: 1, borderTopColor: colors.borderSubtle },
  facts: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  count: { color: colors.textMuted, fontSize: 12 },
  unread: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.textSecondary }
}))
