import { useCallback, useLayoutEffect, useState } from 'react'
import { useAppStore } from '@/store'
import { BOTS_GROUP_KEY } from '../../../../shared/sidebar-list/sections/group-keys'
import { unfoldBotSidebarSquad } from './bot-sidebar-squad-source'
import { botSidebarVirtualScrollers } from './bot-sidebar-virtual-scroll'

export function useBotsSidebarPendingRename(
  entries: readonly { id: string }[],
  listRef: React.RefObject<HTMLDivElement | null>,
  collapsed: boolean
) {
  const [pendingRenameKey, setPendingRenameKey] = useState<string | null>(null)
  const handleRenameFromPreview = useCallback((entryKey: string) => {
    setPendingRenameKey(entryKey)
    const store = useAppStore.getState()
    if (store.collapsedGroups.has(BOTS_GROUP_KEY)) {
      store.toggleCollapsedGroup(BOTS_GROUP_KEY)
    }
    unfoldBotSidebarSquad(entryKey)
  }, [])
  if (pendingRenameKey !== null && !entries.some((entry) => entry.id === pendingRenameKey)) {
    setPendingRenameKey(null)
  }
  useLayoutEffect(() => {
    if (pendingRenameKey && !collapsed && listRef.current) {
      botSidebarVirtualScrollers.get(listRef.current)?.(pendingRenameKey)
    }
  }, [pendingRenameKey, collapsed, listRef])
  const consumePendingRename = (entryKey: string): void =>
    setPendingRenameKey((current) => (current === entryKey ? null : current))
  return { pendingRenameKey, handleRenameFromPreview, consumePendingRename }
}
