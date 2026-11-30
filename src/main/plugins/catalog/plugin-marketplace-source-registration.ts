import type { PluginImageCache } from '../media/plugin-image-cache'
import type { PluginMarketplaceFetchResult } from './plugin-marketplace-fetch'
import { saveMarketplaceSnapshot } from './plugin-marketplace-provenance'
import {
  OFFICIAL_MARKETPLACE_GIT_SOURCE,
  pluginMarketplaceGitSourceSchema,
  type PluginMarketplaceGitSource
} from '../../../shared/plugins/catalog/plugin-marketplace'
import type { PluginMarketplaceTeamPolicy } from './plugin-marketplace-team-policy'
import {
  marketplaceSourceId,
  type PluginMarketplaceStore,
  type PluginMarketplaceRegisteredSource
} from './plugin-marketplace-store'
import { pluginMarketplaceErrorMessage } from './plugin-marketplace-error-message'
import {
  pluginMarketplaceSourceState,
  type PluginMarketplaceSourceState
} from './plugin-marketplace-projection'

export async function seedOfficialMarketplace(
  store: PluginMarketplaceStore,
  teamPolicy: PluginMarketplaceTeamPolicy,
  sourceErrors: Map<string, string>,
  refresh: (sourceId: string) => Promise<PluginMarketplaceSourceState>
): Promise<PluginMarketplaceSourceState> {
  const sources = await store.listSources()
  const existing = sources.find(({ source }) => teamPolicy.isDefaultOfficialSource(source))
  const source = existing ?? (await store.addSource(OFFICIAL_MARKETPLACE_GIT_SOURCE, Date.now()))
  const snapshot = await store.readSnapshot(source.id).catch(() => null)
  if (snapshot) {
    return pluginMarketplaceSourceState(source, snapshot, undefined, teamPolicy)
  }
  try {
    return await refresh(source.id)
  } catch (error) {
    // Keep official source configuration offline so later refreshes need no user-supplied URL.
    const message = pluginMarketplaceErrorMessage(error)
    sourceErrors.set(source.id, message)
    return pluginMarketplaceSourceState(source, null, message, teamPolicy)
  }
}

export async function addMarketplaceSource(
  store: PluginMarketplaceStore,
  teamPolicy: PluginMarketplaceTeamPolicy,
  imageCache: PluginImageCache | null,
  sourceErrors: Map<string, string>,
  source: PluginMarketplaceGitSource,
  fetchAndValidate: (
    source: PluginMarketplaceRegisteredSource
  ) => Promise<PluginMarketplaceFetchResult>
): Promise<PluginMarketplaceSourceState> {
  const parsedSource = pluginMarketplaceGitSourceSchema.parse(source)
  if (!teamPolicy.allows(parsedSource)) {
    throw new Error('This plugin catalog is turned off by your team.')
  }
  const sourceId = marketplaceSourceId(parsedSource)
  const existing = (await store.listSources()).find((candidate) => candidate.id === sourceId)
  const candidate: PluginMarketplaceRegisteredSource = existing ?? {
    id: sourceId,
    source: parsedSource,
    addedAt: Date.now()
  }
  const fetched = await fetchAndValidate(candidate)
  if (!teamPolicy.allows(parsedSource)) {
    throw new Error('This plugin catalog is turned off by your team.')
  }
  const registered = existing ?? (await store.addSource(parsedSource, candidate.addedAt))
  try {
    const snapshot = await saveMarketplaceSnapshot(store, registered, fetched, imageCache)
    sourceErrors.delete(registered.id)
    return pluginMarketplaceSourceState(registered, snapshot, undefined, teamPolicy)
  } catch (error) {
    if (!existing) {
      await store.removeSource(registered.id).catch(() => undefined)
    }
    throw error
  }
}
