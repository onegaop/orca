import { describe, expect, it } from 'vitest'
import { hasCompatibleMacManifestZip } from './updater-release-readiness'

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
