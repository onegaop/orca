import {
  PLUGIN_MARKETPLACE_FILENAME,
  pluginMarketplaceSchema,
  type PluginMarketplace
} from '../../../shared/plugins/catalog/plugin-marketplace'
import {
  PLUGIN_CATALOG_FILENAME,
  pluginCatalogSchema,
  pluginCatalogVersionError
} from '../../../shared/plugins/catalog/plugin-catalog'
import { formatPluginSchemaIssues } from '../../../shared/plugins/manifest/plugin-schema-issues'
import { parseJsonWithoutByteOrderMark } from '../../../shared/text/byte-order-mark'
import {
  catalogTreeObjects,
  prepareCatalogBlobs,
  readCatalogGit,
  type CatalogGit
} from './plugin-catalog-git-blobs'

const MARKETPLACE_INDEX_MAX_BYTES = 16 * 1024 * 1024

export async function readMarketplaceIndex(git: CatalogGit): Promise<PluginMarketplace> {
  const blobs = await catalogTreeObjects(git, [
    PLUGIN_CATALOG_FILENAME,
    PLUGIN_MARKETPLACE_FILENAME
  ])
  const filename = blobs.has(PLUGIN_CATALOG_FILENAME)
    ? PLUGIN_CATALOG_FILENAME
    : PLUGIN_MARKETPLACE_FILENAME
  const object = blobs.get(filename)
  if (!object) {
    throw new Error(`${PLUGIN_MARKETPLACE_FILENAME} not found`)
  }
  const size = (await prepareCatalogBlobs(git, [object], MARKETPLACE_INDEX_MAX_BYTES)).get(object)
  if (size === undefined) {
    throw new Error(`${filename} could not be read`)
  }
  if (size > MARKETPLACE_INDEX_MAX_BYTES) {
    throw new Error(`${filename} exceeds its size limit`)
  }
  const bytes = await readCatalogGit(git, ['cat-file', 'blob', object], MARKETPLACE_INDEX_MAX_BYTES)
  return parsePluginMarketplaceIndex(filename, bytes)
}

export function parsePluginMarketplaceIndex(filename: string, bytes: Buffer): PluginMarketplace {
  let raw: unknown
  try {
    raw = parseJsonWithoutByteOrderMark(bytes.toString('utf8'))
  } catch (error) {
    throw new Error(
      `invalid ${filename}: ${error instanceof Error ? error.message : String(error)}`
    )
  }
  if (filename === PLUGIN_CATALOG_FILENAME) {
    const tooNew = pluginCatalogVersionError(raw)
    if (tooNew) {
      throw new Error(`${filename} ${tooNew}`)
    }
    const parsed = pluginCatalogSchema.safeParse(raw)
    if (!parsed.success) {
      throw new Error(`invalid ${filename}: ${formatPluginSchemaIssues(parsed.error.issues, raw)}`)
    }
    const { name, owner, plugins } = parsed.data
    return { name, owner, plugins }
  }
  const parsed = pluginMarketplaceSchema.safeParse(raw)
  if (!parsed.success) {
    throw new Error(`invalid ${filename}: ${formatPluginSchemaIssues(parsed.error.issues, raw)}`)
  }
  return parsed.data
}
