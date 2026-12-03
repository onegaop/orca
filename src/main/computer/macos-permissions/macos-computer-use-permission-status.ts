import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import type {
  ComputerUsePermissionId,
  ComputerUsePermissionStatus,
  ComputerUsePermissionStatusResult
} from '../../../shared/computer/computer-use-permissions-types'
import {
  resolveMacOSComputerUseAppPath,
  resolveMacOSComputerUseExecutablePath
} from '../macos-native/macos-native-provider-paths'
import {
  hasMacOSQuarantineAttribute,
  materializeMacOSComputerUseApp,
  startMacOSComputerUseJob
} from '../macos-native/macos-computer-use-launch'
import { formatMacOSComputerUseLaunchError } from '../macos-native/macos-computer-use-launch-diagnostics'
import { RuntimeClientError } from '../runtime-client-error'

// Covers both settled TCC reads (up to ~2 s each, run in parallel) with room for a slow spawn.
const PERMISSION_STATUS_HELPER_TIMEOUT_MS = 10_000

type HelperPermissionStatus = Partial<
  Record<ComputerUsePermissionId, ComputerUsePermissionStatus> & { sessionLocked: boolean }
>

// onHelperSpawn fires when the helper actually starts, so launch budgets measure real spawns.
export function getComputerUsePermissionStatus(
  onHelperSpawn: () => void = () => {}
): Promise<ComputerUsePermissionStatusResult> {
  return getComputerUsePermissionStatusAsync(onHelperSpawn)
}

async function getComputerUsePermissionStatusAsync(
  onHelperSpawn: () => void
): Promise<ComputerUsePermissionStatusResult> {
  if (process.platform !== 'darwin') {
    return {
      platform: process.platform,
      helperAppPath: null,
      helperUnavailableReason: null,
      permissions: [
        { id: 'accessibility', status: 'unsupported' },
        { id: 'screenshots', status: 'unsupported' }
      ]
    }
  }

  const helperAppPath = resolveMacOSComputerUseAppPath()
  const executablePath = resolveMacOSComputerUseExecutablePath()
  const unavailableReason = resolveComputerUseHelperUnavailableReason()
  if (!helperAppPath || !executablePath || unavailableReason) {
    return createUnavailablePermissionStatus(
      unavailableReason ?? 'Orca Computer Use.app was not found',
      helperAppPath
    )
  }

  const standaloneApp = await materializeMacOSComputerUseApp(helperAppPath)
  const raw = await readPermissionStatusFromHelper(standaloneApp, onHelperSpawn)

  return {
    platform: process.platform,
    helperAppPath: standaloneApp,
    helperUnavailableReason: null,
    permissions: [
      { id: 'accessibility', status: raw.accessibility ?? 'not-granted' },
      { id: 'screenshots', status: raw.screenshots ?? 'not-granted' }
    ],
    sessionLocked: raw.sessionLocked === true
  }
}

// Answers from the bundle layout alone, without launching the helper.
export function resolveComputerUseHelperUnavailableReason(): string | null {
  const helperAppPath = resolveMacOSComputerUseAppPath()
  if (!helperAppPath) {
    return 'Orca Computer Use.app was not found'
  }
  if (!resolveMacOSComputerUseExecutablePath()) {
    return `${helperAppPath}/Contents/MacOS/orca-computer-use-macos was not found`
  }
  return null
}

function createUnavailablePermissionStatus(
  reason: string,
  helperAppPath: string | null
): ComputerUsePermissionStatusResult {
  return {
    platform: process.platform,
    helperAppPath,
    helperUnavailableReason: reason,
    permissions: [
      { id: 'accessibility', status: 'not-granted' },
      { id: 'screenshots', status: 'not-granted' }
    ]
  }
}

async function readPermissionStatusFromHelper(
  appPath: string,
  onHelperSpawn: () => void
): Promise<HelperPermissionStatus> {
  const directory = await mkdtemp(join(tmpdir(), 'orca-computer-use-status-'))
  const output = join(directory, 'status.json')
  const probe = startMacOSComputerUseJob(appPath, ['--status-output', output], directory)
  try {
    await probe.started
    onHelperSpawn()
    const deadline = performance.now() + PERMISSION_STATUS_HELPER_TIMEOUT_MS
    while (performance.now() < deadline) {
      try {
        const status: HelperPermissionStatus = JSON.parse(await readFile(output, 'utf8'))
        return status
      } catch (error) {
        if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
          throw error
        }
      }
      await delay(100)
    }
    const [quarantined, serviceDetail] = await Promise.all([
      hasMacOSQuarantineAttribute(appPath),
      probe.inspectFailure()
    ])
    throw new RuntimeClientError(
      'accessibility_error',
      formatMacOSComputerUseLaunchError({
        operation: 'status-timeout',
        appPath,
        quarantined,
        serviceDetail
      })
    )
  } finally {
    try {
      await probe.stop()
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  }
}
