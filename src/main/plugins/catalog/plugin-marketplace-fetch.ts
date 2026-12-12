import type { PluginImageKind } from '../../../shared/plugins/images/plugin-image-fields'
import { isDeepStrictEqual } from 'node:util'

import { tmpdir } from 'node:os'
import type { PluginMarketplace } from '../../../shared/plugins/catalog/plugin-marketplace'
import type { CatalogGit } from './plugin-catalog-git-blobs'
import { readMarketplaceIndex } from './plugin-catalog-index'
import { loadCatalogFiles, type CatalogLoadState } from './plugin-catalog-image-blobs'
import {
  createCatalogBufferMemo,
  extractCatalogImages,
  type CatalogBlobReader
} from './plugin-catalog-image-extraction'
import { fillMonorepoReleaseImages } from './plugin-catalog-monorepo-images'
import { readPluginGitCommit } from '../installation/plugin-git-repository'
import type {
  PluginMarketplaceCachedSnapshot,
  PluginMarketplaceRegisteredSource
} from './plugin-marketplace-store'
import type { PluginImageCache } from '../media/plugin-image-cache'
import { resolvePluginGitRefCommit } from '../installation/plugin-git-ref-resolution'
import { readCachedCatalogImages } from './plugin-catalog-cached-images'
import { pluginGitFetchesBlobsOnDemand } from './plugin-catalog-fetch-round'
import {
  catalogReads,
  catalogLoadsImagesOnDemand,
  catalogsWithoutSingleImages
} from './plugin-catalog-read-state'

// Why its own cap: a catalog repository may hold far more than one plugin, and only its index is read.
const MARKETPLACE_DOWNLOAD_MAX_BYTES = 512 * 1024 * 1024
export type PluginMarketplaceFetchResult = {
  marketplaceCommit: string
  marketplace: PluginMarketplace
  /** Catalog images whose bytes matched their declared hash, size and format. */
  images?: Buffer[]
  reusable?: boolean
  previewsDeferred?: boolean
}

type MarketplaceFetchOptions = {
  cachedSnapshot?: PluginMarketplaceCachedSnapshot | null
  imageCache?: PluginImageCache | null
}

/** System Git retains private-repo SSH agent and credential-helper support. */
export async function fetchPluginMarketplace(
  source: PluginMarketplaceRegisteredSource,
  snapshotOrOptions: PluginMarketplaceCachedSnapshot | MarketplaceFetchOptions | null = null,
  imageCache: PluginImageCache | null = null,
  mode: 'eager' | 'listing' = 'eager'
): Promise<PluginMarketplaceFetchResult> {
  const optionsForm = snapshotOrOptions !== null && !('schemaVersion' in snapshotOrOptions)
  const snapshot = optionsForm ? (snapshotOrOptions.cachedSnapshot ?? null) : snapshotOrOptions
  const cache = optionsForm ? (snapshotOrOptions.imageCache ?? null) : imageCache
  const previous =
    snapshot?.sourceId === source.id &&
    snapshot.source.url === source.source.url &&
    snapshot.source.ref === source.source.ref
      ? snapshot
      : null
  const url = source.source.url
  // Old snapshots can be reused only if their exact source/ref still resolves to that commit.
  if (previous?.schemaVersion === 2 && optionsForm) {
    const resolved = await resolvePluginGitRefCommit(source.source)
    if (resolved === previous.marketplaceCommit) {
      const canLoad = catalogLoadsImagesOnDemand(url, resolved)
      if (
        canLoad === true ||
        (await readCachedCatalogImages(previous.marketplace, cache)).complete ||
        (canLoad === undefined && (await pluginGitFetchesBlobsOnDemand(url)))
      ) {
        return { marketplaceCommit: resolved, marketplace: previous.marketplace }
      }
    }
  }
  let reusable: { snapshot: PluginMarketplaceCachedSnapshot; blobs: Map<string, Buffer> } | null =
    null
  if (
    previous?.schemaVersion === 3 &&
    (previous.reusable || (mode === 'listing' && previous.previewsDeferred))
  ) {
    const resolved = await resolvePluginGitRefCommit(source.source)
    if (resolved === previous.marketplaceCommit) {
      if (mode === 'listing') {
        return {
          marketplaceCommit: resolved,
          marketplace: previous.marketplace,
          reusable: previous.reusable,
          previewsDeferred: previous.previewsDeferred
        }
      }
      const cached = await readCachedCatalogImages(previous.marketplace, cache)
      if (cached.complete) {
        return {
          marketplaceCommit: resolved,
          marketplace: previous.marketplace,
          reusable: true
        }
      }
      reusable = { snapshot: previous, blobs: cached.blobs }
    }
  }

  let readBlobless = false
  const blobless =
    !catalogsWithoutSingleImages.has(url) &&
    (mode === 'listing' || (await pluginGitFetchesBlobsOnDemand(url)))
  const { commit, value } = await readMarketplaceGit(
    source.source,
    source.source.ref,
    async (git) => {
      readBlobless = git.fetchBlobs !== undefined
      const repair = reusable?.snapshot.marketplaceCommit === git.commit ? reusable : null
      if (mode === 'listing') {
        return { marketplace: await readMarketplaceIndex(git), previewsDeferred: true }
      }
      const marketplace = repair?.snapshot.marketplace ?? (await readMarketplaceIndex(git))
      const blobs =
        repair?.blobs ??
        (await readCachedCatalogImages(marketplace, cache, previous?.marketplace)).blobs
      return readMarketplaceImages(git, source.source.url, marketplace, blobs, {
        repair: repair !== null
      })
    },
    blobless
  )
  catalogReads.set(url, { commit, blobless: readBlobless })
  return { marketplaceCommit: commit, ...value }
}

export async function readMarketplaceGit<T>(
  source: PluginMarketplaceRegisteredSource['source'],
  ref: string,
  run: (git: CatalogGit) => Promise<T>,
  blobless = true
): Promise<{ commit: string; value: T }> {
  return readPluginGitCommit(
    {
      url: source.url,
      ref,
      workingDirectory: tmpdir(),
      maxDownloadBytes: MARKETPLACE_DOWNLOAD_MAX_BYTES,
      // Large private catalogs also need partial reads when listing only the index.
      blobless
    },
    (repository, commit, blobFetcher) =>
      run({ repository, commit, fetchBlobs: blobFetcher?.fetchObjects })
  )
}

export async function readMarketplaceImages(
  git: CatalogGit,
  catalogUrl: string,
  index: PluginMarketplace,
  cached: ReadonlyMap<string, Buffer>,
  { repair = false, slots }: { repair?: boolean; slots?: ReadonlySet<PluginImageKind> } = {}
): Promise<Omit<PluginMarketplaceFetchResult, 'marketplaceCommit'>> {
  const loaded: CatalogLoadState = {
    files: new Map(),
    listed: new Map(),
    failed: new Set(),
    memo: createCatalogBufferMemo(),
    cached
  }
  const batched = await extractBatchedMarketplaceImages(
    index,
    git,
    repair ? undefined : catalogUrl,
    loaded,
    slots
  )
  const reused = new Set(cached.values())
  if (
    repair &&
    (!batched || loaded.failed.size > 0 || !isDeepStrictEqual(batched.marketplace, index))
  ) {
    throw new Error('marketplace cached images could not be restored')
  }
  if (batched) {
    return {
      marketplace: batched.marketplace,
      images: batched.images.filter((image) => !reused.has(image)),
      reusable: loaded.failed.size === 0
    }
  }
  const { files, failed, memo } = loaded
  // Past the retained cap, read the rest one at a time, handing out each loaded file once so only what extraction keeps stays alive.
  // Only retry local reads here, so a large catalog cannot start a network fetch per image.
  const localGit = { ...git, fetchBlobs: undefined }
  const readBlob: CatalogBlobReader = async (path, maxBytes) => {
    const file = failed.has(path) ? undefined : files.get(path)
    files.delete(path)
    if (file === null || (file && file.size > maxBytes)) {
      return null
    }
    if (file?.bytes) {
      return file.bytes
    }
    const single: CatalogLoadState = { ...loaded, files: new Map(), failed: new Set() }
    await loadCatalogFiles(localGit, new Map([[path, maxBytes]]), single)
    if (single.failed.has(path)) {
      failed.add(path)
    } else {
      failed.delete(path)
    }
    return single.files.get(path)?.bytes ?? null
  }
  const extracted = await extractCatalogImages(
    index,
    readBlob,
    (entry, read, remainingBudget) =>
      fillMonorepoReleaseImages(entry, catalogUrl, read, memo, remainingBudget, slots),
    memo
  )
  return {
    ...extracted,
    images: extracted.images.filter((image) => !reused.has(image)),
    reusable: failed.size === 0
  }
}

async function extractBatchedMarketplaceImages(
  index: PluginMarketplace,
  git: CatalogGit,
  catalogUrl: string | undefined,
  state: CatalogLoadState,
  slots?: ReadonlySet<PluginImageKind>
): Promise<{ marketplace: PluginMarketplace; images: Buffer[] } | null> {
  // Rerun extraction until every file it asks for is loaded, so each round's misses share a few Git calls.
  for (;;) {
    const missing = new Map<string, number>()
    const readBlob = async (path: string, maxBytes: number): Promise<Buffer | null> => {
      const file = state.files.get(path)
      if (file === undefined || (file && !file.bytes && file.size <= maxBytes)) {
        missing.set(path, Math.max(missing.get(path) ?? 0, maxBytes))
        return null
      }
      return file?.bytes && file.size <= maxBytes ? file.bytes : null
    }
    const extracted = await extractCatalogImages(
      index,
      readBlob,
      catalogUrl
        ? (entry, read, remainingBudget) =>
            fillMonorepoReleaseImages(entry, catalogUrl, read, state.memo, remainingBudget, slots)
        : undefined,
      state.memo
    )
    if (missing.size === 0) {
      return extracted
    }
    if (!(await loadCatalogFiles(git, missing, state))) {
      return null
    }
  }
}
