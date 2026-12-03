import os from 'node:os'

// macOS 15 Sequoia (Darwin 24.x) introduced the Privacy & Security -> Local Network gate.
export const MACOS_LOCAL_NETWORK_MIN_DARWIN_MAJOR = 24

export function supportsMacosLocalNetworkPermission(
  platform: NodeJS.Platform = process.platform,
  release: string = os.release()
): boolean {
  if (platform !== 'darwin') {
    return false
  }
  const major = Number.parseInt(release.split('.')[0] ?? '', 10)
  if (!Number.isFinite(major)) {
    return true
  }
  return major >= MACOS_LOCAL_NETWORK_MIN_DARWIN_MAJOR
}
