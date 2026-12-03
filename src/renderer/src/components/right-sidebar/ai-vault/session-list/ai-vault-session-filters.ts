import { useMemo } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import type {
  AiVaultGroup,
  AiVaultSession
} from '../../../../../../shared/ai-vault/contracts/ai-vault-types'
import type { AiVaultSearchHit } from '../../../../../../shared/ai-vault/search/ai-vault-search-types'
import {
  filterAiVaultSessions,
  groupAiVaultSessions,
  isAiVaultSessionEmpty,
  type AiVaultSessionFilterState
} from '../../../../../../shared/ai-vault/session-display/ai-vault-session-filters'
// Keep renderer imports stable while mobile reuses the shared core; Metro cannot import renderer code.

/** What the list renders: a null label is a group of rows with no header of its own. */
export type AiVaultSessionListGroup = {
  key: string
  label: string | null
  sessions: AiVaultSession[]
}

/** Rows that list as one, as a group room's members: placed before filters run, folded after. */
export type AiVaultRoomRows = {
  place: (rows: readonly AiVaultSession[]) => readonly AiVaultSession[]
  fold: (rows: readonly AiVaultSession[]) => readonly AiVaultSession[]
}

const keepRows = (rows: readonly AiVaultSession[]): readonly AiVaultSession[] => rows
const KEEP_ROWS: AiVaultRoomRows = { place: keepRows, fold: keepRows }
const NO_PINNED_SESSIONS: readonly string[] = []

/** Browse groups title-filtered sessions; search lists hits as given, or title matches until hits arrive. */
export type AiVaultPanelListMode = 'browse' | 'search-hits' | 'search-titles'

export function useAiVaultPanelSessions(
  sessions: readonly AiVaultSession[],
  mode: AiVaultPanelListMode,
  group: AiVaultGroup,
  {
    query,
    agents,
    scope,
    sort,
    activeWorktreePaths,
    activeProjectKey,
    sessionProjectById,
    projectLabelByKey,
    hideEmptySessions,
    alwaysHideEmptySessions = false,
    searchHits,
    roomRows = KEEP_ROWS,
    pinnedSessions = NO_PINNED_SESSIONS
  }: AiVaultSessionFilterState & {
    /** Hide empty rows whatever the sidebar's setting. A hit with a text match stays: the index may
     * not have counted its turns yet, while an operator-only query lists sessions with no evidence. */
    alwaysHideEmptySessions?: boolean
    searchHits?: ReadonlyMap<string, Pick<AiVaultSearchHit, 'evidence'>>
    roomRows?: AiVaultRoomRows
    pinnedSessions?: readonly string[]
  }
) {
  const t = useTranslate()
  // Only the picker's hit filter reads hits; other lists don't recompute on a new hit map.
  const hitEvidence = alwaysHideEmptySessions && mode === 'search-hits' ? searchHits : undefined
  const filteredSessions = useMemo(() => {
    const placed = roomRows.place(sessions)
    if (mode === 'search-hits') {
      const listedHits = hitEvidence
        ? placed.filter(
            (session) =>
              hitEvidence.get(session.id)?.evidence != null || !isAiVaultSessionEmpty(session)
          )
        : placed
      return roomRows.fold(listedHits)
    }
    return roomRows.fold(
      filterAiVaultSessions(placed, {
        query,
        agents,
        scope,
        sort,
        activeWorktreePaths,
        activeProjectKey,
        sessionProjectById,
        projectLabelByKey,
        hideEmptySessions: alwaysHideEmptySessions || hideEmptySessions
      })
    )
  }, [
    mode,
    sessions,
    query,
    agents,
    scope,
    sort,
    activeWorktreePaths,
    activeProjectKey,
    sessionProjectById,
    projectLabelByKey,
    hideEmptySessions,
    alwaysHideEmptySessions,
    hitEvidence,
    roomRows
  ])
  const groups = useMemo<AiVaultSessionListGroup[]>(() => {
    if (mode !== 'browse') {
      return filteredSessions.length === 0
        ? []
        : [{ key: 'search-results', label: null, sessions: [...filteredSessions] }]
    }
    const projectOptions = { sessionProjectById, projectLabelByKey }
    if (pinnedSessions.length === 0) {
      return groupAiVaultSessions(filteredSessions, group, projectOptions)
    }
    const byId = new Map(filteredSessions.map((session) => [session.id, session]))
    const pinned = pinnedSessions.flatMap((id) => {
      const session = byId.get(id)
      byId.delete(id)
      return session ? [session] : []
    })
    const unpinned = groupAiVaultSessions([...byId.values()], group, projectOptions)
    return pinned.length
      ? [
          {
            key: 'pinned',
            label: t('auto.components.right.sidebar.AiVaultSessionList.pinnedSessions', 'Pinned'),
            sessions: pinned
          },
          ...unpinned
        ]
      : unpinned
  }, [mode, filteredSessions, group, projectLabelByKey, sessionProjectById, pinnedSessions, t])
  return { filteredSessions, groups }
}
