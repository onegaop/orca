import '../../pty-subprocess/testing/mock-descendant-sweep'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DaemonPtyAdapter } from '../../providers/adapter/daemon-pty-adapter'
import { DaemonServer } from '../daemon-server'
import { DaemonClient } from '../../transport/client/daemon-client'
import { getDaemonSocketPath } from '../../launch/daemon-spawner'
import type { SubprocessHandle } from '../../sessions/session-subprocess-handle'
import {
  IDLE_FENCED_TERMINATION_PROTOCOL_VERSION,
  PROTOCOL_VERSION
} from '../../protocol/daemon-protocol-version'
import { createProcessTableSnapshotReader } from '../../../../shared/process-observation/tables/process-snapshot-cache'
import { inspectSpawnFileChildProcessesFromRows } from '../../pty-subprocess/spawn-file-child-processes'
import { ClaimedAgentPtyOwnerRegistry } from '../../../../shared/agent-session/lifecycle/leases/claimed-agent-pty-owner'
import type { AgentSessionOwnerBinding } from '../../../../shared/agent-session/lifecycle/operations/agent-session-host-authority'

function createMockSubprocess(): SubprocessHandle {
  let notifyExit: ((code: number) => void) | undefined
  return {
    pid: 999_999_999,
    getForegroundProcess: () => null,
    write() {},
    resize() {},
    kill: () => notifyExit?.(0),
    terminateOwnedTree: () => 'unavailable',
    forceKill: () => notifyExit?.(137),
    signal() {},
    onData() {},
    onExit(callback) {
      notifyExit = callback
    },
    dispose() {}
  }
}

async function startDaemonAdapterHarness(
  spawnSubprocess: () => SubprocessHandle,
  protocolVersion = PROTOCOL_VERSION
) {
  const dir = mkdtempSync(join(tmpdir(), 'daemon-fenced-termination-'))
  const socketPath = getDaemonSocketPath(dir)
  const tokenPath = join(dir, 'test.token')
  const server = new DaemonServer({
    socketPath,
    tokenPath,
    protocolVersion,
    spawnSubprocess,
    hostTerminalLedgerDir: join(dir, 'terminals')
  })
  await server.start()
  return {
    dir,
    server,
    socketPath,
    tokenPath,
    adapter: new DaemonPtyAdapter({ socketPath, tokenPath, protocolVersion })
  }
}

let harness: Awaited<ReturnType<typeof startDaemonAdapterHarness>> | undefined
afterEach(async () => {
  if (harness) {
    await harness.adapter.disconnectOnly()
    await harness.server.shutdown()
    rmSync(harness.dir, { recursive: true, force: true })
    harness = undefined
  }
})

describe('fenced daemon kill protocol', () => {
  it('keeps an older daemon terminal open until manual fenced termination', async () => {
    harness = await startDaemonAdapterHarness(
      createMockSubprocess,
      IDLE_FENCED_TERMINATION_PROTOCOL_VERSION - 1
    )
    const created = await harness.adapter.spawn({ sessionId: 'old-pty', cols: 80, rows: 24 })
    if (!created.incarnationId) {
      throw new Error('Expected incarnation')
    }
    const request = {
      id: created.id,
      expectedIncarnationId: created.incarnationId,
      requireNoAgentOwner: true,
      requireUnattached: false
    }
    await expect(harness.adapter.killFenced({ ...request, requireIdle: true })).resolves.toEqual({
      outcome: 'refused',
      reason: 'unsupported'
    })
    expect((await harness.adapter.listProcesses()).map(({ id }) => id)).toEqual([created.id])
    await expect(harness.adapter.killFenced(request)).resolves.toEqual({ outcome: 'ended' })
    expect(await harness.adapter.listProcesses()).toEqual([])
  })

  it('refuses live export while another client is using the daemon', async () => {
    harness = await startDaemonAdapterHarness(createMockSubprocess)
    const created = await harness.adapter.spawn({ sessionId: 'pty', cols: 80, rows: 24 })
    const migration = new DaemonClient({
      socketPath: harness.socketPath,
      tokenPath: harness.tokenPath
    })
    try {
      await migration.ensureConnectedWithin(3_000)
      await expect(
        migration.request('exportSessionsAndRetire', {
          targetSocketPath: join(harness.dir, 'unused.sock'),
          targetToken: 'test-target'
        })
      ).resolves.toEqual({ exported: 0, sessionIds: [], retiring: false })
      expect((await harness.adapter.listProcesses()).map(({ id }) => id)).toEqual([created.id])
    } finally {
      migration.disconnect()
    }
  })

  it('keeps the terminal open if work starts before an automatic workspace end', async () => {
    const handle = createMockSubprocess()
    harness = await startDaemonAdapterHarness(() => handle)
    const created = await harness.adapter.spawn({ sessionId: 'pty', cols: 80, rows: 24 })
    if (!created.incarnationId) {
      throw new Error('Expected incarnation')
    }
    vi.spyOn(harness.server.host, 'inspectProcess').mockResolvedValue({
      foregroundProcess: 'sleep',
      hasChildProcesses: true,
      runningWork: 'running'
    })
    const request = {
      id: 'pty',
      expectedIncarnationId: created.incarnationId,
      requireNoAgentOwner: true,
      requireUnattached: false
    }
    await expect(harness.adapter.killFenced({ ...request, requireIdle: true })).resolves.toEqual({
      outcome: 'refused',
      reason: 'running_work'
    })
    expect((await harness.adapter.listProcesses()).some(({ id }) => id === created.id)).toBe(true)
    await expect(harness.adapter.killFenced(request)).resolves.toEqual({ outcome: 'ended' })
  })

  it('keeps a listed agent owner open and reports the ownership fence', async () => {
    const handle = createMockSubprocess()
    harness = await startDaemonAdapterHarness(() => handle)
    const created = await harness.adapter.spawn({ sessionId: 'pty', cols: 80, rows: 24 })
    if (!created.incarnationId) {
      throw new Error('Expected incarnation')
    }
    const owners = vi
      .spyOn(ClaimedAgentPtyOwnerRegistry.prototype, 'listForPty')
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the fence reads only how many owners are listed.
      .mockImplementation((id) => (id === 'pty' ? [{} as AgentSessionOwnerBinding] : []))
    try {
      vi.spyOn(harness.server.host, 'inspectProcess').mockResolvedValue({
        foregroundProcess: 'claude',
        hasChildProcesses: true,
        runningWork: 'running'
      })
      await expect(
        harness.adapter.killFenced({
          id: 'pty',
          expectedIncarnationId: created.incarnationId,
          requireNoAgentOwner: true,
          requireUnattached: false,
          requireIdle: true
        })
      ).resolves.toEqual({ outcome: 'refused', reason: 'claimed' })
    } finally {
      owners.mockRestore()
    }
    expect((await harness.adapter.listProcesses()).some(({ id }) => id === created.id)).toBe(true)
  })

  it('requires confirmation for extra processes in an otherwise idle shell launch chain', () => {
    const terminal = { tty: 'ttys001', tpgid: 103, stat: 'S' }
    const login = { ...terminal, pid: 101, ppid: 1, pgid: 101, command: 'login' }
    const wrapper = { ...terminal, pid: 102, ppid: 101, pgid: 102, command: 'wrapper' }
    const shell = { ...terminal, pid: 103, ppid: 101, pgid: 103, command: '-zsh' }
    const teardown = { shellIsRootChild: true }
    expect(inspectSpawnFileChildProcessesFromRows([login, shell], 101, 'zsh', teardown)).toBe(
      'no-children'
    )
    expect(
      inspectSpawnFileChildProcessesFromRows(
        [login, wrapper, { ...shell, ppid: 102 }],
        101,
        'zsh',
        teardown
      )
    ).toBe('unverifiable')
  })

  it('cancels the server inspection when its caller disconnects', async () => {
    harness = await startDaemonAdapterHarness(() => createMockSubprocess())
    const terminal = await harness.adapter.spawn({ sessionId: 'pty', cols: 80, rows: 24 })
    const prior = Promise.withResolvers<string>()
    const reader = createProcessTableSnapshotReader({ runPs: () => prior.promise, now: () => 100 })
    const previous = reader.getSnapshot()
    const admitted = Promise.withResolvers<void>()
    const cancelled = Promise.withResolvers<boolean>()
    vi.spyOn(harness.server.host, 'inspectProcess').mockImplementation(async (_id, options) => {
      admitted.resolve()
      try {
        await reader.getSnapshotWithAge(101, options?.signal)
        cancelled.resolve(false)
        return { foregroundProcess: null, hasChildProcesses: true }
      } catch (error) {
        cancelled.resolve(error instanceof Error && error.name === 'AbortError')
        throw error
      }
    })
    const abort = new AbortController()
    const inspection = harness.adapter.inspectProcess('pty', {
      expectedIncarnationId: terminal.incarnationId,
      runningWorkSinceMs: 101,
      signal: abort.signal
    })
    await Promise.race([admitted.promise, inspection])
    abort.abort()
    await expect(inspection).rejects.toThrow('client_disconnected')
    await harness.adapter.listProcesses()
    prior.resolve('old')
    await previous
    await expect(cancelled.promise).resolves.toBe(true)
  })
})
