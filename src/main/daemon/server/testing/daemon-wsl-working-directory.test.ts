import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { buildWslExecArgs } from '../../../../shared/shell/wsl/wsl-login-shell-command'
import { runWslExe } from '../../../wsl/execution/wsl-exe-process'
import {
  hasActiveRustPtyHostClient,
  shutdownSharedRustPtyHostClient
} from '../../../pty/rust-pty-host/pty-backend'
import { getDaemonSocketPath, getDaemonTokenPath } from '../../launch/daemon-spawner'
import type { GetSnapshotResult } from '../../protocol/daemon-rpc-contract'
import { createPtySubprocess } from '../../pty-subprocess/pty-subprocess'
import { DaemonClient } from '../../transport/client/daemon-client'
import { startDaemon } from '../daemon-main'

const distro = process.env.ORCA_TEST_WSL_DISTRO
const printCwd = 'printf "%s=%s\\n" ORCA_WSL_CWD "$PWD"'

it.skipIf(process.platform !== 'win32' || !distro)(
  'keeps a WSL worktree with spaces in the startup command and interactive shell',
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'orca-daemon-wsl-'))
    const endpoint = { socketPath: getDaemonSocketPath(dir), tokenPath: getDaemonTokenPath(dir) }
    const client = new DaemonClient(endpoint)
    let daemon: Awaited<ReturnType<typeof startDaemon>> | undefined
    let guestDirectory: string | undefined
    try {
      const guestPath = (
        await runWslExe(buildWslExecArgs(distro, ['mktemp', '-d', '/tmp/orca WSL.XXXXXXXX']))
      ).trim()
      expect(guestPath).toMatch(/^\/tmp\/orca WSL\.[A-Za-z0-9]+$/)
      guestDirectory = guestPath
      daemon = await startDaemon({ ...endpoint, spawnSubprocess: createPtySubprocess })
      await client.ensureConnected()
      const spawn = {
        cols: 160,
        rows: 32,
        shellOverride: 'wsl.exe',
        terminalWindowsWslDistro: distro
      }
      const expectCwd = async (sessionId: string) => {
        await expect
          .poll(
            async () => {
              const { snapshot } = await client.request<GetSnapshotResult>('getSnapshot', {
                sessionId
              })
              return snapshot?.snapshotAnsi ?? ''
            },
            { timeout: 10_000 }
          )
          .toContain(`ORCA_WSL_CWD=${guestPath}`)
      }

      await client.request('createOrAttach', {
        ...spawn,
        sessionId: 'wsl-startup',
        cwd: guestPath,
        command: `${printCwd}; read -r hold`
      })
      expect(hasActiveRustPtyHostClient()).toBe(true)
      await expectCwd('wsl-startup')

      await client.request('createOrAttach', {
        ...spawn,
        sessionId: 'wsl-interactive',
        cwd: `\\\\wsl.localhost\\${distro}${guestPath.replaceAll('/', '\\')}`
      })
      await client.request('write', { sessionId: 'wsl-interactive', data: `${printCwd}\r` })
      await expectCwd('wsl-interactive')
    } finally {
      client.disconnect()
      try {
        await daemon?.shutdown()
      } finally {
        await shutdownSharedRustPtyHostClient()
        await rm(dir, { recursive: true, force: true })
        if (guestDirectory) {
          await runWslExe(buildWslExecArgs(distro, ['rmdir', guestDirectory]))
        }
      }
    }
  },
  90_000
)
