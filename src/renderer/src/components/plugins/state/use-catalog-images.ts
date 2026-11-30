import { useEffect, useRef, useState } from 'react'
import type { PluginMarketplaceHostListing } from '../../../../../preload/api/plugins/plugin-host-api'
import type { PluginHostImages } from '../../../../../shared/plugins/images/plugin-image-url'
import type { PluginCatalogImageScope } from '../../../../../shared/plugins/catalog/plugin-catalog-image-request'
import { pluginCatalogImageQueue } from './plugin-catalog-image-queue'

type Priority = 'visible' | 'nearby' | null
type Target = { visible: boolean; nearby: boolean; onPriority: (priority: Priority) => void }
const targets = new Map<Element, Target>()
let observers: [IntersectionObserver, IntersectionObserver] | undefined

function observeCard(element: Element, onPriority: Target['onPriority']): () => void {
  if (typeof IntersectionObserver === 'undefined') {
    onPriority('visible')
    return () => undefined
  }
  const changes =
    (key: 'visible' | 'nearby') =>
    (records: IntersectionObserverEntry[]): void => {
      for (const record of records) {
        const target = targets.get(record.target)
        if (target) {
          target[key] = record.isIntersecting
          target.onPriority(target.visible ? 'visible' : target.nearby ? 'nearby' : null)
        }
      }
    }
  observers ??= [
    new IntersectionObserver(changes('visible')),
    new IntersectionObserver(changes('nearby'), { scrollMargin: '0px 0px 75% 0px' })
  ]
  targets.set(element, { visible: false, nearby: false, onPriority })
  for (const observer of observers) {
    observer.observe(element)
  }
  return () => {
    targets.delete(element)
    for (const observer of observers ?? []) {
      observer.unobserve(element)
    }
  }
}

function watchCatalogImageDemand(
  element: Element | null,
  identity: Pick<
    PluginMarketplaceHostListing,
    'marketplaceSourceId' | 'marketplaceCommit' | 'pluginKey'
  >,
  scope: PluginCatalogImageScope,
  onImages: (images: PluginHostImages | undefined) => void
): () => void {
  let stopRequest: (() => void) | undefined
  let current: Priority = null
  let active = true
  const onPriority = (priority: Priority): void => {
    if (priority === current) {
      return
    }
    current = priority
    stopRequest?.()
    stopRequest = priority
      ? pluginCatalogImageQueue.subscribe(identity, scope, priority, (images) => {
          if (active) {
            onImages(images)
          }
        })
      : undefined
  }
  const unobserve = element ? observeCard(element, onPriority) : undefined
  if (!element) {
    onPriority('visible')
  }
  return () => {
    active = false
    stopRequest?.()
    unobserve?.()
  }
}

export function useCatalogImages(
  listing: PluginMarketplaceHostListing | null,
  scope: PluginCatalogImageScope,
  watchCard = false
) {
  const ref = useRef<HTMLLIElement>(null)
  const sourceId = listing?.marketplaceSourceId
  const commit = listing?.marketplaceCommit
  const pluginKey = listing?.pluginKey
  const canLoad = Boolean(listing?.release && (listing.release.images || listing.source.path))
  const key = JSON.stringify([sourceId, commit, pluginKey, scope])
  const [loaded, setLoaded] = useState<{
    key: string
    retried: boolean
    images?: PluginHostImages
  }>()
  const [retry, setRetry] = useState<string>()
  useEffect(() => {
    if (!sourceId || !commit || !pluginKey || !canLoad || !window.api.plugins.loadCatalogImages) {
      return
    }
    const identity = { marketplaceSourceId: sourceId, marketplaceCommit: commit, pluginKey }
    return watchCatalogImageDemand(watchCard ? ref.current : null, identity, scope, (images) => {
      setLoaded({ key, retried: retry === key, images })
    })
  }, [canLoad, sourceId, commit, pluginKey, key, scope, watchCard, retry])

  const retryImage = (): void => {
    if (listing && retry !== key) {
      pluginCatalogImageQueue.invalidate(listing, scope)
      setRetry(key)
    }
  }
  return {
    ref,
    images: loaded?.key === key ? loaded.images : undefined,
    retried: loaded?.key === key && loaded.retried,
    retryImage
  }
}
