import { describe, expect, it } from 'vitest'
import { supportsMacosLocalNetworkPermission } from './macos-local-network-support'

describe('supportsMacosLocalNetworkPermission', () => {
  it('returns false on macOS 13 (Darwin 22) and macOS 14 (Darwin 23)', () => {
    expect(supportsMacosLocalNetworkPermission('darwin', '22.6.0')).toBe(false)
    expect(supportsMacosLocalNetworkPermission('darwin', '23.6.0')).toBe(false)
  })

  it('returns true on macOS 15 (Darwin 24) and newer', () => {
    expect(supportsMacosLocalNetworkPermission('darwin', '24.0.0')).toBe(true)
    expect(supportsMacosLocalNetworkPermission('darwin', '25.6.0')).toBe(true)
  })

  it('returns false off macOS and defaults to true for unparseable darwin releases', () => {
    expect(supportsMacosLocalNetworkPermission('linux', '25.6.0')).toBe(false)
    expect(supportsMacosLocalNetworkPermission('win32', '10.0.22631')).toBe(false)
    expect(supportsMacosLocalNetworkPermission('darwin', 'unknown')).toBe(true)
  })
})
