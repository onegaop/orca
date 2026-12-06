import type { ReactNode } from 'react'

export function RightSidebarSideHeader({
  title,
  closeButton
}: {
  title?: string
  closeButton: ReactNode
}): React.JSX.Element {
  // The side activity bar covers part of the window controls; inset the rest of the header.
  return (
    <div className="flex h-(--app-header-height) min-h-(--app-header-height) items-center justify-between border-b border-sidebar-border px-3 right-sidebar-header-side-inset right-sidebar-header-drag">
      <span className="min-w-0 truncate text-[11px] font-semibold uppercase tracking-wider text-foreground">
        {title}
      </span>
      <div className="flex items-center">{closeButton}</div>
    </div>
  )
}
