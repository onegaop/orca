import type { TabGroupLayoutNode } from '../../../../shared/workspace-layout/tab-groups/tab-types'
import { useAppStore } from '../../store/index'
import TabGroupPanel, { type TabGroupHostChrome, type TabGroupPanelTabStrip } from './TabGroupPanel'
import {
  ALL_OUTER_EDGES,
  resolveTabGroupEdgesById,
  type TabGroupEdgeTouch
} from './panel/tab-group-frame'
import type { HoveredTabInsertion } from './drag/tab-insertion'
import { ORCA_LAYOUT_OWNER_IS_MAIN } from '../../../../shared/workspace-layout/layout-owner-switch'
import { setGroupRatioThroughLayoutOwner } from '../../runtime/workspace-layout/commands/tab-group-layout-owner-commands'
import '../browser-pane/host-guest/drag/webview-drag-passthrough'
import { isPersonWorkspaceKey } from '../../../../shared/workspace/identity/person-workspace-key'

import { ResizeHandle } from '../pane-resize/PaneSplitResizeHandle'

// A tab floor, both scroll buttons, + and pane actions.

const MAIN_WINDOW_CHROME: TabGroupHostChrome = { kind: 'main-window' }
const FLOATING_CONTROLS_STRIP_MIN_WIDTH = 208

function SplitNode({
  node,
  nodePath,
  worktreeId,
  focusedGroupId,
  isWorktreeActive,
  isWorktreeFocused,
  hasSplitGroups,
  hostChrome,
  edgesByGroupId,
  tabStrip,
  touchesTopEdge,
  touchesRightEdge,
  markdownAnnotationsEnabled,
  isTabDragActive,
  hoveredTabInsertion
}: {
  node: TabGroupLayoutNode
  nodePath: string
  worktreeId: string
  focusedGroupId?: string
  isWorktreeActive: boolean
  isWorktreeFocused: boolean
  hasSplitGroups: boolean
  hostChrome: TabGroupHostChrome
  edgesByGroupId: ReadonlyMap<string, TabGroupEdgeTouch>
  tabStrip: TabGroupPanelTabStrip
  touchesTopEdge: boolean
  touchesRightEdge: boolean
  markdownAnnotationsEnabled: boolean
  isTabDragActive: boolean
  hoveredTabInsertion: HoveredTabInsertion | null
}): React.JSX.Element {
  const setTabGroupSplitRatio = useAppStore((state) => state.setTabGroupSplitRatio)
  const recordFeatureInteraction = useAppStore((state) => state.recordFeatureInteraction)

  if (node.type === 'leaf') {
    // A teammate's workspace keeps that space in its viewing row above the strips.
    const reserveSidebarHeaderSpace =
      hostChrome.kind === 'main-window' && !isPersonWorkspaceKey(worktreeId)

    const edges = edgesByGroupId.get(node.groupId) ?? ALL_OUTER_EDGES
    // A host drawing its own window chrome sits away from the app's sidebars; a teammate's workspace reserves in its viewing row.
    return (
      <TabGroupPanel
        groupId={node.groupId}
        worktreeId={worktreeId}
        isVisible={isWorktreeActive}
        // Retain hidden PTYs/layouts, but grant global terminal shortcuts only to the focused worktree's focused group.
        isFocused={isWorktreeFocused && node.groupId === focusedGroupId}
        hasSplitGroups={hasSplitGroups}
        hostChrome={hostChrome}
        isTopEdge={touchesTopEdge && edges.top}
        tabStrip={tabStrip}
        isShellTopStrip={touchesTopEdge && edges.top && reserveSidebarHeaderSpace}
        outerEdges={edges}
        markdownAnnotationsEnabled={markdownAnnotationsEnabled}
        touchesTopRight={touchesTopEdge && edges.right}
        reserveClosedExplorerToggleSpace={
          reserveSidebarHeaderSpace && touchesTopEdge && edges.right
        }
        reserveCollapsedSidebarHeaderSpace={
          reserveSidebarHeaderSpace && touchesTopEdge && edges.left
        }
        isTabDragActive={isTabDragActive}
        hoveredTabInsertion={
          hoveredTabInsertion?.groupId === node.groupId ? hoveredTabInsertion : null
        }
      />
    )
  }

  const isHorizontal = node.direction === 'horizontal'
  const ratio = node.ratio ?? 0.5
  const secondPaneMinWidth =
    isHorizontal && hostChrome.kind === 'floating-panel' && touchesTopEdge && touchesRightEdge
      ? FLOATING_CONTROLS_STRIP_MIN_WIDTH
      : undefined

  return (
    <div
      className="flex flex-1 min-w-0 min-h-0 overflow-hidden"
      style={{ flexDirection: isHorizontal ? 'row' : 'column' }}
    >
      <div className="flex min-w-0 min-h-0 overflow-hidden" style={{ flex: `${ratio} 1 0%` }}>
        <SplitNode
          node={node.first}
          nodePath={nodePath.length > 0 ? `${nodePath}.first` : 'first'}
          worktreeId={worktreeId}
          focusedGroupId={focusedGroupId}
          isWorktreeActive={isWorktreeActive}
          isWorktreeFocused={isWorktreeFocused}
          hasSplitGroups={hasSplitGroups}
          hostChrome={hostChrome}
          edgesByGroupId={edgesByGroupId}
          tabStrip={tabStrip}
          touchesTopEdge={touchesTopEdge}
          touchesRightEdge={touchesRightEdge && !isHorizontal}
          markdownAnnotationsEnabled={markdownAnnotationsEnabled}
          isTabDragActive={isTabDragActive}
          hoveredTabInsertion={hoveredTabInsertion}
        />
      </div>
      <ResizeHandle
        direction={node.direction}
        ratio={ratio}
        // Groups resize from a 1px seam whose grab area reaches past the line.
        gutter
        secondPaneMinWidth={secondPaneMinWidth}
        // Hidden attached strips unmount; re-arm tab-row measurement when the workspace reveals.
        avoidTabRows={isHorizontal && tabStrip === 'attached' && isWorktreeActive}
        layoutKey={node.second}
        onResizeStart={() => recordFeatureInteraction('terminal-panes')}
        onRatioChange={(nextRatio) =>
          ORCA_LAYOUT_OWNER_IS_MAIN
            ? setGroupRatioThroughLayoutOwner(worktreeId, nodePath, nextRatio)
            : setTabGroupSplitRatio(worktreeId, nodePath, nextRatio)
        }
      />
      {/* Reserve room for the floating controls, grip, and tab strip at the far-right edge. */}
      <div
        className="flex min-w-0 min-h-0 overflow-hidden"
        style={{ flex: `${1 - ratio} 1 0%`, minWidth: secondPaneMinWidth }}
      >
        <SplitNode
          node={node.second}
          nodePath={nodePath.length > 0 ? `${nodePath}.second` : 'second'}
          worktreeId={worktreeId}
          focusedGroupId={focusedGroupId}
          isWorktreeActive={isWorktreeActive}
          isWorktreeFocused={isWorktreeFocused}
          hasSplitGroups={hasSplitGroups}
          hostChrome={hostChrome}
          edgesByGroupId={edgesByGroupId}
          tabStrip={tabStrip}
          touchesTopEdge={touchesTopEdge && isHorizontal}
          touchesRightEdge={touchesRightEdge}
          markdownAnnotationsEnabled={markdownAnnotationsEnabled}
          isTabDragActive={isTabDragActive}
          hoveredTabInsertion={hoveredTabInsertion}
        />
      </div>
    </div>
  )
}

/** Host this chrome-free tree in a sized flex container or panes collapse; the host owns drag scope and outer seams. */
export function TabGroupSplitNodeTree({
  layout,
  worktreeId,
  focusedGroupId,
  isWorktreeActive,
  isWorktreeFocused = isWorktreeActive,
  isTabDragActive,
  hoveredTabInsertion,
  hostChrome = MAIN_WINDOW_CHROME,
  tabStrip = 'attached',
  markdownAnnotationsEnabled = true,
  rootTouchesTopEdge = true
}: {
  layout: TabGroupLayoutNode
  worktreeId: string
  focusedGroupId?: string
  isWorktreeActive: boolean
  /** False for a visible grid view member that does not own keyboard focus. */
  isWorktreeFocused?: boolean
  isTabDragActive: boolean
  hoveredTabInsertion: HoveredTabInsertion | null
  hostChrome?: TabGroupHostChrome
  tabStrip?: TabGroupPanelTabStrip
  /** Off for scratch workspaces (the floating panel) whose markdown is not a review surface. */
  markdownAnnotationsEnabled?: boolean
  /** False when host chrome sits above the tree, so its tab rows need not clear the window-corner controls. */
  rootTouchesTopEdge?: boolean
}): React.JSX.Element {
  const hasSplitGroups = layout.type === 'split'
  const edgesByGroupId = resolveTabGroupEdgesById(layout)
  return (
    <SplitNode
      node={layout}
      nodePath=""
      worktreeId={worktreeId}
      focusedGroupId={focusedGroupId}
      isWorktreeActive={isWorktreeActive}
      isWorktreeFocused={isWorktreeFocused}
      hasSplitGroups={hasSplitGroups}
      hostChrome={hostChrome}
      edgesByGroupId={edgesByGroupId}
      tabStrip={tabStrip}
      markdownAnnotationsEnabled={markdownAnnotationsEnabled}
      touchesTopEdge={rootTouchesTopEdge}
      touchesRightEdge
      isTabDragActive={isTabDragActive}
      hoveredTabInsertion={hoveredTabInsertion}
    />
  )
}
