import { BrowserWindow } from 'electron'
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import { isQualifiedPluginKey } from '../../../shared/plugins/frames/plugin-tab-key'
import { PLUGIN_COMMIT_PATTERN } from '../../../shared/plugins/installation/plugin-install-lockfile'
import {
  PLUGIN_CATALOG_IMAGE_BATCH_SIZE,
  type PluginCatalogImageResults
} from '../../../shared/plugins/catalog/plugin-catalog-image-request'
import { PLUGIN_MARKETPLACE_SOURCE_ID_PATTERN } from '../../plugins/catalog/plugin-marketplace-store'
import type { PluginMarketplaceService } from '../../plugins/catalog/plugin-marketplace-service'
import { createStaleMarketplaceRefresh } from '../../plugins/catalog/plugin-marketplace-stale-refresh'
import type { IpcHandleRegistrar } from '../lazy-ipc-handle-group'

const CATALOG_BROWSE_REFRESH_COOLDOWN_MS = 30_000

const imageRequestSchema = lazyZodSchema(() =>
  z.strictObject({
    sourceId: z.string().regex(PLUGIN_MARKETPLACE_SOURCE_ID_PATTERN),
    commit: z.string().regex(PLUGIN_COMMIT_PATTERN),
    pluginKeys: z
      .array(z.string().refine(isQualifiedPluginKey))
      .min(1)
      .max(PLUGIN_CATALOG_IMAGE_BATCH_SIZE),
    scope: z.enum(['card', 'screenshots'])
  })
)

export function registerPluginCatalogBrowserHandlers(
  ipc: IpcHandleRegistrar,
  marketplace: PluginMarketplaceService,
  getSettings: () => GlobalSettings
): void {
  const notify = (): void => {
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed() && !window.webContents.isDestroyed()) {
        window.webContents.send('plugins:catalogBrowserChanged')
      }
    }
  }
  const refreshSource = (id: string) => marketplace.refreshListingSource(id).finally(notify)
  const refreshStale = createStaleMarketplaceRefresh({
    listSources: () => marketplace.listSources(false),
    refreshSource
  })
  const imageLoads = new Map<string, Promise<PluginCatalogImageResults>>()
  ipc.handle('plugins:readCatalogBrowser', async () => {
    const [sources, listings] = await Promise.all([
      marketplace.listSources(false),
      marketplace.listPlugins(false)
    ])
    return { sources, listings }
  })
  ipc.handle('plugins:refreshCatalogBrowser', async (_event, force: unknown) => {
    if (getSettings().pluginSystemEnabled !== true) {
      return
    }
    const refresh =
      force === true
        ? marketplace
            .listSources(false)
            .then((sources) => Promise.allSettled(sources.map(({ id }) => refreshSource(id))))
        : refreshStale(CATALOG_BROWSE_REFRESH_COOLDOWN_MS)
    await Promise.allSettled([
      marketplace.seedOfficialSource().finally(notify),
      marketplace.seedCommunitySource().finally(notify),
      refresh
    ])
  })
  ipc.handle('plugins:loadCatalogImages', async (_event, args: unknown) => {
    const request = imageRequestSchema.parse(args)
    if (getSettings().pluginSystemEnabled !== true) {
      return {}
    }
    const key = JSON.stringify([
      request.sourceId,
      request.commit,
      request.scope,
      [...new Set(request.pluginKeys)].sort()
    ])
    const existing = imageLoads.get(key)
    if (existing) {
      return existing
    }
    if (imageLoads.size >= 4) {
      throw new Error('catalog preview queue is busy')
    }
    const load = marketplace.loadCatalogImages(request).finally(() => imageLoads.delete(key))
    imageLoads.set(key, load)
    return load
  })
}
