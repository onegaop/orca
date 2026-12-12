import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import type net from 'node:net'
import { release } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { connectMacOSProviderSocket } from './macos-native-provider-socket'
import {
  materializeMacOSComputerUseApp,
  startMacOSComputerUseJob
} from './macos-computer-use-launch'

const HELPER_CONNECT_TIMEOUT_MS = 10_000

export type StartedMacOSProviderSocket = {
  socket: net.Socket
  socketToken: string
}

// Darwin 22 is macOS 13; Orca.app's own 13.4 minimum already rules out 13.0-13.3.
export function isMacOS13OrNewer(): boolean {
  const darwinMajor = Number.parseInt(release().split('.')[0] ?? '', 10)
  return Number.isFinite(darwinMajor) && darwinMajor >= 22
}

// Suppress stale socket errors without retaining the client or crashing the process.
export function ignoreStaleSocketError(): void {}

export function attachMacOSNativeProviderSocketListeners(
  socket: net.Socket,
  listeners: {
    data: (chunk: string) => void
    close: () => void
    error: (error: Error) => void
  }
): () => void {
  socket.on('data', listeners.data)
  socket.on('close', listeners.close)
  socket.on('error', listeners.error)
  return () => {
    socket.off('data', listeners.data)
    socket.off('close', listeners.close)
    socket.off('error', listeners.error)
    socket.off('error', ignoreStaleSocketError)
    socket.on('error', ignoreStaleSocketError)
  }
}

export class NativeProviderLineBuffer {
  private pending = ''
  private hasCompleteLine = false

  push(chunk: string, handleLine: (line: string) => void): void {
    this.pending += chunk
    this.hasCompleteLine ||= chunk.endsWith('\n') || chunk.includes('\n')
    if (!this.hasCompleteLine) {
      return
    }
    // Keep complete lines retryable if a callback throws.
    this.pending = consumeNativeProviderLines(this.pending, handleLine)
    this.hasCompleteLine = false
  }

  clear(): void {
    this.pending = ''
    this.hasCompleteLine = false
  }
}

export function consumeNativeProviderLines(
  buffer: string,
  handleLine: (line: string) => void
): string {
  let remaining = buffer
  while (true) {
    const newline = remaining.indexOf('\n')
    if (newline === -1) {
      return remaining
    }
    const line = remaining.slice(0, newline)
    remaining = remaining.slice(newline + 1)
    if (line.trim()) {
      handleLine(line)
    }
  }
}

export async function startMacOSNativeProviderSocket({
  helperAppPath,
  signal
}: {
  helperAppPath: string
  signal: AbortSignal
}): Promise<StartedMacOSProviderSocket> {
  const standaloneApp = await materializeMacOSComputerUseApp(helperAppPath)
  signal.throwIfAborted()
  // Why: Darwin caps Unix socket paths at 104 bytes; TMPDIR can exceed that.
  const socketDirectory = await mkdtemp(join('/tmp', 'orca-computer-use-'))
  const socketPath = join(socketDirectory, 'provider.sock')
  const socketToken = randomUUID()
  const socketTokenPath = join(socketDirectory, 'provider.token')
  let job: ReturnType<typeof startMacOSComputerUseJob> | undefined
  let socket: net.Socket | undefined
  const cleanup = async (): Promise<void> => {
    await job?.stop()
    await rm(socketDirectory, { recursive: true, force: true })
  }
  const stop = (): void => {
    void cleanup().catch((error) => {
      console.error('[computer-use] Could not remove the macOS provider job:', error)
    })
  }
  try {
    await writeFile(socketTokenPath, socketToken, { mode: 0o600, flag: 'wx' })
    signal.throwIfAborted()
    job = startMacOSComputerUseJob(
      standaloneApp,
      ['--agent', socketPath, '--token-file', socketTokenPath],
      socketDirectory
    )
    await job.started
    socket = await connectMacOSProviderSocket(socketPath, HELPER_CONNECT_TIMEOUT_MS, signal)
    await rm(socketTokenPath, { force: true })
    signal.throwIfAborted()
    signal.addEventListener('abort', stop, { once: true })
    return { socket, socketToken }
  } catch (error) {
    socket?.destroy()
    stop()
    throw error
  }
}
