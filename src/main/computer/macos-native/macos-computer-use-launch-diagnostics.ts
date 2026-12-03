export type MacOSComputerUseLaunchErrorContext = {
  operation: 'prepare' | 'start' | 'open' | 'status-timeout'
  appPath: string
  stderr?: string
  exitCode?: number | null
  timedOut?: boolean
  quarantined?: boolean
  serviceDetail?: string | null
}

const LAUNCH_SERVICES_BLOCK_PATTERN =
  /launch-disabled|NSOSStatusErrorDomain|LSOpenURLsWithRole|-10826|-10661|quarantine|malicious/i

export function formatMacOSComputerUseLaunchError(
  context: MacOSComputerUseLaunchErrorContext
): string {
  const detail = [context.stderr?.trim(), context.serviceDetail?.trim()]
    .filter((value): value is string => Boolean(value))
    .join('; ')

  if (context.quarantined) {
    const reasonSuffix = detail ? ` (${detail})` : ''
    return `Orca Computer Use.app is blocked by macOS Gatekeeper quarantine (com.apple.quarantine)${reasonSuffix}. Move Orca.app to /Applications, clear quarantine with "xattr -dr com.apple.quarantine /Applications/Orca.app", and reopen Orca.`
  }

  if (detail && LAUNCH_SERVICES_BLOCK_PATTERN.test(detail)) {
    return `macOS LaunchServices refused to open Orca Computer Use.app (${detail}). Remove duplicate Orca.app copies, clear quarantine if present, and reopen /Applications/Orca.app.`
  }

  if (context.operation === 'status-timeout') {
    if (detail) {
      return `Timed out checking Computer Use permissions (${detail}).`
    }
    return `Timed out checking Computer Use permissions using ${context.appPath}.`
  }

  if (context.operation === 'open') {
    if (context.timedOut) {
      return `Timed out launching Orca Computer Use permission assistant (${context.appPath}).`
    }
    const exitInfo =
      detail ||
      (typeof context.exitCode === 'number' ? `open -n exited with code ${context.exitCode}` : '')
    return `Could not open Orca Computer Use permission assistant: ${exitInfo || 'open -n failed'}.`
  }

  const fallback =
    detail ||
    (context.timedOut
      ? `${context.operation} timed out`
      : typeof context.exitCode === 'number'
        ? `exited with code ${context.exitCode}`
        : 'launch failed')
  return `Could not ${context.operation} the macOS Computer Use job: ${fallback}`
}

export function extractLaunchctlFailureSummary(output: string): string | null {
  const lines = output.split(/\r?\n/)
  const interesting: string[] = []
  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (
      /^last exit code\s*=/i.test(line) ||
      /^last exit reason\s*=/i.test(line) ||
      /^spawn failed/i.test(line)
    ) {
      if (
        !/last exit code\s*=\s*0$/i.test(line) &&
        !/last exit code\s*=\s*\(never exited\)/i.test(line)
      ) {
        interesting.push(line)
      }
    }
  }
  return interesting.length > 0 ? interesting.join(', ') : null
}
