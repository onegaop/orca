import { link, mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { agentCliUpdateRunsAfterCheck } from '../../shared/agent-launch/installation/agent-cli-update-runs'
import { resolveAcpLaunchCommandAsync } from '../acp/launch/acp-launch-command'
import { acpLaunchSpecFor } from '../acp/launch/acp-launch-registry'
import { rememberManagedAgentRelease } from '../managed-agent-cli/managed-agent-cli-registry'
import { checkAgentCliUpdates, runAgentCliUpdate } from './agent-cli-update-service'

const paths = vi.hoisted(() => ({ home: '', path: '' }))

vi.mock('../runtime/agent-session/launch/structured-agent-launch-support', () => ({
  resolveHostStructuredAgentLaunchEnvironment: async () => ({ HOME: paths.home, PATH: paths.path })
}))
vi.mock('../orca-profiles/profile-storage-paths', () => ({
  getProfileUserDataPath: () => paths.home
}))
vi.mock('./agent-cli-latest-release', () => ({
  latestAgentCliRelease: async () => '2.5.0'
}))
vi.mock('./agent-cli-model-requirements', () => ({
  readSplitModelsNeedingCliUpdate: async () => ({ reachable: [], channelLagged: [] })
}))

async function installCli(bin: string, name: string, update: 'upgrade' | 'update', fails = false) {
  const version = join(bin, `${name}.version`)
  await mkdir(bin, { recursive: true })
  await writeFile(version, '2.4.4\n')
  await writeFile(
    join(bin, name),
    `#!/bin/sh
version="${version}"
case "$1" in
  --version) /bin/cat "$version" ;;
  ${update}) ${fails ? 'exit 1' : 'printf "2.5.0\\n" > "$version"'} ;;
  *) exit 1 ;;
esac
`,
    { mode: 0o755 }
  )
  return version
}

const posix = describe.skipIf(process.platform === 'win32')

posix('OpenCode 2 CLI update eligibility', () => {
  beforeEach(async () => {
    paths.home = await mkdtemp(join(tmpdir(), 'orca-opencode2-update-'))
    paths.path = join(paths.home, 'bin')
    await mkdir(paths.path)
  })

  afterEach(async () => {
    rememberManagedAgentRelease('opencode2', null)
    await rm(paths.home, { recursive: true, force: true })
  })

  it('retires an offer after its alias breaks while another CLI can still update', async () => {
    const standalone = join(paths.home, 'standalone')
    const independent = await installCli(standalone, 'opencode2', 'upgrade')
    const other = await installCli(paths.path, 'grok', 'update')
    await symlink(join(standalone, 'opencode2'), join(paths.path, 'opencode2'))
    const agents = ['opencode2', 'grok']
    expect((await checkAgentCliUpdates({}, agents)).updates.map(({ agent }) => agent)).toEqual(
      agents
    )
    await rm(join(standalone, 'opencode2'))
    expect(await runAgentCliUpdate('opencode2', {})).toMatchObject({ ok: false })
    const checked = await checkAgentCliUpdates({}, agents)
    expect(checked.unavailable).toEqual([{ agent: 'opencode2' }])
    expect(checked.updates.map(({ agent }) => agent)).toEqual(['grok'])
    expect(
      agentCliUpdateRunsAfterCheck(
        {
          opencode2: { phase: 'failed', output: 'missing', finishedAt: 1 },
          grok: { phase: 'queued' }
        },
        checked.current,
        2,
        checked.unavailable
      )
    ).toEqual({ grok: { phase: 'queued' } })
    expect(await runAgentCliUpdate('grok', {})).toEqual({ ok: true })
    expect(await readFile(other, 'utf8')).toBe('2.5.0\n')
    expect(await readFile(independent, 'utf8')).toBe('2.4.4\n')
  })

  it('protects a managed real path and upgrades the independent alias when both exist', async () => {
    const managed = join(paths.home, 'agent-runtimes', 'opencode2', '2.4.4')
    const managedProgram = join(managed, 'opencode')
    const managedVersion = await installCli(managed, 'opencode', 'upgrade')
    await link(managedProgram, join(managed, 'opencode2'))
    rememberManagedAgentRelease('opencode2', managed)
    const spec = acpLaunchSpecFor('opencode2')
    if (!spec) {
      throw new Error('Missing OpenCode 2 ACP launch specification')
    }
    const launch = () =>
      resolveAcpLaunchCommandAsync(
        spec,
        { HOME: paths.home, PATH: paths.path },
        {
          dataDirectory: paths.home
        }
      )
    expect((await launch()).command).toBe(managedProgram)
    const alias = join(paths.path, 'opencode2')
    await symlink(join(managed, 'opencode2'), alias)
    expect(await checkAgentCliUpdates({}, ['opencode2'])).toMatchObject({
      updates: [],
      unavailable: [{ agent: 'opencode2', managedVersion: '2.4.4' }]
    })
    expect(await runAgentCliUpdate('opencode2', {})).toMatchObject({ ok: false })

    await rm(alias)
    const standalone = join(paths.home, 'standalone')
    const independent = await installCli(standalone, 'opencode2', 'upgrade')
    await symlink(join(standalone, 'opencode2'), alias)
    expect((await launch()).command).toBe(alias)
    expect(await checkAgentCliUpdates({}, ['opencode2'])).toMatchObject({
      updates: [{ agent: 'opencode2', runnable: true, command: 'opencode2 upgrade' }]
    })
    expect(await runAgentCliUpdate('opencode2', {})).toEqual({ ok: true })
    expect(await readFile(independent, 'utf8')).toBe('2.5.0\n')
    expect(await readFile(managedVersion, 'utf8')).toBe('2.4.4\n')
  })

  it('uses Homebrew for that keg and an independent updater failure leaves another CLI runnable', async () => {
    const brew = join(paths.home, 'Cellar', 'opencode-v2', '2.4.4', 'bin')
    const brewVersion = await installCli(brew, 'opencode', 'upgrade')
    const alias = join(paths.path, 'opencode2')
    await symlink(join(brew, 'opencode'), alias)
    expect(await checkAgentCliUpdates({}, ['opencode2'])).toMatchObject({
      updates: [{ agent: 'opencode2', runnable: false, command: 'brew upgrade opencode-v2' }]
    })
    expect(await runAgentCliUpdate('opencode2', {})).toMatchObject({ ok: false })
    expect(await readFile(brewVersion, 'utf8')).toBe('2.4.4\n')

    await rm(alias)
    await installCli(paths.path, 'opencode2', 'upgrade', true)
    const other = await installCli(paths.path, 'grok', 'update')
    const [failed, succeeded] = await Promise.all([
      runAgentCliUpdate('opencode2', {}),
      runAgentCliUpdate('grok', {})
    ])
    expect(failed).toMatchObject({ ok: false, command: 'opencode2 upgrade' })
    expect(succeeded).toEqual({ ok: true })
    expect(await readFile(other, 'utf8')).toBe('2.5.0\n')
  })
})
