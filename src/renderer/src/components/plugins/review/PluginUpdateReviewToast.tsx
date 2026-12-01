import { isFloatingWorkspaceInSettings } from '../../../../../shared/settings/floating-workspace-cohort'
import { useAppStore } from '@/store/index'
// @protected-copy
import { useEffect, useRef, useState } from 'react'
import { Loader2, X } from 'lucide-react'
import type { PluginUpdateReviewNotice } from '../../../../../shared/plugins/catalog/plugin-update-policy'
import type { PluginHostListEntry } from '../../../../../shared/plugins/plugin-list-entry'
import { useTranslate } from '@/i18n/use-translate'
import { openPluginUpdateReviewDialog } from '@/store/plugins/updates/plugin-update-review-dialog'
import { Button } from '../../ui/button'
import { SecuritySurface } from '../../ui/security-surface'
import { pluginListEntryFromInstalled } from '../list/plugin-list-entries'
import { PluginRowArt } from '../list/PluginRowArt'
import { loadUpdate, type LoadedUpdate } from '../state/plugin-update-approval'
import { PluginUpdatePublisher, PluginUpdateVersions } from './PluginUpdateIdentity'
import { PluginUpdateAdditionList } from './PluginUpdateReview'
import { pluginUpdateAdditions } from './plugin-update-additions'

/** Plugins the toast shows; more than this goes to the dialog, with no approval in the toast. */
const SHOWN_PLUGINS = 3

type Loaded = {
  /** Missing when its preview couldn't be read or hasn't finished yet. */
  updates: ReadonlyMap<string, LoadedUpdate>
  /** Shown plugin keys whose preview attempt has settled. */
  settled: ReadonlySet<string>
  installed: ReadonlyMap<string, PluginHostListEntry> | null
}

const EMPTY_LOADED: Loaded = {
  updates: new Map(),
  settled: new Set(),
  installed: null
}

function useLoadedNotices(notices: readonly PluginUpdateReviewNotice[]): Loaded {
  const [loaded, setLoaded] = useState<Loaded>(EMPTY_LOADED)
  useEffect(() => {
    let cancelled = false
    const shown = notices.slice(0, SHOWN_PLUGINS)
    void window.api.plugins
      .list()
      .catch((): PluginHostListEntry[] => [])
      .then((plugins) => {
        if (cancelled) {
          return
        }
        const installed = new Map(plugins.map((plugin) => [plugin.pluginKey, plugin] as const))
        setLoaded((prev) => ({ ...prev, installed }))
      })
    // Load only the shown plugins sequentially so each row appears as it lands and dismiss cancels the rest.
    void (async () => {
      for (const notice of shown) {
        if (cancelled) {
          return
        }
        const update = await loadUpdate(notice.pluginKey).catch(() => null)
        if (cancelled) {
          return
        }
        setLoaded((prev) => {
          const updates = new Map(prev.updates)
          if (update) {
            updates.set(notice.pluginKey, update)
          }
          const settled = new Set(prev.settled)
          settled.add(notice.pluginKey)
          return { ...prev, updates, settled }
        })
      }
    })()
    return () => {
      cancelled = true
    }
  }, [notices])
  return loaded
}

function ToastPlugin({
  notice,
  update,
  installed,
  loading
}: {
  notice: PluginUpdateReviewNotice
  update: LoadedUpdate | undefined
  installed: PluginHostListEntry | undefined
  loading: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const floatingWorkspaceInSettings = useAppStore((state) =>
    isFloatingWorkspaceInSettings(state.settings)
  )
  const { lines, compared } = update
    ? pluginUpdateAdditions(
        update.preview,
        update.installedManifest,
        t,
        floatingWorkspaceInSettings
      )
    : { lines: [], compared: true }
  return (
    <div data-plugin-update-toast={notice.pluginKey} className="space-y-1.5">
      <div className="flex items-center gap-2">
        {installed ? <PluginRowArt entry={pluginListEntryFromInstalled(installed)} /> : null}
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="truncate text-sm font-medium">
            {notice.name}
            {update ? (
              <PluginUpdateVersions from={installed?.version} preview={update.preview} />
            ) : (
              <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                {notice.version}
              </span>
            )}
          </p>
          {update ? (
            <PluginUpdatePublisher pluginKey={notice.pluginKey} preview={update.preview} />
          ) : loading ? (
            <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
          ) : null}
        </div>
      </div>
      {compared ? null : (
        <p className="text-xs text-muted-foreground">
          {t(
            'auto.components.settings.PluginUpdateReviewToast.uncompared',
            'Orca couldn’t compare it with the version you approved.'
          )}
        </p>
      )}
      {lines.length > 0 ? <PluginUpdateAdditionList lines={lines} className="text-xs" /> : null}
    </div>
  )
}

export function PluginUpdateReviewToast({
  notices,
  onResolved,
  onResize
}: {
  notices: readonly PluginUpdateReviewNotice[]
  /** These notices are handled: installed, dismissed, or handed to the dialog. */
  onResolved: (notices: readonly PluginUpdateReviewNotice[]) => void
  /** The card's height changed: content loaded, a failure line, a rewrap or a locale switch. */
  onResize: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const loaded = useLoadedNotices(notices)
  const cardRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const card = cardRef.current
    if (!card) {
      return
    }
    let height = card.offsetHeight
    const observer = new ResizeObserver(() => {
      if (card.offsetHeight !== height) {
        height = card.offsetHeight
        onResize()
      }
    })
    observer.observe(card)
    return () => observer.disconnect()
  }, [onResize])

  const details = (): void => {
    openPluginUpdateReviewDialog(notices)
  }
  const [only] = notices
  // Why these keys: this file is protected copy, so a language pack can't soften the titles.
  const title =
    notices.length === 1 && only
      ? only.reason === 'repository'
        ? t(
            'auto.components.settings.PluginUpdateReviewToast.movedTitle',
            '{{value0}} {{value1}} comes from a different repository',
            { value0: only.name, value1: only.version }
          )
        : t(
            'auto.components.settings.PluginUpdateReviewToast.accessTitle',
            '{{value0}} {{value1}} wants more access',
            { value0: only.name, value1: only.version }
          )
      : t(
          'auto.components.settings.PluginUpdateReviewToast.manyTitle',
          '{{value0}} plugin updates need your review',
          { value0: notices.length }
        )

  return (
    <SecuritySurface>
      <div
        ref={cardRef}
        className="relative w-[360px] max-w-[calc(100vw-32px)] space-y-3 rounded-lg border border-(--notice-border) bg-popover p-3.5 text-popover-foreground shadow-notice"
      >
        <div className="flex items-start justify-between gap-3">
          <p className="pt-1 text-sm font-semibold">{title}</p>
          <Button
            variant="ghost"
            size="icon"
            className="size-7 shrink-0"
            onClick={() => onResolved(notices)}
            aria-label={t('auto.components.settings.PluginUpdateReviewToast.dismiss', 'Dismiss')}
          >
            <X className="size-3.5" />
          </Button>
        </div>
        <div className="space-y-3">
          {notices.slice(0, SHOWN_PLUGINS).map((notice) => (
            <ToastPlugin
              key={notice.pluginKey}
              notice={notice}
              update={loaded.updates.get(notice.pluginKey)}
              installed={loaded.installed?.get(notice.pluginKey)}
              loading={!loaded.settled.has(notice.pluginKey)}
            />
          ))}
          {notices.length > SHOWN_PLUGINS ? (
            <p className="text-xs text-muted-foreground">
              {t(
                'auto.components.settings.PluginUpdateReviewToast.morePlugins',
                'and {{value0}} more plugins',
                { value0: notices.length - SHOWN_PLUGINS }
              )}
            </p>
          ) : null}
        </div>
        <div className="flex justify-end">
          <Button size="sm" onClick={details}>
            {t('auto.components.settings.PluginManagerRows.reviewUpdate', 'Review update')}
          </Button>
        </div>
      </div>
    </SecuritySurface>
  )
}
