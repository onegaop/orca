import { mainWindow } from '../../window/app-window-registry'
import type { BrowserWindow } from 'electron'
import {
  createSystemTray,
  setMacMenuBarIconVisible,
  type SystemTrayOptions
} from '../../tray/system-tray'
import { macWindowsHiddenToMenuBar } from '../../window/main-window/macos-menu-bar-hidden-window'
import { loadCachedRolloutConfig } from '../../updater/rollout/rollout-flags'
import { mainProcessState as state } from '../main-process-state'
import {
  openSettingsFromSystemMenu,
  quitAndStopAllSessionsFromUserCommand,
  quitFromSystemTray,
  runUserInitiatedUpdateCheck,
  showMainWindowFromTray
} from './main-window-actions'

function getSystemTrayOptions(): SystemTrayOptions | null {
  const store = state.store
  if (!store) {
    return null
  }
  return {
    appIcon: store.getSettings().appIcon,
    isDevInstance: state.devInstanceIdentity?.isDev ?? false,
    devInstanceLabel: state.devInstanceIdentity?.devLabel ?? null,
    installId: store.getSettings().telemetry?.installId ?? null,
    onOpen: showMainWindowFromTray,
    ...(store.getSettings().macWindowCloseBehavior === 'hide-to-menu-bar' && {
      shouldRestoreOnClick: () => {
        const current = mainWindow()
        return current !== null && macWindowsHiddenToMenuBar.has(current)
      }
    }),
    onOpenSettings: openSettingsFromSystemMenu,
    onCheckForUpdates: () => {
      showMainWindowFromTray()
      runUserInitiatedUpdateCheck()
    },
    onQuit: quitFromSystemTray,
    ...(state.isServeMode
      ? {}
      : { onQuitAndStopAllSessions: quitAndStopAllSessionsFromUserCommand })
  }
}

export async function syncMacMenuBarIcon(onCreated?: () => void): Promise<void> {
  if (process.platform !== 'darwin' || state.isServeMode || state.isQuitting) {
    return
  }
  await loadCachedRolloutConfig()
  const options = getSystemTrayOptions()
  if (!options || state.isQuitting) {
    return
  }
  setMacMenuBarIconVisible(
    state.store?.getSettings().showMenuBarIcon !== false || Boolean(options.shouldRestoreOnClick),
    { ...options, onCreated }
  )
}

export function createSystemTrayDeferred(
  window: BrowserWindow,
  onCreated?: () => void
): () => void {
  let trayCreated = false
  return () => {
    if (trayCreated || window.isDestroyed() || state.isQuitting || !state.store) {
      return
    }
    trayCreated = true
    if (process.platform === 'darwin') {
      void syncMacMenuBarIcon(onCreated)
      return
    }
    const options = getSystemTrayOptions()
    if (options && createSystemTray(options)) {
      onCreated?.()
    }
  }
}
