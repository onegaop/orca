import { runProcess } from '@orca/process-host'
import { RuntimeClientError } from '../runtime-client-error'
import { hasMacOSQuarantineAttribute } from '../macos-native/macos-computer-use-launch'
import { formatMacOSComputerUseLaunchError } from '../macos-native/macos-computer-use-launch-diagnostics'

const OPEN_HELPER_TIMEOUT_MS = 10_000

export async function openMacOSComputerUsePermissionHelper(
  helperAppPath: string,
  helperArgs: string[]
): Promise<void> {
  const openResult = await runProcess({
    program: '/usr/bin/open',
    args: ['-n', helperAppPath, '--args', ...helperArgs],
    timeoutMs: OPEN_HELPER_TIMEOUT_MS,
    maxOutputBytes: 8192
  })
  if (openResult.code !== 0 || openResult.timedOut) {
    const quarantined = await hasMacOSQuarantineAttribute(helperAppPath)
    throw new RuntimeClientError(
      'accessibility_error',
      formatMacOSComputerUseLaunchError({
        operation: 'open',
        appPath: helperAppPath,
        stderr: openResult.stderr,
        exitCode: openResult.code,
        timedOut: openResult.timedOut,
        quarantined
      })
    )
  }
}

export async function closeExistingMacOSPermissionHelpers(): Promise<void> {
  // Preserve concurrent status probes when replacing permission-setup helpers.
  const setupHelperPatterns = [
    'orca-computer-use-macos[[:space:]]+--permission([[:space:]]|$)',
    'orca-computer-use-macos[[:space:]]+--permissions([[:space:]]|$)'
  ]
  for (const pattern of setupHelperPatterns) {
    // Only actual completion permits a later launch; a timeout can settle before child exit.
    await runProcess({
      program: '/usr/bin/pkill',
      args: ['-f', pattern],
      timeoutMs: null,
      stdio: 'ignore'
    }).catch(() => undefined)
  }
}
