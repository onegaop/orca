import type { AgentCliUpdateAgent } from '../../shared/agent-launch/installation/agent-cli-update'
import { compareAppVersions } from '../../shared/app-lifecycle/identity/app-version'
import { installedVersion } from './agent-cli-installed-version'
import { latestAgentCliRelease } from './agent-cli-latest-release'
import type { OwnAgentCli } from './agent-cli-own-install'
import { agentCliUpdateDefinition, type AgentCliUpdatePlan } from './agent-cli-update-agents'

export function updatePlan(agent: AgentCliUpdateAgent, cli: OwnAgentCli, version: string) {
  return agentCliUpdateDefinition(agent).plan(version, cli.realPath)
}

export function planCommand(cli: OwnAgentCli, plan: AgentCliUpdatePlan): string {
  return plan.runnable ? [cli.command, ...plan.args].join(' ') : plan.command
}

export function latestRelease(
  agent: AgentCliUpdateAgent,
  installed: string,
  realPath: string,
  env: Readonly<Record<string, string>>
): Promise<string | null> {
  return latestAgentCliRelease(agentCliUpdateDefinition(agent).latest(installed, realPath, env))
}

export async function readReleaseState(
  agent: AgentCliUpdateAgent,
  cli: OwnAgentCli,
  recheck: boolean
): Promise<{ version: string; latest: string; behind: boolean } | null> {
  const version = await installedVersion(agent, cli, recheck)
  // Which release line is latest can depend on the installed major and installation channel.
  const latest = version ? await latestRelease(agent, version, cli.realPath, cli.env) : null
  if (!version || !latest) {
    return null
  }
  return { version, latest, behind: compareAppVersions(version, latest) < 0 }
}
