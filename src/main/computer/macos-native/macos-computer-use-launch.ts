import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { runProcess } from '@orca/process-host'
import { cloneMacTree } from '../../filesystem/macos-tree-clone'
import { RuntimeClientError } from '../runtime-client-error'
import {
  extractLaunchctlFailureSummary,
  formatMacOSComputerUseLaunchError
} from './macos-computer-use-launch-diagnostics'
import { macOSComputerUseExecutable } from './macos-native-provider-paths'

const JOB_TIMEOUT_MS = 5_000
const HELPER_APP_NAME = 'Orca Computer Use.app'
const CDHASH_ARCH = process.arch === 'x64' ? 'x86_64' : 'arm64'

export async function materializeMacOSComputerUseApp(source: string): Promise<string> {
  const resolvedSource = await realpath(source)
  // A nested app can be its own AX client while Screen Recording still identifies the outer bundle.
  if (!/\.app\//i.test(resolvedSource)) {
    return resolvedSource
  }
  const profile = process.env.ORCA_USER_DATA_PATH
  if (!profile) {
    throw new RuntimeClientError('accessibility_error', 'Orca profile was not configured')
  }
  const root = join(profile, 'computer-use', 'macos')
  const signature = await runProcess({
    program: '/usr/bin/codesign',
    args: ['--display', '--architecture', CDHASH_ARCH, '--verbose=4', resolvedSource],
    timeoutMs: JOB_TIMEOUT_MS,
    maxOutputBytes: 8192
  })
  const hash = /^CDHash=([a-f0-9]{40})$/m.exec(signature.stderr)?.[1]
  if (signature.code !== 0 || !hash) {
    const detail = signature.stderr.trim()
    throw new RuntimeClientError(
      'accessibility_error',
      detail
        ? `Could not identify the Computer Use app signature: ${detail}`
        : 'Could not identify the Computer Use app signature'
    )
  }
  const directory = join(root, hash)
  const bundle = join(directory, HELPER_APP_NAME)
  if (await isDirectory(bundle)) {
    await verifyCopy(bundle, hash)
    return bundle
  }
  await mkdir(root, { recursive: true, mode: 0o700 })
  const staging = await mkdtemp(join(root, '.staging-'))
  try {
    const stagedBundle = join(staging, HELPER_APP_NAME)
    await cloneMacTree(resolvedSource, stagedBundle)
    await verifyCopy(stagedBundle, hash)
    await rename(staging, directory).catch(async (error: unknown) => {
      if (!(await isDirectory(bundle))) {
        throw error
      }
      await verifyCopy(bundle, hash)
    })
    return bundle
  } finally {
    await rm(staging, { recursive: true, force: true })
  }
}

async function verifyCopy(bundle: string, hash: string): Promise<void> {
  const verified = await runProcess({
    program: '/usr/bin/codesign',
    args: [
      '--verify',
      '--architecture',
      CDHASH_ARCH,
      '--strict',
      '-R',
      `=cdhash H"${hash}"`,
      bundle
    ],
    timeoutMs: JOB_TIMEOUT_MS,
    maxOutputBytes: 8192
  })
  if (verified.code !== 0) {
    const detail = verified.stderr.trim()
    throw new RuntimeClientError(
      'accessibility_error',
      detail
        ? `Could not verify the standalone Computer Use app signature: ${detail}`
        : 'Could not verify the standalone Computer Use app signature'
    )
  }
}

export async function hasMacOSQuarantineAttribute(appPath: string): Promise<boolean> {
  const result = await runProcess({
    program: '/usr/bin/xattr',
    args: ['-p', 'com.apple.quarantine', appPath],
    timeoutMs: JOB_TIMEOUT_MS,
    maxOutputBytes: 1024
  }).catch(() => null)
  return result?.code === 0
}

async function isDirectory(path: string): Promise<boolean> {
  return (await stat(path).catch(() => null))?.isDirectory() === true
}

export function startMacOSComputerUseJob(
  appPath: string,
  args: string[],
  directory: string
): {
  started: Promise<void>
  stop: () => Promise<void>
  inspectFailure: () => Promise<string | null>
} {
  const domain = `gui/${process.getuid!()}`
  const label = `com.stablyai.orca.computer-use.session.${randomUUID()}`
  const service = `${domain}/${label}`
  const jobPath = join(directory, 'helper.plist')
  let bootstrapRequested = false
  let stopping: Promise<void> | undefined
  const onExit = (): void => {
    if (bootstrapRequested) {
      // Sidecar exit cannot wait on promises. The cleanup runs independently.
      void runProcess({
        program: '/bin/launchctl',
        args: ['bootout', service],
        timeoutMs: JOB_TIMEOUT_MS,
        stdio: 'ignore'
      }).catch(() => {})
    }
  }
  const started = (async () => {
    await writeFile(
      jobPath,
      JSON.stringify({
        Label: label,
        ProgramArguments: [macOSComputerUseExecutable(appPath), ...args],
        RunAtLoad: true,
        LaunchOnlyOnce: true,
        ExitTimeOut: 2,
        ProcessType: 'Interactive'
      }),
      { mode: 0o600, flag: 'wx' }
    )
    await runJobCommand('/usr/bin/plutil', ['-convert', 'xml1', jobPath], 'prepare', appPath)
    bootstrapRequested = true
    await runJobCommand('/bin/launchctl', ['bootstrap', domain, jobPath], 'start', appPath)
  })()
  process.once('exit', onExit)
  return {
    started,
    inspectFailure: async () => {
      if (!bootstrapRequested) {
        return null
      }
      const status = await runProcess({
        program: '/bin/launchctl',
        args: ['print', service],
        timeoutMs: 2_000,
        maxOutputBytes: 8192
      }).catch(() => null)
      if (!status || status.code !== 0) {
        return null
      }
      return extractLaunchctlFailureSummary(status.stdout)
    },
    stop: () =>
      (stopping ??= started
        .catch(() => {})
        .then(async () => {
          if (bootstrapRequested) {
            const result = await runProcess({
              program: '/bin/launchctl',
              args: ['bootout', service],
              timeoutMs: JOB_TIMEOUT_MS,
              maxOutputBytes: 8192
            })
            if (result.code !== 0 && result.code !== 3) {
              throw new RuntimeClientError(
                'accessibility_error',
                `Could not stop the macOS Computer Use job: ${result.stderr.trim() || 'bootout failed'}`
              )
            }
          }
        })
        .finally(() => process.off('exit', onExit)))
  }
}

async function runJobCommand(
  program: string,
  args: string[],
  operation: 'prepare' | 'start',
  appPath: string
): Promise<void> {
  const result = await runProcess({
    program,
    args,
    timeoutMs: JOB_TIMEOUT_MS,
    maxOutputBytes: 8192
  })
  if (result.code !== 0) {
    const quarantined = operation === 'start' ? await hasMacOSQuarantineAttribute(appPath) : false
    throw new RuntimeClientError(
      'accessibility_error',
      formatMacOSComputerUseLaunchError({
        operation,
        appPath,
        stderr: result.stderr,
        exitCode: result.code,
        timedOut: result.timedOut,
        quarantined
      })
    )
  }
}
