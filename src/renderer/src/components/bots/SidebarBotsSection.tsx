import React, { useRef, useState } from 'react'
import { useBotSidebarWindowRows } from './use-bot-sidebar-window-rows'
import { WorktreeSidebarDropIndicator } from '@/components/sidebar/worktree-list/drag/WorktreeSidebarDropIndicator'
import { useTranslate } from '@/i18n/use-translate'
import { useKnownNoBot } from '@/lib/bot-known-no-bot'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { cn } from '@/lib/class-names'
import { BOTS_GROUP_KEY } from '../../../../shared/sidebar-list/sections/group-keys'
import type { BotWindowClaim } from '../../../../shared/window-ownership/window-claims'
import { botGroupMemberBots } from '../../../../shared/bots/bot-sidebar-entries'
import { isPairedBotSquad } from '@/lib/bot-catalog-host-entry'
import { BotSidebarDragFrame, BotSidebarEntry, type BotSidebarEntryDrag } from './BotSidebarEntry'
import { BotGroupRow } from './BotGroupRow'
import { BotSquadRow } from './BotSquadRow'
import type { BotSquadDialogMode } from './BotSquadDialog'
import { useBotSquadActions } from './use-bot-squad-actions'
import { useBotSidebarDrag } from './use-bot-sidebar-drag'
import { SharedBotRequestRows } from './sharing/SharedBotRequestRows'
import { useSharedBotRequests } from '@/runtime/hosts/shared-bot-hosts/shared-bot-host-catalog'
import { useBotGroupDelete } from './use-bot-group-delete'
import type { BotGroup } from '../../../../shared/bots/bot-group'
import { BotSidebarSectionHeader } from './BotSidebarSectionHeader'

import {
  LazyBotGroupMembersDialog,
  LazyBotSquadDialog,
  LazyImportBotDialog,
  LazyNewBotDialog
} from './lazy-bot-dialogs'
import { BotSidebarSearchHost } from './BotSidebarSearch'
import { useBotCollapseAll } from './use-bot-collapse-all'
import { useBotSidebarSearch } from './use-bot-sidebar-search'
import { useBotsSidebarReveal } from './bots-sidebar-reveal'
import { useBotsSidebarPendingRename } from './use-bots-sidebar-pending-rename'
import { BotsRevealProvider } from './bots-sidebar-reveal-context'
import { SidebarBotsEmptyState } from './SidebarBotsEmptyState'
import { BotSidebarVirtualRows } from './BotSidebarVirtualRows'
import { useBotNumberShortcutTargets } from './use-bot-number-shortcut-targets'
import { BotWindowOfflineStrip, BotWindowUnresolvedBotRow } from './BotWindowOfflineRows'
import { useBotWindowShortcutTargetsSync } from './bot-window-scope'
import { appStoreActions } from '@/store/actions'
import {
  useBotsActiveHome,
  useBotsKeyboardCyclePublication
} from './bots-keyboard-cycle-publication'

/** Lists bots from this computer and paired servers in the sidebar. */
export function SidebarBotsSection({
  onOpenBot,
  reorderable = false,
  windowScoped = false,
  tabScoped = false,
  scopedClaims
}: {
  onOpenBot: () => void
  reorderable?: boolean
  /** True inside a popped-out bot or bot-tab window: scopes rows, search, options, and + to this window. */
  windowScoped?: boolean
  /** True inside a popped-out bot chat tab window: omits the Bots section header and ignores inherited filters. */
  tabScoped?: boolean
  /** Explicit bot claims for a bot-tab window whose primary window claim is a group claim. */
  scopedClaims?: readonly BotWindowClaim[]
}): React.JSX.Element {
  const t = useTranslate()
  const hasRequests = useSharedBotRequests(!windowScoped).length > 0 && !windowScoped
  const savedCollapsed = useAppStoreKey('collapsedGroups', (groups) => groups.has(BOTS_GROUP_KEY))
  const toggleCollapsedGroup = appStoreActions.toggleCollapsedGroup
  const {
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
  } = useBotSidebarWindowRows(windowScoped, tabScoped, scopedClaims)
  const deleteGroup = useBotGroupDelete()
  const [newBotOpen, setNewBotOpen] = useState(false)
  const [newMenuOpen, setNewMenuOpen] = useState(false)
  const openNewBot = (): void => {
    setNewMenuOpen(false)
    setNewBotOpen(true)
  }
  const [importOpen, setImportOpen] = useState(false)
  const [editingGroup, setEditingGroup] = useState<BotGroup | 'new' | null>(null)
  const [editingSquad, setEditingSquad] = useState<BotSquadDialogMode | null>(null)
  const toggleBotSquadFold = appStoreActions.toggleBotSquadFold
  const listRef = useRef<HTMLDivElement>(null)
  const hasEntries = savedEntries.length > 0 || (!windowScoped && squads.length > 0)
  const showSectionBar = !tabScoped
  const showSearch = tabScoped ? false : windowScoped ? savedEntries.length >= 2 : hasEntries
  // Search shows the list in place and nothing drags while it is open. Its toggle lives only in the
  // unfolded header, so a search always starts unfolded.
  const search = useBotSidebarSearch({ listRef, savedEntries, onOpenBot, enabled: showSearch })
  const { open: searchOpen, endForReveal } = search
  // Only the saved order can be dragged, as for workspaces.
  const draggable =
    useAppStoreKey('botSidebarView', (view) => view.sortBy === 'manual') && !searchOpen
  // The first-bot card (whose Skip turns bots off) waits until every host has answered this session
  // with no bot: a list loading or kept from before, a failed read or a homeless bot never offers it.
  const knownNoBot = useKnownNoBot(!windowScoped && !hasEntries)
  // Folds even while empty, so the onboarding card can be put away. A fold landing mid-search
  // (another writer) still leaves the results showing until the search ends.
  const collapsed = showSectionBar ? savedCollapsed && !searchOpen : false
  const onShortcutWorkersChange = useBotWindowShortcutTargetsSync(windowScoped, entries, collapsed)
  // The + menu unmounts with the folded header's controls; a fold it didn't see must not reopen it on unfold.
  if (collapsed && newMenuOpen) {
    setNewMenuOpen(false)
  }
  const collapseAll = useBotCollapseAll(entries, savedEntries)
  const { drag, dragIndexById } = useBotSidebarDrag(displayRows, listRef)
  const { openOrCreateSquadChat, removeSquad } = useBotSquadActions({ onOpenBot })
  const listShown = !collapsed && displayRows.length > 0
  useBotNumberShortcutTargets({ entries: displayRows, listed: listShown && !searchOpen, onOpenBot })
  const singleBotExpanded =
    windowScoped && savedEntries.length === 1 && unresolvedClaims.length === 0
  const reveal = useBotsSidebarReveal(listRef, listShown, savedEntries, search.endForReveal)
  const { pendingRenameKey, handleRenameFromPreview, consumePendingRename } =
    useBotsSidebarPendingRename(entries, listRef, collapsed)
  // Previous/Next workspace reaches the bot rows on screen, and a held key previews them as in Projects.
  useBotsKeyboardCyclePublication({ entries: displayRows, listRef, listShown, onOpenBot })
  const { keyboardPreview, isActiveHome } = useBotsActiveHome(
    activeBotMatchWorkspaceId,
    displayRows
  )
  const handleRenameEntry = React.useCallback(
    (entryKey: string) => {
      endForReveal()
      handleRenameFromPreview(entryKey)
    },
    [endForReveal, handleRenameFromPreview]
  )
  const toggleBots = (): void => {
    if (!search.endForFold()) {
      toggleCollapsedGroup(BOTS_GROUP_KEY)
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
        windowScoped && 'flex-1',
        !showSectionBar && 'pt-1',
        searchOpen && 'grow'
      )}
    >
      {/* Each folded face is a button of its own above the shared fold button. */}
      {showSectionBar ? (
        <BotSidebarSectionHeader
          windowScoped={windowScoped}
          reorderable={reorderable}
          collapsed={collapsed}
          collapseLabel={collapseLabel}
          preview={preview}
          toggleBots={toggleBots}
          collapseAll={collapseAll}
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
          onImport={() => setImportOpen(true)}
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
            {savedEntries.length > 0 && displayRows.length === 0 ? (
              collapsed ? null : (
                <div className="px-4 text-xs text-muted-foreground">
                  {t('bots.options.noneMatch', 'No bots match these filters.')}
                </div>
              )
            ) : displayRows.length === 0 && unresolvedClaims.length === 0 ? (
              collapsed || hasRequests || windowScoped || !knownNoBot ? null : (
                <SidebarBotsEmptyState onNewBot={openNewBot} />
              )
            ) : collapsed ? null : (
              <>
                {displayRows.length > 0 ? (
                  <BotSidebarVirtualRows
                    entries={displayRows}
                    draggingId={drag.state.draggingGroupId}
                    revealId={pendingRenameKey ?? reveal.request?.target.entryKey}
                    previewId={keyboardPreview?.botEntryKey}
                    renderEntry={(entry) => {
                      const dragIdx = dragIndexById.get(entry.id)
                      const entryDrag: BotSidebarEntryDrag | undefined =
                        draggable && dragIdx !== undefined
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
                          <BotSidebarDragFrame id={entry.id} drag={entryDrag}>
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
                      const entrySelection = selectionForEntry(entry)
                      const rename = {
                        beginRename: pendingRenameKey === entry.id,
                        onBeginRenameConsumed: () => consumePendingRename(entry.id)
                      }
                      return entry.kind === 'group' ? (
                        <BotSidebarDragFrame
                          id={entry.id}
                          drag={entryDrag}
                          indented={entry.depth === 1}
                        >
                          <BotGroupRow
                            group={entry.group}
                            home={entry.home}
                            members={botGroupMemberBots(
                              entry.group,
                              (tabScoped ? allBots : bots).filter(
                                (bot) => bot.hostId === entry.group.hostId
                              )
                            )}
                            isActive={!keyboardPreview && activeGroupId === entry.group.id}
                            onOpen={onOpenBot}
                            onManageMembers={() => setEditingGroup(entry.group)}
                            {...rename}
                            selection={entrySelection}
                            onDelete={() => void deleteGroup(entry.group)}
                            dragHandle={entryDrag !== undefined}
                          />
                        </BotSidebarDragFrame>
                      ) : (
                        <BotSidebarEntry
                          bot={entry.bot}
                          home={entry.home}
                          isActive={isActiveHome(entry.bot, entry.home.id)}
                          onOpen={onOpenBot}
                          drag={entryDrag}
                          indented={entry.depth === 1}
                          selection={entrySelection}
                          alwaysExpanded={singleBotExpanded}
                          ignoreSleepingWorkers={tabScoped}
                          onShortcutWorkersChange={onShortcutWorkersChange}
                          {...rename}
                          onCreateSquadWithBot={
                            windowScoped
                              ? undefined
                              : (botKey) =>
                                  setEditingSquad({ kind: 'create', initialBotKey: botKey })
                          }
                        />
                      )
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
      {newBotOpen ? (
        <LazyNewBotDialog
          open={newBotOpen}
          onOpenChange={setNewBotOpen}
          onCreated={onOpenBot}
          onImport={() => setImportOpen(true)}
        />
      ) : null}
      {importOpen ? (
        <LazyImportBotDialog open={importOpen} onOpenChange={setImportOpen} onCreated={onOpenBot} />
      ) : null}
      {editingGroup ? (
        <LazyBotGroupMembersDialog
          group={editingGroup === 'new' ? undefined : editingGroup}
          availableBots={windowScoped ? bots : undefined}
          onClose={() => setEditingGroup(null)}
        />
      ) : null}
      {editingSquad ? (
        <LazyBotSquadDialog
          mode={editingSquad}
          bots={bots}
          groups={groups}
          onClose={() => setEditingSquad(null)}
        />
      ) : null}
    </div>
  )
}
