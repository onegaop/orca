import { createHash } from 'node:crypto'
import type { PluginImageCache } from '../media/plugin-image-cache'
import type { PluginMarketplace } from '../../../shared/plugins/catalog/plugin-marketplace'

import { CATALOG_IMAGES_MAX_BYTES } from './plugin-catalog-image-extraction'

export async function readCachedCatalogImages(
  marketplace: PluginMarketplace,
  cache: PluginImageCache | null
): Promise<{ blobs: Map<string, Buffer>; complete: boolean }> {
  const hashes = new Set<string>()
  for (const entry of marketplace.plugins) {
    for (const { images } of entry.releases ?? []) {
      for (const image of [images?.icon, images?.cover, ...(images?.screenshots ?? [])]) {
        if (image) {
          hashes.add(image.sha256)
        }
      }
    }
  }
  const blobs = new Map<string, Buffer>()
  let complete = true
  let retained = 0
  for (const hash of hashes) {
    const cached = await cache?.get(hash, CATALOG_IMAGES_MAX_BYTES - retained)
    if (!cached) {
      complete = false
      continue
    }
    const { bytes } = cached
    retained += bytes.length
    // Bind cached bytes to the blob identity returned by the new commit’s tree.
    const object = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex')
    blobs.set(object, bytes)
  }
  return { blobs, complete }
}
