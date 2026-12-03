import { join } from 'node:path'
import { codexHomeSessionsDir, uniqueDirs } from '../../ai-vault/discovery/session-scanner-roots'
import { resolveOrcaManagedCodexHomePath } from '../../codex/configuration/homes/codex-home-paths'
import { hostAdditionalCodexHomePaths } from './host-readable-transcript-path'

export function codexSessionsDirs(): string[] {
  return uniqueDirs([join(resolveOrcaManagedCodexHomePath(), 'sessions'), codexHomeSessionsDir()])
}

export function codexAccountSessionsDirs(): string[] {
  try {
    return hostAdditionalCodexHomePaths().map((home) => join(home, 'sessions'))
  } catch (error) {
    // Account enumeration failure must still allow the WSL tier.
    console.warn('[session-file-resolver] could not list Codex account homes:', error)
    return []
  }
}

/** Every host Codex home the default lookup searches, without its WSL tier. */
export function hostCodexSessionsDirs(): string[] {
  return uniqueDirs([...codexSessionsDirs(), ...codexAccountSessionsDirs()])
}
