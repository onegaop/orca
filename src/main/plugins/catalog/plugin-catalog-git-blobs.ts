import { gitExecFileAsyncBuffer } from '../../git/command-runner/git-exec-file'
import {
  PluginGitDownloadLimitError,
  type PluginGitObjectFetcher
} from '../installation/plugin-git-repository'

const MARKETPLACE_GIT_TIMEOUT_MS = 120_000
// A pack can be larger than its blobs due to compression and object metadata.
const CATALOG_PACK_OVERHEAD_BYTES = 1024 * 1024

export type CatalogGit = {
  repository: string
  commit: string
  fetchBlobs?: PluginGitObjectFetcher['fetchObjects']
}

export async function readCatalogGit(
  git: CatalogGit,
  args: string[],
  maxBuffer: number,
  stdin?: string
): Promise<Buffer> {
  const { stdout } = await gitExecFileAsyncBuffer(args, {
    cwd: git.repository,
    timeout: MARKETPLACE_GIT_TIMEOUT_MS,
    // Local reads must never negotiate objects outside the bounded downloader.
    env: { ...process.env, GIT_ALLOW_PROTOCOL: '', GIT_NO_LAZY_FETCH: '1' },
    maxBuffer,
    stdin
  })
  return stdout
}

export async function catalogTreeObjects(
  git: CatalogGit,
  paths: string[]
): Promise<Map<string, string>> {
  const listing = await readCatalogGit(
    git,
    ['--literal-pathspecs', 'ls-tree', '-z', git.commit, '--', ...paths],
    paths.length * 4 * 1024
  )
  const objects = new Map<string, string>()
  for (const record of listing.toString('utf8').split('\0')) {
    const match = /^100(?:644|755) blob ([0-9a-f]{40})\t(.+)$/s.exec(record)
    if (match) {
      objects.set(match[2]!, match[1]!)
    }
  }
  return objects
}

async function catalogBlobSizes(git: CatalogGit, objects: string[]): Promise<Map<string, number>> {
  const sizes = new Map<string, number>()
  if (objects.length === 0) {
    return sizes
  }
  const result = await readCatalogGit(
    git,
    ['cat-file', '--batch-check'],
    objects.length * 128,
    `${objects.join('\n')}\n`
  )
  for (const line of result.toString('utf8').split('\n')) {
    const match = /^([0-9a-f]{40}) blob ([0-9]+)$/.exec(line)
    if (match) {
      sizes.set(match[1]!, Number(match[2]))
    }
  }
  return sizes
}

export async function prepareCatalogBlobs(
  git: CatalogGit,
  objects: string[],
  maxBytes: number,
  onDownloadLimit?: () => void
): Promise<Map<string, number>> {
  const sizes = await catalogBlobSizes(git, objects)
  const missing = objects.filter((object) => !sizes.has(object))
  if (git.fetchBlobs && missing.length > 0) {
    try {
      await git.fetchBlobs(missing, maxBytes + CATALOG_PACK_OVERHEAD_BYTES)
    } catch (error) {
      if (!(error instanceof PluginGitDownloadLimitError) || !onDownloadLimit) {
        throw error
      }
      onDownloadLimit()
    }
    for (const [object, size] of await catalogBlobSizes(git, missing)) {
      sizes.set(object, size)
    }
  }
  return sizes
}
