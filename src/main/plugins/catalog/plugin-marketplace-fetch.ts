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
import {
  PluginGitBlobRequestUnsupportedError,
  readPluginGitCommit
} from '../installation/plugin-git-repository'
import type {
  PluginMarketplaceCachedSnapshot,
  PluginMarketplaceRegisteredSource
} from './plugin-marketplace-store'
import type { PluginImageCache } from '../media/plugin-image-cache'
import { resolvePluginGitSource } from '../installation/plugin-git-ref-resolution'
import { readCachedCatalogImages } from './plugin-catalog-cached-images'
import { PLUGIN_COMMIT_PATTERN } from '../../../shared/plugins/installation/plugin-install-lockfile'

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

/** System Git retains private-repo SSH agent and credential-helper support. */
export async function fetchPluginMarketplace(
  source: PluginMarketplaceRegisteredSource,
  snapshot: PluginMarketplaceCachedSnapshot | null = null,
  cache: PluginImageCache | null = null,
  mode: 'eager' | 'listing' = 'eager'
): Promise<PluginMarketplaceFetchResult> {
  const previous =
    snapshot?.sourceId === source.id &&
    snapshot.source.url === source.source.url &&
    snapshot.source.ref === source.source.ref
      ? snapshot
      : null
  const cached =
    previous && mode === 'eager' ? await readCachedCatalogImages(previous.marketplace, cache) : null
  let reusable: PluginMarketplaceCachedSnapshot | null = null
  if (
    previous?.schemaVersion === 3 &&
    (previous.reusable || (mode === 'listing' && previous.previewsDeferred))
  ) {
    const resolved = PLUGIN_COMMIT_PATTERN.test(source.source.ref)
      ? { ok: true as const, commit: source.source.ref }
      : await resolvePluginGitSource({ ...source.source, branchFirst: true })
    if (resolved.ok && resolved.commit === previous.marketplaceCommit) {
      if (mode === 'listing') {
        return {
          marketplaceCommit: resolved.commit,
          marketplace: previous.marketplace,
          reusable: previous.reusable,
          previewsDeferred: previous.previewsDeferred
        }
      }
      if (cached?.complete) {
        return {
          marketplaceCommit: resolved.commit,
          marketplace: previous.marketplace,
          reusable: true
        }
      }
      reusable = previous
    }
  }

  const { commit, value } = await readMarketplaceGit(
    source.source,
    source.source.ref,
    async (git) => {
      const index = reusable?.marketplaceCommit === git.commit ? reusable.marketplace : undefined
      if (mode === 'listing') {
        return { marketplace: await readMarketplaceIndex(git), previewsDeferred: true }
      }
      return readMarketplaceImages(
        git,
        source.source.url,
        index ?? (await readMarketplaceIndex(git)),
        cached?.blobs ?? new Map(),
        { repair: Boolean(index) }
      )
    }
  )
  return { marketplaceCommit: commit, ...value }
}

export function readMarketplaceGit<T>(
  source: PluginMarketplaceRegisteredSource['source'],
  ref: string,
  run: (git: CatalogGit) => Promise<T>
): Promise<{ commit: string; value: T }> {
  const read = (pinnedRef: string, filterBlobs: boolean) =>
    readPluginGitCommit(
      {
        url: source.url,
        ref: pinnedRef,
        workingDirectory: tmpdir(),
        maxDownloadBytes: MARKETPLACE_DOWNLOAD_MAX_BYTES,
        filterBlobs
      },
      (repository, commit, fetchBlobs) => run({ repository, commit, fetchBlobs })
    )
  return read(ref, true).catch((error: unknown) => {
    if (error instanceof PluginGitBlobRequestUnsupportedError) {
      return read(error.commit, false)
    }
    throw error
  })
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
