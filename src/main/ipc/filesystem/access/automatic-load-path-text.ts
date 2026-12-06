import { homedir } from 'node:os'
import { resolve } from 'node:path'
import { parseWslUncPath } from '../../../../shared/file-access/wsl-paths'
import {
  isWindowsReservedDeviceName,
  usesWindowsPaths
} from '../../../filesystem/windows-entry-name'

function toBackslashes(filePath: string): string {
  return filePath.replace(/\//g, '\\')
}

/** A Windows device-namespace path (`\\?\`, `\\.\`), which can name devices and shares alike. */
export function isDeviceNamespacePath(filePath: string): boolean {
  return usesWindowsPaths() && /^\\\\[?.]\\/.test(toBackslashes(filePath))
}

/** WSL UNC paths stay on this machine and are excluded from network shares. */
export function isNetworkSharePath(filePath: string): boolean {
  if (!usesWindowsPaths() || isDeviceNamespacePath(filePath)) {
    return false
  }
  const normalized = toBackslashes(filePath)
  return normalized.startsWith('\\\\') && parseWslUncPath(normalized) === null
}

export function isHomeRelativePath(targetPath: string): boolean {
  return targetPath.startsWith('~/') || targetPath.startsWith('~\\')
}

export function expandHomeRelativePath(targetPath: string): string {
  // Strip repeated leading separators so `~//notes.txt` never causes path.resolve to drop homedir().
  const suffix = targetPath.slice(2).replace(/^[\\/]+/, '')
  return resolve(homedir(), suffix)
}

// Resolve path text first because devices can hide behind dot and parent segments.
export function isRefusedAutomaticLoadPath(filePath: string): boolean {
  return isDeviceNamespacePath(filePath) || isWindowsReservedDeviceName(filePath)
}
