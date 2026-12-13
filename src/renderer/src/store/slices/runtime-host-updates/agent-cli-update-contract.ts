import type { AgentCliUpdateAgent } from '../../../../../shared/agent-launch/installation/agent-cli-update'
import type { AgentCliUpdateHost } from '../../../../../shared/agent-launch/installation/agent-cli-update-runs'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
export type CheckAgentCliUpdatesOnOpenOptions = {
  agents?: readonly AgentCliUpdateAgent[]
  refreshModelList?: boolean
}

export type AgentCliUpdatesSlice = {
  agentCliUpdates: ReadonlyMap<string, AgentCliUpdateHost>
  /** Asks the host which of the user's own CLIs are behind; the host caches its answer. */
  checkAgentCliUpdates: (target: RuntimeClientTarget, onFresh?: () => void) => Promise<void>
  followAgentCliAutoUpdate: () => () => void
  /** Checks again now, after any answer already on its way, e.g. once an update finished on the host. */
  recheckAgentCliUpdates: (target: RuntimeClientTarget, onFresh?: () => void) => void
  /** Checks as `checkAgentCliUpdates` does, but past a much shorter interval, when the user opens the list. */
  checkAgentCliUpdatesOnOpen: (
    target: RuntimeClientTarget,
    options?: CheckAgentCliUpdatesOnOpenOptions
  ) => Promise<void>
  /** Drops the answers of paired hosts that were removed or re-paired; a disconnected host keeps its own. */
  forgetAgentCliUpdateHosts: (environmentIds: readonly string[]) => void
  /** Clears cached CLI update state when background agent CLI update checks are turned off. */
  clearAgentCliUpdates: () => void
  /** Resolves true once the host reports the CLI current. */
  runAgentCliUpdate: (target: RuntimeClientTarget, agent: AgentCliUpdateAgent) => Promise<boolean>
}
