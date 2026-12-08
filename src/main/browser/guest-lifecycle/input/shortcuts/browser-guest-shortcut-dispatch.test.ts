import { afterEach, describe, expect, it } from 'vitest'
import {
  forwardGuestShortcutInput,
  type GuestShortcutForwardContext
} from './browser-guest-shortcut-dispatch'

import type { KeybindingOverrides } from '../../../../../shared/keybindings/types'

const mod = process.platform === 'darwin'

function makeModLInput(): {
  type: 'keyDown'
  key: string
  code: string
  meta: boolean
  control: boolean
  alt: boolean
  shift: boolean
} {
  return {
    type: 'keyDown',
    key: 'l',
    code: 'KeyL',
    meta: mod,
    control: !mod,
    alt: false,
    shift: false
  }
}

describe('forwardGuestShortcutInput address bar focus handoff', () => {
  it('transfers WebContents focus to the host renderer before sending ui:focusBrowserAddressBar', () => {
    const events: string[] = []
    let prevented = false
    const renderer = {
      focus: () => {
        events.push('renderer.focus')
      },
      send: (channel: string, payload?: unknown) => {
        events.push(`send:${channel}:${JSON.stringify(payload)}`)
      }
    }
    const event = {
      preventDefault: () => {
        prevented = true
      }
    }

    const handled = forwardGuestShortcutInput(
      {
        browserTabId: 'page-42',
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only focus() and send() are used on the resolved host WebContents.
        resolveRenderer: () => renderer as unknown as Electron.WebContents,
        forwardBrowserPageZoom: () => {}
      },
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only preventDefault() is invoked on the before-input-event object.
      event as unknown as Electron.Event,
      makeModLInput()
    )

    expect(handled).toBe(true)
    expect(prevented).toBe(true)
    expect(events).toEqual([
      'renderer.focus',
      'send:ui:focusBrowserAddressBar:{"browserPageId":"page-42"}'
    ])
  })

  it('routes Mod+L on non-browser plugin frames to toggleRightSidebar without focusing the address bar', () => {
    const events: string[] = []
    const renderer = {
      focus: () => {
        events.push('renderer.focus')
      },
      send: (channel: string) => {
        events.push(`send:${channel}`)
      }
    }
    const event = { preventDefault: () => {} }

    const handled = forwardGuestShortcutInput(
      {
        browserTabId: 'plugin-1',
        browserPage: false,
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only focus() and send() are used on the resolved host WebContents.
        resolveRenderer: () => renderer as unknown as Electron.WebContents,
        forwardBrowserPageZoom: () => {}
      },
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only preventDefault() is invoked on the before-input-event object.
      event as unknown as Electron.Event,
      makeModLInput()
    )

    expect(handled).toBe(true)
    expect(events).toEqual(['send:ui:toggleRightSidebar'])
  })
})

const originalPlatform = process.platform

function forward(
  platform: NodeJS.Platform,
  input: Parameters<typeof forwardGuestShortcutInput>[2]
) {
  Object.defineProperty(process, 'platform', { value: platform })
  const sent: unknown[][] = []
  const renderer = { send: (...args: unknown[]) => sent.push(args) }
  const ctx: GuestShortcutForwardContext = {
    browserTabId: 'page-1',
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: dispatch only calls send()
    resolveRenderer: () => renderer as unknown as Electron.WebContents,
    getKeybindings: () => ({}),
    forwardBrowserPageZoom: () => {}
  }
  let prevented = false
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: dispatch only calls preventDefault()
  const event = { preventDefault: () => (prevented = true) } as unknown as Electron.Event
  const handled = forwardGuestShortcutInput(ctx, event, { type: 'keyDown', ...input })
  return { handled, sent, prevented }
}

afterEach(() => {
  Object.defineProperty(process, 'platform', { value: originalPlatform })
})

describe('focused browser page forwarding Search Tabs', () => {
  it('takes the chord from the page and opens tab search on every platform', () => {
    for (const [platform, input] of [
      ['darwin', { key: 'a', code: 'KeyA', meta: true, shift: true }],
      ['linux', { key: 'A', code: 'KeyA', control: true, shift: true }],
      ['win32', { key: 'A', code: 'KeyA', control: true, shift: true }]
    ] as const) {
      expect(forward(platform, input)).toEqual({
        handled: true,
        sent: [['ui:toggleTabSearch']],
        prevented: true
      })
    }
  })
})

describe('forwardGuestShortcutInput worktree navigation', () => {
  function forward(
    input: { key: string; code: string; shift: boolean; isAutoRepeat?: boolean },
    keybindings: KeybindingOverrides
  ): { handled: boolean; sent: string[] } {
    const sent: string[] = []
    const renderer = { send: (channel: string) => sent.push(channel) }
    const handled = forwardGuestShortcutInput(
      {
        browserTabId: 'page-1',
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only send() is used on the resolved host WebContents.
        resolveRenderer: () => renderer as unknown as Electron.WebContents,
        getKeybindings: () => keybindings,
        forwardBrowserPageZoom: () => {}
      },
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only preventDefault() is invoked on the before-input-event object.
      { preventDefault: () => {} } as unknown as Electron.Event,
      { type: 'keyDown', meta: mod, control: !mod, alt: false, ...input }
    )
    return { handled, sent }
  }

  it('hands a rebound chord from a focused page to Orca, even from a page text field', () => {
    const keybindings = { 'worktree.navigateUp': ['Mod+Shift+K'] }
    expect(forward({ key: 'K', code: 'KeyK', shift: true }, keybindings)).toEqual({
      handled: true,
      sent: ['ui:browserPageTabShortcut']
    })
    // A held chord acts once, like a tab chord.
    expect(
      forward({ key: 'K', code: 'KeyK', shift: true, isAutoRepeat: true }, keybindings)
    ).toEqual({ handled: true, sent: [] })
  })
})
