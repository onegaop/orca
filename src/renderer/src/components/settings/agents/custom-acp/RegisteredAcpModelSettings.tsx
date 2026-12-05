import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { callStructuredAgentSession } from '@/runtime/native-chat/requests/structured-agent-session-call'
import { useHostStructuredAgentCatalog } from '@/runtime/native-chat/agent-catalogs/use-host-structured-agent'
import { isCustomAcpAgentId } from '../../../../../../shared/agent-launch/custom-acp/custom-acp-agent'
import type { AgentSessionModelCatalogResult } from '../../../../../../shared/agent-session/agent-session-wire'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { SettingsGroup } from '../../section-layout/SettingsGroup'

export function RegisteredAcpModelSettings({ target }: { target: RuntimeClientTarget }) {
  const t = useTranslate()
  const agents = useHostStructuredAgentCatalog(target)?.filter(
    ({ agent, disabled }) => isCustomAcpAgentId(agent) && !disabled
  )
  if (!agents?.length) {
    return null
  }
  return (
    <SettingsGroup
      title={t('settings.agents.customAcp.catalog.title', 'Custom ACP models')}
      description={t(
        'settings.agents.customAcp.catalog.description',
        'See the models last reported on this host. Refresh to ask the provider for its list without opening a chat.'
      )}
    >
      {agents.map(({ agent, label }) => (
        <RegisteredAcpModelRow
          key={`${target.kind === 'environment' ? target.environmentId : 'local'}:${agent}`}
          agent={agent}
          label={label ?? agent}
          target={target}
        />
      ))}
    </SettingsGroup>
  )
}

function RegisteredAcpModelRow({
  agent,
  label,
  target
}: {
  agent: string
  label: string
  target: RuntimeClientTarget
}) {
  const t = useTranslate()
  const [catalog, setCatalog] = useState<AgentSessionModelCatalogResult>()
  const [status, setStatus] = useState<
    'loading' | 'refreshing' | 'ready' | 'failed' | 'timed-out' | 'signed-out'
  >('loading')
  const requests = useRef({ revision: 0 })
  useEffect(() => {
    const scope = requests.current
    const request = ++scope.revision
    void callStructuredAgentSession<AgentSessionModelCatalogResult>(
      target,
      'agentSession.modelCatalog',
      { agent, savedOnly: true }
    ).then(
      (result) => {
        if (request === scope.revision) {
          setCatalog(result)
          setStatus('ready')
        }
      },
      () => {
        if (request === scope.revision) {
          setStatus('failed')
        }
      }
    )
    return () => {
      scope.revision++
    }
  }, [agent, target])
  const refresh = async () => {
    const scope = requests.current
    const request = ++scope.revision
    setStatus('refreshing')
    try {
      const result = await callStructuredAgentSession<AgentSessionModelCatalogResult>(
        target,
        'agentSession.modelCatalog',
        { agent, initializeOnly: true }
      )
      if (request !== scope.revision) {
        return
      }
      if (result.previewError === 'timeout') {
        setStatus('timed-out')
      } else if (result.unavailable?.reason === 'notSignedIn') {
        setStatus('signed-out')
      } else if (result.origin === 'unknown' || result.unavailable) {
        setStatus('failed')
      } else {
        setCatalog(result)
        setStatus('ready')
      }
    } catch {
      if (request === scope.revision) {
        setStatus('failed')
      }
    }
  }
  const models = catalog?.origin === 'probe' ? catalog.models : []
  const reportedEmpty = catalog?.origin === 'probe' && catalog.previewReportedEmpty
  const current = models.find((row) => row.isDefault)
  const projectScoped = models.some((row) => row.projectDefaultOnPick)
  return (
    <div data-settings-row="" className="space-y-1 py-3">
      <div className="flex items-center justify-between gap-3">
        <div className="text-sm font-medium">{label}</div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={status === 'refreshing'}
          onClick={() => void refresh()}
        >
          {t('settings.agents.customAcp.catalog.refresh', 'Refresh models')}
        </Button>
      </div>
      {current || projectScoped ? (
        <p className="text-xs text-muted-foreground">
          {current
            ? t(
                'settings.agents.customAcp.catalog.reportedDefault',
                'Last reported default: {{model}}',
                { model: current.label }
              )
            : t(
                'settings.agents.customAcp.catalog.projectDefaultNotReported',
                'Project default not reported.'
              )}
        </p>
      ) : null}
      {models.length > 0 ? (
        <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {models.map((model) => (
            <li key={model.id}>{model.label}</li>
          ))}
        </ul>
      ) : null}
      <div role="status" className="text-xs text-muted-foreground empty:hidden">
        {status === 'loading' || status === 'refreshing'
          ? t('settings.agents.customAcp.catalog.loading', 'Reading reported models…')
          : status === 'timed-out'
            ? t(
                'settings.agents.customAcp.catalog.timedOut',
                'Refreshing models timed out. Try again.'
              )
            : status === 'failed'
              ? t(
                  'settings.agents.customAcp.catalog.failed',
                  'The host could not read the model list.'
                )
              : status === 'signed-out'
                ? t(
                    'settings.agents.customAcp.catalog.signedOut',
                    'Sign in to this agent on the host, then refresh models.'
                  )
                : models.length === 0
                  ? reportedEmpty
                    ? t(
                        'settings.agents.customAcp.catalog.reportedEmpty',
                        'The agent reported no available models.'
                      )
                    : t(
                        'settings.agents.customAcp.catalog.empty',
                        'This agent has not reported any models yet.'
                      )
                  : null}
      </div>
    </div>
  )
}
