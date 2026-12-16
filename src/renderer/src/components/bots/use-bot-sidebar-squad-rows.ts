import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useMemo } from 'react'
import {
  NO_ACTIVITY_STAMPS,
  selectActivityStampsFor,
  selectWorkspaceLastActivityAt
} from '@/store/slices/worktrees/session/workspace-activity-stamps'
import { useOrderHeldWhileEngaged } from '@/components/sidebar/worktree-list/listing/use-order-hold'
import { getFolderWorkspaceHostIdentity } from '../../../../shared/folder-workspaces/folder-workspace-worktree'
import type { FolderWorkspace } from '../../../../shared/folder-workspaces/folder-workspace-types'
import { botPreviewFacts, botPreviewSignal } from '../../../../shared/bots/bot-collapsed-preview'
import { withoutSharedBots } from '../../../../shared/bots/bot-sidebar-view'
import { filterBotSidebarEntriesByHost } from '../../../../shared/bots/bot-sidebar-host-filter'
import {
  buildBotSidebarSquadRows,
  type BotSidebarSquadDisplayRow
} from '../../../../shared/bots/bot-squad-layout'
import {
  isSharedBotHost,
  useSharedBotHosts
} from '@/runtime/hosts/shared-bot-hosts/shared-bot-host-catalog'
import type { BotSidebarEntry } from '../../../../shared/bots/bot-sidebar-entries'
import type { Bot } from '../../../../shared/bot-types'
import type { BotGroup } from '../../../../shared/bots/bot-group'
import type { BotSquad } from '../../../../shared/bots/bot-squads'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { useBotPreviewFacts } from './BotCollapsedPreview'
import type { BotHomeWorkersEntry } from './use-bot-sidebar-arrangement'

type Entry = BotSidebarEntry<Bot, BotGroup, FolderWorkspace>

export type DesktopBotSidebarDisplayRow = BotSidebarSquadDisplayRow<Bot, BotGroup, FolderWorkspace>

/** Arranges bots, group chats, and squads into the virtualized flat sidebar row list. */
export function useBotSidebarSquadRows(
  entries: readonly Entry[],
  squads: readonly BotSquad[],
  homeWorkers: readonly BotHomeWorkersEntry[],
  factsByBotKey: ReadonlyMap<string, ReturnType<typeof useBotPreviewFacts>[number]>,
  asleepIds: ReadonlySet<string>
): DesktopBotSidebarDisplayRow[] {
  const view = useAppStoreKey('botSidebarView')
  const sharedHosts = useSharedBotHosts()
  const visibleHostIds = useAppStoreKey('botsVisibleHostIds')
  const squadFolds = useAppStoreKey('botSquadFolds')
  const readsActivity = view.sortBy !== 'manual' && view.sortBy !== 'name'
  const worktreeActivityStamps = useAppStoreKey('worktreeActivityStamps', (value) =>
    readsActivity ? value : NO_ACTIVITY_STAMPS
  )
  const folderActivityStamps = useAppStoreKey('folderActivityStamps', (value) =>
    readsActivity ? value : NO_ACTIVITY_STAMPS
  )
  const indexById = useMemo(
    () => new Map(entries.map((entry, index) => [entry.id, index])),
    [entries]
  )
  const rankedRows = useMemo(() => {
    const activityStamps = { worktreeActivityStamps, folderActivityStamps }
    const isShared = (hostId: ExecutionHostId): boolean =>
      sharedHosts.length > 0 && isSharedBotHost(hostId)
    return buildBotSidebarSquadRows({
      entries: withoutSharedBots(
        filterBotSidebarEntriesByHost(entries, visibleHostIds, isShared),
        view,
        (entry) => entry.kind === 'bot' && isShared(entry.bot.hostId)
      ),
      squads,
      view,
      activityOf: (entry) => {
        const index = indexById.get(entry.id)
        const hw = index !== undefined ? homeWorkers[index] : undefined
        if (!hw) {
          return { asleep: asleepIds.has(entry.id), signal: null, activityAt: 0 }
        }
        return {
          asleep: asleepIds.has(entry.id),
          signal:
            entry.kind === 'bot'
              ? (factsByBotKey.get(entry.id)?.sortSignal ?? null)
              : botPreviewSignal(
                  botPreviewFacts({
                    own: hw.own,
                    workspaces: hw.workerStatuses,
                    homeUnread: entry.home.isUnread,
                    paused: false
                  })
                ),
          activityAt: Math.max(
            selectWorkspaceLastActivityAt(
              folderActivityStamps,
              entry.home,
              getFolderWorkspaceHostIdentity(entry.home)
            ),
            entry.kind === 'group' ? (entry.group.latest?.at ?? 0) : 0,
            ...hw.workers.map((worker) =>
              selectWorkspaceLastActivityAt(
                selectActivityStampsFor(activityStamps, worker.id),
                worker
              )
            )
          )
        }
      },
      factsOf: (entry) => (entry.kind === 'bot' ? (factsByBotKey.get(entry.id) ?? null) : null),
      isFolded: (squadId) => squadFolds[squadId] === 'folded'
    })
  }, [
    entries,
    sharedHosts,
    visibleHostIds,
    squads,
    squadFolds,
    view,
    indexById,
    homeWorkers,
    folderActivityStamps,
    worktreeActivityStamps,
    factsByBotKey,
    asleepIds
  ])

  const topLevelIds = useMemo(
    () => rankedRows.filter((row) => row.depth === 0).map((row) => row.id),
    [rankedRows]
  )
  const memberHoldKeys = useMemo(
    () =>
      rankedRows.flatMap((row) =>
        row.kind !== 'squad' && row.depth === 1 ? [`${row.squadId}:${row.id}`] : []
      ),
    [rankedRows]
  )
  const shownTopIds = useOrderHeldWhileEngaged(topLevelIds, view.sortBy, 'bots')
  const shownMemberKeys = useOrderHeldWhileEngaged(memberHoldKeys, view.sortBy, 'bots')

  return useMemo(() => {
    const topById = new Map<string, DesktopBotSidebarDisplayRow>()
    const childrenBySquadId = new Map<string, DesktopBotSidebarDisplayRow[]>()
    const memberKeyOrder = new Map(shownMemberKeys.map((key, index) => [key, index]))
    for (const row of rankedRows) {
      if (row.depth === 0) {
        topById.set(row.id, row)
      } else if (row.squadId) {
        const list = childrenBySquadId.get(row.squadId) ?? []
        list.push(row)
        childrenBySquadId.set(row.squadId, list)
      }
    }
    const ordered: DesktopBotSidebarDisplayRow[] = []
    for (const id of shownTopIds) {
      const top = topById.get(id)
      if (!top) {
        continue
      }
      ordered.push(top)
      if (top.kind === 'squad') {
        const children = childrenBySquadId.get(top.squad.id)
        if (children) {
          children.sort(
            (a, b) =>
              (memberKeyOrder.get(`${top.squad.id}:${a.id}`) ?? 0) -
              (memberKeyOrder.get(`${top.squad.id}:${b.id}`) ?? 0)
          )
          ordered.push(...children)
        }
      }
    }
    return ordered
  }, [rankedRows, shownTopIds, shownMemberKeys])
}
