import { useMemo } from 'react'
import type { GroupHeaderRow } from '../../../../../../shared/sidebar-list/row-types'
import type { HostScopedWorktreeKey } from '../../../../../../shared/worktree/host-qualified-identity'
import type { Status } from '../../workspace-card/surface/StatusIndicator'
import { lineageLaneStatus } from '../../workspace-card/surface/worktree-card-lineage-lane-status'
import { useLineageSlotSummary } from '../../workspace-card/slots/worktree-card-slot-rollup'

const NO_IDENTITIES: readonly HostScopedWorktreeKey[] = []

export function useCollapsedProjectAgentStatus(row: GroupHeaderRow | undefined): Status | null {
  const identitiesByHost = row?.collapsedWorktreeIdentities
  const hostId = row?.hostId
  const identities = useMemo(() => {
    if (!identitiesByHost) {
      return NO_IDENTITIES
    }
    return hostId
      ? (identitiesByHost.get(hostId) ?? NO_IDENTITIES)
      : [...identitiesByHost.values()].flat()
  }, [hostId, identitiesByHost])
  const { exceptions } = useLineageSlotSummary(identities, true)
  return lineageLaneStatus(exceptions)
}
