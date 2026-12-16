import { useAppStoreFields } from '@/store/use-app-store-keys'
import { useMemo } from 'react'
import { selectActiveBotGroupRoomId } from '@/lib/bot-group-catalog'
import { useBotHomeWorkspaces } from '@/lib/bot-catalog'
import { useWindowOwnershipIndex } from '@/lib/workspace/ownership/window-ownership-index'
import { physicalWorkspaceOf } from '../../../../shared/workspace/identity/person-workspace-key'
import type { BotWindowClaim } from '../../../../shared/window-ownership/window-claims'
import {
  folderWorkspaceKey,
  getActiveSidebarWorkspaceId
} from '../../../../shared/workspace/identity/workspace-scope'
import {
  botSidebarEntryKey,
  getHostKeyedBotSidebarEntries,
  poppedOutBotEntryKeys
} from './bot-sidebar-entry-keys'
import { useBotSidebarSquads } from './bot-sidebar-squad-source'
import { findBotGroupRoom } from '../../../../shared/bots/bot-group'
import { getFolderWorkspaceHostIdentity } from '../../../../shared/folder-workspaces/folder-workspace-worktree'
import { useBotHomeWorkers, useBotSidebarArrangement } from './use-bot-sidebar-arrangement'
import { useBotSidebarSquadRows } from './use-bot-sidebar-squad-rows'

import { useBotPreviewFacts } from './BotCollapsedPreview'
import {
  botPreviewSignal,
  summarizeBotPreview
} from '../../../../shared/bots/bot-collapsed-preview'
import { useBotSidebarSelection } from './use-bot-sidebar-selection'
import { collectUnresolvedBotWindowClaims, useBotWindowScopedLists } from './bot-window-scope'

export function useBotSidebarWindowRows(
  windowScoped: boolean,
  tabScoped: boolean,
  scopedClaims?: readonly BotWindowClaim[]
) {
  const squads = useBotSidebarSquads()
  const activeWorkspaceId = useAppStoreFields(
    [
      'activeView',
      'activeWorkspaceKey',
      'activeWorktreeId',
      'activeGroupIdByWorktree',
      'groupsByWorktree',
      'unifiedTabsByWorktree'
    ],
    (s) =>
      s.activeView === 'tasks' ||
      s.activeView === 'activity' ||
      selectActiveBotGroupRoomId(s) !== null
        ? null
        : getActiveSidebarWorkspaceId(s.activeWorkspaceKey, s.activeWorktreeId)
  )
  const activeBotMatchWorkspaceId =
    tabScoped && activeWorkspaceId ? physicalWorkspaceOf(activeWorkspaceId) : activeWorkspaceId
  const { windowClaims, allBots, bots, groups, primaryBotId, primaryHostId, offlineStripDown } =
    useBotWindowScopedLists(windowScoped, scopedClaims)
  const folderWorkspaces = useBotHomeWorkspaces(bots, groups)
  const activeRoomId = useAppStoreFields(
    [
      'activeView',
      'activeWorkspaceKey',
      'activeWorktreeId',
      'activeGroupIdByWorktree',
      'groupsByWorktree',
      'unifiedTabsByWorktree'
    ],
    selectActiveBotGroupRoomId
  )
  const activeGroupId = activeRoomId ? findBotGroupRoom(groups, activeRoomId)?.group.id : null
  // Bots and groups share one list and one order; the folded header shows bots only.
  const savedEntries = useMemo(
    () => getHostKeyedBotSidebarEntries(bots, groups, folderWorkspaces),
    [bots, groups, folderWorkspaces]
  )
  const unresolvedClaims = useMemo(
    () => (windowScoped ? collectUnresolvedBotWindowClaims(windowClaims, bots, savedEntries) : []),
    [windowScoped, windowClaims, bots, savedEntries]
  )
  // Compute home & worker statuses once and share across sorting and folded preview.
  const ownershipIndex = useWindowOwnershipIndex()
  const poppedOutEntryKeys = useMemo(
    () => poppedOutBotEntryKeys(savedEntries, ownershipIndex),
    [savedEntries, ownershipIndex]
  )
  const savedHomeBots = useMemo(
    () =>
      savedEntries.map((entry) => ({
        home: entry.home,
        bot: entry.kind === 'bot' && !poppedOutEntryKeys.has(entry.id) ? entry.bot : null
      })),
    [savedEntries, poppedOutEntryKeys]
  )
  const savedHomeWorkers = useBotHomeWorkers(savedHomeBots)
  const homeWorkersByHostIdentity = useMemo(
    () =>
      new Map(
        savedHomeBots.map(({ home }, index) => [
          getFolderWorkspaceHostIdentity(home),
          savedHomeWorkers[index]!
        ])
      ),
    [savedHomeBots, savedHomeWorkers]
  )
  const savedRows = useMemo(
    () => savedEntries.filter((entry) => entry.kind === 'bot'),
    [savedEntries]
  )
  const savedFacts = useBotPreviewFacts(savedRows, homeWorkersByHostIdentity)
  const sortSignals = useMemo(
    () => new Map(savedFacts.map((fact) => [botSidebarEntryKey(fact.bot), fact.sortSignal])),
    [savedFacts]
  )
  // Hide sleeping bots keeps the open bot and any popped-out bot (it is open in another window, §4.1).
  const asleepIds = useMemo(
    () =>
      new Set(
        savedFacts
          .filter(
            (fact) =>
              botPreviewSignal(fact) === null &&
              !poppedOutEntryKeys.has(botSidebarEntryKey(fact.bot)) &&
              activeBotMatchWorkspaceId !== folderWorkspaceKey(fact.home.id) &&
              !homeWorkersByHostIdentity
                .get(getFolderWorkspaceHostIdentity(fact.home))
                ?.workers.some((worker) => worker.id === activeWorkspaceId)
          )
          .map((fact) => botSidebarEntryKey(fact.bot))
      ),
    [
      savedFacts,
      poppedOutEntryKeys,
      activeWorkspaceId,
      activeBotMatchWorkspaceId,
      homeWorkersByHostIdentity
    ]
  )
  const entries = useBotSidebarArrangement(
    savedEntries,
    savedHomeWorkers,
    asleepIds,
    sortSignals,
    poppedOutEntryKeys,
    { ignoreFilters: tabScoped }
  )
  const selectionForEntry = useBotSidebarSelection({
    entries,
    activeWorkspaceId: activeBotMatchWorkspaceId,
    activeGroupId
  })
  const facts = useMemo(() => {
    const factById = new Map(savedFacts.map((fact) => [botSidebarEntryKey(fact.bot), fact]))
    return entries.flatMap((entry) => factById.get(entry.id) ?? [])
  }, [savedFacts, entries])
  const factsByBotKey = useMemo(
    () => new Map(facts.map((fact) => [botSidebarEntryKey(fact.bot), fact])),
    [facts]
  )
  const squadRows = useBotSidebarSquadRows(
    savedEntries,
    squads,
    savedHomeWorkers,
    factsByBotKey,
    asleepIds
  )
  const displayRows = useMemo(
    () =>
      windowScoped
        ? entries.map((entry) => ({ ...entry, depth: 0 as const, squadId: null }))
        : squadRows,
    [windowScoped, entries, squadRows]
  )
  const preview = summarizeBotPreview(facts)
  return {
    allBots,
    bots,
    groups,
    primaryBotId,
    primaryHostId,
    offlineStripDown,
    activeBotMatchWorkspaceId,
    activeGroupId,
    savedEntries,
    entries,
    unresolvedClaims,
    selectionForEntry,
    facts,
    displayRows,
    preview,
    squads
  }
}
