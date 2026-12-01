import { GitPluginUpdate } from '../review/GitPluginUpdate'
import { PluginUpdateAllDialog } from '../dialogs/PluginUpdateAllDialog'
import { useState } from 'react'
import type { PluginListEntry } from '../list/plugin-list-entries'

export function usePluginUpdates(orcaVersion: string | null, onUpdated: () => Promise<void>) {
  const [busy, setBusy] = useState(false)
  const [opens, setOpens] = useState(0)
  const [entries, setEntries] = useState<readonly PluginListEntry[] | null>(null)
  const open = (next: readonly PluginListEntry[]): void => {
    if (busy) {
      return
    }
    setOpens((count) => count + 1)
    setEntries(next)
  }
  const close = (): void => setEntries(null)
  const single = entries?.length === 1 ? entries[0] : null
  const panel =
    entries &&
    (single?.installed?.source?.kind === 'git' ? (
      <GitPluginUpdate
        key={opens}
        entry={single}
        onClose={close}
        onBusyChange={setBusy}
        onUpdated={onUpdated}
      />
    ) : (
      <PluginUpdateAllDialog
        key={opens}
        onBusyChange={setBusy}
        entries={entries}
        orcaVersion={orcaVersion}
        onClose={close}
        onUpdated={onUpdated}
      />
    ))
  return { entries, single, panel, open, close, busy }
}
