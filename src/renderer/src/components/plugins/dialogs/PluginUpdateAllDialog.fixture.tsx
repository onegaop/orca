import { useState } from 'react'
import type { PluginMarketplaceHostInstallPreview } from '../../../../../preload/api/plugins/plugin-host-api'
import type { PluginHostListEntry } from '../../../../../shared/plugins/plugin-list-entry'
import {
  pluginManifestSchema,
  type PluginManifest
} from '../../../../../shared/plugins/manifest/plugin-manifest'
import { defineFixture } from '../../../component-fixtures/component-fixture'
import type { PluginListEntry } from '../list/plugin-list-entries'
import { PluginUpdateAllDialog } from './PluginUpdateAllDialog'

const manifest = (id: string, name: string, version: string): PluginManifest =>
  pluginManifestSchema.parse({
    manifestVersion: 2,
    id,
    publisher: 'example',
    name,
    version,
    execution: 'sandboxed-ui',
    description: `${name} fixture`,
    license: 'MIT',
    engines: { orca: '>=1.4.245' },
    capabilities: [],
    contributes: { themes: [] }
  })

const installed = (id: string, name: string): PluginHostListEntry => ({
  pluginKey: `example.${id}`,
  consentFingerprint: `${id}-installed`,
  name,
  version: '1.0.0',
  publisher: 'example',
  status: 'idle',
  execution: 'sandboxed-ui',
  needsReconsent: false,
  isDev: false,
  official: false,
  bundled: false,
  capabilities: [],
  panels: [],
  commands: [],
  hasWorker: false,
  restarts: 0,
  source: {
    kind: 'marketplace',
    reference: 'https://example.com/plugins.git',
    url: 'https://example.com/plugins.git',
    path: id,
    resolvedCommit: 'a'.repeat(40),
    contentHash: 'b'.repeat(64),
    marketplace: {
      reference: 'https://example.com/plugins.git',
      ref: 'main',
      resolvedCommit: 'c'.repeat(40)
    }
  }
})

const entry = (id: string, name: string): PluginListEntry => ({
  pluginKey: `example.${id}`,
  name,
  publisher: 'example',
  version: '1.0.0',
  description: `${name} fixture`,
  official: false,
  categories: [],
  types: [],
  minimumOrca: null,
  updateVersion: '1.1.0',
  catalogIds: ['fixture'],
  updatable: true,
  autoUpdate: { updatedTo: null, needsReview: false },
  installed: installed(id, name),
  listing: null,
  verifiedSource: { kind: 'catalog', catalog: 'Fixture', owner: 'example' },
  alsoListedBy: []
})

const entries = [entry('alpha', 'Alpha Tools'), entry('beta', 'Beta Theme')]
const previews = Object.fromEntries(
  entries.map((item) => {
    const next = manifest(item.pluginKey.split('.')[1], item.name, '1.1.0')
    const preview: PluginMarketplaceHostInstallPreview = {
      marketplaceSourceId: 'fixture',
      marketplaceName: 'Fixture Catalog',
      marketplaceOwner: 'example',
      marketplaceCommit: 'c'.repeat(40),
      pluginKey: item.pluginKey,
      source: {
        kind: 'git',
        url: 'https://example.com/plugins.git',
        path: item.pluginKey,
        ref: 'main'
      },
      resolvedCommit: 'd'.repeat(40),
      contentHash: 'e'.repeat(64),
      consentFingerprint: `${item.pluginKey}-next`,
      manifest: next,
      official: false,
      bundled: false,
      accessGrowth:
        item.pluginKey === 'example.beta'
          ? { capabilities: ['terminal:send'], execution: null, contributions: [] }
          : { capabilities: [], execution: null, contributions: [] }
    }
    return [item.pluginKey, preview]
  })
)

function setup(): void {
  window.api.plugins.previewMarketplaceUpdate = async ({ pluginKey }) => previews[pluginKey]
  window.api.plugins.getInstalledManifest = async ({ pluginKey }) => {
    const item = entries.find((candidate) => candidate.pluginKey === pluginKey)
    return item ? manifest(pluginKey.split('.')[1], item.name, '1.0.0') : null
  }
  window.api.plugins.installMarketplacePlugin = async ({ pluginKey }) => ({
    ok: true,
    pluginKey,
    version: '1.1.0',
    contentHash: 'e'.repeat(64),
    consentFingerprint: `${pluginKey}-next`,
    resolvedCommit: 'd'.repeat(40),
    needsReview: false
  })
  window.api.plugins.consent = async () => []
}

function Frame(): React.JSX.Element {
  const [closed, setClosed] = useState(false)
  const [updated, setUpdated] = useState<readonly string[]>([])
  return (
    <div className="min-h-72 bg-background p-6 text-foreground">
      {closed ? (
        <p data-update-flow-closed="">Update panel closed</p>
      ) : (
        <PluginUpdateAllDialog
          entries={entries}
          orcaVersion="1.4.329"
          onClose={() => setClosed(true)}
          onUpdated={async (pluginKeys) => setUpdated(pluginKeys)}
        />
      )}
      {updated.length > 0 ? <output data-updated-plugins="">{updated.join(',')}</output> : null}
    </div>
  )
}

const render = (): React.JSX.Element => <Frame />

const waitForRows = async (frame: HTMLElement): Promise<HTMLElement[]> => {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const rows = [...frame.querySelectorAll<HTMLElement>('[data-plugin-update]')]
    if (rows.length > 0) {
      return rows
    }
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  throw new Error('Plugin update rows did not render')
}

export const initial = defineFixture({ width: 720, setup, render })

export const selection = defineFixture({
  width: 720,
  setup,
  render,
  interact: async (frame) => {
    const rows = await waitForRows(frame)
    rows[1]?.querySelector<HTMLElement>('[role=checkbox]')?.click()
  }
})
