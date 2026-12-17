import type { BotsRevealRequest } from './bots-sidebar-reveal-context'
// The live reveal still scrolls, but its completion must no longer start an editor.
export function cancelWorkerRename(request: BotsRevealRequest | null): void {
  if (request?.beginRename) {
    request.beginRename = false
  }
}
