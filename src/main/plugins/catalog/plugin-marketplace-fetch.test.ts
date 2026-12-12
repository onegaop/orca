import {
  PLUGIN_CATALOG_FILENAME,
  PLUGIN_CATALOG_VERSION
} from '../../../shared/plugins/catalog/plugin-catalog'
import { parsePluginMarketplaceIndex } from './plugin-catalog-index'
import { parsePluginGitSingleRefCommit } from '../installation/plugin-git-ref-resolution'
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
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

// Real fetches spawn Git repeatedly, including on slower Windows CI workers.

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
      { ...source, blobless: true, workingDirectory: root, maxDownloadBytes: 256 * 1024 },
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

    const browserImagesDir = join(root, 'browser-images')
    const browserCache = new PluginImageCache(browserImagesDir)
    const browser = new PluginMarketplaceService({
      pluginsDataDir: join(root, 'browser-data'),
      imageCache: browserCache
    })
    const browserInitial = await browser.addSource(source, 'listing')
    expect(browserInitial.marketplace?.resolvedCommit).toBe(firstCommit)
    expect(await browserCache.get(iconHash)).toBeNull()
    expect((await browser.findPlugin(browserInitial.id, 'sample.valid'))?.images).toBeUndefined()
    const cardRequest = {
      sourceId: browserInitial.id,
      commit: firstCommit,
      pluginKeys: ['sample.valid', 'sample.invalid'],
      scope: 'card' as const
    }
    const browserCards = await browser.loadCatalogImages(cardRequest)
    expect(browserCards['sample.valid']?.icon?.url).toBe(`orca-plugin-image://sha/${iconHash}`)
    expect(browserCards['sample.invalid']).toBeUndefined()
    expect(await browser.loadCatalogImages({ ...cardRequest, scope: 'screenshots' })).toEqual({})
    expect(await browser.loadCatalogImages({ ...cardRequest, commit: 'f'.repeat(40) })).toEqual({})
    await writeFile(join(browserImagesDir, iconHash), 'corrupt')
    await browser.loadCatalogImages(cardRequest)
    expect((await browserCache.get(iconHash))?.bytes).toEqual(png)

    vi.stubEnv('ORCA_TEST_SSH_REPOSITORIES', '{}')
    try {
      const fallback = await browser.refreshListingSource(browserInitial.id)
      expect(fallback).toMatchObject({ stale: true, marketplace: browserInitial.marketplace })
      expect((await browser.listPlugins(false)).map((row) => row.pluginKey)).toEqual([
        'sample.invalid',
        'sample.valid'
      ])
    } finally {
      vi.stubEnv('ORCA_TEST_SSH_REPOSITORIES', JSON.stringify({ '/catalog': repository }))
    }

    const snapshots = join(root, 'data', 'marketplaces', 'snapshots')
    const reusablePath = join(snapshots, `${initial.id}.v3.json`)
    const legacy = JSON.parse(await readFile(reusablePath, 'utf8'))
    delete legacy.reusable
    await writeFile(
      join(snapshots, `${initial.id}.v2.json`),
      JSON.stringify({ ...legacy, schemaVersion: 2 })
    )
    await rm(reusablePath)
    const migrated = new PluginMarketplaceService({
      pluginsDataDir: join(root, 'data'),
      imageCache
    })
    expect(await migrated.refreshSource(initial.id)).toMatchObject({
      stale: false,
      marketplace: { resolvedCommit: firstCommit }
    })
    expect(JSON.parse(await readFile(reusablePath, 'utf8'))).toMatchObject({
      schemaVersion: 3,
      marketplaceCommit: firstCommit,
      reusable: true
    })

    const trace = join(root, 'refresh.trace')
    vi.stubEnv('GIT_TRACE2_EVENT', trace)
    const restarted = new PluginMarketplaceService({
      pluginsDataDir: join(root, 'data'),
      imageCache
    })
    expect(await restarted.refreshSource(initial.id)).toMatchObject({
      stale: false,
      marketplace: { resolvedCommit: firstCommit }
    })
    const gitOperations = async (): Promise<string[][]> =>
      (await readFile(trace, 'utf8'))
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line))
        .filter(({ event }) => event === 'start')
        .map(({ argv }) => argv)
    expect((await gitOperations()).some((argv) => argv.includes('ls-remote'))).toBe(true)
    expect(
      (await gitOperations()).some((argv) => argv.includes('clone') || argv.includes('fetch'))
    ).toBe(false)

    const imagePath = join(root, 'images', iconHash)
    await rm(imagePath)
    expect(await catalog.refreshSource(initial.id)).toMatchObject({ stale: false })
    expect((await imageCache.get(iconHash))?.bytes).toEqual(png)
    await writeFile(imagePath, 'corrupt')
    expect(await catalog.refreshSource(initial.id)).toMatchObject({ stale: false })
    expect((await imageCache.get(iconHash))?.bytes).toEqual(png)

    await rm(trace)
    await writeFile(
      catalogPath,
      JSON.stringify({ catalogVersion: 2, name: 'Changed', owner: 'sample', plugins })
    )
    git('add', 'orca-catalog.json')
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '-m', 'new catalog')
    const changed = await catalog.refreshSource(initial.id)
    expect(changed).toMatchObject({
      stale: false,
      marketplace: { resolvedCommit: git('rev-parse', 'HEAD'), name: 'Changed' }
    })
    expect(await catalog.findPlugin(initial.id, 'sample.valid')).toMatchObject({
      images: { icon: { width: 128, height: 128 } }
    })
    if (supportsFiltering) {
      // The catalog changed, but its verified image bytes were already cached.
      expect(
        (await gitOperations()).filter((argv) => argv.includes('--stdin') && argv.includes('fetch'))
      ).toHaveLength(0)
    }

    const newImage = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAIAAABMXPacAAAAIXRFWHREZXNjcmlwdGlvbgBEaWZmZXJlbnQgaW1hZ2UgYnl0ZXNaSaxPAAAARElEQVR4nO3BAQEAAACAkP6v7ggKAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAYwIAAAWMWdQAAAAAASUVORK5CYII=',
      'base64'
    )
    const newHash = createHash('sha256').update(newImage).digest('hex')
    await writeFile(join(repository, 'preview.png'), newImage)
    plugins[0]!.releases[0]!.images.icon.sha256 = newHash
    await writeFile(
      catalogPath,
      JSON.stringify({ catalogVersion: 2, name: 'Changed image', owner: 'sample', plugins })
    )
    git('add', 'orca-catalog.json', 'preview.png')
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '-m', 'new image')
    const changedImage = await catalog.refreshSource(initial.id)
    expect(changedImage).toMatchObject({
      stale: false,
      marketplace: { resolvedCommit: git('rev-parse', 'HEAD') }
    })
    expect((await imageCache.get(newHash))?.bytes).toEqual(newImage)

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
    expect(failed).toMatchObject({ stale: true, marketplace: changedImage.marketplace })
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

it('reads an orca-catalog.json saved with a UTF-8 BOM', () => {
  const catalog = {
    catalogVersion: PLUGIN_CATALOG_VERSION,
    name: 'Acme',
    owner: 'acme',
    plugins: []
  }
  const bytes = Buffer.from(`\uFEFF${JSON.stringify(catalog)}`)
  expect(parsePluginMarketplaceIndex(PLUGIN_CATALOG_FILENAME, bytes)).toEqual({
    name: 'Acme',
    owner: 'acme',
    plugins: []
  })
})

it('parses ls-remote commits for branches, peeled tags, full refs, and rejects ambiguity', () => {
  const branchSha = 'a'.repeat(40)
  const tagObjectSha = 'b'.repeat(40)
  const peeledSha = 'c'.repeat(40)

  expect(parsePluginGitSingleRefCommit(`${branchSha}\trefs/heads/main\n`, 'main')).toBe(branchSha)
  expect(
    parsePluginGitSingleRefCommit(
      `${tagObjectSha}\trefs/tags/v1.0.0\n${peeledSha}\trefs/tags/v1.0.0^{}\n`,
      'v1.0.0'
    )
  ).toBe(peeledSha)
  expect(
    parsePluginGitSingleRefCommit(
      `${tagObjectSha}\trefs/tags/v1.0.0\n${peeledSha}\trefs/tags/v1.0.0^{}\n`,
      'refs/tags/v1.0.0'
    )
  ).toBe(peeledSha)
  expect(
    parsePluginGitSingleRefCommit(`${branchSha}\trefs/heads/v1\n${peeledSha}\trefs/tags/v1\n`, 'v1')
  ).toBeNull()
  expect(parsePluginGitSingleRefCommit(`${branchSha}\tHEAD\n`, '')).toBe(branchSha)
})
