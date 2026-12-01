import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { createGlobalSettingsFixture } from '../../../shared/settings/global-settings-test-fixture'
import { removeTempDirs } from '../../../shared/testing/remove-temp-dirs.test-support'
import { gitExecFileAsync } from '../../git/command-runner/git-exec-file'
import { applyPluginConsent } from '../activation/plugin-enablement'
import { PluginService } from '../plugin-service'
import { GitPluginUpdater } from './git-plugin-updater'
import { installPluginFromGit, rollbackInstalledPlugin } from './plugin-install'
import { readPluginLockfile } from './plugin-install-lockfile-store'

const pluginKey = 'samples.demo'
const url = 'ssh://git@fixtures.test/samples/demo'
const hostVersion = '1.4.0'
const roots: string[] = []
const services: PluginService[] = []

afterEach(async () => {
  vi.unstubAllEnvs()
  await Promise.all(services.splice(0).map((service) => service.dispose()))
  await removeTempDirs(roots.splice(0))
})

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'orca-git-plugin-updater-'))
  roots.push(root)
  const repository = join(root, 'repository')
  await mkdir(repository)
  const git = async (...args: string[]) =>
    (await gitExecFileAsync(args, { cwd: repository })).stdout.trim()
  await git('init', '--quiet')
  await git('symbolic-ref', 'HEAD', 'refs/heads/main')
  const shim = join(__dirname, '..', 'catalog', 'plugin-private-marketplace-ssh-shim.cjs')
  vi.stubEnv(
    'GIT_SSH_COMMAND',
    `"${process.execPath.replaceAll('\\', '/')}" "${shim.replaceAll('\\', '/')}"`
  )
  vi.stubEnv('GIT_SSH_VARIANT', 'simple')
  const connect = () =>
    vi.stubEnv('ORCA_TEST_SSH_REPOSITORIES', JSON.stringify({ '/samples/demo': repository }))
  connect()
  const userDataPath = join(root, 'profile')
  const pluginsDir = join(userDataPath, 'plugins')
  let settings = createGlobalSettingsFixture()
  const store = {
    getSettings: () => settings,
    updateSettings: (patch: Partial<typeof settings>) => {
      settings = { ...settings, ...patch }
      return settings
    }
  }
  const service = new PluginService({
    userDataPath,
    hostVersion,
    isPluginSystemEnabled: () => true,
    getDisabledPlugins: () => settings.disabledPlugins ?? [],
    getPluginConsents: () => settings.pluginConsents ?? {},
    getDevPluginPaths: () => []
  })
  services.push(service)
  const approve = (key: string, reviewedFingerprint: string) =>
    applyPluginConsent({
      store,
      pluginService: service,
      pluginKey: key,
      reviewedFingerprint,
      decision: 'approve',
      preserveDisabled: true
    })
  const updater = new GitPluginUpdater(service, approve)
  const check = () => updater.run({ action: 'check', pluginKey })
  const preview = async () => {
    const result = await check()
    if (result.status !== 'available') {
      throw new Error(`Expected an update, got ${JSON.stringify(result)}`)
    }
    return result
  }
  return {
    service,
    git,
    connect,
    check,
    preview,
    pluginsDir,
    apply: (token: string, approved: boolean) =>
      updater.run({ action: 'apply', pluginKey, token, approved }),
    installed: async () => (await readPluginLockfile(pluginsDir)).plugins[pluginKey],
    install: async (ref: string) => {
      const result = await installPluginFromGit({ pluginsDir, hostVersion, url, ref })
      if (!result.ok) {
        throw new Error(result.error)
      }
      await service.refresh()
      await approve(pluginKey, result.consentFingerprint)
    },
    setDisabled: async () => {
      store.updateSettings({ disabledPlugins: [pluginKey] })
      await service.reconcileActivationState()
    },
    commit: async (version: string, body: string, withPanel = false) => {
      await writeFile(join(repository, 'notes.txt'), body)
      await writeFile(join(repository, 'panel.html'), '<h1>Demo</h1>')
      await writeFile(
        join(repository, 'orca-plugin.json'),
        JSON.stringify({
          manifestVersion: 1,
          id: 'demo',
          publisher: 'samples',
          name: 'Demo',
          version,
          engines: { orca: '>=1.0.0' },
          pluginApi: 1,
          contributes: withPanel
            ? { panels: [{ id: 'demo', title: 'Demo', entry: 'panel.html' }] }
            : {},
          capabilities: []
        })
      )
      await git('add', '.')
      await git('-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '-m', body)
      return git('rev-parse', 'HEAD')
    }
  }
}

it('deduplicates a branch update and keeps its activation, source, and rollback revision', async () => {
  const plugin = await fixture()
  const first = await plugin.commit('1.0.0', 'previous bytes')
  await plugin.install('main')
  expect(await plugin.check()).toEqual({ status: 'up-to-date' })
  const second = await plugin.commit('1.0.0', 'new bytes at the same version')
  const update = await plugin.preview()
  expect(update).toMatchObject({
    preview: { source: { url, ref: 'main' }, resolvedCommit: second },
    needsApproval: false
  })
  expect(update.preview).not.toHaveProperty('consentFingerprint')
  const updates = await Promise.all([
    plugin.apply(update.token, false),
    plugin.apply(update.token, false)
  ])
  expect(updates).toEqual([
    { status: 'updated', version: '1.0.0', needsReview: false },
    { status: 'updated', version: '1.0.0', needsReview: false }
  ])
  expect(await plugin.installed()).toMatchObject({
    source: { kind: 'git', url, ref: 'main' },
    resolvedCommit: second
  })
  expect(plugin.service.findApprovedPlugin(pluginKey)?.manifest.version).toBe('1.0.0')
  expect(
    await rollbackInstalledPlugin({ pluginsDir: plugin.pluginsDir, pluginKey, hostVersion })
  ).toMatchObject({ ok: true, resolvedCommit: first })
  expect(await plugin.installed()).toMatchObject({
    source: { kind: 'git', url, ref: 'main' },
    resolvedCommit: first
  })
})

it('keeps a version-named branch on that branch when a newer release tag exists', async () => {
  const plugin = await fixture()
  await plugin.commit('1.0.0', 'original branch')
  await plugin.git('checkout', '-b', 'v1.0.0')
  await plugin.install('v1.0.0')
  const next = await plugin.commit('1.0.1', 'branch change')
  await plugin.git('checkout', 'main')
  await plugin.commit('3.0.0', 'different release')
  await plugin.git('tag', 'v3.0.0')
  expect(await plugin.preview()).toMatchObject({
    preview: { source: { ref: 'v1.0.0' }, resolvedCommit: next }
  })
})

it('follows version tags and binds approval to the candidate the user reviewed', async () => {
  const plugin = await fixture()
  const first = await plugin.commit('1.0.0', 'initial tag')
  await plugin.git('tag', 'v1.0.0')
  await plugin.install('v1.0.0')
  const second = await plugin.commit('2.0.0', 'adds a panel', true)
  await plugin.git('tag', 'v2.0.0')
  await plugin.commit('3.0.0', 'untagged branch head')
  const review = await plugin.preview()
  expect(review).toMatchObject({
    preview: { source: { ref: 'v2.0.0' }, resolvedCommit: second },
    needsApproval: true
  })
  expect(await plugin.installed()).toMatchObject({ resolvedCommit: first })
  expect(await plugin.apply(review.token, false)).toEqual({ status: 'failed', reason: 'approval' })
  const third = await plugin.commit('2.1.0', 'later tag changes the proposed bytes', true)
  await plugin.git('tag', 'v2.1.0')
  expect(await plugin.apply(review.token, true)).toEqual({ status: 'failed', reason: 'changed' })
  expect(await plugin.installed()).toMatchObject({ resolvedCommit: first })
  const revised = await plugin.preview()
  expect(await plugin.apply(revised.token, true)).toEqual({
    status: 'updated',
    version: '2.1.0',
    needsReview: false
  })
  expect(await plugin.installed()).toMatchObject({
    source: { kind: 'git', url, ref: 'v2.1.0' },
    resolvedCommit: third
  })
  expect(plugin.service.findApprovedPlugin(pluginKey)?.manifest.version).toBe('2.1.0')
})

it('keeps a disabled plugin disabled and preserves the current revision on Git failure', async () => {
  const plugin = await fixture()
  const first = await plugin.commit('1.0.0', 'first version')
  await plugin.install('main')
  await plugin.setDisabled()
  const second = await plugin.commit('2.0.0', 'new panel', true)
  vi.stubEnv('ORCA_TEST_SSH_REPOSITORIES', '{}')
  expect(await plugin.check()).toEqual({ status: 'failed', reason: 'auth' })
  expect(await plugin.installed()).toMatchObject({ resolvedCommit: first })
  plugin.connect()
  const protocols = process.env.GIT_ALLOW_PROTOCOL
  vi.stubEnv('GIT_ALLOW_PROTOCOL', '')
  expect(await plugin.check()).toEqual({ status: 'failed', reason: 'download' })
  expect(await plugin.installed()).toMatchObject({ resolvedCommit: first })
  vi.stubEnv('GIT_ALLOW_PROTOCOL', protocols)
  const update = await plugin.preview()
  expect(update.needsApproval).toBe(true)
  expect(await plugin.apply(update.token, true)).toEqual({
    status: 'updated',
    version: '2.0.0',
    needsReview: false
  })
  expect(await plugin.installed()).toMatchObject({ resolvedCommit: second })
  expect(plugin.service.findApprovedPlugin(pluginKey)).toBeNull()
  expect(plugin.service.options.getDisabledPlugins()).toEqual([pluginKey])
})

it('returns a pinned commit even when Git cannot connect', async () => {
  const plugin = await fixture()
  const first = await plugin.commit('1.0.0', 'pinned version')
  await plugin.install(first)
  await plugin.commit('2.0.0', 'unrelated branch change')
  vi.stubEnv('GIT_ALLOW_PROTOCOL', '')
  expect(await plugin.check()).toEqual({ status: 'pinned', commit: first.slice(0, 12) })
  expect(await plugin.installed()).toMatchObject({
    source: { kind: 'git', url, ref: first },
    resolvedCommit: first
  })
})
