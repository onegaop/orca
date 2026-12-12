import type {
  PluginCatalogImageRequest,
  PluginCatalogImageResults
} from '../../../shared/plugins/catalog/plugin-catalog-image-request'
import {
  OFFICIAL_MARKETPLACE_GIT_SOURCE,
  isMarketplaceListingSupported,
  isOfficialMarketplaceGitSource,
  type PluginMarketplaceEntry,
  type PluginMarketplaceGitSource
} from '../../../shared/plugins/catalog/plugin-marketplace'
import type { PluginMarketplaceFetchResult } from './plugin-marketplace-fetch'
import {
  PluginMarketplaceStore,
  type PluginMarketplaceCachedSnapshot,
  type PluginMarketplaceRegisteredSource
} from './plugin-marketplace-store'
import type {
  PluginBlockNotice,
  PluginKillListEntry
} from '../../../shared/plugins/catalog/plugin-kill-list'
import type { PluginImageCache } from '../media/plugin-image-cache'
import {
  cacheValidatedMarketplace,
  pruneMarketplaceImageCache,
  readMarketplaceSnapshots,
  readMarketplaceSourceStates,
  saveMarketplaceSnapshot
} from './plugin-marketplace-provenance'
import { CommunityMarketplaceSeed } from './plugin-community-marketplace-seed'
import { COMMUNITY_MARKETPLACE_GIT_SOURCE } from '../../../shared/plugins/catalog/plugin-install-link'
import type { OrcaCloudCapabilities } from '../../../shared/orca-profiles/orca-cloud-capabilities'
import { PluginMarketplaceTeamPolicy } from './plugin-marketplace-team-policy'
import { pluginMarketplaceErrorMessage } from './plugin-marketplace-error-message'
import { sharedSourceRefresh } from './plugin-marketplace-shared-refresh'
import {
  pluginMarketplaceListing,
  pluginMarketplaceSourceState,
  type PluginMarketplaceListing,
  type PluginMarketplaceSourceState
} from './plugin-marketplace-projection'
export type {
  PluginMarketplaceListing,
  PluginMarketplaceSourceState
} from './plugin-marketplace-projection'

type MarketplaceFetcher = (
  source: PluginMarketplaceRegisteredSource,
  mode?: 'eager' | 'listing'
) => Promise<PluginMarketplaceFetchResult>

export class PluginMarketplaceService {
  private readonly store: PluginMarketplaceStore
  private readonly fetcher: MarketplaceFetcher
  private readonly getKillListEntry: (
    pluginKey: string
  ) => (PluginKillListEntry & PluginBlockNotice) | null
  private readonly hostVersion: string | null
  private readonly imageCache: PluginImageCache | null
  private readonly refreshChains = new Map<string, Promise<PluginMarketplaceSourceState>>()
  private readonly listingRefreshes = new Map<string, Promise<PluginMarketplaceSourceState>>()
  private readonly eagerRefreshes = new Map<string, Promise<PluginMarketplaceSourceState>>()
  private readonly sourceErrors = new Map<string, string>()
  private officialSeedPromise: Promise<PluginMarketplaceSourceState> | null = null
  private officialSeedRequested = false
  private readonly communitySeed: CommunityMarketplaceSeed
  private readonly teamPolicy: PluginMarketplaceTeamPolicy

  constructor(options: {
    pluginsDataDir: string
    fetcher?: MarketplaceFetcher
    store?: PluginMarketplaceStore
    getKillListEntry?: (pluginKey: string) => (PluginKillListEntry & PluginBlockNotice) | null
    /** Picks which of an entry's releases to offer; without it the newest is offered. */
    hostVersion?: string
    imageCache?: PluginImageCache
    getTeamCapabilities?: () => OrcaCloudCapabilities | undefined
  }) {
    this.hostVersion = options.hostVersion ?? null
    this.imageCache = options.imageCache ?? null
    this.store = options.store ?? new PluginMarketplaceStore(options.pluginsDataDir)
    this.fetcher =
      options.fetcher ??
      (async (source, mode) => {
        const { fetchPluginMarketplace } = await import('./plugin-marketplace-fetch')
        const snapshot = await this.store.readSnapshot(source.id).catch(() => null)
        return fetchPluginMarketplace(source, snapshot, this.imageCache, mode)
      })
    this.getKillListEntry = options.getKillListEntry ?? (() => null)
    this.teamPolicy = new PluginMarketplaceTeamPolicy(options.getTeamCapabilities)
    this.communitySeed = new CommunityMarketplaceSeed(this.store, (source) =>
      this.addSource(source, 'listing')
    )
  }

  async listSources(waitForSeed = true): Promise<PluginMarketplaceSourceState[]> {
    if (waitForSeed) {
      await this.waitForOfficialSeed()
    }
    return readMarketplaceSourceStates(this.store, this.teamPolicy, this.sourceErrors)
  }

  async addSource(
    source: PluginMarketplaceGitSource,
    mode: 'eager' | 'listing' = 'eager'
  ): Promise<PluginMarketplaceSourceState> {
    const { addMarketplaceSource } = await import('./plugin-marketplace-source-registration')
    return addMarketplaceSource(
      this.store,
      this.teamPolicy,
      this.imageCache,
      this.sourceErrors,
      source,
      (candidate) => this.fetchAndValidate(candidate, mode)
    )
  }

  allowsSource(source: PluginMarketplaceGitSource): boolean {
    return this.teamPolicy.allows(source)
  }

  async removeSource(sourceId: string): Promise<boolean> {
    if (this.teamPolicy.isManaged(sourceId)) {
      throw new Error('This plugin catalog is managed by your team.')
    }
    const source = (await this.store.listSources()).find((candidate) => candidate.id === sourceId)
    if (source && isOfficialMarketplaceGitSource(source.source.url)) {
      throw new Error('the official marketplace is managed by Orca and cannot be removed')
    }
    const removed = await this.store.removeSource(sourceId)
    if (removed) {
      this.sourceErrors.delete(sourceId)
      this.refreshSourceShared.evict(sourceId)
      void pruneMarketplaceImageCache(this.store, this.imageCache).catch(() => undefined)
      if (this.officialSeedRequested) {
        // Recover the managed source when a full profile frees a slot, without restart.
        await this.seedOfficialSource().catch(() => undefined)
      }
    }
    return removed
  }

  seedOfficialSource(): Promise<PluginMarketplaceSourceState> {
    if (!this.teamPolicy.allows(OFFICIAL_MARKETPLACE_GIT_SOURCE)) {
      return Promise.reject(new Error('The official plugin catalog is turned off by your team.'))
    }
    this.officialSeedRequested = true
    if (!this.officialSeedPromise) {
      const seed = this.performOfficialSeed()
      this.officialSeedPromise = seed
      void seed.catch(() => {
        if (this.officialSeedPromise === seed) {
          // Store/full-list failures must permit later seeding attempts.
          this.officialSeedPromise = null
        }
      })
    }
    return this.officialSeedPromise
  }

  /** Adds the community catalog once by default; see CommunityMarketplaceSeed. */
  seedCommunitySource(now?: number): Promise<void> {
    return this.teamPolicy.allows(COMMUNITY_MARKETPLACE_GIT_SOURCE)
      ? this.communitySeed.run(now)
      : Promise.resolve()
  }

  refreshSource(sourceId: string): Promise<PluginMarketplaceSourceState> {
    return this.enqueueRefresh(sourceId, 'eager')
  }

  refreshListingSource(sourceId: string): Promise<PluginMarketplaceSourceState> {
    return this.enqueueRefresh(sourceId, 'listing')
  }

  private async enqueueRefresh(
    sourceId: string,
    mode: 'eager' | 'listing'
  ): Promise<PluginMarketplaceSourceState> {
    const refreshes = mode === 'listing' ? this.listingRefreshes : this.eagerRefreshes
    const inFlight = refreshes.get(sourceId)
    if (inFlight) {
      return inFlight
    }
    const previous = this.refreshChains.get(sourceId) ?? Promise.resolve(null)
    const refresh = previous.catch(() => null).then(() => this.performRefresh(sourceId, mode))
    this.refreshChains.set(sourceId, refresh)
    refreshes.set(sourceId, refresh)
    try {
      return await refresh
    } finally {
      if (refreshes.get(sourceId) === refresh) {
        refreshes.delete(sourceId)
      }
      if (this.refreshChains.get(sourceId) === refresh) {
        this.refreshChains.delete(sourceId)
      }
    }
  }

  /** See sharedSourceRefresh: one update review's previews share one catalog fetch. */
  readonly refreshSourceShared = sharedSourceRefresh((sourceId) => this.refreshSource(sourceId))

  async refreshAll(): Promise<PluginMarketplaceSourceState[]> {
    await this.waitForOfficialSeed()
    const sources = await this.teamPolicy.list(this.store)
    return Promise.all(sources.map((source) => this.refreshSource(source.id)))
  }

  async listPlugins(waitForSeed = true): Promise<PluginMarketplaceListing[]> {
    if (waitForSeed) {
      await this.waitForOfficialSeed()
    }
    return (await this.listCachedPlugins()).sort((left, right) =>
      `${left.pluginKey}\0${left.marketplaceSourceId}`.localeCompare(
        `${right.pluginKey}\0${right.marketplaceSourceId}`
      )
    )
  }

  /** The cached catalogs of the sources the team allows, without waiting on any fetch. */
  async listCachedSnapshots(): ReturnType<typeof readMarketplaceSnapshots> {
    return readMarketplaceSnapshots(await this.teamPolicy.list(this.store), this.store)
  }

  /** Listings from the cached catalogs in catalog order, without waiting on any fetch. */
  async listCachedPlugins(pluginKeys?: ReadonlySet<string>): Promise<PluginMarketplaceListing[]> {
    const states = await this.listCachedSnapshots()
    return states.flatMap(({ source, snapshot }) =>
      snapshot.marketplace.plugins
        // Why: hide packs whose contribution kind this build no longer
        // supports (themes/icons/skills) so users never reach a dead install.
        .filter(
          (entry) =>
            (!pluginKeys || pluginKeys.has(entry.id)) &&
            isMarketplaceListingSupported(entry.categories)
        )
        .flatMap((entry) => this.listingFromEntry(source, snapshot, entry) ?? [])
    )
  }

  async findPlugin(
    marketplaceSourceId: string,
    pluginKey: string
  ): Promise<PluginMarketplaceListing | null> {
    const source = (await this.teamPolicy.list(this.store)).find(
      (candidate) => candidate.id === marketplaceSourceId
    )
    if (!source) {
      return null
    }
    const snapshot = await this.store.readSnapshot(source.id)
    // Preview/install key lookups must reject unsupported packs too.
    const entry = snapshot?.marketplace.plugins.find(
      (plugin) => plugin.id === pluginKey && isMarketplaceListingSupported(plugin.categories)
    )
    return snapshot && entry ? this.listingFromEntry(source, snapshot, entry) : null
  }

  async loadCatalogImages(request: PluginCatalogImageRequest): Promise<PluginCatalogImageResults> {
    const { loadCurrentMarketplaceCatalogImages } =
      await import('./plugin-marketplace-catalog-images')
    return loadCurrentMarketplaceCatalogImages(
      this.store,
      this.teamPolicy,
      this.imageCache,
      request,
      (source, snapshot, entry) => this.listingFromEntry(source, snapshot, entry)
    )
  }

  private async performRefresh(
    sourceId: string,
    mode: 'eager' | 'listing'
  ): Promise<PluginMarketplaceSourceState> {
    const source = (await this.teamPolicy.list(this.store)).find(
      (candidate) => candidate.id === sourceId
    )
    if (!source) {
      throw new Error(`unknown marketplace source: ${sourceId}`)
    }
    const cached = await this.store.readSnapshot(source.id).catch(() => null)
    try {
      const fetched = await this.fetchAndValidate(source, mode)
      const snapshot = await saveMarketplaceSnapshot(this.store, source, fetched, this.imageCache)
      this.sourceErrors.delete(source.id)
      return pluginMarketplaceSourceState(source, snapshot, undefined, this.teamPolicy)
    } catch (error) {
      const message = pluginMarketplaceErrorMessage(error)
      this.sourceErrors.set(source.id, message)
      if (!cached) {
        throw error
      }
      return pluginMarketplaceSourceState(source, cached, message, this.teamPolicy)
    }
  }

  private async performOfficialSeed(): Promise<PluginMarketplaceSourceState> {
    const { seedOfficialMarketplace } = await import('./plugin-marketplace-source-registration')
    return seedOfficialMarketplace(this.store, this.teamPolicy, this.sourceErrors, (id) =>
      this.refreshListingSource(id)
    )
  }

  private async waitForOfficialSeed(): Promise<void> {
    await this.officialSeedPromise?.catch(() => undefined)
    await this.communitySeed.settled()
  }

  private async fetchAndValidate(
    source: PluginMarketplaceRegisteredSource,
    mode: 'eager' | 'listing'
  ): Promise<PluginMarketplaceFetchResult> {
    return cacheValidatedMarketplace(source, await this.fetcher(source, mode), this.imageCache)
  }

  private listingFromEntry(
    source: PluginMarketplaceRegisteredSource,
    snapshot: PluginMarketplaceCachedSnapshot,
    entry: PluginMarketplaceEntry
  ): PluginMarketplaceListing | null {
    return pluginMarketplaceListing({
      source,
      snapshot,
      entry,
      hostVersion: this.hostVersion,
      blocked: this.getKillListEntry(entry.id),
      requiredRules: this.teamPolicy.requiredPluginRules(),
      managedByTeams: this.teamPolicy.managedByTeams(source.source)
    })
  }
}
