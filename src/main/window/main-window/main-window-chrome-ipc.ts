import type { TitleBarOverlayColors } from '../presentation/window-title-bar-overlay'
import { ipcMain, Menu, type BrowserWindow, type WebContents } from 'electron'
import { browserSiteDisplayController } from '../../browser/site-settings/display/browser-site-display-controller'
import { syncWindowChrome } from './main-window-visual-lifecycle'

export function installMainWindowChromeIpc(
  mainWindow: BrowserWindow,
  rendererWebContents: WebContents
): () => void {
  const panelZoomChannel = 'ui:sync-panel-zoom'
  const onPanelZoom = (event: Electron.IpcMainEvent): void => {
    if (event.sender === rendererWebContents && !mainWindow.isDestroyed()) {
      syncWindowChrome(mainWindow, rendererWebContents.getZoomFactor())
      browserSiteDisplayController.reapplyZoom()
    }
  }
  ipcMain.on(panelZoomChannel, onPanelZoom)
  const windowChromeChannel = 'ui:sync-window-chrome'
  const onSyncWindowChrome = (
    event: Electron.IpcMainEvent,
    zoomFactor: number,
    colors?: TitleBarOverlayColors
  ): void => {
    if (
      event.sender === rendererWebContents &&
      !mainWindow.isDestroyed() &&
      Number.isFinite(zoomFactor)
    ) {
      syncWindowChrome(
        mainWindow,
        zoomFactor,
        colors && typeof colors === 'object' ? colors : undefined
      )
    }
  }
  ipcMain.on(windowChromeChannel, onSyncWindowChrome)

  // Custom Windows/Linux controls replace hidden native titlebar buttons.
  const minimizeChannel = 'window:minimize'
  const onMinimize = (): void => {
    if (!mainWindow.isDestroyed()) {
      mainWindow.minimize()
    }
  }
  const maximizeChannel = 'window:maximize'
  const onMaximize = (): void => {
    if (mainWindow.isDestroyed()) {
      return
    }
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize()
    } else {
      mainWindow.maximize()
    }
  }
  // Custom titlebar menu replaces Alt reveal of the hidden Windows/Linux menu.
  const popupMenuChannel = 'menu:popup'
  const onPopupMenu = (): void => {
    Menu.getApplicationMenu()?.popup({ window: mainWindow })
  }
  // Controls mount after the first maximize event; expose current state for their initial icon.
  const isMaximizedChannel = 'window:isMaximized'
  const onIsMaximized = (): boolean => {
    return !mainWindow.isDestroyed() && mainWindow.isMaximized()
  }
  ipcMain.on(minimizeChannel, onMinimize)
  ipcMain.on(maximizeChannel, onMaximize)
  ipcMain.on(popupMenuChannel, onPopupMenu)
  ipcMain.handle(isMaximizedChannel, onIsMaximized)

  return () => {
    ipcMain.removeListener(panelZoomChannel, onPanelZoom)
    ipcMain.removeListener(windowChromeChannel, onSyncWindowChrome)
    ipcMain.removeListener(minimizeChannel, onMinimize)
    ipcMain.removeListener(maximizeChannel, onMaximize)
    ipcMain.removeListener(popupMenuChannel, onPopupMenu)
    ipcMain.removeHandler(isMaximizedChannel)
  }
}
