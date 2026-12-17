import { isPairedBotSquad } from '@/lib/bot-catalog-host-entry'
import { BotSquadRow } from './BotSquadRow'
import type { BotSquadDialogMode } from './BotSquadDialog'
import { useBotSquadActions } from './use-bot-squad-actions'
import { useBotSidebarDrag } from './use-bot-sidebar-drag'
import { useBotNumberShortcutTargets } from './use-bot-number-shortcut-targets'
import React, { useLayoutEffect, useRef, useState } from 'react'
import { WorktreeSidebarDropIndicator } from '@/components/sidebar/worktree-list/drag/WorktreeSidebarDropIndicator'
import { useTranslate } from '@/i18n/use-translate'
import { useKnownNoBot } from '@/lib/bot-known-no-bot'
import { useAppStore } from '@/store'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { cn } from '@/lib/class-names'
import * as group from '../../../../shared/sidebar-list/sections/group-keys'
import type { SidebarBotsSectionProps } from './SidebarBotsSection'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { watchPendingSidebarRename } from '@/components/sidebar/worktree-list/navigation/use-pending-reveal'
import { botGroupMemberBots } from '../../../../shared/bots/bot-sidebar-entries'
import { BotSidebarDragFrame, type BotSidebarEntryDrag } from './BotSidebarDragFrame'
import { BotGroupRow } from './BotGroupRow'
import { SharedBotRequestRows } from './sharing/SharedBotRequestRows'
import { useSharedBotRequests } from '@/runtime/hosts/shared-bot-hosts/shared-bot-host-catalog'
import { useBotGroupDelete } from './use-bot-group-delete'
import type { BotGroup } from '../../../../shared/bots/bot-group'
import { BotSidebarSectionHeader } from './BotSidebarSectionHeader'

import * as dialogs from './lazy-bot-dialogs'
import { summarizeBotPreview } from '../../../../shared/bots/bot-collapsed-preview'
import { BotSidebarSearchHost } from './BotSidebarSearch'
import { observeBotActiveLine } from './bot-auto-unfold-memory'
import * as pending from '../sidebar/worktree-list/navigation/pending-reveal-inputs'
import { useBotCollapseAll } from './use-bot-collapse-all'
import { useBotSidebarSearch } from './use-bot-sidebar-search'
import { useBotsSidebarReveal } from './bots-sidebar-reveal'
import { BotsRevealProvider } from './bots-sidebar-reveal-context'
import { findBotsRevealElement } from './bots-sidebar-reveal-dom'
import { SidebarBotsEmptyState } from './SidebarBotsEmptyState'
import { BotSidebarVirtualRows } from './BotSidebarVirtualRows'
import { botSidebarVirtualScrollers } from './bot-sidebar-virtual-scroll'

import { BotWindowOfflineStrip, BotWindowUnresolvedBotRow } from './BotWindowOfflineRows'
import { useBotWindowShortcutTargetsSync } from './bot-window-scope'
import { appStoreActions } from '@/store/actions'
import * as cycle from './bots-keyboard-cycle-publication'
import { useBotSidebarCatalog } from './use-bot-sidebar-catalog'
import { BotEntry } from './lazy-bot-entry'
import { cancelWorkerRename } from './cancel-worker-rename'

/** Lists bots from this computer and paired servers in the sidebar. */
export function SidebarBotsSectionContent({
  Entry: EagerEntry,
  sidebarOpen = true,
  onOpenBot,
  reorderable = false,
  windowScoped = false,
  tabScoped = false,
  scopedClaims
}: SidebarBotsSectionProps & {
  sidebarOpen?: boolean
  Entry?: React.ComponentType<React.ComponentProps<typeof BotEntry>>
}): React.JSX.Element {
  const t = useTranslate()
  const hasRequests = useSharedBotRequests(!windowScoped).length > 0 && !windowScoped
  const savedCollapsed = useAppStoreKey('collapsedGroups', (s) => s.has(group.BOTS_GROUP_KEY))
  const {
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
  } = useBotSidebarCatalog(windowScoped, tabScoped, scopedClaims)
  const deleteGroup = useBotGroupDelete()
  const [creation, setCreation] = useState<'new' | 'import' | null>(null)
  const [newMenuOpen, setNewMenuOpen] = useState(false)
  const openNewBot = (): void => {
    setNewMenuOpen(false)
    setCreation('new')
  }
  const [editingGroup, setEditingGroup] = useState<BotGroup | 'new' | null>(null)
  const [pendingRenameKey, setPendingRenameKey] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const [editingSquad, setEditingSquad] = useState<BotSquadDialogMode | null>(null)
  const toggleBotSquadFold = appStoreActions.toggleBotSquadFold

  const showSearch = !tabScoped && (windowScoped ? savedEntries.length >= 2 : hasEntries)
  // Search shows the list in place and nothing drags while it is open. Its toggle lives only in the
  // unfolded header, so a search always starts unfolded.
  const search = useBotSidebarSearch({ listRef, savedEntries, onOpenBot, enabled: showSearch })
  const { open: searchOpen, endForReveal, focusRequest } = search
  const recoveryEnabled = sidebarOpen && !search.showingResults
  const windowDrag = !searchOpen && Boolean(window.api?.ownership?.dropTarget)
  // Only the saved order can be dragged, as for workspaces.
  const draggable = useAppStoreKey('botSidebarView', (s) => s.sortBy === 'manual') && !searchOpen
  // The first-bot card (whose Skip turns bots off) waits until every host has answered this session
  // with no bot: a list loading or kept from before, a failed read or a homeless bot never offers it.
  const knownNoBot = useKnownNoBot(!windowScoped && !hasEntries)
  // Folds even while empty, so the onboarding card can be put away. A fold landing mid-search
  // (another writer) still leaves the results showing until the search ends.
  const collapsed = !tabScoped && savedCollapsed && !searchOpen
  const onShortcutWorkersChange = useBotWindowShortcutTargetsSync(windowScoped, entries, collapsed)
  // The + menu unmounts with the folded header's controls; a fold it didn't see must not reopen it on unfold.
  if (collapsed && newMenuOpen) {
    setNewMenuOpen(false)
  }
  const collapseAll = useBotCollapseAll(entries, savedEntries)
  pending.useDropInactiveBotsReveal()
  // Remember the line at fold time, even if its row hasn't mounted yet.
  const toggleAll = (): void => {
    if (!collapseAll?.allCollapsed) {
      pending.cancelBotsReveal()
      for (const { homeId, lineId } of pending.readActiveBotWorkerLines(savedEntries)) {
        observeBotActiveLine(group.getLineageGroupKey(folderWorkspaceKey(homeId)), lineId, true)
      }
    }
    collapseAll?.toggle()
  }
  const { drag, dragIndexById } = useBotSidebarDrag(displayRows, listRef)
  const { openOrCreateSquadChat, removeSquad } = useBotSquadActions({ onOpenBot })

  const listShown = !collapsed && displayRows.length > 0
  useBotNumberShortcutTargets({ entries: displayRows, listed: listShown && !searchOpen, onOpenBot })

  const onlyBot = windowScoped && savedEntries.length === 1 && unresolvedClaims.length === 0
  const reveal = useBotsSidebarReveal(listRef, listShown, savedEntries, homeWorkers, () => {
    endForReveal()
    setPendingRenameKey(null)
  })
  const revealId = pendingRenameKey ?? focusRequest?.entryId ?? reveal.request?.target.entryKey
  // Previous/Next workspace reaches the bot rows on screen, and a held key previews them as in Projects.
  cycle.useBotsKeyboardCyclePublication({ entries: displayRows, listRef, listShown, onOpenBot })
  const { keyboardPreview, isActiveHome } = cycle.useBotsActiveHome(botWorkspaceId, displayRows)
  const handleRenameEntry = (entryKey: string) => {
    cancelWorkerRename(reveal.request)
    endForReveal()
    setPendingRenameKey(entryKey)
    if (useAppStore.getState().collapsedGroups.has(group.BOTS_GROUP_KEY)) {
      appStoreActions.toggleCollapsedGroup(group.BOTS_GROUP_KEY)
    }
  }
  // The focus watcher catches a newly opened search. An existing empty field leaves the row visible.
  const busy = Boolean(
    search.showingResults || newMenuOpen || creation || editingGroup || editingSquad
  )
  const cancelRename = !sidebarOpen || collapsed || busy || !!focusRequest || !!keyboardPreview
  if (pendingRenameKey && (cancelRename || !entries.some((e) => e.id === pendingRenameKey))) {
    setPendingRenameKey(null)
  }
  useLayoutEffect(() => {
    const list = listRef.current
    const worker = reveal.request
    if (worker?.beginRename && list) {
      if (cancelRename) {
        return cancelWorkerRename(worker)
      }
      const getWorker = () => findBotsRevealElement(list, worker.target, 3)
      return watchPendingSidebarRename(getWorker, () => cancelWorkerRename(worker))
    }
    if (!pendingRenameKey || !list) {
      return
    }
    botSidebarVirtualScrollers.get(list)?.(pendingRenameKey)
    const getRow = () => findBotsRevealElement(list, { entryKey: pendingRenameKey }, 1)
    return watchPendingSidebarRename(getRow, () => setPendingRenameKey(null))
  }, [pendingRenameKey, reveal.request, cancelRename])
  const toggleBots = (): void => {
    if (!collapsed) {
      pending.cancelBotsReveal()
    }
    if (!search.endForFold()) {
      appStoreActions.toggleCollapsedGroup(group.BOTS_GROUP_KEY)
    }
  }
  const collapseLabel = collapsed
    ? t('bots.section.expand', 'Expand Bots')
    : t('bots.section.collapse', 'Collapse Bots')

  return (
    // The sidebar's SidebarBotsSplit owns this section's height cap.
    // While searching it fills the held split, so the search area can center an empty result.
    <div
      data-bot-window-sidebar={windowScoped ? '' : undefined}
      data-bot-window-bot-id={primaryBotId}
      data-bot-window-host-id={windowScoped ? primaryHostId : undefined}
      className={cn(
        'flex min-h-0 flex-col',
        // Keep the section's live region between the header and the scrolling rows.
        !windowScoped && '[[role=status]+&]:contents [&>[data-sidebar-section-header]]:order-first',
        windowScoped && 'flex-1',
        tabScoped && 'pt-1',
        searchOpen && 'grow'
      )}
    >
      {/* Each folded face is a button of its own above the shared fold button. */}
      {!tabScoped ? (
        <BotSidebarSectionHeader
          windowScoped={windowScoped}
          reorderable={reorderable}
          collapsed={collapsed}
          collapseLabel={collapseLabel}
          preview={summarizeBotPreview(facts)}
          toggleBots={toggleBots}
          collapseAll={collapseAll && { ...collapseAll, toggle: toggleAll }}
          searchOpen={searchOpen}
          facts={facts}
          onOpenBot={onOpenBot}
          onRenameBot={handleRenameEntry}
          hasEntries={hasEntries}
          savedEntries={savedEntries}
          searchButtonRef={search.buttonRef}
          onToggleSearch={search.toggleOpen}
          showSearch={showSearch}
          newMenuOpen={newMenuOpen}
          onNewMenuOpenChange={setNewMenuOpen}
          canCreateGroup={bots.length >= 2}
          onNewBot={openNewBot}
          onImport={() => setCreation('import')}
          onNewSquad={windowScoped ? undefined : () => setEditingSquad({ kind: 'create' })}
          onNewGroup={() => setEditingGroup('new')}
        />
      ) : null}
      {!collapsed && offlineStripDown ? <BotWindowOfflineStrip down={offlineStripDown} /> : null}
      <BotSidebarSearchHost
        search={search}
        fillHeight={windowScoped}
        panel={{
          entries,
          allEntries: savedEntries,
          bots,
          onRenameEntry: handleRenameEntry,
          onManageGroupMembers: setEditingGroup
        }}
      >
        <BotsRevealProvider value={reveal}>
          <div
            ref={listRef}
            data-bot-sidebar-list=""
            data-bot-window-chat-list={windowScoped ? '' : undefined}
            className={cn(
              'bot-sidebar-scrollbar relative flex min-h-0 flex-col overflow-y-auto overscroll-y-contain [overflow-anchor:none]',
              windowScoped && 'flex-1',
              (displayRows.length > 0 || hasRequests || unresolvedClaims.length > 0) && 'pb-1 px-1',
              collapsed && 'hidden'
            )}
          >
            {/* Shares offered to this account sit first, where each agent will join the list. */}
            {collapsed || windowScoped ? null : <SharedBotRequestRows />}
            {/* A room kept after its last bot went still lists, so it can be opened or deleted. */}
            {collapsed ? null : savedEntries.length > 0 && displayRows.length === 0 ? (
              <div className="px-4 text-xs text-muted-foreground">
                {t('bots.options.noneMatch', 'No bots match these filters.')}
              </div>
            ) : displayRows.length === 0 && unresolvedClaims.length === 0 ? (
              hasRequests || windowScoped || !knownNoBot ? null : (
                <SidebarBotsEmptyState onNewBot={openNewBot} />
              )
            ) : (
              <>
                {displayRows.length > 0 ? (
                  <BotSidebarVirtualRows
                    getPendingEntry={recoveryEnabled ? BotEntry.WithFallback.getPending : undefined}
                    entries={displayRows}
                    draggingId={drag.state.draggingGroupId}
                    revealId={revealId}
                    previewId={keyboardPreview?.botEntryKey}
                    renderEntry={(entry, _index, fallback, previewRef) => {
                      const rowRef = focusRequest?.refFor(entry.id) ?? previewRef
                      const dragIdx = dragIndexById.get(entry.id)
                      const entryDrag: BotSidebarEntryDrag | undefined =
                        (draggable || (windowDrag && entry.kind === 'bot')) && dragIdx !== undefined
                          ? {
                              index: dragIdx,
                              dragging: drag.state.draggingGroupId === entry.id,
                              settling: drag.state.draggingGroupId !== null,
                              offset: drag.state.previewOffsetsById?.get(entry.id) ?? 0,
                              onPointerDown: (event) => drag.onHandlePointerDown(event, entry.id)
                            }
                          : undefined
                      if (entry.kind === 'squad') {
                        const paired = isPairedBotSquad(entry.squad.id)
                        const squadMembers = entry.members.map((member) => member.bot)
                        const squadGroup = entry.linkedGroup?.group ?? null
                        return (
                          <BotSidebarDragFrame id={entry.id} rowRef={rowRef} drag={entryDrag}>
                            <BotSquadRow
                              squad={entry.squad}
                              folded={entry.folded}
                              members={squadMembers}
                              linkedGroup={squadGroup}
                              summary={entry.summary}
                              dragHandle={entryDrag !== undefined}
                              onToggleFold={() => toggleBotSquadFold(entry.squad.id)}
                              onOpenSquadChat={
                                !paired || entry.squad.groupKey
                                  ? () => void openOrCreateSquadChat(entry.squad, squadGroup, bots)
                                  : undefined
                              }
                              onManageMembers={
                                paired
                                  ? undefined
                                  : () => setEditingSquad({ kind: 'edit', squad: entry.squad })
                              }
                              onRename={
                                paired
                                  ? undefined
                                  : () =>
                                      setEditingSquad({
                                        kind: 'edit',
                                        squad: entry.squad,
                                        focusName: true
                                      })
                              }
                              onDelete={paired ? undefined : () => removeSquad(entry.squad)}
                            />
                          </BotSidebarDragFrame>
                        )
                      }
                      const rename = {
                        beginRename: pendingRenameKey === entry.id,
                        onBeginRenameConsumed: () =>
                          setPendingRenameKey((c) => (c === entry.id ? null : c))
                      }
                      if (entry.kind === 'group') {
                        return (
                          <BotSidebarDragFrame id={entry.id} drag={entryDrag} rowRef={rowRef}>
                            <BotGroupRow
                              group={entry.group}
                              home={entry.home}
                              members={botGroupMemberBots(entry.group, tabScoped ? allBots : bots)}
                              isActive={!keyboardPreview && activeGroupId === entry.group.id}
                              onOpen={onOpenBot}
                              onManageMembers={() => setEditingGroup(entry.group)}
                              onDelete={() => void deleteGroup(entry.group)}
                              dragHandle={draggable}
                              {...rename}
                              selection={selectionForEntry(entry)}
                            />
                          </BotSidebarDragFrame>
                        )
                      }
                      const props = {
                        indented: entry.depth === 1,
                        onCreateSquadWithBot: windowScoped
                          ? undefined
                          : (botKey: string) =>
                              setEditingSquad({ kind: 'create', initialBotKey: botKey }),
                        bot: entry.bot,
                        home: entry.home,
                        rowRef,
                        isActive: isActiveHome(entry.bot, entry.home.id),
                        onOpen: onOpenBot,
                        drag: entryDrag,
                        alwaysExpanded: onlyBot,
                        ignoreSleepingWorkers: tabScoped,
                        onShortcutWorkersChange,
                        ...rename,
                        selection: selectionForEntry(entry)
                      }
                      if (EagerEntry) {
                        return <EagerEntry {...props} />
                      }
                      if (!recoveryEnabled && !BotEntry.isLoaded()) {
                        return fallback
                      }
                      const loading = { fallback, recoveryEnabled }
                      return <BotEntry.WithFallback {...loading} {...props} />
                    }}
                  />
                ) : null}
                {unresolvedClaims.map(({ claim, bot }) => (
                  <BotWindowUnresolvedBotRow
                    key={`${claim.hostId}|${claim.botId}`}
                    claim={claim}
                    bot={bot}
                  />
                ))}
                {drag.state.draggingGroupId !== null && drag.state.dropIndicatorY !== null ? (
                  <WorktreeSidebarDropIndicator y={drag.state.dropIndicatorY} />
                ) : null}
              </>
            )}
          </div>
        </BotsRevealProvider>
      </BotSidebarSearchHost>
      {creation ? (
        <dialogs.LazyBotCreationDialog
          mode={creation}
          onClose={() => setCreation(null)}
          onCreated={onOpenBot}
          onImport={() => setCreation('import')}
        />
      ) : null}
      {editingSquad ? (
        <dialogs.LazyBotSquadDialog
          mode={editingSquad}
          bots={bots}
          groups={groups}
          onClose={() => setEditingSquad(null)}
        />
      ) : null}
      {editingGroup ? (
        <dialogs.LazyBotGroupMembersDialog
          group={editingGroup === 'new' ? undefined : editingGroup}
          availableBots={windowScoped ? bots : undefined}
          onClose={() => setEditingGroup(null)}
        />
      ) : null}
    </div>
  )
}
