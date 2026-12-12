import { describe, expect, it } from 'vitest'
import { resolvePaneColumnEdgeZone } from './tab-drop-zone'

describe('resolvePaneColumnEdgeZone', () => {
  // A 1000px panel whose 240px vertical tab list sits left of a 760px body, below a 32px row.
  const panel = { left: 0, top: 0, width: 1000, height: 600 }
  const body = { left: 240, top: 32, width: 760, height: 568 }

  it("measures side edges from the body, so the list never eats the body's left edge", () => {
    expect(resolvePaneColumnEdgeZone(panel, body, { x: 300, y: 300 }, false)).toBe('left')
    expect(resolvePaneColumnEdgeZone(panel, body, { x: 600, y: 300 }, false)).toBeNull()
    expect(resolvePaneColumnEdgeZone(panel, body, { x: 900, y: 300 }, false)).toBe('right')
  })

  // A 36px strip sits above the measured body.
  const panelRect = { left: 0, top: 100, width: 1000, height: 800 }
  const bodyRect = { left: 0, top: 136, width: 1000, height: 764 }

  const zone = (x: number, y: number, isDragSourcePane = true) =>
    resolvePaneColumnEdgeZone(panelRect, bodyRect, { x, y }, isDragSourcePane)

  it('never splits from the tab strip, including its outer columns and lowest pixels', () => {
    for (const isDragSourcePane of [true, false]) {
      expect(zone(50, 115, isDragSourcePane)).toBeNull()
      expect(zone(950, 115, isDragSourcePane)).toBeNull()
      expect(zone(500, 134, isDragSourcePane)).toBeNull()
    }
  })

  it('absorbs tab-click drift only below the strip the drag started in', () => {
    expect(zone(500, 150)).toBeNull()
    expect(zone(500, 154)).toBe('up')
    expect(zone(50, 150)).toBeNull()
    expect(zone(500, 150, false)).toBe('up')
    expect(zone(50, 137, false)).toBe('left')
  })

  it('splits from the pane body edges', () => {
    expect(zone(50, 400)).toBe('left')
    expect(zone(950, 400)).toBe('right')
    expect(zone(500, 170)).toBe('up')
    expect(zone(500, 890)).toBe('down')
    expect(zone(500, 500)).toBeNull()
  })
})
