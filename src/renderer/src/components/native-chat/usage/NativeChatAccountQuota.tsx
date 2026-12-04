import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { getIntlLocale } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { callStructuredAgentSession } from '@/runtime/native-chat/requests/structured-agent-session-call'
import type {
  CustomAcpQuota,
  CustomAcpQuotaResult,
  CustomAcpQuotaUnavailable
} from '../../../../../shared/agent-usage/custom-acp-quota'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

function quotaMessage(reason: CustomAcpQuotaUnavailable, t: Translate): string {
  switch (reason) {
    case 'unsupported':
      return t(
        'components.native-chat.usage.quota.unsupported',
        'This agent has no account quota reader configured.'
      )
    case 'loginRequired':
      return t(
        'components.native-chat.usage.quota.loginRequired',
        'Sign in to Ark Code in Ego, then refresh.'
      )
    case 'accessDenied':
      return t(
        'components.native-chat.usage.quota.accessDenied',
        'This account does not have permission to view quota.'
      )
    case 'rateLimited':
      return t(
        'components.native-chat.usage.quota.rateLimited',
        'The quota service is rate limiting requests. Try again shortly.'
      )
    case 'timeout':
      return t(
        'components.native-chat.usage.quota.timeout',
        'The quota request timed out. Try refreshing.'
      )
    case 'busy':
      return t(
        'components.native-chat.usage.quota.busy',
        'Another quota request is running. Try again after it finishes.'
      )
    case 'temporary':
      return t(
        'components.native-chat.usage.quota.temporary',
        'The quota service is temporarily unavailable. Try refreshing.'
      )
    case 'unavailable':
      return t('components.native-chat.usage.quota.unavailable', 'Account quota is unavailable.')
  }
}

function QuotaDetails({ quota }: { quota: CustomAcpQuota }): React.JSX.Element {
  const t = useTranslate()
  const localize = new Intl.NumberFormat(getIntlLocale())
  const pool = quota.pool
  const allocated = quota.limit > 0
  return (
    <div className="space-y-3">
      <p className="font-medium">{quota.month}</p>
      <dl className="grid grid-cols-3 gap-2 tabular-nums">
        <div>
          <dt className="text-xs text-muted-foreground">
            {t('components.native-chat.usage.quota.used', 'Used this month')}
          </dt>
          <dd>{localize.format(quota.used)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">
            {t('components.native-chat.usage.quota.limit', 'Monthly allocation')}
          </dt>
          <dd>{localize.format(quota.limit)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">
            {t('components.native-chat.usage.quota.remaining', 'Remaining')}
          </dt>
          <dd>{localize.format(quota.remaining)}</dd>
        </div>
      </dl>
      <p className="text-xs text-muted-foreground">
        {t('components.native-chat.usage.quota.weighted', 'Weighted tokens')}
        {' · '}
        {!allocated
          ? t('components.native-chat.usage.quota.unallocated', 'Awaiting allocation')
          : quota.remaining <= 0
            ? t('components.native-chat.usage.quota.exhausted', 'Quota exhausted')
            : t('components.native-chat.usage.quota.available', 'Quota available')}
      </p>
      {pool && pool.total > 0 && pool.used >= pool.total ? (
        <p className="text-sm text-chat-warning">
          {t(
            'components.native-chat.usage.quota.poolExhausted',
            'The team quota pool is exhausted.'
          )}
        </p>
      ) : null}
      {quota.models.length > 0 ? (
        <ul className="space-y-1 border-t pt-2 text-xs">
          {quota.models.map((model) => (
            <li key={model.id} className="flex flex-wrap justify-between gap-x-2">
              <span>{model.label}</span>
              <span className="tabular-nums text-muted-foreground">
                {t(
                  'components.native-chat.usage.quota.modelTokens',
                  '{{weighted}} weighted · {{actual}} actual',
                  {
                    weighted: localize.format(model.quotaTokens),
                    actual: localize.format(model.tokens)
                  }
                )}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

export function NativeChatAccountQuota({
  sessionId,
  target
}: {
  sessionId: string
  target: RuntimeClientTarget
}): React.JSX.Element {
  const t = useTranslate()
  const [result, setResult] = useState<CustomAcpQuotaResult | null>(null)
  const [request, setRequest] = useState(0)
  useEffect(() => {
    const abort = new AbortController()
    void callStructuredAgentSession<CustomAcpQuotaResult>(
      target,
      'agentSession.accountUsage',
      {
        sessionId
      },
      { signal: abort.signal }
    ).then(
      (value) => {
        if (!abort.signal.aborted) {
          setResult(
            value.status === 'quota' || value.status === 'quota-unavailable'
              ? value
              : { status: 'quota-unavailable', reason: 'unavailable' }
          )
        }
      },
      () => {
        if (!abort.signal.aborted) {
          setResult({ status: 'quota-unavailable', reason: 'unavailable' })
        }
      }
    )
    return () => abort.abort()
  }, [request, sessionId, target])
  return (
    <div className="space-y-3 p-3 text-sm text-foreground">
      <div aria-live="polite" aria-busy={result === null}>
        {result === null ? (
          t('components.native-chat.usage.quota.loading', 'Loading account quota…')
        ) : result.status === 'quota' ? (
          <QuotaDetails quota={result.quota} />
        ) : (
          quotaMessage(result.reason, t)
        )}
      </div>
      <Button
        variant="outline"
        size="xs"
        disabled={result === null}
        onClick={() => {
          setResult(null)
          setRequest((value) => value + 1)
        }}
      >
        {t('components.native-chat.usage.quota.refresh', 'Refresh quota')}
      </Button>
    </div>
  )
}
