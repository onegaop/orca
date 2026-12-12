import { gitExecFileAsyncBuffer } from '../../git/command-runner/git-exec-file'
import type { PluginGitBytesRunner } from './plugin-git-tree'

export const mainProcessGitBytes: PluginGitBytesRunner = async (args, options) =>
  (
    await gitExecFileAsyncBuffer(args, {
      cwd: options.cwd,
      timeout: options.timeoutMs,
      maxBuffer: options.maxBytes,
      ...(options.stdin !== undefined ? { stdin: options.stdin } : {})
    })
  ).stdout
