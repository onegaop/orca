import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useMemo, useSyncExternalStore } from 'react'
import { readPairedBotSquads, subscribeToBotChanges } from '@/lib/bot-catalog-snapshot'
import { useAppStore } from '@/store'
import { squadIdForEntryKey, type BotSquad } from '../../../../shared/bots/bot-squads'

export function useBotSidebarSquads(): readonly BotSquad[] {
  const local = useAppStoreKey('botSquads')
  const paired = useSyncExternalStore(
    subscribeToBotChanges,
    readPairedBotSquads,
    readPairedBotSquads
  )
  return useMemo(() => (paired.length === 0 ? local : [...local, ...paired]), [local, paired])
}

export function unfoldBotSidebarSquad(entryKey: string): void {
  const store = useAppStore.getState()
  const squadId =
    squadIdForEntryKey(store.botSquads, entryKey) ??
    squadIdForEntryKey(readPairedBotSquads(), entryKey)
  if (squadId && store.botSquadFolds[squadId] === 'folded') {
    store.setBotSquadFold(squadId, 'open')
  }
}
