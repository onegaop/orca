import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { RefreshCw, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import type {
  DeveloperPermissionId,
  DeveloperPermissionState
} from '../../../../../shared/app-lifecycle/permissions/developer-permissions-types'
import { Button } from '../../ui/button'
import { translate } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'
import { DEVELOPER_PERMISSION_DEFINITIONS } from './developer-permission-definitions'
import { DeveloperPermissionActions } from './DeveloperPermissionActions'
import { LocalNetworkConnectionTest } from './LocalNetworkConnectionTest'
import {
  developerPermissionStatusClass,
  developerPermissionStatusLabel
} from './developer-permission-status'
import { showDeveloperPermissionRequestNotice } from './developer-permission-request-notice'
import { TerminalTccAttributionNotice } from './TerminalTccAttributionNotice'
import { SETTINGS_GROUP_ROW_BLEED_CLASS, SettingsGroup } from '../section-layout/SettingsGroup'
import { cn } from '@/lib/class-names'
import {
  DEVELOPER_PERMISSIONS_OVERVIEW_ID,
  getDeveloperPermissionSettingId
} from './developer-permissions-search'

export function DeveloperPermissionsPane(): React.JSX.Element {
  const t = useTranslate()
  const [states, setStates] = useState<DeveloperPermissionState[]>([])
  const [loading, setLoading] = useState(true)
  const [pendingId, setPendingId] = useState<DeveloperPermissionId | null>(null)
  const mountedRef = useRef(true)
  const refreshSequenceRef = useRef(0)

  const stateById = useMemo(
    () => new Map(states.map((state) => [state.id, state] as const)),
    [states]
  )

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      refreshSequenceRef.current += 1
    }
  }, [])

  const refresh = useCallback(async (): Promise<void> => {
    const refreshId = refreshSequenceRef.current + 1
    refreshSequenceRef.current = refreshId
    setLoading(true)
    try {
      const nextStates = await window.api.developerPermissions.getStatus()
      if (mountedRef.current && refreshId === refreshSequenceRef.current) {
        setStates(nextStates)
      }
    } catch {
      if (mountedRef.current && refreshId === refreshSequenceRef.current) {
        toast.error(
          translate(
            'auto.components.settings.DeveloperPermissionsPane.a552887288',
            'Could not load developer permissions'
          )
        )
      }
    } finally {
      if (mountedRef.current && refreshId === refreshSequenceRef.current) {
        setLoading(false)
      }
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  // Refresh after returning from System Settings so permission chips update without idle systemPreferences polling.
  useEffect(() => {
    const onFocus = (): void => {
      void refresh()
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [refresh])

  const request = async (id: DeveloperPermissionId): Promise<void> => {
    setPendingId(id)
    try {
      const result = await window.api.developerPermissions.request({ id })
      if (!mountedRef.current) {
        return
      }
      await refresh()
      if (!mountedRef.current) {
        return
      }
      showDeveloperPermissionRequestNotice(result, () => {
        void window.api.developerPermissions.openSettings({ id: 'local-network' })
      })
    } catch {
      if (mountedRef.current) {
        toast.error(
          t(
            'auto.components.settings.DeveloperPermissionsPane.bfa3402305',
            'Could not request permission'
          )
        )
      }
    } finally {
      if (mountedRef.current) {
        setPendingId(null)
      }
    }
  }

  return (
    <div className="space-y-10">
      <TerminalTccAttributionNotice />
      <SettingsGroup
        id={DEVELOPER_PERMISSIONS_OVERVIEW_ID}
        title={
          <span className="flex items-center gap-2">
            <ShieldCheck className="size-4" />
            {t(
              'auto.components.settings.DeveloperPermissionsPane.6f011b9bf6',
              "Terminal tools inherit Orca's macOS privacy envelope."
            )}
          </span>
        }
        description={t(
          'auto.components.settings.DeveloperPermissionsPane.6326a4c5cc',
          'Use these controls when a CLI, local app, or automation tool needs macOS privacy access. Orca does not ask at startup.'
        )}
        action={
          <Button variant="outline" size="sm" className="gap-1.5" onClick={() => void refresh()}>
            <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
            {t('auto.components.settings.DeveloperPermissionsPane.4c17304beb', 'Refresh')}
          </Button>
        }
      >
        {DEVELOPER_PERMISSION_DEFINITIONS.map((permission) => {
          const state = stateById.get(permission.id)
          const status = state?.status
          const pending = pendingId === permission.id
          const settingId = getDeveloperPermissionSettingId(permission.id)

          return (
            <div key={permission.id} data-settings-row="">
              <div
                data-settings-section={settingId}
                className={cn(
                  SETTINGS_GROUP_ROW_BLEED_CLASS,
                  'flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3'
                )}
              >
                <div className="flex min-w-0 grow basis-56 items-start gap-3">
                  <div className="mt-0.5 text-muted-foreground">{permission.icon}</div>
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium">{permission.label}</span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider ${developerPermissionStatusClass(
                          status
                        )}`}
                      >
                        {permission.id === 'full-disk-access' &&
                          t('auto.components.settings.DeveloperPermissionsPane.appStatus', 'App: ')}
                        {developerPermissionStatusLabel(permission.id, status, t)}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">{permission.description}</p>
                    {permission.id === 'local-network' && status === 'ready' && (
                      <p className="text-xs text-muted-foreground">
                        {t(
                          'auto.components.settings.DeveloperPermissionsPane.localNetworkBelowMacos15Note',
                          'macOS 14 and earlier do not require a separate Local Network privacy permission; local network access is allowed by default.'
                        )}
                      </p>
                    )}
                    {permission.id === 'full-disk-access' && state?.terminalHostStatus && (
                      <p className="text-xs text-muted-foreground">
                        {t(
                          'auto.components.settings.DeveloperPermissionsPane.terminalHostStatus',
                          'Terminal hosts: '
                        )}
                        {developerPermissionStatusLabel(permission.id, state.terminalHostStatus, t)}
                        {state.terminalHostStatus !== 'granted' && (
                          <>
                            {' '}
                            {t(
                              'auto.components.settings.DeveloperPermissionsPane.terminalHostRecovery',
                              'If a terminal cannot read protected files, save its work and close it in Terminal → Manage Sessions. Restart the daemon if new terminals are also affected; restarting closes its current terminals.'
                            )}
                          </>
                        )}
                      </p>
                    )}
                  </div>
                </div>
                <DeveloperPermissionActions
                  id={permission.id}
                  actionLabel={permission.actionLabel}
                  pending={pending}
                  status={status}
                  onRequest={(id) => void request(id)}
                />
              </div>
              {permission.id === 'local-network' && <LocalNetworkConnectionTest />}
            </div>
          )
        })}
      </SettingsGroup>
    </div>
  )
}
