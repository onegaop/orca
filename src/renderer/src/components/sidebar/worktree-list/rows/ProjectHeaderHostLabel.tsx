import React, { createContext, useContext, useRef, useState } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { HostRowIcon } from '@/components/host-picker/host-row-icon'
import {
  useWslHostDistro,
  WslHostMark,
  wslHostRunsOnLabel
} from '@/components/wsl-host-mark/WslHostMark'
import { isRepoHeaderActionTarget } from '../drag/project-header-drag-contract'
import type { ProjectHeaderHostContext } from './project-header-host-context'
import { useTranslate } from '@/i18n/use-translate'
import type { GroupHeaderRow } from '../../../../../../shared/sidebar-list/row-types'
import StatusIndicator, { type Status } from '../../workspace-card/surface/StatusIndicator'
import { getWorktreeStatusLabel } from '@/lib/workspace/activity/worktree-status'
import { useCollapsedProjectAgentStatus } from './use-collapsed-project-agent-status'

const ProjectAgentStatus = createContext<Status | null>(null)

export function CollapsedProjectAgentStatus(): React.JSX.Element | null {
  const status = useContext(ProjectAgentStatus)
  return status ? (
    <StatusIndicator
      status={status}
      showTooltip={false}
      aria-hidden="true"
      data-collapsed-project-agent-status={status}
    />
  ) : null
}

export function ProjectHeaderHostLabel({
  context
}: {
  context: ProjectHeaderHostContext
}): React.JSX.Element {
  const wslDistro = useWslHostDistro(context.hostId)
  if (wslDistro) {
    // The header's identity tooltip names the host, so the mark has none of its own.
    return <WslHostMark distro={wslDistro} withTooltip={false} />
  }
  return (
    <span className="flex min-w-0 max-w-1/2 shrink-0 items-center gap-1 text-xs font-normal leading-4 text-muted-foreground">
      <HostRowIcon hostId={context.hostId} className="size-3.5 shrink-0" />
      <span className="truncate">{context.label}</span>
    </span>
  )
}

export function ProjectHeaderHostTooltip({
  context,
  label,
  projectRow,
  children
}: {
  context: ProjectHeaderHostContext | undefined
  label: string
  projectRow?: GroupHeaderRow
  children: React.ReactElement<{ 'aria-label'?: string }>
}): React.JSX.Element {
  return context || projectRow ? (
    <ProjectHeaderIdentityTooltip context={context} label={label} projectRow={projectRow}>
      {children}
    </ProjectHeaderIdentityTooltip>
  ) : (
    children
  )
}

function ProjectHeaderIdentityTooltip({
  context,
  label,
  projectRow,
  children
}: {
  context: ProjectHeaderHostContext | undefined
  label: string
  projectRow?: GroupHeaderRow
  children: React.ReactElement<{ 'aria-label'?: string }>
}): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const actionOwnsTooltip = useRef(false)
  const wslDistro = useWslHostDistro(context?.hostId)
  const status = useCollapsedProjectAgentStatus(projectRow)
  const agentStatusLabel = status ? getWorktreeStatusLabel(status) : undefined
  const hasTooltip = Boolean(context || agentStatusLabel)
  return (
    <ProjectAgentStatus.Provider value={status}>
      <Tooltip
        open={hasTooltip && open}
        onOpenChange={(nextOpen) => setOpen(hasTooltip && nextOpen && !actionOwnsTooltip.current)}
      >
        <TooltipTrigger
          asChild
          onFocus={(event) => {
            // Nested actions keep their own tooltip.
            actionOwnsTooltip.current = event.target !== event.currentTarget
            if (actionOwnsTooltip.current) {
              setOpen(false)
              event.preventDefault()
            }
          }}
          onPointerMove={(event) => {
            const wasOverAction = actionOwnsTooltip.current
            actionOwnsTooltip.current = isRepoHeaderActionTarget(event.target, event.currentTarget)
            if (actionOwnsTooltip.current) {
              setOpen(false)
              event.preventDefault()
            } else if (hasTooltip && wasOverAction) {
              setOpen(true)
            }
          }}
        >
          {agentStatusLabel
            ? React.cloneElement(children, {
                'aria-label': `${children.props['aria-label'] ?? label} — ${agentStatusLabel}`
              })
            : children}
        </TooltipTrigger>
        <TooltipContent
          side="right"
          sideOffset={8}
          className="max-w-80 whitespace-normal break-words text-left"
        >
          {label}
          {context ? ` — ${wslDistro ? wslHostRunsOnLabel(wslDistro, t) : context.label}` : null}
          {context && context.detail !== context.label ? <div>{context.detail}</div> : null}
          {agentStatusLabel ? <div>{agentStatusLabel}</div> : null}
        </TooltipContent>
      </Tooltip>
    </ProjectAgentStatus.Provider>
  )
}
