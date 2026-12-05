import { homedir } from 'node:os'
import { isAbsolute } from 'node:path'
import { runProcess } from '@orca/process-host'
import { resolveAcpLaunchCommandAsync } from '../launch/acp-launch-command'
import { customAcpAgentHasAccountQuota, customAcpLaunchSpecFor } from './custom-acp-agent-registry'
import { quotaUnavailable, readCustomAcpQuotaResponse } from './custom-acp-quota-response'
import type { CustomAcpQuotaResult } from '../../../shared/agent-usage/custom-acp-quota'
import { resolveHostStructuredAgentLaunchEnvironment } from '../../runtime/agent-session/launch/structured-agent-launch-support'

const reads = new Set<string>()

export async function readCustomAcpAccountQuota(
  agent: string,
  settings: Parameters<typeof resolveHostStructuredAgentLaunchEnvironment>[1],
  signal?: AbortSignal
): Promise<CustomAcpQuotaResult> {
  const spec = customAcpLaunchSpecFor(agent)
  if (!spec || !customAcpAgentHasAccountQuota(agent)) {
    return quotaUnavailable('unsupported')
  }
  if (reads.has(agent)) {
    return quotaUnavailable('busy')
  }
  reads.add(agent)
  try {
    const env = await resolveHostStructuredAgentLaunchEnvironment(agent, settings)
    if (!customAcpAgentHasAccountQuota(agent) || spec !== customAcpLaunchSpecFor(agent)) {
      return quotaUnavailable('unsupported')
    }
    const { command } = await resolveAcpLaunchCommandAsync(spec, env, { dataDirectory: null })
    if (!isAbsolute(command)) {
      return quotaUnavailable('unavailable')
    }
    const output = await runProcess({
      program: command,
      args: ['quota', '--json'],
      cwd: homedir(),
      env,
      signal,
      timeoutMs: 15_000,
      maxOutputBytes: 64 * 1024
    })
    return readCustomAcpQuotaResponse(output)
  } catch {
    // Process errors can include the executable's path and its captured output.
    return quotaUnavailable('unavailable')
  } finally {
    reads.delete(agent)
  }
}
