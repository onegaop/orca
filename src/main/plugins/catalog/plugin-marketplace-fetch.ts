import { tmpdir } from 'node:os'
import {
  PLUGIN_MARKETPLACE_FILENAME,
  pluginMarketplaceSchema,
  type PluginMarketplace
} from '../../../shared/plugins/catalog/plugin-marketplace'
import {
  PLUGIN_CATALOG_FILENAME,
  pluginCatalogSchema,
  pluginCatalogVersionError
} from '../../../shared/plugins/catalog/plugin-catalog'
import { formatPluginSchemaIssues } from '../../../shared/plugins/manifest/plugin-schema-issues'
import {
  catalogTreeObjects,
  prepareCatalogBlobs,
  readCatalogGit,
  type CatalogGit
} from './plugin-catalog-git-blobs'
import {
  createCatalogBufferMemo,
  extractCatalogImages,
  type CatalogBlobReader,
  type CatalogBufferMemo
} from './plugin-catalog-image-extraction'
import { fillMonorepoReleaseImages } from './plugin-catalog-monorepo-images'
import {
  PluginGitBlobRequestUnsupportedError,
  readPluginGitCommit
} from '../installation/plugin-git-repository'
import { readPluginGitBatchBlobs, type PluginGitTreeEntry } from '../installation/plugin-git-tree'
import type { PluginMarketplaceRegisteredSource } from './plugin-marketplace-store'

const MARKETPLACE_INDEX_MAX_BYTES = 16 * 1024 * 1024
// Why its own cap: a catalog repository may hold far more than one plugin, and only its index is read.
const MARKETPLACE_DOWNLOAD_MAX_BYTES = 512 * 1024 * 1024
// Extraction's 64 MiB image budget plus one round of reads that budget later refuses; past it, read sequentially.
const CATALOG_BLOB_CACHE_MAX_BYTES = 96 * 1024 * 1024
// One cat-file batch per round; extraction spends its budget between rounds, like sequential reads.
const CATALOG_BLOB_ROUND_MAX_BYTES = 32 * 1024 * 1024

export type PluginMarketplaceFetchResult = {
  marketplaceCommit: string
  marketplace: PluginMarketplace
  /** Catalog images whose bytes matched their declared hash, size and format. */
  images?: Buffer[]
}

/** System Git retains private-repo SSH agent and credential-helper support. */
export async function fetchPluginMarketplace(
  source: PluginMarketplaceRegisteredSource
): Promise<PluginMarketplaceFetchResult> {
  const read = (ref: string, filterBlobs: boolean) =>
    readPluginGitCommit(
      {
        url: source.source.url,
        ref,
        workingDirectory: tmpdir(),
        maxDownloadBytes: MARKETPLACE_DOWNLOAD_MAX_BYTES,
        filterBlobs
      },
      (repository, commit, fetchBlobs) =>
        readMarketplaceAtCommit({ repository, commit, fetchBlobs }, source.source.url)
    )
  const { commit, value } = await read(source.source.ref, true).catch((error: unknown) => {
    if (error instanceof PluginGitBlobRequestUnsupportedError) {
      return read(error.commit, false)
    }
    throw error
  })
  return { marketplaceCommit: commit, marketplace: value.marketplace, images: value.images }
}

/** Prefers orca-catalog.json; repositories that publish the frozen v1 file still load. */
async function readMarketplaceAtCommit(
  git: CatalogGit,
  catalogUrl: string
): Promise<{ marketplace: PluginMarketplace; images: Buffer[] }> {
  const blobs = await catalogTreeObjects(git, [
    PLUGIN_CATALOG_FILENAME,
    PLUGIN_MARKETPLACE_FILENAME
  ])
  const filename = blobs.has(PLUGIN_CATALOG_FILENAME)
    ? PLUGIN_CATALOG_FILENAME
    : PLUGIN_MARKETPLACE_FILENAME
  const object = blobs.get(filename)
  if (!object) {
    throw new Error(`${PLUGIN_MARKETPLACE_FILENAME} not found`)
  }
  const size = (await prepareCatalogBlobs(git, [object], MARKETPLACE_INDEX_MAX_BYTES)).get(object)
  if (size === undefined) {
    throw new Error(`${filename} could not be read`)
  }
  if (size > MARKETPLACE_INDEX_MAX_BYTES) {
    throw new Error(`${filename} exceeds its size limit`)
  }
  const bytes = await readCatalogGit(git, ['cat-file', 'blob', object], MARKETPLACE_INDEX_MAX_BYTES)
  const index = parsePluginMarketplaceIndex(filename, bytes)
  const loaded: CatalogLoadState = {
    files: new Map(),
    listed: new Map(),
    failed: new Set(),
    memo: createCatalogBufferMemo()
  }
  const batched = await extractBatchedMarketplaceImages(index, git, catalogUrl, loaded)
  if (batched) {
    return batched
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
    return single.files.get(path)?.bytes ?? null
  }
  return extractCatalogImages(
    index,
    readBlob,
    (entry, read, remainingBudget) =>
      fillMonorepoReleaseImages(entry, catalogUrl, read, memo, remainingBudget),
    memo
  )
}

type CatalogLoadState = {
  files: Map<string, CatalogFile>
  listed: Map<string, ListedBlob>
  /** Paths whose Git listing or read failed; batched passes treat them as absent. */
  failed: Set<string>
  memo: CatalogBufferMemo
}

async function extractBatchedMarketplaceImages(
  index: PluginMarketplace,
  git: CatalogGit,
  catalogUrl: string,
  state: CatalogLoadState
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
      (entry, read, remainingBudget) =>
        fillMonorepoReleaseImages(entry, catalogUrl, read, state.memo, remainingBudget),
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

/** A regular file's size and, when it fit the largest requested limit, its bytes; null when absent. */
type CatalogFile = { size: number; bytes: Buffer | null } | null
type ListedBlob = { object: string; size: number } | null

// Keep each ls-tree argv well under the Windows command-line limit.
const LS_TREE_PATH_CHUNK_CHARS = 16 * 1024

/** Loads files from the catalog commit, refusing to read any larger than its requested limit.
 *  Paths past the round's byte cap stay unlisted and unloaded so the next extraction pass asks again
 *  with its remaining image budget. False once retaining another file would pass the retained cap. */
async function loadCatalogFiles(
  git: CatalogGit,
  requests: ReadonlyMap<string, number>,
  { files, listed, failed }: CatalogLoadState
): Promise<boolean> {
  let retainedBytes = 0
  for (const file of files.values()) {
    retainedBytes += file?.bytes?.byteLength ?? 0
  }
  const reads: Extract<PluginGitTreeEntry, { kind: 'blob' }>[] = []
  const paths: string[] = []
  let requestedBytes = 0
  for (const [path, limit] of requests) {
    if (requestedBytes + limit > CATALOG_BLOB_ROUND_MAX_BYTES && paths.length > 0) {
      break
    }
    paths.push(path)
    requestedBytes += limit
  }
  // List in request order only until the round fills, so paths past it wait for a later pass.
  for (const chunk of chunkByLength(paths, LS_TREE_PATH_CHUNK_CHARS)) {
    const unlisted = chunk.filter((path) => !listed.has(path))
    if (unlisted.length > 0) {
      const maxBytes = unlisted.reduce((total, path) => total + requests.get(path)!, 0)
      await listCatalogPaths(git, unlisted, maxBytes, listed, failed)
    }
    for (const path of chunk) {
      const found = listed.get(path)
      if (found && found.size > requests.get(path)!) {
        files.set(path, { size: found.size, bytes: null })
        continue
      }
      if (!found) {
        files.set(path, null)
        continue
      }
      if (retainedBytes + found.size > CATALOG_BLOB_CACHE_MAX_BYTES) {
        // Sequential reads keep only what extraction holds, so a catalog this large still loads.
        return false
      }
      retainedBytes += found.size
      reads.push({ kind: 'blob', path, object: found.object, size: found.size, executable: false })
    }
  }
  return readCatalogRound(git, reads, files, failed)
}

async function listCatalogPaths(
  git: CatalogGit,
  paths: string[],
  maxBytes: number,
  listed: Map<string, ListedBlob>,
  failed: Set<string>
): Promise<void> {
  try {
    const objects = await catalogTreeObjects(git, paths)
    const sizes = await prepareCatalogBlobs(git, [...new Set(objects.values())], maxBytes)
    for (const path of paths) {
      const object = objects.get(gitTreePath(path))
      const size = object ? sizes.get(object) : undefined
      listed.set(path, object && size !== undefined ? { object, size } : null)
    }
  } catch {
    for (const path of paths) {
      failed.add(path)
    }
  }
}

async function readCatalogRound(
  git: CatalogGit,
  reads: Extract<PluginGitTreeEntry, { kind: 'blob' }>[],
  files: Map<string, CatalogFile>,
  failed: Set<string>
): Promise<true> {
  if (reads.length === 0) {
    return true
  }
  try {
    const objects = [...new Map(reads.map((read) => [read.object, read])).values()]
    const batch = await readCatalogGit(
      git,
      ['cat-file', '--batch'],
      objects.reduce((total, read) => total + read.size + 128, 0),
      objects.map((read) => `${read.object}\n`).join('')
    )
    const contents = readPluginGitBatchBlobs(batch, objects)
    for (const read of reads) {
      files.set(read.path, { size: read.size, bytes: contents.get(read.object) ?? null })
    }
  } catch {
    for (const read of reads) {
      files.set(read.path, null)
      failed.add(read.path)
    }
  }
  return true
}

function chunkByLength(paths: string[], maxChars: number): string[][] {
  const chunks: string[][] = []
  let chars = maxChars
  for (const path of paths) {
    if (chars + path.length > maxChars) {
      chunks.push([])
      chars = 0
    }
    chunks.at(-1)!.push(path)
    chars += path.length + 1
  }
  return chunks
}

/** Git for Windows accepts either separator in a pathspec but always lists `/`. */
function gitTreePath(path: string): string {
  return process.platform === 'win32' ? path.replaceAll('\\', '/') : path
}

export function parsePluginMarketplaceIndex(filename: string, bytes: Buffer): PluginMarketplace {
  let raw: unknown
  try {
    raw = JSON.parse(bytes.toString('utf8'))
  } catch (error) {
    throw new Error(
      `invalid ${filename}: ${error instanceof Error ? error.message : String(error)}`
    )
  }
  if (filename === PLUGIN_CATALOG_FILENAME) {
    const tooNew = pluginCatalogVersionError(raw)
    if (tooNew) {
      throw new Error(`${filename} ${tooNew}`)
    }
    const parsed = pluginCatalogSchema.safeParse(raw)
    if (!parsed.success) {
      throw new Error(`invalid ${filename}: ${formatPluginSchemaIssues(parsed.error.issues, raw)}`)
    }
    const { name, owner, plugins } = parsed.data
    return { name, owner, plugins }
  }
  const parsed = pluginMarketplaceSchema.safeParse(raw)
  if (!parsed.success) {
    throw new Error(`invalid ${filename}: ${formatPluginSchemaIssues(parsed.error.issues, raw)}`)
  }
  return parsed.data
}
