import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import type { AiVaultSession } from '../../../../../../shared/ai-vault/contracts/ai-vault-types'

export function AiVaultPinnedOutsideHistoryNotice({
  sessions,
  pins,
  onLoadFullHistory
}: {
  sessions: readonly AiVaultSession[]
  pins: readonly string[]
  onLoadFullHistory: () => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const loaded = new Set(sessions.map((session) => session.id))
  const count = pins.filter((id) => !loaded.has(id)).length
  if (count === 0) {
    return null
  }
  return (
    <div className="flex items-center justify-between gap-2 border-b border-sidebar-border px-3 py-2 text-xs text-muted-foreground">
      <span>
        {t(
          'auto.components.right.sidebar.AiVaultPanel.pinnedOutsideHistory',
          '{{count}} pinned sessions are older than the loaded history',
          { count }
        )}
      </span>
      <Button variant="link" size="inlineText" onClick={onLoadFullHistory}>
        {t('auto.components.right.sidebar.AiVaultPanel.loadFullHistory', 'Load full history')}
      </Button>
    </div>
  )
}
