import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { requests, proxySession } = vi.hoisted(() => {
  const requests: { url: string; request: EventEmitter }[] = []
  const proxySession = { resolveProxy: async () => 'DIRECT', setProxy: async () => {} }
  return { requests, proxySession }
})
vi.mock('electron', () => ({
  net: {
    request: (options: { url: string }) => {
      const request = Object.assign(new EventEmitter(), { abort: () => {}, end: () => {} })
      requests.push({ url: options.url, request })
      return request
    }
  }
}))
vi.mock('../../network/http-client', () => ({
  getMainHttpClient: () => ({ proxySession: () => proxySession })
}))

import { setElectronProxyCredentialsForSession } from '../../network/electron-proxy-credentials'
import { hasCompatibleMacManifestZip, requestReleaseHead } from './updater-release-readiness'

const MANIFEST_URL = 'https://github.com/stablyai/orca/releases/download/v1.4.300/latest-linux.yml'

describe('updater release HEAD probe proxy login', () => {
  beforeEach(() => {
    requests.length = 0
    setElectronProxyCredentialsForSession(proxySession, {
      host: 'proxy.example',
      port: 8080,
      username: 'alice',
      password: 'secret'
    })
  })
  afterEach(() => {
    setElectronProxyCredentialsForSession(proxySession, null)
  })

  it('answers a proxy auth challenge on the asset HEAD probe', async () => {
    const probe = requestReleaseHead(MANIFEST_URL, 'manual')
    const head = requests.at(-1)
    expect(head?.url).toBe(MANIFEST_URL)

    const answers: { username?: string; password?: string }[] = []
    const challenge = (): void => {
      head?.request.emit(
        'login',
        { isProxy: true, scheme: 'basic', host: 'proxy.example', port: 8080, realm: 'corp' },
        (username?: string, password?: string) => {
          answers.push({ username, password })
        }
      )
    }
    challenge()
    challenge()
    head?.request.emit('response', { statusCode: 404 })
    await expect(probe).resolves.toEqual({ statusCode: 404 })

    expect(answers).toEqual([
      { username: 'alice', password: 'secret' },
      { username: undefined, password: undefined }
    ])
  })
})

describe('hasCompatibleMacManifestZip', () => {
  it('rejects arm64-only macOS manifests on Intel x64 Macs', () => {
    const arm64Only = ['Orca-1.4.328-arm64-mac.zip', 'orca-macos-arm64.dmg']
    expect(hasCompatibleMacManifestZip(arm64Only, 'darwin', 'x64')).toBe(false)
    expect(hasCompatibleMacManifestZip(arm64Only, 'darwin', 'arm64')).toBe(true)
  })

  it('accepts merged dual-arch macOS manifests on both arm64 and x64 Macs', () => {
    const dualArch = [
      'Orca-1.4.329-arm64-mac.zip',
      'orca-macos-arm64.dmg',
      'Orca-1.4.329-mac.zip',
      'orca-macos-x64.dmg'
    ]
    expect(hasCompatibleMacManifestZip(dualArch, 'darwin', 'x64')).toBe(true)
    expect(hasCompatibleMacManifestZip(dualArch, 'darwin', 'arm64')).toBe(true)
  })

  it('does not gate non-macOS platforms', () => {
    expect(hasCompatibleMacManifestZip(['orca-setup.exe'], 'win32', 'x64')).toBe(true)
    expect(hasCompatibleMacManifestZip(['orca-linux.AppImage'], 'linux', 'x64')).toBe(true)
  })
})
