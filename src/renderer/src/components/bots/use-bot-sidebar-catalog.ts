import {
  SEAM_TAB_MAP_FIELDS,
  SEAM_WORKSPACE_RECORD_FIELDS
} from '@/store/workspace-layout/seam-record-fields'
import { useBotSidebarSquads } from './bot-sidebar-squad-source'
import { useBotSidebarSquadRows } from './use-bot-sidebar-squad-rows'
import { useMemo } from 'react'
import { selectActiveBotGroupRoomId } from '@/lib/bot-group-catalog'
import { useBotHomeWorkspaces } from '@/lib/bot-catalog'
import { useWindowOwnershipIndex } from '@/lib/workspace/ownership/window-ownership-index'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import { physicalWorkspaceOf } from '../../../../shared/workspace/identity/person-workspace-key'
import type { SidebarBotsSectionProps } from './SidebarBotsSection'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { selectSidebarCycleOrigin } from '@/components/sidebar/worktree-list/navigation/sidebar-keyboard-cycle-state'
import {
  botSidebarEntryKey,
  getHostKeyedBotSidebarEntries,
  poppedOutBotEntryKeys
} from './bot-sidebar-entry-keys'
import { findBotGroupRoom } from '../../../../shared/bots/bot-group'
import { getFolderWorkspaceHostIdentity } from '../../../../shared/folder-workspaces/folder-workspace-worktree'
import { useBotHomeWorkers, useBotSidebarArrangement } from './use-bot-sidebar-arrangement'

import { useBotPreviewFacts } from './BotCollapsedPreview'
import { botPreviewSignal } from '../../../../shared/bots/bot-collapsed-preview'

import { useBotSidebarSelection } from './use-bot-sidebar-selection'
import { collectUnresolvedBotWindowClaims, useBotWindowScopedLists } from './bot-window-scope'
const cycleOriginFields = ['activeView', 'activeWorkspaceKey', 'activeWorktreeId'] as const
const roomFields = [
  ...cycleOriginFields,
  ...SEAM_TAB_MAP_FIELDS,
  ...SEAM_WORKSPACE_RECORD_FIELDS
] as const
export function useBotSidebarCatalog(
  windowScoped: boolean,
  tabScoped: boolean,
  scopedClaims: SidebarBotsSectionProps['scopedClaims']
) {
  const activeRoomId = useAppStoreFields(roomFields, selectActiveBotGroupRoomId)
  const cycleOrigin = useAppStoreFields(cycleOriginFields, selectSidebarCycleOrigin)
  const activeWorkspaceId = activeRoomId === null ? cycleOrigin : null
  const botWorkspaceId =
    tabScoped && activeWorkspaceId ? physicalWorkspaceOf(activeWorkspaceId) : activeWorkspaceId
  const { windowClaims, allBots, bots, groups, primaryBotId, primaryHostId, offlineStripDown } =
    useBotWindowScopedLists(windowScoped, scopedClaims)
  const folderWorkspaces = useBotHomeWorkspaces(bots, groups)
  const activeGroupId = activeRoomId ? findBotGroupRoom(groups, activeRoomId)?.group.id : null
  // Bots and groups share one list and one order; the folded header shows bots only.
  const savedEntries = useMemo(
    () => getHostKeyedBotSidebarEntries(bots, groups, folderWorkspaces),
    [bots, groups, folderWorkspaces]
  )
  const unresolvedClaims = windowScoped
    ? collectUnresolvedBotWindowClaims(windowClaims, bots, savedEntries)
    : []
  // Compute home & worker statuses once and share across sorting and folded preview.
  const ownershipIndex = useWindowOwnershipIndex()
  const poppedOutEntryKeys = poppedOutBotEntryKeys(savedEntries, ownershipIndex)
  const savedHomeBots = savedEntries.map((entry) => ({
    home: entry.home,
    bot: entry.kind === 'bot' && !poppedOutEntryKeys.has(entry.id) ? entry.bot : null
  }))
  const homeWorkers = useBotHomeWorkers(savedHomeBots)
  const homeWorkersByHostIdentity = new Map(
    savedEntries.map(({ home }, i) => [getFolderWorkspaceHostIdentity(home), homeWorkers[i]!])
  )
  const savedRows = savedEntries.filter((e) => e.kind === 'bot')
  const savedFacts = useBotPreviewFacts(savedRows, homeWorkersByHostIdentity)
  const sortSignals = new Map(savedFacts.map((f) => [botSidebarEntryKey(f.bot), f.sortSignal]))
  // Hide sleeping bots keeps the open bot and any popped-out bot (it is open in another window, §4.1).
  const asleepIds = new Set<string>()
  for (const fact of savedFacts) {
    const key = botSidebarEntryKey(fact.bot)
    const home = getFolderWorkspaceHostIdentity(fact.home)
    const active =
      botWorkspaceId === folderWorkspaceKey(fact.home.id) ||
      homeWorkersByHostIdentity.get(home)?.workers.some((w) => w.id === activeWorkspaceId)
    if (botPreviewSignal(fact) === null && !poppedOutEntryKeys.has(key) && !active) {
      asleepIds.add(key)
    }
  }
  const entries = useBotSidebarArrangement(
    savedEntries,
    homeWorkers,
    asleepIds,
    sortSignals,
    poppedOutEntryKeys,
    { ignoreFilters: tabScoped }
  )
  const selectionForEntry = useBotSidebarSelection({
    entries,
    activeWorkspaceId: botWorkspaceId,
    activeGroupId
  })
  const squads = useBotSidebarSquads()
  const hasEntries = savedEntries.length > 0 || (!windowScoped && squads.length > 0)
  const factById = new Map(savedFacts.map((fact) => [botSidebarEntryKey(fact.bot), fact]))
  const facts = entries.flatMap((entry) => factById.get(entry.id) ?? [])
  // Bots reorder through the project-group header drag: one root bucket, each bot's order saved on its host.
  const squadRows = useBotSidebarSquadRows(savedEntries, squads, homeWorkers, factById, asleepIds)
  const displayRows = windowScoped
    ? entries.map((entry) => ({ ...entry, depth: 0 as const, squadId: null }))
    : squadRows
  return {
    activeGroupId,
    allBots,
    bots,
    groups,
    primaryBotId,
    primaryHostId,
    offlineStripDown,
    botWorkspaceId,
    savedEntries,
    unresolvedClaims,
    homeWorkers,
    entries,
    selectionForEntry,
    hasEntries,
    facts,
    displayRows
  }
}
