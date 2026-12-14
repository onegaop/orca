import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ExternalLink, RefreshCw, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import type {
  ComputerUsePermissionId,
  ComputerUsePermissionState
} from '../../../../../shared/computer/computer-use-permissions-types'
import { ORCA_CLOUD_TEAM_POLICY_FLAGS } from '../../../../../shared/orca-profiles/orca-cloud-team-policy'
import { useAppStore } from '@/store/index'
import { useOrcaTeamFeatureBlocked } from '@/lib/orca-team-policy'
import { Button } from '../../ui/button'
import { Badge } from '../../ui/badge'
import { ComputerUseManualFallbackRow } from './ComputerUseManualFallbackRow'
import { ComputerUseSkillSetupPanel } from './ComputerUseSkillSetupPanel'
import {
  COMPUTER_USE_PERMISSIONS,
  computerUseStatusClass,
  computerUseStatusLabel
} from './computer-use-permission-definitions'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { SettingsRow } from '../form-controls/SettingsFormControls'
import { COMPUTER_USE_SETTINGS_TARGET_ID } from './computer-use-search'
import { translate } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'

export function ComputerUsePane(): React.JSX.Element {
  const t = useTranslate()
  const blocked = useOrcaTeamFeatureBlocked(ORCA_CLOUD_TEAM_POLICY_FLAGS.computerUse)
  if (blocked) {
    return (
      <SettingsGroup id={COMPUTER_USE_SETTINGS_TARGET_ID}>
        <SettingsRow
          label={t('settings.computerUse.teamDisabled', 'Computer Use is turned off by your team.')}
          control={null}
        />
      </SettingsGroup>
    )
  }
  return <ComputerUseSetup />
}

function ComputerUseSetup(): React.JSX.Element {
  const t = useTranslate()
  const [platform, setPlatform] = useState<NodeJS.Platform | null>(null)
  const [helperAppPath, setHelperAppPath] = useState<string | null>(null)
  const [states, setStates] = useState<ComputerUsePermissionState[]>([])
  const [loading, setLoading] = useState(true)
  const [pendingId, setPendingId] = useState<ComputerUsePermissionId | null>(null)
  const [resetting, setResetting] = useState(false)
  // Permission resets invalidate older status probes.
  const resettingRef = useRef(false)
  const permissionOperationSequence = useRef(0)
  const mountedRef = useRef(true)
  const [helperUnavailableReason, setHelperUnavailableReason] = useState<string | null>(null)

  const stateById = useMemo(
    () => new Map(states.map((state) => [state.id, state.status] as const)),
    [states]
  )
  const grantedCount = COMPUTER_USE_PERMISSIONS.filter(
    (permission) => stateById.get(permission.id) === 'granted'
  ).length
  const allGranted = grantedCount === COMPUTER_USE_PERMISSIONS.length
  const checking = loading && states.length === 0
  const setupUnavailable = helperUnavailableReason !== null
  const resetAccessDisabled =
    resetting || loading || states.length === 0 || pendingId !== null || setupUnavailable
  const summaryTitle = checking
    ? t(
        'auto.components.settings.computerUseSummary.checkingTitle',
        'Checking Computer Use access.'
      )
    : setupUnavailable
      ? t(
          'auto.components.settings.computerUseSummary.unavailableTitle',
          'Computer Use is unavailable.'
        )
      : allGranted
        ? t('auto.components.settings.computerUseSummary.readyTitle', 'Computer Use is ready.')
        : t(
            'auto.components.settings.computerUseSummary.permissionsTitle',
            'Finish setup to use local apps.'
          )
  const missingCount = COMPUTER_USE_PERMISSIONS.length - grantedCount
  const summaryDescription = checking
    ? t(
        'auto.components.settings.computerUseSummary.checkingDescription',
        'Orca is checking macOS privacy permissions for the Computer Use helper.'
      )
    : setupUnavailable
      ? t(
          'auto.components.settings.computerUseSummary.unavailableDescription',
          'Computer Use permissions are unavailable because {{value0}}.',
          { value0: helperUnavailableReason }
        )
      : allGranted
        ? t(
            'auto.components.settings.computerUseSummary.readyDescription',
            'Agents can inspect and operate app windows when you ask.'
          )
        : t(
            'auto.components.settings.computerUseSummary.permissionsRequired',
            '{{value0}} permissions required before agents can operate app windows.',
            {
              value0: missingCount,
              count: missingCount,
              defaultValue_one:
                '{{value0}} permission required before agents can operate app windows.'
            }
          )

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      permissionOperationSequence.current += 1
    }
  }, [])

  const refresh = useCallback(async (): Promise<void> => {
    if (resettingRef.current) {
      return
    }

    const operationId = ++permissionOperationSequence.current
    setLoading(true)
    try {
      const result = await window.api.computerUsePermissions.getStatus()
      if (operationId !== permissionOperationSequence.current) {
        return
      }
      if (!mountedRef.current) {
        return
      }
      if (result.helperAppPath) {
        setHelperAppPath(result.helperAppPath)
      }
      setPlatform(result.platform)
      setHelperAppPath(result.helperAppPath)
      setStates(result.permissions)
      setHelperUnavailableReason(result.helperUnavailableReason)
    } catch (error) {
      if (operationId !== permissionOperationSequence.current || !mountedRef.current) {
        return
      }
      toast.error(
        error instanceof Error
          ? error.message
          : translate(
              'auto.components.settings.ComputerUsePane.2168fa5ab0',
              'Could not load Computer Use permissions'
            )
      )
    } finally {
      if (operationId === permissionOperationSequence.current && mountedRef.current) {
        setLoading(false)
      }
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  // Refresh after returning from System Settings instead of polling an idle pane.
  useEffect(() => {
    const onFocus = (): void => {
      void refresh()
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [refresh])

  const openPermission = async (id: ComputerUsePermissionId): Promise<void> => {
    useAppStore.getState().recordFeatureInteraction('computer-use-setup')
    setPendingId(id)
    try {
      const result = await window.api.computerUsePermissions.openSetup({ id })
      if (!mountedRef.current) {
        return
      }
      if (result.helperAppPath) {
        setHelperAppPath(result.helperAppPath)
      }
      if (result.launchQueued) {
        toast.message(
          t(
            'auto.components.settings.ComputerUsePane.794807aa21',
            'Queued macOS Privacy & Security; a newer request or a reset may replace it'
          )
        )
      } else if (result.launchedHelper) {
        toast.message(
          t(
            'auto.components.settings.ComputerUsePane.697005758f',
            'Opened macOS Privacy & Security'
          )
        )
      } else {
        toast.message(
          result.platform === 'darwin'
            ? t(
                'auto.components.settings.ComputerUsePane.740766c291',
                'Computer Use setup is already complete'
              )
            : t(
                'auto.components.settings.ComputerUsePane.7801ac08ec',
                'Computer Use permissions are only required on macOS'
              )
        )
      }
    } catch (error) {
      if (mountedRef.current) {
        toast.error(
          error instanceof Error
            ? error.message
            : t(
                'auto.components.settings.ComputerUsePane.5c45349665',
                'Could not open Computer Use permissions'
              )
        )
      }
    } finally {
      if (mountedRef.current) {
        setPendingId(null)
      }
    }
  }

  const resetAccess = async (): Promise<void> => {
    if (resettingRef.current) {
      return
    }

    resettingRef.current = true
    const operationId = ++permissionOperationSequence.current
    setResetting(true)
    try {
      const result = await window.api.computerUsePermissions.reset()
      if (operationId !== permissionOperationSequence.current) {
        return
      }
      if (!mountedRef.current) {
        return
      }
      if (result.helperAppPath) {
        setHelperAppPath(result.helperAppPath)
      }
      setPlatform(result.platform)
      setHelperAppPath(result.helperAppPath)
      setStates(result.permissions)
      setHelperUnavailableReason(result.helperUnavailableReason)
      toast.message(
        t('auto.components.settings.ComputerUsePane.f189f448a3', 'Reset Computer Use access')
      )
    } catch (error) {
      if (operationId !== permissionOperationSequence.current || !mountedRef.current) {
        return
      }
      toast.error(
        error instanceof Error
          ? error.message
          : t(
              'auto.components.settings.ComputerUsePane.3383ea1aab',
              'Could not reset Computer Use permissions'
            )
      )
    } finally {
      if (operationId === permissionOperationSequence.current && mountedRef.current) {
        resettingRef.current = false
        setResetting(false)
        setLoading(false)
      }
    }
  }

  const isMac = platform === null || platform === 'darwin'

  return (
    <div className="space-y-10">
      {isMac ? (
        <SettingsGroup id={COMPUTER_USE_SETTINGS_TARGET_ID}>
          <div className="flex flex-wrap items-start justify-between gap-4 py-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-medium">
                <ShieldCheck className="size-4" />
                {summaryTitle}
                {allGranted ? (
                  <Badge
                    variant="outline"
                    className="border-emerald-500/30 text-emerald-700 dark:text-emerald-300"
                  >
                    {t('auto.components.settings.ComputerUsePane.0c29da5805', 'Ready')}
                  </Badge>
                ) : null}
              </div>
              <p className="text-xs text-muted-foreground">{summaryDescription}</p>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="shrink-0 gap-1.5"
              disabled={resetting}
              onClick={() => void refresh()}
            >
              <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
              {t('auto.components.settings.ComputerUsePane.d95d1cfab8', 'Refresh')}
            </Button>
          </div>

          {COMPUTER_USE_PERMISSIONS.map((permission) => {
            const status = stateById.get(permission.id)
            const pending = pendingId === permission.id

            return (
              <div
                key={permission.id}
                data-settings-row=""
                className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3"
              >
                <div className="flex min-w-0 grow basis-48 items-start gap-3">
                  <div className="mt-0.5 text-muted-foreground">{permission.icon}</div>
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium">
                        {t(permission.labelKey, permission.labelDefault)}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider ${computerUseStatusClass(
                          status
                        )}`}
                      >
                        {computerUseStatusLabel(status, t)}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {t(permission.descriptionKey, permission.descriptionDefault)}
                    </p>
                  </div>
                </div>
                <div className="ml-auto flex shrink-0 justify-end">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={
                      resetting ||
                      pending ||
                      status === 'unsupported' ||
                      helperUnavailableReason !== null
                    }
                    onClick={() => void openPermission(permission.id)}
                    className="gap-1.5"
                  >
                    <ExternalLink className="size-3.5" />
                    {t('auto.components.settings.ComputerUsePane.45f8e22c2e', 'Open')}
                  </Button>
                </div>
              </div>
            )
          })}
          {!setupUnavailable && helperAppPath ? (
            <ComputerUseManualFallbackRow
              helperAppPath={helperAppPath}
              disabled={resetting}
              onHelperAppPathUpdated={setHelperAppPath}
            />
          ) : null}
          <button
            type="button"
            disabled={resetAccessDisabled}
            onClick={() => void resetAccess()}
            className="mb-3 ml-auto block w-28 text-right text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
          >
            {resetting
              ? t('auto.components.settings.ComputerUsePane.506f2acf7a', 'Resetting access...')
              : t('auto.components.settings.ComputerUsePane.6b17602073', 'Reset access')}
          </button>
        </SettingsGroup>
      ) : null}

      <SettingsGroup id={isMac ? undefined : COMPUTER_USE_SETTINGS_TARGET_ID}>
        {/* The inline panel adds pt-1.5 of its own; this evens the top inset with the bottom. */}
        <div className="pb-4 pt-2.5">
          <ComputerUseSkillSetupPanel />
        </div>
      </SettingsGroup>
    </div>
  )
}
