// A paint hint must not fail the capture or command it accompanies; disposed frames throw.
export function sendPaintHold(
  renderer: Electron.WebContents,
  browserPageId: string,
  held: boolean
): void {
  if (renderer.isDestroyed()) {
    return
  }
  try {
    renderer.send('browser:capturePaintHold', { browserPageId, held })
  } catch {}
}
