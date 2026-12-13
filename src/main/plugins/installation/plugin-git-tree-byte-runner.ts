import { offlineGitEnv } from '../../git/command-runner/git-environment/git-process-env'
import { gitExecFileAsyncBuffer } from '../../git/command-runner/git-exec-file'
import type { PluginGitBytesRunner } from './plugin-git-tree'

export const mainProcessGitBytes: PluginGitBytesRunner = async (args, options) =>
  (
    await gitExecFileAsyncBuffer(args, {
      cwd: options.cwd,
      // A missing blob must fail locally instead of bypassing the download budget.
      env: offlineGitEnv(),
      timeout: options.timeoutMs,
      maxBuffer: options.maxBytes,
      ...(options.stdin !== undefined ? { stdin: options.stdin } : {})
    })
  ).stdout
