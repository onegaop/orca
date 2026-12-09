import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { HostTerminalPolicy } from '../host-terminal-policy'
import { SystemPtyLimit } from '../system-pty-limit'

let directory: string | undefined
afterEach(() => {
  vi.useRealTimers()
  if (directory) {
    rmSync(directory, { recursive: true, force: true })
  }
})

it('reconciles the next external change when a read started before the save finishes afterwards', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  directory = mkdtempSync(join(tmpdir(), 'terminal-policy-poll-'))
  mkdirSync(join(directory, 'policy'), { mode: 0o700 })
  const path = join(directory, 'policy', 'terminals.json')
  const writeMaximum = (maximum: number): void =>
    writeFileSync(path, JSON.stringify({ schemaVersion: 1, maxTerminals: maximum }), {
      mode: 0o600
    })
  writeMaximum(4)
  let reads = 0
  let releaseSecondRead: () => void = () => {}
  const secondReadGate = new Promise<void>((resolve) => (releaseSecondRead = resolve))
  const policy = new HostTerminalPolicy(path, {}, new SystemPtyLimit(async () => 511), async () => {
    reads += 1
    const saved: unknown = JSON.parse(readFileSync(path, 'utf8'))
    if (
      !saved ||
      typeof saved !== 'object' ||
      !('maxTerminals' in saved) ||
      typeof saved.maxTerminals !== 'number'
    ) {
      throw new Error('Expected a saved terminal limit')
    }
    const value = saved.maxTerminals
    if (reads === 2) {
      await secondReadGate
    }
    return value
  })
  await policy.start()

  await vi.advanceTimersByTimeAsync(60_000)
  expect(reads).toBe(2)
  await policy.save(6, () => true)
  releaseSecondRead()
  await vi.advanceTimersByTimeAsync(0)

  expect(policy.admissionMaximum()).toBe(6)

  writeMaximum(7)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(policy.admissionMaximum()).toBe(7)
  policy.dispose()
})
