import type { PluginCatalogGitSource } from '../catalog/plugin-marketplace'
import type { PluginManifest } from '../manifest/plugin-manifest'
import type { PluginUpdateAccessGrowth } from './plugin-update-access-growth'

export type GitPluginUpdatePreview = {
  kind: 'git'
  pluginKey: string
  source: PluginCatalogGitSource
  resolvedCommit: string
  manifest: PluginManifest
  official: false
  managedByTeams?: never
  repositoryMoved?: never
  accessGrowth?: PluginUpdateAccessGrowth
}

export type GitPluginUpdateRequest = { pluginKey: string } & (
  | { action: 'check' }
  | { action: 'apply'; token: string; approved: boolean }
)

export type GitPluginUpdateResult =
  | { status: 'up-to-date' }
  | { status: 'pinned'; commit: string }
  | {
      status: 'available'
      preview: GitPluginUpdatePreview
      installedManifest: PluginManifest | null
      installedVersion: string
      needsApproval: boolean
      token: string
    }
  | { status: 'updated'; version: string; needsReview: boolean }
  | {
      status: 'failed'
      reason: 'auth' | 'download' | 'missing-ref' | 'blocked' | 'changed' | 'approval' | 'install'
    }
