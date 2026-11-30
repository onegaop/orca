import type { PluginMarketplaceHostListing } from '../../../../../preload/api/plugins/plugin-host-api'
import {
  PLUGIN_CATALOG_IMAGE_BATCH_SIZE,
  type PluginCatalogImageScope
} from '../../../../../shared/plugins/catalog/plugin-catalog-image-request'
import type { PluginHostImages } from '../../../../../shared/plugins/images/plugin-image-url'

type Priority = 'visible' | 'nearby'
type Listener = (images: PluginHostImages | undefined) => void
type Identity = Pick<
  PluginMarketplaceHostListing,
  'marketplaceSourceId' | 'marketplaceCommit' | 'pluginKey'
>
type Job = {
  identity: Identity
  scope: PluginCatalogImageScope
  listeners: Map<Listener, Priority>
  loading: boolean
}

const MAX_IN_FLIGHT = 2
const MAX_PREFETCH = 2
const MAX_RESULTS = 512
const RETRY_AFTER_MS = 30_000

class PluginCatalogImageQueue {
  private readonly jobs = new Map<string, Job>()
  private readonly results = new Map<
    string,
    { images: PluginHostImages | undefined; retryAt: number }
  >()
  private inFlight = 0
  private prefetchRemaining = MAX_PREFETCH
  private scheduled = false
  private idle: number | undefined

  subscribe(
    identity: Identity,
    scope: PluginCatalogImageScope,
    priority: Priority,
    listener: Listener
  ): () => void {
    const key = JSON.stringify([
      identity.marketplaceSourceId,
      identity.marketplaceCommit,
      identity.pluginKey,
      scope
    ])
    const result = this.results.get(key)
    if (result && result.retryAt > Date.now()) {
      listener(result.images)
      return () => undefined
    }
    const job = this.jobs.get(key) ?? { identity, scope, listeners: new Map(), loading: false }
    this.jobs.set(key, job)
    job.listeners.set(listener, priority)
    if (priority === 'visible') {
      this.prefetchRemaining = MAX_PREFETCH
    }
    this.schedule()
    return () => {
      job.listeners.delete(listener)
      if (!job.loading && job.listeners.size === 0) {
        this.jobs.delete(key)
      }
      this.schedule()
    }
  }

  invalidate(identity: Identity, scope: PluginCatalogImageScope): void {
    this.results.delete(
      JSON.stringify([
        identity.marketplaceSourceId,
        identity.marketplaceCommit,
        identity.pluginKey,
        scope
      ])
    )
  }

  private schedule(): void {
    if (this.scheduled) {
      return
    }
    this.scheduled = true
    queueMicrotask(() => {
      this.scheduled = false
      this.drain()
    })
  }

  private drain(): void {
    const waiting = [...this.jobs].filter(([, job]) => !job.loading)
    const visible = waiting.filter(([, job]) => [...job.listeners.values()].includes('visible'))
    if (visible.length > 0) {
      if (this.idle !== undefined) {
        cancelIdleCallback(this.idle)
        this.idle = undefined
      }
      if (this.inFlight < MAX_IN_FLIGHT) {
        this.start(visible, PLUGIN_CATALOG_IMAGE_BATCH_SIZE)
        this.schedule()
      }
      return
    }
    if (
      this.inFlight > 0 ||
      waiting.length === 0 ||
      this.prefetchRemaining === 0 ||
      this.idle !== undefined
    ) {
      return
    }
    this.idle = requestIdleCallback(() => {
      this.idle = undefined
      const nearby = [...this.jobs].filter(([, job]) => !job.loading)
      if (
        this.inFlight > 0 ||
        nearby.some(([, job]) => [...job.listeners.values()].includes('visible'))
      ) {
        this.schedule()
        return
      }
      if (nearby.length > 0) {
        this.prefetchRemaining -= this.start(nearby, this.prefetchRemaining)
      }
    })
  }

  private start(waiting: [string, Job][], limit: number): number {
    const first = waiting[0]![1]
    const { marketplaceSourceId: sourceId, marketplaceCommit: commit } = first.identity
    const jobs = waiting
      .filter(
        ([, job]) =>
          job.scope === first.scope &&
          job.identity.marketplaceSourceId === sourceId &&
          job.identity.marketplaceCommit === commit
      )
      .slice(0, limit)
    for (const [, job] of jobs) {
      job.loading = true
    }
    this.inFlight += 1
    const request = window.api.plugins.loadCatalogImages
    void Promise.resolve(
      request?.({
        sourceId,
        commit,
        scope: first.scope,
        pluginKeys: jobs.map(([, job]) => job.identity.pluginKey)
      })
    )
      .catch(() => null)
      .then((images) => {
        for (const [key, job] of jobs) {
          this.jobs.delete(key)
          const result = images?.[job.identity.pluginKey]
          this.results.set(key, {
            images: result,
            retryAt: images ? Number.POSITIVE_INFINITY : Date.now() + RETRY_AFTER_MS
          })
          if (this.results.size > MAX_RESULTS) {
            this.results.delete(this.results.keys().next().value!)
          }
          for (const listener of job.listeners.keys()) {
            listener(result)
          }
        }
      })
      .finally(() => {
        this.inFlight -= 1
        this.schedule()
      })
    return jobs.length
  }
}

export const pluginCatalogImageQueue = new PluginCatalogImageQueue()
