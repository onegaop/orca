// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RemoteBrowserInputQueue } from './remote-browser-input-queue'
import { createHarness } from './remote-browser-stream-lifecycle-test-harness'
import type { BrowserPage as BrowserPageState } from '../../../../../shared/browser/workspaces/browser-workspace-types'

const rpcCalls = vi.hoisted((): { method: string; params: Record<string, unknown> }[] => [])
const grabSetModeBehavior = vi.hoisted((): { failEnable: boolean } => ({ failEnable: false }))

vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({
  callRuntimeRpc: (
    _target: unknown,
    method: string,
    params: Record<string, unknown>,
    options?: { signal?: AbortSignal }
  ) => {
    rpcCalls.push({ method, params })
    if (method === 'browser.grab.setMode') {
      if (params.enabled === true && grabSetModeBehavior.failEnable) {
        return Promise.resolve({ ok: false, reason: 'injection-failed' })
      }
      return Promise.resolve({ ok: true, clean: params.enabled === false })
    }
    if (method === 'browser.grab.await') {
      return new Promise((_resolve, reject) => {
        options?.signal?.addEventListener('abort', () => reject(new Error('aborted')), {
          once: true
        })
      })
    }
    if (method === 'browser.grab.cancel') {
      return Promise.resolve({ cancelled: true })
    }
    if (method === 'browser.grab.viewportBridge') {
      return Promise.resolve({ applied: true })
    }
    return Promise.resolve(null)
  }
}))

vi.mock('./use-remote-browser-guest-document-watch', () => ({
  useRemoteBrowserGuestDocumentWatch: () => {}
}))

vi.mock('../annotate/capture/markup-base-image', () => ({
  captureMarkupBaseImage: vi.fn(async () => ({
    dataUrl: 'data:image/png;base64,STREAMED',
    width: 640,
    height: 480
  })),
  flattenCapturedPage: async (capture: unknown) => capture
}))

const mockStoreState = {
  keybindings: {},
  recordFeatureInteraction: () => {},
  addBrowserPageAnnotation: () => {},
  browserAnnotationsByPageId: {},
  browserAnnotationMarkerIdsByPageId: {},
  invalidateBrowserPageAnnotationGeometry: () => {},
  clearBrowserPageAnnotations: () => {},
  deleteBrowserPageAnnotation: () => {},
  updateBrowserPageAnnotation: () => {},
  closeAgentSendPopoverTargetMode: () => {},
  activeGroupIdByWorktree: {}
}

vi.mock('@/store', () => ({
  useAppStore: Object.assign(
    (select: (state: typeof mockStoreState) => unknown) => select(mockStoreState),
    { getState: () => mockStoreState }
  )
}))

vi.mock('@/store/index', () => ({
  useAppStore: Object.assign(
    (select: (state: typeof mockStoreState) => unknown) => select(mockStoreState),
    { getState: () => mockStoreState }
  )
}))

vi.mock('sonner', () => ({
  toast: Object.assign(() => 'toast', { error: () => 'error', dismiss: () => {} })
}))

const { useRemoteBrowserPageAnnotate } = await import('./use-remote-browser-page-annotate')

const localCaptureCleanPage = vi.fn(async () => ({
  dataUrl: 'data:image/png;base64,LOCAL',
  width: 640,
  height: 480
}))

const TAB: BrowserPageState = {
  id: 'remote-tab-1',
  workspaceId: 'ws-1',
  worktreeId: 'wt-1',
  url: 'https://example.test/app',
  title: 'Example',
  loading: false,
  canGoBack: false,
  canGoForward: false,
  loadError: null,
  faviconUrl: null,
  createdAt: 1
}

beforeEach(() => {
  rpcCalls.length = 0
  grabSetModeBehavior.failEnable = false
  localCaptureCleanPage.mockClear()
  Object.defineProperty(Element.prototype, 'checkVisibility', {
    configurable: true,
    value: () => true
  })
  Object.defineProperty(window, 'api', {
    configurable: true,
    value: {
      browser: {
        captureCleanPage: localCaptureCleanPage,
        setGrabMode: vi.fn(async () => ({ ok: false, reason: 'not-ready' })),
        cancelGrab: vi.fn(async () => false),
        onGuestEscape: () => () => {},
        onGrabModeToggle: () => () => {},
        onGrabActionShortcut: () => () => {}
      },
      ui: {
        writeClipboardText: async () => {},
        writeClipboardImage: async () => {}
      }
    }
  })
})

afterEach(() => {
  cleanup()
  document.body.innerHTML = ''
})

function makeStreamedPageEnv() {
  const { lifecycle } = createHarness()
  lifecycle.tokens.setRemotePage('remote-page-1')
  const inputQueue = new RemoteBrowserInputQueue()
  const image = document.createElement('img')
  image.getBoundingClientRect = () => new DOMRect(0, 0, 640, 480)
  const viewport = document.createElement('div')
  viewport.append(image)
  document.body.append(viewport)
  return {
    lifecycle,
    inputQueue,
    imageRef: { current: image },
    remoteViewportRef: { current: viewport },
    runtimeTarget: () => ({ kind: 'environment' as const, environmentId: 'env-1' })
  }
}

const INITIAL_FRAME: { frameUrl: string | null } = { frameUrl: 'blob:frame-1' }

describe('useRemoteBrowserPageAnnotate palette and Draw state machine', () => {
  it('switches Grab -> Annotate -> Draw using remote teardown and streamed frame capture, never local IPC', async () => {
    const env = makeStreamedPageEnv()
    const { result } = renderHook(
      ({ frameUrl }: { frameUrl: string | null }) =>
        useRemoteBrowserPageAnnotate({
          browserTab: TAB,
          workspaceId: 'ws-1',
          worktreeId: 'wt-1',
          isActive: true,
          chromeShortcutScope: 'focused',
          busy: false,
          frameUrl,
          stagedPage: false,
          grabSupported: true,
          imageRef: env.imageRef,
          remoteViewportRef: env.remoteViewportRef,
          markupPortalContainer: env.remoteViewportRef.current,
          runtimeEnvironmentId: 'env-1',
          remotePageId: 'remote-page-1',
          runtimeTarget: env.runtimeTarget,
          runtimeWorktree: 'wt-1',
          lifecycle: env.lifecycle,
          inputQueue: env.inputQueue
        }),
      { initialProps: INITIAL_FRAME }
    )

    // Left-click toolbar Annotate starts Grab copy and wires toolSwitch into overlays.
    act(() => {
      result.current.annotateTools.tools.onStartIntent('copy')
    })
    await waitFor(() =>
      expect(result.current.annotateOverlays.props.toolSwitch?.activeTool).toBe('copy')
    )
    expect(result.current.annotateOverlays.props.showPaletteKeyHints).toBe(true)

    // Switch mid-mode to Annotate via the palette toolSwitch.
    act(() => {
      result.current.annotateOverlays.props.toolSwitch?.selectTool('annotate')
    })
    await waitFor(() =>
      expect(result.current.annotateOverlays.props.toolSwitch?.activeTool).toBe('annotate')
    )

    // Switch mid-mode to Draw: tears down remote grab via RPC and snapshots the streamed <img>.
    rpcCalls.length = 0
    act(() => {
      result.current.annotateOverlays.props.toolSwitch?.selectTool('draw')
    })
    await waitFor(() => expect(result.current.markup.state).toBe('drawing'))
    expect(result.current.markup.baseImage?.dataUrl).toBe('data:image/png;base64,STREAMED')
    expect(localCaptureCleanPage).not.toHaveBeenCalled()
    expect(
      rpcCalls.some((c) => c.method === 'browser.grab.setMode' && c.params.enabled === false)
    ).toBe(true)

    // Exiting Draw leaves the mode cleanly.
    act(() => {
      result.current.annotateOverlays.props.toolSwitch?.exit()
    })
    expect(result.current.annotateOverlays.props.toolSwitch?.activeTool).toBeNull()
    expect(result.current.markup.isActive).toBe(false)
  })

  it('allows switching to Draw and exiting cleanly when remote Grab fails to inject, and cancels on disconnect', async () => {
    grabSetModeBehavior.failEnable = true
    const env = makeStreamedPageEnv()
    const { result, rerender } = renderHook(
      ({ frameUrl }: { frameUrl: string | null }) =>
        useRemoteBrowserPageAnnotate({
          browserTab: TAB,
          workspaceId: 'ws-1',
          worktreeId: 'wt-1',
          isActive: true,
          chromeShortcutScope: 'focused',
          busy: false,
          frameUrl,
          stagedPage: false,
          grabSupported: true,
          imageRef: env.imageRef,
          remoteViewportRef: env.remoteViewportRef,
          markupPortalContainer: env.remoteViewportRef.current,
          runtimeEnvironmentId: 'env-1',
          remotePageId: 'remote-page-1',
          runtimeTarget: env.runtimeTarget,
          runtimeWorktree: 'wt-1',
          lifecycle: env.lifecycle,
          inputQueue: env.inputQueue
        }),
      { initialProps: INITIAL_FRAME }
    )

    act(() => {
      result.current.annotateTools.tools.onStartIntent('copy')
    })
    await waitFor(() => expect(result.current.annotateOverlays.props.grab.state).toBe('error'))

    // Even after Grab injection fails, switching to Draw succeeds without remote teardown RPC.
    rpcCalls.length = 0
    act(() => {
      result.current.annotateOverlays.props.toolSwitch?.selectTool('draw')
    })
    await waitFor(() => expect(result.current.markup.state).toBe('drawing'))
    expect(rpcCalls.some((c) => c.method === 'browser.grab.setMode')).toBe(false)

    // Stream disconnect clears the active Draw session so no stuck palette remains.
    rerender({ frameUrl: null })
    await waitFor(() => expect(result.current.markup.isActive).toBe(false))
    expect(result.current.annotateOverlays.props.toolSwitch?.activeTool).toBeNull()
  })
})
