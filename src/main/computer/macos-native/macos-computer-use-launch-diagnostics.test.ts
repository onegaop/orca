import { describe, expect, it } from 'vitest'
import {
  extractLaunchctlFailureSummary,
  formatMacOSComputerUseLaunchError
} from './macos-computer-use-launch-diagnostics'

describe('macOS Computer Use launch diagnostics', () => {
  it('explains Gatekeeper quarantine clearly instead of a generic timeout', () => {
    const message = formatMacOSComputerUseLaunchError({
      operation: 'status-timeout',
      appPath:
        '/Users/test/Library/Application Support/orca/computer-use/macos/abc/Orca Computer Use.app',
      quarantined: true,
      serviceDetail: 'last exit code = 1'
    })
    expect(message).toContain('com.apple.quarantine')
    expect(message).toContain('xattr -dr com.apple.quarantine /Applications/Orca.app')
    expect(message).toContain('last exit code = 1')
  })

  it('surfaces LaunchServices refusal details on open -n failures', () => {
    const message = formatMacOSComputerUseLaunchError({
      operation: 'open',
      appPath:
        '/Users/test/Library/Application Support/orca/computer-use/macos/abc/Orca Computer Use.app',
      stderr: 'LSOpenURLsWithRole() failed with error -10826 (launch-disabled)',
      exitCode: 1
    })
    expect(message).toContain('LaunchServices')
    expect(message).toContain('launch-disabled')
  })

  it('includes launchctl exit code or stderr on non-quarantined failures', () => {
    expect(
      formatMacOSComputerUseLaunchError({
        operation: 'start',
        appPath: '/tmp/Orca Computer Use.app',
        stderr: 'Bootstrap failed: 5: Input/output error',
        exitCode: 5
      })
    ).toBe('Could not start the macOS Computer Use job: Bootstrap failed: 5: Input/output error')

    expect(
      formatMacOSComputerUseLaunchError({
        operation: 'open',
        appPath: '/tmp/Orca Computer Use.app',
        exitCode: 1
      })
    ).toBe('Could not open Orca Computer Use permission assistant: open -n exited with code 1.')
  })

  it('extracts non-zero exit lines from launchctl print output', () => {
    const sample = [
      'gui/501/com.stablyai.orca.computer-use.session.123 = {',
      '  state = not running',
      '  last exit code = 137',
      '  last exit reason = killed',
      '}'
    ].join('\n')
    expect(extractLaunchctlFailureSummary(sample)).toBe(
      'last exit code = 137, last exit reason = killed'
    )
    expect(extractLaunchctlFailureSummary('  last exit code = 0\n')).toBeNull()
    expect(extractLaunchctlFailureSummary('  last exit code = (never exited)\n')).toBeNull()
  })
})
