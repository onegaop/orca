import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const store = vi.hoisted((): { state: Record<string, unknown> } => ({ state: {} }))
vi.mock('../../../store/index', () => ({
  useAppStore: { getState: () => store.state }
}))
const writeNativeChatFontSize = vi.hoisted(() => vi.fn(() => Promise.resolve()))
vi.mock('@/components/native-chat/appearance/native-chat-font-size-write', () => ({
  writeNativeChatFontSize
}))
import { createUiPersistenceActions } from '@/store/slices/ui/ui-slice-persistence-actions'
const setUIZoomLevel = vi.fn()
vi.mock('@/app-shell/chrome/zoom-events', () => ({ dispatchZoomLevelChanged: vi.fn() }))
vi.mock('@/components/editor/viewer-viewport/viewer-zoom-request', () => ({
  requestViewerZoom: () => false,
  requestFrontDialogViewerZoom: () => false
}))
vi.mock('@/lib/workspace/ownership/window-ownership-client', () => ({ isMainWindow: () => true }))

import { dispatchTerminalZoom } from '@/app-shell/chrome/zoom-dispatch'
import { registerZoomIpcBridge } from './zoom-ipc-bridge'

const uiSet = vi.fn()
let unsubs: (() => void)[] = []

beforeEach(() => {
  vi.stubGlobal('window', {
    api: { ui: { getZoomLevel: () => 0, set: uiSet, onRegionZoom: () => () => {} } }
  })
  vi.stubGlobal('document', {
    activeElement: {
      closest: (selector: string) => (selector === '[data-native-chat-root]' ? {} : null)
    }
  })
  unsubs = []
  registerZoomIpcBridge(unsubs)
})

afterEach(() => {
  for (const unsub of unsubs) {
    unsub()
  }
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

function focusChatWith(matchTerminalInterface: boolean): void {
  const actions = createUiPersistenceActions(uiSet, vi.fn())
  setUIZoomLevel.mockImplementation(actions.setUIZoomLevel!)
  store.state = {
    ...actions,
    persistedUIReady: true,
    setUIZoomLevel,
    activeView: 'terminal',
    activeTabType: 'terminal',
    settings: { nativeChatAppearance: { matchTerminalInterface } }
  }
}

it('zooms the chat font when chat owns its text size', () => {
  focusChatWith(false)
  dispatchTerminalZoom('in')
  expect(writeNativeChatFontSize).toHaveBeenCalledWith('increase')
  expect(setUIZoomLevel).not.toHaveBeenCalled()
})

it('falls through to UI zoom when chat matches the terminal interface', () => {
  focusChatWith(true)
  dispatchTerminalZoom('in')
  expect(writeNativeChatFontSize).not.toHaveBeenCalled()
  expect(setUIZoomLevel).toHaveBeenCalledOnce()
  expect(setUIZoomLevel).toHaveBeenCalledWith(0.5)
  expect(uiSet).toHaveBeenCalledWith({ uiZoomLevel: 0.5 })
})
