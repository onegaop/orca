import { createHmac, randomBytes } from 'node:crypto'
import { hostname } from 'node:os'
import {
  PLUGIN_BLOCKED_CODE,
  PLUGIN_INSTALL_FAILED_CODE,
  PLUGIN_NOT_FOUND_CODE,
  PLUGIN_SYSTEM_DISABLED_CODE,
  PluginCliError
} from '../../../shared/plugins/approval/plugin-cli-approval'
import type {
  GitPluginUpdateRequest,
  GitPluginUpdateResult
} from '../../../shared/plugins/approval/git-plugin-update'
import { pluginUpdateGrowsAccess } from '../../../shared/plugins/approval/plugin-update-access-growth'
import { GIT_AUTH_FAILED_CODE } from '../../../shared/plugins/installation/plugin-git-access-failure'
import type { PluginLockEntry } from '../../../shared/plugins/installation/plugin-install-lockfile'
import { InFlightPromiseDedupe } from '../../../shared/concurrency/in-flight-promise-dedupe'
import { runKeyedSerializedOperation } from '../../../shared/concurrency/keyed-serialized-operations'
import {
  installCatalogReleaseWithApproval,
  readApprovedPredecessor,
  readPreviewAccessGrowth
} from '../catalog/plugin-update-approval'
import { livePluginActivationState } from '../activation/plugin-activation-policy'
import { candidateHost } from '../cli/plugin-cli-install'
import { assertInstallAllowed, gitUpdateCandidate } from '../cli/plugin-cli-install-candidates'
import { assertPluginSystemEnabled } from '../development/plugin-dev-folders'
import { getUserPluginsDir } from '../discovery/plugin-discovery'
import type { PluginService } from '../plugin-service'
import { readPluginLockfile } from './plugin-install-lockfile-store'
import { teamAllowsMemberPluginSource } from './plugin-team-install-policy'

const UPDATE_CHANGED = 'git_plugin_update_changed'

function changed(): PluginCliError {
  return new PluginCliError(UPDATE_CHANGED, 'The plugin or Git ref changed.', { nextSteps: [] })
}

type UpdateFailure = Extract<GitPluginUpdateResult, { status: 'failed' }>

function updateFailure(error: unknown): UpdateFailure {
  const code = error instanceof PluginCliError ? error.code : null
  switch (code) {
    case GIT_AUTH_FAILED_CODE:
      return { status: 'failed', reason: 'auth' }
    case PLUGIN_INSTALL_FAILED_CODE:
      return { status: 'failed', reason: 'download' }
    case PLUGIN_NOT_FOUND_CODE:
      return { status: 'failed', reason: 'missing-ref' }
    case PLUGIN_BLOCKED_CODE:
    case PLUGIN_SYSTEM_DISABLED_CODE:
      return { status: 'failed', reason: 'blocked' }
    case UPDATE_CHANGED:
      return { status: 'failed', reason: 'changed' }
    case null:
    default:
      return { status: 'failed', reason: 'install' }
  }
}

function installedIdentity(entry: PluginLockEntry): string {
  return JSON.stringify([
    entry.pluginKey,
    entry.source,
    entry.resolvedCommit,
    entry.contentHash,
    entry.installedAt
  ])
}

export class GitPluginUpdater {
  private readonly tokenKey = randomBytes(32)
  private readonly inFlight = new InFlightPromiseDedupe<GitPluginUpdateResult>(0)
  private readonly queues = new Map<string, Promise<void>>()

  constructor(
    private readonly service: Pick<
      PluginService,
      'options' | 'findValidPlugin' | 'refresh' | 'whenReady'
    >,
    private readonly approve: (pluginKey: string, reviewedFingerprint: string) => Promise<void>
  ) {}

  run(request: GitPluginUpdateRequest): Promise<GitPluginUpdateResult> {
    return this.inFlight.run(JSON.stringify(request), () =>
      runKeyedSerializedOperation(this.queues, request.pluginKey, () =>
        this.update(request).catch(updateFailure)
      )
    )
  }

  private async update(request: GitPluginUpdateRequest): Promise<GitPluginUpdateResult> {
    const { service, approve } = this
    await service.whenReady()
    const { pluginKey } = request
    const pluginsDir = getUserPluginsDir(service.options.userDataPath)
    const readEntry = async () => (await readPluginLockfile(pluginsDir)).plugins[pluginKey]
    const entry = await readEntry()
    if (entry?.source.kind !== 'git' || service.findValidPlugin(pluginKey)?.isDev) {
      throw changed()
    }
    const host = candidateHost({ service, executionHost: `the Orca host (${hostname()})` })
    const assertAllowed = (): void => {
      assertPluginSystemEnabled(service)
      if (!teamAllowsMemberPluginSource()) {
        throw new PluginCliError(
          PLUGIN_BLOCKED_CODE,
          'This plugin source is turned off by your team.',
          {
            nextSteps: []
          }
        )
      }
      assertInstallAllowed(host, pluginKey, entry.source)
    }
    assertAllowed()

    const next = await gitUpdateCandidate(host, entry.source, entry.resolvedCommit)
    if (!('install' in next)) {
      if (request.action === 'apply') {
        throw changed()
      }
      return next.status === 'pinned'
        ? { status: 'pinned', commit: entry.source.ref.slice(0, 12) }
        : { status: 'up-to-date' }
    }
    try {
      if (next.pluginKey !== pluginKey) {
        throw changed()
      }
      if (next.contentHash === entry.contentHash) {
        return request.action === 'check'
          ? { status: 'up-to-date' }
          : { status: 'failed', reason: 'changed' }
      }
      const base = installedIdentity(entry)
      const verifyBase = async (): Promise<void> => {
        const current = await readEntry()
        if (
          !current ||
          installedIdentity(current) !== base ||
          service.findValidPlugin(pluginKey)?.isDev
        ) {
          throw changed()
        }
        assertAllowed()
      }
      await verifyBase()
      const installed = service.findValidPlugin(pluginKey)
      const predecessor = installed?.contentHash === entry.contentHash ? installed : null
      const accessGrowth = predecessor ? await readPreviewAccessGrowth(predecessor, next) : null
      const needsApproval = !accessGrowth || pluginUpdateGrowsAccess(accessGrowth)
      // Why opaque: the renderer can confirm only the exact preview main issued, with no fingerprint.
      const token = createHmac('sha256', this.tokenKey)
        .update(
          JSON.stringify([
            base,
            next.source.ref,
            next.resolvedCommit,
            next.contentHash,
            needsApproval
          ])
        )
        .digest('hex')
      if (request.action === 'check') {
        return {
          status: 'available',
          preview: {
            kind: 'git',
            pluginKey,
            source: { kind: 'git', url: entry.source.url, ref: next.source.ref },
            resolvedCommit: next.resolvedCommit,
            manifest: next.manifest,
            official: false,
            ...(accessGrowth ? { accessGrowth } : {})
          },
          installedManifest: predecessor?.manifest ?? null,
          installedVersion: entry.version,
          needsApproval,
          token
        }
      }
      if (request.token !== token) {
        throw changed()
      }
      if (needsApproval && !request.approved) {
        return { status: 'failed', reason: 'approval' }
      }
      const wasApproved = readApprovedPredecessor(service.options, predecessor) !== null
      const result = await installCatalogReleaseWithApproval({
        pluginKey,
        pluginService: service,
        install: () => next.install(verifyBase),
        approve
      })
      if (!result.ok) {
        return { status: 'failed', reason: 'install' }
      }
      if (wasApproved && result.needsReview && needsApproval) {
        await approve(pluginKey, next.consentFingerprint).catch(() => undefined)
      }
      const current = service.findValidPlugin(pluginKey)
      const needsReview = Boolean(
        current && livePluginActivationState(service.options, current) === 'pending'
      )
      return { status: 'updated', version: result.version, needsReview }
    } finally {
      await next.dispose().catch(() => undefined)
    }
  }
}
