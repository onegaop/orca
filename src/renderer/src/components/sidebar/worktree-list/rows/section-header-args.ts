import type { GroupHeaderRow } from '../../../../../../shared/sidebar-list/row-types'
import type { VirtualItem } from '@tanstack/react-virtual'
import type { StickyPushRange } from '../viewport/virtual-rows'
import type { SectionHeaderRowContext } from './section-header-row-context'
import type { ProjectFramePiece } from './project-frame'

export type SectionHeaderArgs = {
  ctx: SectionHeaderRowContext
  row: GroupHeaderRow
  vItem: VirtualItem
  isActiveStickyHeader: boolean
  hasStickyHost: boolean
  stickyPush: StickyPushRange | null
  hasHeaderTopSpacing: boolean
  collapsibleHeaderKeys: ReadonlySet<string>
  measureVirtualRowElement: (element: HTMLDivElement | null) => void
  projectFrame?: ProjectFramePiece
}
