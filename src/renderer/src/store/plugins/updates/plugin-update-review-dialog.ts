import type { PluginUpdateReviewNotice } from '../../../../../shared/plugins/catalog/plugin-update-policy'
import { create } from 'zustand'

/** Held updates the user asked to review, from anywhere in Orca; the app-level host shows them. */
export const usePluginUpdateReviewDialogStore = create<{
  request: { notices: readonly PluginUpdateReviewNotice[]; id: number } | null
}>(() => ({ request: null }))

let requests = 0

export function openPluginUpdateReviewDialog(notices: readonly PluginUpdateReviewNotice[]): void {
  requests += 1
  usePluginUpdateReviewDialogStore.setState({ request: { notices, id: requests } })
}

export function closePluginUpdateReviewDialog(): void {
  usePluginUpdateReviewDialogStore.setState({ request: null })
}
