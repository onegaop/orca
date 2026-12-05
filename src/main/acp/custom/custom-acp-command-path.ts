import { posix, win32 } from 'node:path'
import { normalizePathEntry } from '../../../shared/shell/command-resolution/node-cli-command-resolution'

/** A workspace must not supply a different executable through a relative PATH entry. */
export function customAcpHostPath(
  pathEnv: string | null | undefined,
  platform = process.platform
): string {
  const path = platform === 'win32' ? win32 : posix
  return (pathEnv ?? process.env.PATH ?? process.env.Path ?? '')
    .split(path.delimiter)
    .map((entry) => normalizePathEntry(platform, entry.trim()))
    .filter(path.isAbsolute)
    .join(path.delimiter)
}
