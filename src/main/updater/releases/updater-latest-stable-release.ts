import { PROTOCOL_VERSION } from '../../daemon/protocol/daemon-protocol-version'
import {
  MAIN_RELEASES_URL,
  normalizeTagToVersion,
  UPDATE_RELEASE_REPO
} from '../../../shared/updater/release-channel'
import { isPrereleaseVersion, isValidVersion } from './updater-fallback'
import { getPlatformManifestStatus, requestReleaseHead } from './updater-release-readiness'
import { isHeldForDaemonProtocol } from './updater-daemon-protocol-hold'

export type LatestStableReleaseTagResult = {
  tag: string | null
  /** The latest stable tag, held because it would downgrade the daemon protocol. */
  daemonProtocolHeldTag?: string
}

export async function fetchLatestStableReleaseTag(
  currentVersion: string,
  runningDaemonProtocolVersion: number = PROTOCOL_VERSION
): Promise<LatestStableReleaseTagResult> {
  try {
    // Resolve only the release-page redirect; installer redirects continue on to signed storage URLs.
    const latestUrl = `${MAIN_RELEASES_URL}/latest`
    const response = await requestReleaseHead(latestUrl)
    if (!response?.redirectUrl || response.statusCode < 300 || response.statusCode >= 400) {
      return { tag: null }
    }
    const target = new URL(response.redirectUrl, latestUrl)
    const prefix = `/${UPDATE_RELEASE_REPO}/releases/tag/`
    const escapedTag = target.pathname.startsWith(prefix)
      ? target.pathname.slice(prefix.length)
      : ''
    if (target.origin !== 'https://github.com' || !escapedTag || escapedTag.includes('/')) {
      return { tag: null }
    }
    const tag = decodeURIComponent(escapedTag)
    const version = normalizeTagToVersion(tag)
    if (!isValidVersion(version) || isPrereleaseVersion(version)) {
      return { tag: null }
    }
    const manifest = await getPlatformManifestStatus(tag)
    if (manifest.readiness !== 'ready') {
      return { tag: null }
    }
    return isHeldForDaemonProtocol(currentVersion, runningDaemonProtocolVersion, version, manifest)
      ? { tag: null, daemonProtocolHeldTag: tag }
      : { tag }
  } catch {
    return { tag: null }
  }
}
