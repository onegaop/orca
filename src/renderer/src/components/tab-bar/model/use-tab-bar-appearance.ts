import { useAppStoreFields, useAppStoreKey } from '@/store/use-app-store-keys'
import { getRepoIdFromWorktreeId } from '../../../../../shared/worktree/id'
import { normalizeRepoBadgeColor } from '../../../../../shared/repository/appearance/repo-badge-color'
import { parseWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import { getIndexedRepoMap } from '../../../store/repos/repository-catalog-index'
import { shouldShowMobileEmulatorTabIntro } from '../../emulator-pane/tab-intro/mobile-emulator-tab-intro-visibility'

export function useTabBarAppearance(worktreeId: string, isMacOs: boolean) {
  const mobileEmulatorEnabled = useAppStoreKey(
    'settings',
    (settings) => settings?.mobileEmulatorEnabled !== false
  )
  const persistedUIReady = useAppStoreKey('persistedUIReady')
  const mobileEmulatorTabIntroDismissed = useAppStoreKey('mobileEmulatorTabIntroDismissed')
  const tabProjectColor = useAppStoreFields(['settings', 'repos'], (s) => {
    if (s.settings?.tintTabsWithProjectColor === false) {
      return null
    }
    const scope = parseWorkspaceKey(worktreeId)
    const repoId = getRepoIdFromWorktreeId(
      scope?.type === 'worktree' ? scope.worktreeId : worktreeId
    )
    return normalizeRepoBadgeColor(getIndexedRepoMap(s.repos).get(repoId)?.badgeColor)
  })
  const showMobileEmulatorIntroCallout = shouldShowMobileEmulatorTabIntro({
    persistedUIReady,
    mobileEmulatorTabIntroDismissed,
    mobileEmulatorEnabled,
    isMacOs
  })

  return { mobileEmulatorEnabled, tabProjectColor, showMobileEmulatorIntroCallout }
}
