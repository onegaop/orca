import {
  catalogTreeObjects,
  prepareCatalogBlobs,
  readCatalogGit,
  type CatalogGit
} from './plugin-catalog-git-blobs'
import type { CatalogBufferMemo } from './plugin-catalog-image-extraction'
import { PluginGitBlobRequestUnsupportedError } from '../installation/plugin-git-repository'
import { readPluginGitBatchBlobs, type PluginGitTreeEntry } from '../installation/plugin-git-tree'

// Extraction's 64 MiB image budget plus one round of reads that budget later refuses; past it, read sequentially.
const CATALOG_BLOB_CACHE_MAX_BYTES = 96 * 1024 * 1024
// One cat-file batch per round; extraction spends its budget between rounds, like sequential reads.
const CATALOG_BLOB_ROUND_MAX_BYTES = 32 * 1024 * 1024

export type CatalogLoadState = {
  files: Map<string, CatalogFile>
  listed: Map<string, ListedBlob>
  /** Paths whose Git listing or read failed; batched passes treat them as absent. */
  failed: Set<string>
  memo: CatalogBufferMemo
  cached: ReadonlyMap<string, Buffer>
}

/** A regular file's size and, when it fit the largest requested limit, its bytes; null when absent. */
type CatalogFile = { size: number; bytes: Buffer | null } | null
type ListedBlob = { object: string; size: number } | null

// Keep each ls-tree argv well under the Windows command-line limit.
const LS_TREE_PATH_CHUNK_CHARS = 16 * 1024

/** Loads files from the catalog commit, refusing to read any larger than its requested limit.
 *  Paths past the round's byte cap stay unlisted and unloaded so the next extraction pass asks again
 *  with its remaining image budget. False once retaining another file would pass the retained cap. */
export async function loadCatalogFiles(
  git: CatalogGit,
  requests: ReadonlyMap<string, number>,
  { files, listed, failed, cached }: CatalogLoadState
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
      await listCatalogPaths(git, unlisted, maxBytes, listed, failed, cached)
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
      const bytes = cached.get(found.object)
      if (bytes) {
        files.set(path, { size: found.size, bytes })
        continue
      }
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
  failed: Set<string>,
  cached: ReadonlyMap<string, Buffer>
): Promise<void> {
  try {
    const objects = await catalogTreeObjects(git, paths)
    const missing = [...new Set(objects.values())].filter((object) => !cached.has(object))
    let limited = false
    const sizes = await prepareCatalogBlobs(git, missing, maxBytes, () => {
      limited = true
    })
    for (const path of paths) {
      const object = objects.get(gitTreePath(path))
      const size = object ? (cached.get(object)?.length ?? sizes.get(object)) : undefined
      if (!limited && object && size === undefined) {
        failed.add(path)
      }
      listed.set(path, object && size !== undefined ? { object, size } : null)
    }
  } catch (error) {
    if (error instanceof PluginGitBlobRequestUnsupportedError) {
      throw error
    }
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
