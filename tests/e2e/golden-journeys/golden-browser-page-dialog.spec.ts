import { createServer } from 'node:http'
import { expect } from '@stablyai/playwright-test'
import { test } from '../desktop/electron-fixtures/orca-app'
import { waitForActiveWorktree, waitForSessionReady } from '../desktop/renderer-probes/store'

test('browser page dialogs return the selected answer @golden', async ({ orcaPage }) => {
  const server = createServer((_request, response) => {
    response.writeHead(200, { 'Content-Type': 'text/html' })
    response.end(`<!doctype html><title>Dialog fixture</title>
      <button id="open-confirm" onclick="document.body.dataset.result = String(window.confirm('Confirm fixture?'))">Confirm</button>
      <button id="open-prompt" onclick="document.body.dataset.result = String(window.prompt('Prompt fixture?', 'default'))">Prompt</button>`)
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  // Let Orca answer guest dialogs instead of Playwright's automatic dismissal.
  const leaveDialogToOrca = (): void => {}
  orcaPage.context().on('dialog', leaveDialogToOrca)
  try {
    const address = server.address()
    if (!address || typeof address === 'string') {
      throw new Error('Expected loopback port')
    }
    await orcaPage.setViewportSize({ width: 1280, height: 800 })
    await waitForSessionReady(orcaPage)
    const worktreeId = await waitForActiveWorktree(orcaPage)
    await orcaPage.evaluate(
      ({ worktreeId, url }) => {
        window.__store!.getState().createBrowserTab(worktreeId, url)
      },
      { worktreeId, url: `http://127.0.0.1:${address.port}/` }
    )

    await expect(orcaPage.locator('webview').first()).toBeAttached({ timeout: 30_000 })
    await expect
      .poll(() =>
        orcaPage.evaluate(async () => {
          const webview = document.querySelector<Electron.WebviewTag>('webview')
          try {
            return await webview?.executeJavaScript('document.title')
          } catch {
            return undefined
          }
        })
      )
      .toBe('Dialog fixture')

    async function open(kind: 'confirm' | 'prompt') {
      await orcaPage.evaluate((id) => {
        const webview = document.querySelector<Electron.WebviewTag>('webview')
        if (!webview) {
          throw new Error('Browser guest is missing')
        }
        void webview.executeJavaScript(
          `document.getElementById(${JSON.stringify(id)}).click()`,
          true
        )
      }, `open-${kind}`)
    }

    async function result(value: string) {
      await expect
        .poll(() =>
          orcaPage.evaluate(() =>
            document
              .querySelector<Electron.WebviewTag>('webview')
              ?.executeJavaScript('document.body.dataset.result')
          )
        )
        .toBe(value)
    }
    const dialog = orcaPage.getByRole('dialog')
    await open('confirm')
    await expect(dialog.getByText('Confirm fixture?')).toBeVisible()
    await dialog.getByRole('button', { name: 'OK', exact: true }).click()
    await result('true')
    await expect(dialog).toBeHidden()
    await open('confirm')
    await expect(dialog.getByText('Confirm fixture?')).toBeVisible()
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
    await result('false')
    await expect(dialog).toBeHidden()
    await open('prompt')
    await expect(dialog.getByText('Prompt fixture?')).toBeVisible()
    await dialog.getByLabel('Answer').fill('submitted value')
    await dialog.getByRole('button', { name: 'OK', exact: true }).click()
    await result('submitted value')
    await expect(dialog).toBeHidden()
    await open('prompt')
    await expect(dialog.getByText('Prompt fixture?')).toBeVisible()
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
    await result('null')
  } finally {
    orcaPage.context().off('dialog', leaveDialogToOrca)
    server.closeAllConnections()
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    )
  }
})
