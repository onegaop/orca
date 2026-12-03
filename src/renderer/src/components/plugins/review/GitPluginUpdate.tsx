// @protected-copy scope=file
import { useEffect, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import type { GitPluginUpdateResult } from '../../../../../shared/plugins/approval/git-plugin-update'
import { Button } from '../../ui/button'
import { runPluginUpdateWithProgress } from '../state/plugin-update-approval'
import { PluginUpdateSurface } from './PluginUpdateSurface'
import { PluginUpdateVersions } from './PluginUpdateIdentity'
import type { PluginListEntry } from '../list/plugin-list-entries'
import { PluginUpdateReview } from './PluginUpdateReview'

type UpdateFailure = Extract<GitPluginUpdateResult, { status: 'failed' }>
const failed: UpdateFailure = { status: 'failed', reason: 'install' }

function failureMessage(reason: UpdateFailure['reason'], t: Translate): string {
  switch (reason) {
    case 'auth':
      return t(
        'pluginGitUpdate.authFailed',
        'Git couldn’t access this repository. Check the URL, network connection, and Git credentials on the Orca host.'
      )
    case 'download':
      return t(
        'pluginGitUpdate.downloadFailed',
        'Couldn’t download or verify the Git update. Check the network and try again.'
      )
    case 'missing-ref':
      return t('pluginGitUpdate.missingRef', 'The repository no longer has the installed Git ref.')
    case 'blocked':
      return t('pluginGitUpdate.blocked', 'Orca’s plugin settings or policy blocked this update.')
    case 'changed':
      return t(
        'pluginGitUpdate.changed',
        'The installed plugin or Git ref changed. Check again to review the current update.'
      )
    case 'approval':
      return t('pluginGitUpdate.approvalRequired', 'Review the new access to approve this update.')
    case 'install':
      return t('pluginGitUpdate.installFailed', 'Couldn’t finish the plugin update.')
  }
}

export function GitPluginUpdate({
  entry,
  onClose,
  onBusyChange,
  onUpdated
}: {
  entry: PluginListEntry
  onBusyChange: (busy: boolean) => void
  onClose: () => void
  onUpdated: (pluginKeys: string[]) => Promise<void>
}): React.JSX.Element {
  const t = useTranslate()
  const [result, setResult] = useState<GitPluginUpdateResult | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [updating, setUpdating] = useState(false)
  const [review, setReview] = useState(false)
  const [message, setMessage] = useState('')
  const updateInFlight = useRef(false)
  const { pluginKey } = entry

  useEffect(() => {
    let stale = false
    void window.api.plugins
      .gitUpdate({ action: 'check', pluginKey })
      .catch(() => failed)
      .then((next) => {
        if (!stale) {
          setResult(next)
        }
      })
    return () => {
      stale = true
    }
  }, [pluginKey, attempt])

  const available = result?.status === 'available' ? result : null
  const close = (): void => {
    if (updateInFlight.current) {
      return
    }
    if (review && available) {
      setReview(false)
      setMessage(
        t('pluginGitUpdate.canceled', 'Update canceled. Version {{version}} is still installed.', {
          version: available.installedVersion
        })
      )
      return
    }
    onClose()
  }

  const update = async (): Promise<void> => {
    if (!available || (available.needsApproval && !review) || updateInFlight.current) {
      return
    }
    setReview(false)
    await runPluginUpdateWithProgress(
      (busy) => {
        updateInFlight.current = busy
        setUpdating(busy)
        onBusyChange(busy)
      },
      async () => {
        const next = await window.api.plugins
          .gitUpdate({
            action: 'apply',
            pluginKey,
            token: available.token,
            approved: available.needsApproval
          })
          .catch(() => failed)
        if (next.status !== 'updated') {
          setResult(next.status === 'failed' ? next : failed)
          return
        }
        setMessage(
          next.version === available.installedVersion
            ? t('pluginGitUpdate.updatedCommit', '{{name}} updated to Git commit {{commit}}', {
                name: entry.name,
                commit: available.preview.resolvedCommit.slice(0, 12)
              })
            : t('auto.store.pluginAutoUpdates.one', '{{value0}} updated to {{value1}}', {
                value0: entry.name,
                value1: next.version
              })
        )
        setResult(next)
        await onUpdated([pluginKey])
      }
    )
  }

  const needsApproval = available?.needsApproval === true
  return (
    <PluginUpdateSurface
      review={review}
      busy={updating}
      onClose={close}
      title={
        review
          ? t('auto.components.settings.PluginUpdateReview.title', 'Review update to {{value0}}', {
              value0: entry.name
            })
          : t('pluginGitUpdate.title', 'Update {{name}}', { name: entry.name })
      }
    >
      {result === null ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
          {t('pluginGitUpdate.checking', 'Checking the Git repository…')}
        </p>
      ) : available && review ? (
        <PluginUpdateReview
          entry={entry}
          preview={available.preview}
          installedManifest={available.installedManifest}
          installedVersion={available.installedVersion}
        />
      ) : available ? (
        <p role="status" className="text-sm">
          {available.preview.source.ref}
          <PluginUpdateVersions from={available.installedVersion} preview={available.preview} />
        </p>
      ) : result.status === 'updated' ? (
        <p role="status">
          {message}{' '}
          {result.needsReview &&
            t(
              'pluginGitUpdate.approvalPending',
              'The update was installed and still needs approval to run.'
            )}
        </p>
      ) : result.status === 'failed' ? (
        <p role="alert" className="text-sm text-destructive">
          {failureMessage(result.reason, t)}
        </p>
      ) : (
        <p role="status" className="text-sm text-muted-foreground">
          {result.status === 'pinned'
            ? t(
                'pluginGitUpdate.pinned',
                'Pinned to Git commit {{commit}}. Install from a tag or branch to follow updates.',
                { commit: result.commit }
              )
            : t('pluginGitUpdate.current', 'Your Git plugin is up to date.')}
        </p>
      )}
      {available && message && !review ? <p role="status">{message}</p> : null}
      <div data-slot="dialog-footer" className="flex flex-wrap justify-end gap-2">
        <Button data-dialog-cancel="" variant="ghost" disabled={updating} onClick={close}>
          {available || !result
            ? t('auto.components.settings.PluginUpdateAllDialog.cancel', 'Cancel')
            : t('auto.components.settings.PluginUpdateAllDialog.close', 'Close')}
        </Button>
        {result?.status === 'failed' ? (
          <Button
            onClick={() => {
              setResult(null)
              setAttempt((current) => current + 1)
            }}
          >
            {t('pluginGitUpdate.checkAgain', 'Check again')}
          </Button>
        ) : available ? (
          <Button
            data-review-trigger=""
            disabled={updating}
            onClick={() => {
              if (needsApproval && !review) {
                setMessage('')
                setReview(true)
              } else {
                void update()
              }
            }}
          >
            {updating ? <Loader2 className="animate-spin motion-reduce:animate-none" /> : null}
            {updating
              ? t('pluginGitUpdate.updating', 'Checking and installing…')
              : needsApproval && !review
                ? t('auto.components.settings.PluginManagerRows.reviewUpdate', 'Review update')
                : needsApproval
                  ? t('auto.components.settings.PluginUpdateReview.approve', 'Approve & update')
                  : t('auto.components.settings.PluginUpdateAllDialog.update', 'Update')}
          </Button>
        ) : null}
      </div>
    </PluginUpdateSurface>
  )
}
