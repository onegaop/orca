import { describe, expect, it } from 'vitest'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { GroupHeaderRow, Row } from '../../../../../../shared/sidebar-list/row-types'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { planSidebarRows } from '../../../../../../shared/sidebar-list/sidebar-row-plan'
import { cloneDefaultWorkspaceStatuses } from '../../../../../../shared/workspace/status/workspace-statuses'
import { buildRows } from './build-rows.test-fixture'
import {
  project,
  projectHostSetups,
  remoteRepo,
  remoteWorktree,
  repo,
  worktree
} from './worktree-list-groups-test-fixtures'

const second: Worktree = { ...worktree, id: 'wt-2', path: '/tmp/orca-second' }

function projectHeader(rows: readonly Row[], repoId: string): GroupHeaderRow {
  const header = rows.find(
    (row): row is GroupHeaderRow => row.type === 'header' && row.repo?.id === repoId
  )
  if (!header) {
    throw new Error(`no header for ${repoId}`)
  }
  return header
}

function rowsFor(collapsed: boolean): Row[] {
  const repoMap = new Map<string, Repo>([[repo.id, repo]])
  const plain = buildRows('repo', [worktree, second], repoMap, null, new Set())
  const key = projectHeader(plain, repo.id).key
  return collapsed ? buildRows('repo', [worktree, second], repoMap, null, new Set([key])) : plain
}

describe('collapsed project header workspaces (#27439)', () => {
  it('lists a collapsed project’s hidden workspaces so its header can show their agents', () => {
    const header = projectHeader(rowsFor(true), repo.id)

    expect(header.collapsedWorktreeIdentities?.get('local')).toEqual(['local|wt-1', 'local|wt-2'])
  })

  it('lists none while the project is expanded, where each row shows its own', () => {
    expect(projectHeader(rowsFor(false), repo.id).collapsedWorktreeIdentities).toBeUndefined()
  })

  it('keeps matching workspace IDs separate for a project registered on local and SSH hosts', () => {
    const twin = { ...remoteWorktree, id: worktree.id }
    const plan = planSidebarRows({
      groupBy: 'repo',
      sortBy: 'smart',
      worktrees: [worktree, twin],
      repos: [repo, remoteRepo],
      repoMap: new Map([
        [repo.id, repo],
        [remoteRepo.id, remoteRepo]
      ]),
      projectGrouping: { projects: [project], projectHostSetups },
      prGroupOf: () => 'in-progress',
      workspaceStatuses: cloneDefaultWorkspaceStatuses(),
      projectOrderBy: 'manual',
      lineageById: {},
      worktreeMap: new Map([[worktree.id, worktree]]),
      nestLineage: false,
      projectGroups: [],
      placeholderRepoIds: new Set(),
      importedWorktreesByRepo: new Map(),
      newExternalWorktreesInboxByRepo: new Map(),
      pendingCreations: [],
      folderWorkspaces: [],
      defaultHostId: 'local',
      pinnedDisplayPolicy: 'single-location',
      filterRepoIds: []
    })
    const key = projectHeader(plan.render(new Set()), repo.id).key
    const header = projectHeader(plan.render(new Set([key])), repo.id)

    expect(header.collapsedWorktreeIdentities).toEqual(
      new Map([
        ['local', ['local|wt-1']],
        ['ssh:gpu-vm', ['ssh:gpu-vm|wt-1']]
      ])
    )
  })
})
