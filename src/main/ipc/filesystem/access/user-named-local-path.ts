import { isAbsolute, resolve } from 'node:path'
import { formatUncHostNotAllowedMessage } from '../../../../shared/file-access/local-file-access'
import { extractUncShareHost } from '../../../../shared/file-access/unc-host'
import type { RuntimeStore } from '../../../runtime/construction/runtime-store-contract'
import { PATH_ACCESS_DENIED_MESSAGE } from './filesystem-auth'
import { isApprovedUncHost } from './unc-host-approval'
import {
  expandHomeRelativePath,
  isHomeRelativePath,
  isNetworkSharePath,
  isRefusedAutomaticLoadPath
} from './automatic-load-path-text'

const USER_FILE_NEEDS_ABSOLUTE_PATH_MESSAGE =
  'Access denied: a file opened by name needs an absolute path.'

/** User-named absolute or home-relative paths require no root and grant no persistent access. */
export function resolveUserNamedLocalPath(targetPath: string, store: RuntimeStore): string {
  if (typeof targetPath !== 'string') {
    throw new Error(USER_FILE_NEEDS_ABSOLUTE_PATH_MESSAGE)
  }
  targetPath = isHomeRelativePath(targetPath) ? expandHomeRelativePath(targetPath) : targetPath
  // Reject raw relative and drive-relative paths before resolve can anchor them to main's cwd.
  if (!isAbsolute(targetPath)) {
    throw new Error(USER_FILE_NEEDS_ABSOLUTE_PATH_MESSAGE)
  }
  const resolvedTarget = resolve(targetPath)
  // Device namespace and Windows reserved device names never allow unprompted or user-named I/O.
  if (isRefusedAutomaticLoadPath(targetPath) || isRefusedAutomaticLoadPath(resolvedTarget)) {
    throw new Error(PATH_ACCESS_DENIED_MESSAGE)
  }
  // External SMB shares require an explicit approved host (registered SMB roots already passed above).
  if (isNetworkSharePath(resolvedTarget)) {
    const host = extractUncShareHost(resolvedTarget)
    if (!host) {
      throw new Error(PATH_ACCESS_DENIED_MESSAGE)
    }
    if (!isApprovedUncHost(host, store.getSettings().allowedUncHosts)) {
      throw new Error(formatUncHostNotAllowedMessage(host))
    }
  }
  return resolvedTarget
}
