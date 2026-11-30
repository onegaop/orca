import type { SettingsSearchEntry } from '../search/settings-search'
import { createLocalizedCatalog } from '@/i18n/localized-catalog'
import { translate } from '@/i18n/i18n'
import { translateSearchKeyword } from '../search/settings-search-keywords'

export const getKeepRightSidebarTabAcrossWorkspacesEntry = createLocalizedCatalog(
  (): SettingsSearchEntry => ({
    title: translate(
      'auto.components.settings.appearance.search.keepRightSidebarTabAcrossWorkspaces.title',
      'Keep right sidebar tab when switching workspaces'
    ),
    description: translate(
      'auto.components.settings.appearance.search.keepRightSidebarTabAcrossWorkspaces.description',
      'Stay on the current right sidebar tab when you switch workspaces or bots. A workspace without that tab shows its own.'
    ),
    keywords: [
      ...translateSearchKeyword('auto.components.settings.appearance.search.5bff6a2ef0', 'sidebar'),
      ...translateSearchKeyword(
        'auto.components.settings.appearance.search.keepRightSidebarTabAcrossWorkspaces.right',
        'right sidebar'
      ),
      ...translateSearchKeyword(
        'auto.components.settings.appearance.search.keepRightSidebarTabAcrossWorkspaces.tab',
        'tab'
      ),
      ...translateSearchKeyword(
        'auto.components.settings.appearance.search.showPinnedWorktreesInGroups.workspace',
        'workspace'
      ),
      ...translateSearchKeyword(
        'auto.components.settings.appearance.search.keepRightSidebarTabAcrossWorkspaces.bot',
        'bot'
      ),
      ...translateSearchKeyword(
        'auto.components.settings.appearance.search.keepRightSidebarTabAcrossWorkspaces.switch',
        'switch'
      ),
      ...translateSearchKeyword(
        'auto.components.settings.appearance.search.keepRightSidebarTabAcrossWorkspaces.panel',
        'panel'
      )
    ]
  })
)
