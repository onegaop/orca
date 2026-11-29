import type { GlobalSettings } from '../../../shared/settings/global-settings-types'

export function reconcileActivityCenterSettings(
  sanitizedUpdates: Partial<GlobalSettings>,
  updates: Partial<GlobalSettings>,
  current: GlobalSettings
): void {
  if ('experimentalAppRail' in updates) {
    sanitizedUpdates.experimentalAppRail = updates.experimentalAppRail === true
    if (!sanitizedUpdates.experimentalAppRail) {
      sanitizedUpdates.experimentalActivityCenter = false
    }
  }
  if ('experimentalActivityCenter' in updates) {
    const railEnabled =
      'experimentalAppRail' in sanitizedUpdates
        ? sanitizedUpdates.experimentalAppRail
        : current.experimentalAppRail === true
    sanitizedUpdates.experimentalActivityCenter =
      updates.experimentalActivityCenter === true && railEnabled
  }
}
