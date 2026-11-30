import type { PluginHostImages } from '../images/plugin-image-url'

export const PLUGIN_CATALOG_IMAGE_BATCH_SIZE = 6

export type PluginCatalogImageScope = 'card' | 'screenshots'

export type PluginCatalogImageRequest = {
  sourceId: string
  commit: string
  pluginKeys: string[]
  scope: PluginCatalogImageScope
}

export type PluginCatalogImageResults = Partial<Record<string, PluginHostImages>>
