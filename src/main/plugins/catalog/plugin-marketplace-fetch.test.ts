import { execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { readPluginGitCommit } from '../installation/plugin-git-repository'
import { PluginImageCache } from '../media/plugin-image-cache'
import { PluginMarketplaceService } from './plugin-marketplace-service'

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAIAAABMXPacAAAARElEQVR4nO3BAQEAAACAkP6v7ggKAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAYwIAAAWMWdQAAAAAASUVORK5CYII=',
  'base64'
)
const iconHash = createHash('sha256').update(png).digest('hex')
const invalidHash = 'd'.repeat(64)
const source = { kind: 'git', url: 'ssh://git@catalog.test/catalog', ref: 'main' } as const

it('refreshes a pinned catalog with verified preview bytes and leaves unrelated blobs on the server', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orca-catalog-selective-fetch-'))
  const repository = join(root, 'origin')
  const git = (...args: string[]): string =>
    execFileSync('git', args, { cwd: repository, encoding: 'utf8' }).trim()
  const shim = join(__dirname, 'plugin-private-marketplace-ssh-shim.cjs')
  vi.stubEnv(
    'GIT_SSH_COMMAND',
    `"${process.execPath.replaceAll('\\', '/')}" "${shim.replaceAll('\\', '/')}"`
  )
  vi.stubEnv('GIT_SSH_VARIANT', 'simple')
  vi.stubEnv('ORCA_TEST_SSH_REPOSITORIES', JSON.stringify({ '/catalog': repository }))
  try {
    await mkdir(repository)
    git('init')
    git('symbolic-ref', 'HEAD', 'refs/heads/main')
    git('config', 'uploadpack.allowFilter', 'true')
    git('config', 'uploadpack.allowAnySHA1InWant', 'true')
    await writeFile(join(repository, 'unrelated.bin'), randomBytes(512 * 1024))
    await writeFile(join(repository, 'preview.png'), png)
    const plugins = [iconHash, invalidHash].map((sha256, index) => ({
      id: index === 0 ? 'sample.valid' : 'sample.invalid',
      source,
      releases: [
        {
          version: '1.0.0',
          commit: 'a'.repeat(40),
          contentHash: 'b'.repeat(64),
          execution: 'data',
          minimumOrca: '1.0.0',
          images: {
            icon: { path: 'preview.png', sha256, alt: 'Preview', width: 128, height: 128 }
          }
        }
      ]
    }))
    const catalogPath = join(repository, 'orca-catalog.json')
    await writeFile(
      catalogPath,
      JSON.stringify({ catalogVersion: 2, name: 'Sample', owner: 'sample', plugins })
    )
    git('add', '.')
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '-m', 'catalog')
    const firstCommit = git('rev-parse', 'HEAD')
    const unrelated = git('rev-parse', 'HEAD:unrelated.bin')

    const [, major, minor] = /^git version (\d+)\.(\d+)/.exec(git('version')) ?? []
    const smallDownload = readPluginGitCommit(
      { ...source, filterBlobs: true, workingDirectory: root, maxDownloadBytes: 256 * 1024 },
      async (directory, commit) => {
        expect(commit).toBe(firstCommit)
        const local = execFileSync('git', ['cat-file', '--batch-check'], {
          cwd: directory,
          input: `${unrelated}\n`,
          encoding: 'utf8',
          env: { ...process.env, GIT_ALLOW_PROTOCOL: '', GIT_NO_LAZY_FETCH: '0' }
        })
        expect(local.trim()).toBe(`${unrelated} missing`)
      }
    )
    const supportsFiltering = Number(major) > 2 || (Number(major) === 2 && Number(minor) >= 29)
    await (supportsFiltering
      ? smallDownload
      : expect(smallDownload).rejects.toThrow('exceeds the download size limit'))

    const imageCache = new PluginImageCache(join(root, 'images'))
    const catalog = new PluginMarketplaceService({ pluginsDataDir: join(root, 'data'), imageCache })
    const initial = await catalog.addSource(source)
    expect(initial).toMatchObject({
      official: false,
      stale: false,
      marketplace: { resolvedCommit: firstCommit }
    })
    expect(await catalog.findPlugin(initial.id, 'sample.valid')).toMatchObject({
      release: { version: '1.0.0', commit: 'a'.repeat(40) },
      images: { icon: { width: 128, height: 128 } }
    })
    expect((await imageCache.get(iconHash))?.bytes).toEqual(png)
    expect((await catalog.findPlugin(initial.id, 'sample.invalid'))?.images).toBeUndefined()

    await writeFile(catalogPath, 'invalid catalog')
    git('add', 'orca-catalog.json')
    git(
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.test',
      'commit',
      '-m',
      'broken catalog'
    )
    const failed = await catalog.refreshSource(initial.id)
    expect(failed).toMatchObject({ stale: true, marketplace: initial.marketplace })
    expect(await catalog.addSource({ ...source, ref: firstCommit })).toMatchObject({
      stale: false,
      marketplace: { resolvedCommit: firstCommit }
    })

    git('config', 'uploadpack.allowAnySHA1InWant', 'false')
    await writeFile(
      catalogPath,
      JSON.stringify({ catalogVersion: 2, name: 'No previews', owner: 'sample', plugins: [] })
    )
    git('add', 'orca-catalog.json')
    git(
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.test',
      'commit',
      '-m',
      'empty catalog'
    )
    const emptyHead = git('rev-parse', 'HEAD')
    const fresh = await catalog.refreshSource(initial.id)
    expect(fresh).toMatchObject({
      stale: false,
      marketplace: { resolvedCommit: emptyHead, name: 'No previews' }
    })
    git('config', 'uploadpack.allowFilter', 'false')
    git('rm', 'orca-catalog.json')
    await writeFile(
      join(repository, 'orca-marketplace.json'),
      JSON.stringify({ name: 'Legacy', owner: 'sample', plugins: [] })
    )
    git('add', 'orca-marketplace.json')
    git(
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.test',
      'commit',
      '-m',
      'legacy catalog'
    )
    expect(await catalog.refreshSource(initial.id)).toMatchObject({
      stale: false,
      marketplace: { resolvedCommit: git('rev-parse', 'HEAD'), name: 'Legacy' }
    })
  } finally {
    vi.unstubAllEnvs()
    await rm(root, { recursive: true, force: true })
  }
}, 30_000)
