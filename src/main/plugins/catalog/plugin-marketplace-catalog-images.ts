import type { PluginMarketplaceTeamPolicy } from './plugin-marketplace-team-policy'
import {
  isSameGitRepository,
  isMarketplaceListingSupported,
  type PluginMarketplaceEntry,
  type PluginMarketplace
} from '../../../shared/plugins/catalog/plugin-marketplace'
import type {
  PluginCatalogImageResults,
  PluginCatalogImageRequest,
  PluginCatalogImageScope
} from '../../../shared/plugins/catalog/plugin-catalog-image-request'
import type { PluginImageKind } from '../../../shared/plugins/images/plugin-image-fields'
import type { PluginImageCache } from '../media/plugin-image-cache'
import { readCachedCatalogImages } from './plugin-catalog-cached-images'
import {
  pluginCatalogListingImages,
  type PluginMarketplaceListing
} from './plugin-marketplace-projection'
import { readMarketplaceGit, readMarketplaceImages } from './plugin-marketplace-fetch'
import type {
  PluginMarketplaceCachedSnapshot,
  PluginMarketplaceRegisteredSource,
  PluginMarketplaceStore
} from './plugin-marketplace-store'

async function loadMarketplaceCatalogImages(
  source: PluginMarketplaceRegisteredSource,
  snapshot: PluginMarketplaceCachedSnapshot,
  listings: PluginMarketplaceListing[],
  cache: PluginImageCache,
  scope: PluginCatalogImageScope
): Promise<PluginCatalogImageResults> {
  const slots = new Set<PluginImageKind>(scope === 'card' ? ['icon', 'cover'] : ['screenshot'])
  const newestReleases = new Map(
    snapshot.marketplace.plugins.flatMap((entry) =>
      'releases' in entry ? [[entry.id, entry.releases?.[0]] as const] : []
    )
  )
  const index: PluginMarketplace = {
    name: snapshot.marketplace.name,
    owner: snapshot.marketplace.owner,
    plugins: listings.flatMap((listing) => {
      const { release } = listing
      const newest = newestReleases.get(listing.pluginKey)
      if (
        !release ||
        (!release.images &&
          (newest?.version !== release.version ||
            !listing.source.path ||
            !isSameGitRepository(listing.source.url, source.source.url)))
      ) {
        return []
      }
      const images = release.images
        ? scope === 'card'
          ? { icon: release.images.icon, cover: release.images.cover }
          : { screenshots: release.images.screenshots }
        : undefined
      if (
        images &&
        !Object.values(images).some((value) => (Array.isArray(value) ? value.length > 0 : value))
      ) {
        return []
      }
      return [
        {
          id: listing.pluginKey,
          source: listing.source,
          categories: listing.categories,
          releases: [{ ...release, images }]
        }
      ]
    })
  }
  if (index.plugins.length === 0) {
    return {}
  }
  const { blobs, complete } = await readCachedCatalogImages(index, cache)
  const project = (marketplace: PluginMarketplace): PluginCatalogImageResults =>
    Object.fromEntries(
      marketplace.plugins.map(({ id, releases }) => [
        id,
        pluginCatalogListingImages(releases?.[0]).images
      ])
    )
  if (
    complete &&
    !(snapshot.schemaVersion === 3 && snapshot.previewsDeferred) &&
    index.plugins.every(({ releases }) => releases?.[0]?.images)
  ) {
    return project(index)
  }
  const { value } = await readMarketplaceGit(source.source, snapshot.marketplaceCommit, (git) =>
    readMarketplaceImages(git, source.source.url, index, blobs, { slots })
  )
  if (!value.reusable) {
    throw new Error('catalog preview download failed')
  }
  await Promise.all((value.images ?? []).map((image) => cache.put(image)))
  return project(value.marketplace)
}

export async function loadCurrentMarketplaceCatalogImages(
  store: PluginMarketplaceStore,
  teamPolicy: PluginMarketplaceTeamPolicy,
  cache: PluginImageCache | null,
  request: PluginCatalogImageRequest,
  project: (
    source: PluginMarketplaceRegisteredSource,
    snapshot: PluginMarketplaceCachedSnapshot,
    entry: PluginMarketplaceEntry
  ) => PluginMarketplaceListing | null
): Promise<PluginCatalogImageResults> {
  const source = (await teamPolicy.list(store)).find(({ id }) => id === request.sourceId)
  const snapshot = source && (await store.readSnapshot(source.id))
  if (!source || !snapshot || snapshot.marketplaceCommit !== request.commit || !cache) {
    return {}
  }
  const keys = new Set(request.pluginKeys)
  const listings = snapshot.marketplace.plugins
    .filter((entry) => keys.has(entry.id) && isMarketplaceListingSupported(entry.categories))
    .flatMap((entry) => project(source, snapshot, entry) ?? [])
  const images = await loadMarketplaceCatalogImages(
    source,
    snapshot,
    listings,
    cache,
    request.scope
  )
  const current = await store.readSnapshot(source.id)
  return current?.marketplaceCommit === request.commit && teamPolicy.allows(source.source)
    ? images
    : {}
}
