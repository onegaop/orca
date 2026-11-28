import { spacing, typography } from '../theme/mobile-theme'
import { themedStyleSheet } from '../theme/themed-styles'
import { LIST_ROW_PADDING } from '../components/list/ListGroup'
import { listStyleMetrics as metrics } from '../components/list/list-style-metrics'

export const connectionDiagnosticsScreenStylesSheet = themedStyleSheet((colors) => ({
  content: { flex: 1 },
  log: {
    flex: 1,
    marginTop: spacing.lg,
    backgroundColor: colors.groupedSurface,
    borderWidth: 0,
    borderRadius: metrics.groupRadius
  },
  emptyText: {
    fontSize: typography.metaSize,
    color: colors.textMuted,
    lineHeight: 18,
    paddingHorizontal: LIST_ROW_PADDING
  }
}))
