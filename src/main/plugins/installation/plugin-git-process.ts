import { tmpdir } from 'node:os'
import { gitExecFileAsync } from '../../git/command-runner/git-exec-file'
import {
  pluginGitResolveUrlArgs,
  pluginGitSupportsBlobFetch
} from '../../../shared/plugins/installation/plugin-git-arguments'

const PLUGIN_GIT_TIMEOUT_MS = 120_000

/** Overrides any user `protocol.<helper>.allow`, so an insteadOf rewrite cannot reach a custom
 *  git-remote-* helper; a stricter inherited allowlist still narrows it. */
export function pluginGitAllowedProtocols(inherited = process.env.GIT_ALLOW_PROTOCOL): string {
  const allowed = ['https', 'ssh']
  if (inherited === undefined) {
    return allowed.join(':')
  }
  const narrowed = new Set(inherited.split(':'))
  // An empty list allows no transport, matching Git's reading of an empty variable.
  return allowed.filter((name) => narrowed.has(name)).join(':')
}

const pluginGitShutdown = new AbortController()

/** Stops every running and later plugin Git call so no clone outlives the app. */
export function abortPluginGitForShutdown(): void {
  pluginGitShutdown.abort()
}

/** Runs system Git with argv-only invocation so credential helpers and SSH
 * remotes work without exposing an executable remote-helper surface. */
export async function runPluginGit(
  args: string[],
  cwd: string,
  signal?: AbortSignal,
  stdin?: string
): Promise<string> {
  const { stdout } = await gitExecFileAsync(args, {
    cwd,
    env: { ...process.env, GIT_ALLOW_PROTOCOL: pluginGitAllowedProtocols() },
    timeout: PLUGIN_GIT_TIMEOUT_MS,
    stdin,
    signal: signal ? AbortSignal.any([signal, pluginGitShutdown.signal]) : pluginGitShutdown.signal,
    // Why: abort must stop remote-https and index-pack too, and settle only once they exit.
    terminationBarrier: true
  })
  return stdout.trim()
}

export const PLUGIN_GIT_DOWNLOAD_TOO_LARGE = 'plugin repository exceeds the download size limit'

export class PluginGitDownloadLimitError extends Error {
  constructor() {
    super(PLUGIN_GIT_DOWNLOAD_TOO_LARGE)
  }
}

let blobFetchSupport: Promise<boolean> | undefined
export function gitSupportsBlobFetch(): Promise<boolean> {
  blobFetchSupport ??= runPluginGit(['version'], tmpdir()).then(
    pluginGitSupportsBlobFetch,
    () => false
  )
  return blobFetchSupport
}

/** Whether Git downloads `url` over HTTPS once the user's insteadOf rewrites apply. */
export async function pluginGitUrlResolvesToHttps(url: string): Promise<boolean> {
  const resolved = await runPluginGit(pluginGitResolveUrlArgs(url), tmpdir())
  return URL.parse(resolved)?.protocol === 'https:'
}

export async function disableImplicitPluginGitFetch(
  config: string[],
  repository: string
): Promise<void> {
  // Older Git ignores GIT_NO_LAZY_FETCH. Keep all reads inside the explicit download budgets.
  for (const key of [
    'remote.origin.promisor',
    'remote.origin.partialclonefilter',
    'extensions.partialclone'
  ]) {
    await runPluginGit([...config, 'config', '--local', '--unset-all', key], repository).catch(
      (error: unknown) => {
        if (!(error instanceof Error && 'code' in error && error.code === 5)) {
          throw error
        }
      }
    )
  }
}
