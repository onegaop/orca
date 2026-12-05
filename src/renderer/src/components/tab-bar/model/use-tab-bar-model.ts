import { useCallback, useMemo } from 'react'
import type { TabBarProps } from '../tab-bar-props'
import type { TabBarItem } from './tab-bar-item-model'
import type { TabPinOptions } from '@/store/slices/tabs/tabs-slice-contract'
import { buildTabDropIndicators } from './tab-bar-item-model'
import type { TabBarRuntimeModel } from './use-tab-bar-runtime-model'
import {
  useTabBarCreateMenuShell,
  type TabBarCreateMenuShell
} from '../create-menu/use-tab-bar-create-menu-shell'
import { useTabBarItemProjection, type TabBarItemProjection } from './use-tab-bar-item-projection'
import { useTabBarItemActions, type TabBarItemActions } from './use-tab-bar-item-actions'
import { useActiveClientHostedBrowserRowId } from '@/runtime/browser/client-hosting/client-hosted-browser-row-state'
import { useEditorGroupFileDropOwner } from '../../editor/file-drop/use-editor-group-file-drop-owner'
import {
  findBotByWorkspace,
  useBotGroupForWorkspace,
  useHostlessChatsAreLocal,
  useWorkspaceAgents
} from '../../bots/bot-workspace'
import { homeBotLookupFor } from '../../bots/bot-home-tab-order'
import {
  useSharedBotHostShells,
  useBotHostNewChatAgents
} from '../../bots/sharing/use-shared-bot-menu-reads'
import {
  sharedBotHostOf,
  useSharedBotHosts
} from '@/runtime/hosts/shared-bot-hosts/shared-bot-host-catalog'
import type { TabBarNewTabMenuContentProps } from '../create-menu/TabBarNewTabMenuContent'
import type { ClientHostedBrowserRow } from '../../../../../shared/browser/client-hosting/client-hosted-browser-rows'
import type { Bot } from '../../../../../shared/bot-types'
import type { BotGroup } from '../../../../../shared/bots/bot-group'
import {
  findPinnedHomeTabId,
  stripSortableIdsWithoutPinnedHome,
  withPinnedHomeFirst
} from './pinned-home-tab'

const EMPTY_ROWS: readonly ClientHostedBrowserRow[] = []
const itemIdOf = (item: TabBarItem): string => item.id
const idOf = (id: string): string => id

type TabBarSurfaceRef = (node: HTMLDivElement | null) => void

// Why: a hook result stays referentially stable under React Compiler; an inline ref is rebuilt
// every render, detaching the file-drop owner and cancelling the pending menu focus handoff.
function useTabBarSurfaceRef(
  clearPendingNewTabMenuFocusOnUnmount: TabBarSurfaceRef,
  attachFileDropOwner: (node: HTMLElement | null) => void
): TabBarSurfaceRef {
  return useCallback(
    (node: HTMLDivElement | null) => {
      clearPendingNewTabMenuFocusOnUnmount(node)
      attachFileDropOwner(node)
    },
    [attachFileDropOwner, clearPendingNewTabMenuFocusOnUnmount]
  )
}

export type TabBarModel = {
  runtime: TabBarRuntimeModel
  createMenu: TabBarCreateMenuShell
  itemProjection: TabBarItemProjection
  /** A bot's pinned Home, rendered in its own sortable context ahead of the strip. */
  pinnedSortableIds: string[]
  stripSortableIds: string[]
  activeClientHostedBrowserRowId: string | null
  clientHostedBrowserRows: readonly ClientHostedBrowserRow[]
  itemActions: TabBarItemActions
  surfaceRef: (node: HTMLDivElement | null) => void
  bot: Bot | null
  sharedBot: TabBarNewTabMenuContentProps['sharedBot']
  botGroup: BotGroup | null
}

/** Everything a tab bar draws, shared by the top strip and the left vertical list so neither forks the model. */
export function useTabBarModel(props: TabBarProps, runtime: TabBarRuntimeModel): TabBarModel {
  const { worktreeId, groupId, onPinFile } = props
  const botGroup = useBotGroupForWorkspace(worktreeId)
  useSharedBotHosts()
  const createMenu = useTabBarCreateMenuShell()
  const projectedItems = useTabBarItemProjection({
    props,
    resolvedGroupId: runtime.resolvedGroupId,
    unifiedTabs: runtime.unifiedTabs,
    unifiedTabByVisibleId: runtime.unifiedTabByVisibleId,
    generatedTabTitlesEnabled: runtime.generatedTabTitlesEnabled,
    statusByRelativePath: runtime.statusByRelativePath
  })
  const bots = useWorkspaceAgents(worktreeId)
  // One catalog subscription: the page's bot (as useBotForWorkspace finds it) and each chat's Home lookup.
  const bot = findBotByWorkspace(bots, worktreeId)
  const sharedBot = bot !== null && sharedBotHostOf(bot.hostId) !== null
  const ownerAgents = useBotHostNewChatAgents(sharedBot ? bot : null, createMenu.newTabMenuOpen)
  const hostShells = useSharedBotHostShells(bot, sharedBot, createMenu.newTabMenuOpen, worktreeId)
  // Each chat asks for the bot on its own host, as its row does, so a mixed-host group never borrows another's Home.
  // Null on a strip no bot calls home (any Git worktree, bots off), which then skips the walk over its tabs.
  const hostlessLocal = useHostlessChatsAreLocal(bots, worktreeId)
  const homeBotFor = useMemo(
    () => homeBotLookupFor(bots, worktreeId, () => hostlessLocal),
    [bots, worktreeId, hostlessLocal]
  )
  const pinnedHomeId = useMemo(
    () => findPinnedHomeTabId(projectedItems.orderedItems, homeBotFor),
    [projectedItems.orderedItems, homeBotFor]
  )
  // Why memoized: dnd-kit re-renders every tab in a context whose items array changes identity.
  const orderedItems = useMemo(
    () => withPinnedHomeFirst(projectedItems.orderedItems, pinnedHomeId, itemIdOf),
    [projectedItems.orderedItems, pinnedHomeId]
  )
  const sortableIds = useMemo(
    () => withPinnedHomeFirst(projectedItems.sortableIds, pinnedHomeId, idOf),
    [projectedItems.sortableIds, pinnedHomeId]
  )
  const reorderedDropIndicators = useMemo(
    () =>
      orderedItems === projectedItems.orderedItems
        ? null
        : buildTabDropIndicators(orderedItems, projectedItems.hoveredInsertion),
    [orderedItems, projectedItems.orderedItems, projectedItems.hoveredInsertion]
  )
  const itemProjection = {
    ...projectedItems,
    orderedItems,
    sortableIds,
    dropIndicatorByVisibleId: reorderedDropIndicators ?? projectedItems.dropIndicatorByVisibleId
  }
  const pinnedSortableIds = useMemo(() => (pinnedHomeId ? [pinnedHomeId] : []), [pinnedHomeId])
  const stripSortableIds = useMemo(
    () => stripSortableIdsWithoutPinnedHome(sortableIds, pinnedHomeId),
    [sortableIds, pinnedHomeId]
  )
  const togglePinned = (item: TabBarItem, opts?: TabPinOptions): void => {
    // pinTab/unpinTab mirror the change to the host for remote-server tabs.
    if (item.isPinned) {
      runtime.unpinTab(item.unifiedTabId, opts)
      return
    }
    if (item.type === 'editor' && onPinFile && !opts?.layoutOwnerHandled) {
      onPinFile(item.data.id, item.unifiedTabId)
      return
    }
    runtime.pinTab(item.unifiedTabId, opts)
  }
  const itemActions = useTabBarItemActions({
    props,
    togglePinned,
    toggleTabViewMode: runtime.toggleTabViewMode
  })
  // Read here, not just where the rows render: the real tabs have to know when a row took over.
  const activeClientHostedBrowserRowId = useActiveClientHostedBrowserRowId({
    worktreeId,
    groupId: runtime.resolvedGroupId,
    groupActiveTabId: props.groupActiveTabId ?? null
  })
  const attachFileDropOwner = useEditorGroupFileDropOwner({ worktreeId, groupId })
  const { clearPendingNewTabMenuFocusOnUnmount } = createMenu
  const surfaceRef = useTabBarSurfaceRef(clearPendingNewTabMenuFocusOnUnmount, attachFileDropOwner)
  return {
    runtime,
    createMenu,
    itemProjection,
    pinnedSortableIds,
    stripSortableIds,
    activeClientHostedBrowserRowId,
    clientHostedBrowserRows: props.clientHostedBrowserRows ?? EMPTY_ROWS,
    itemActions,
    surfaceRef,
    bot,
    sharedBot: sharedBot ? { ownerAgents, hostShells } : null,
    botGroup
  }
}
