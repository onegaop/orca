import { readFileSync, realpathSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from '../desktop/electron-fixtures/orca-app'
import { expect } from '@stablyai/playwright-test'
import {
  cleanupGoldenWorktree,
  createGoldenWorktree,
  GOLDEN_ADDED_LINE,
  GOLDEN_CHANGED_PATH,
  GOLDEN_REMOVED_LINE,
  openGoldenSourceControl,
  seedGoldenSourceEdit
} from './golden-source-control'
import { waitForSessionReady } from '../desktop/renderer-probes/store'

test('@golden opens an unstaged file diff from Source Control', async ({
  orcaPage,
  testRepoPath,
  registerPostElectronShutdownCleanup
}) => {
  const fixture = createGoldenWorktree(testRepoPath, 'open-diff')
  registerPostElectronShutdownCleanup(async () => cleanupGoldenWorktree(testRepoPath, fixture))
  seedGoldenSourceEdit(fixture.worktreePath)

  await waitForSessionReady(orcaPage)
  await openGoldenSourceControl(orcaPage, testRepoPath, fixture)

  const changedFile = orcaPage
    .locator('[data-testid="source-control-entry"]')
    .filter({ hasText: path.basename(GOLDEN_CHANGED_PATH) })
  await expect(changedFile).toBeVisible({ timeout: 15_000 })
  await changedFile.click()

  await expect(orcaPage.locator('diffs-container')).toBeVisible({ timeout: 20_000 })
  await expect(
    orcaPage
      .locator('diffs-container [data-content] [data-line-type="change-deletion"]')
      .filter({ hasText: GOLDEN_REMOVED_LINE })
  ).toBeVisible()
  await expect(
    orcaPage
      .locator('diffs-container [data-content] [data-line-type="change-addition"]')
      .filter({ hasText: GOLDEN_ADDED_LINE })
  ).toBeVisible()
  await expect(orcaPage.locator('.editor-header-path').first()).toHaveAttribute(
    'title',
    `${realpathSync(path.join(fixture.worktreePath, GOLDEN_CHANGED_PATH)).replaceAll('\\', '/')} (diff)`
  )

  const probe = orcaPage.getByRole('button', { name: /Source Control/ })
  await probe.focus()
  await expect(probe).toBeFocused()
})

test('@golden keeps the sticky file filter in place while collapsing a section', async ({
  orcaPage,
  testRepoPath,
  registerPostElectronShutdownCleanup
}) => {
  const fixture = createGoldenWorktree(testRepoPath, 'filter-collapse')
  registerPostElectronShutdownCleanup(async () => cleanupGoldenWorktree(testRepoPath, fixture))
  for (let file = 0; file < 40; file++) {
    writeFileSync(
      path.join(fixture.worktreePath, `settings-${file}.ts`),
      'export const value = 1\n'
    )
  }
  await orcaPage.setViewportSize({ width: 1000, height: 720 })
  await waitForSessionReady(orcaPage)
  await openGoldenSourceControl(orcaPage, testRepoPath, fixture)
  const search = orcaPage.getByTestId('source-control-filter-toggle')
  await search.click()
  const input = orcaPage.getByTestId('source-control-filter-input')
  await input.fill('settings-')

  const header = orcaPage.locator('[data-file-list-header]')
  const expanded = orcaPage.getByRole('button', { name: /^Changes\b/i, expanded: true })
  const collapsed = orcaPage.getByRole('button', { name: /^Changes\b/i, expanded: false })
  await expect(expanded).toBeVisible()
  const geometry = await header.evaluate((node) => {
    const scroller = node.parentElement!
    scroller.scrollTop = 0
    return {
      naturalOffset: node.getBoundingClientRect().top - scroller.getBoundingClientRect().top,
      maxScrollTop: scroller.scrollHeight - scroller.clientHeight
    }
  })
  const pinnedScroll = Math.ceil(geometry.naturalOffset + 16)
  expect(geometry.maxScrollTop).toBeGreaterThan(pinnedScroll)
  const scrollTo = (top: number) =>
    header.evaluate(
      (node, offset) =>
        new Promise<void>((resolve) => {
          const scroller = node.parentElement!
          if (scroller.scrollTop === offset) {
            resolve()
          } else {
            scroller.addEventListener('scroll', () => resolve(), { once: true })
            scroller.scrollTop = offset
          }
        }),
      top
    )
  await scrollTo(pinnedScroll - 8)
  const headerTop = (await header.boundingBox())!.y
  // Confirm we're pinned by scrolling farther and checking the header's actual position.
  await scrollTo(pinnedScroll)
  await expect.poll(async () => (await header.boundingBox())!.y).toBe(headerTop)
  await expanded.click()
  await expect(collapsed).toBeVisible()
  await expect(input).toHaveValue('settings-')
  await expect.poll(async () => (await header.boundingBox())!.y).toBe(headerTop)

  await collapsed.click()
  await scrollTo(Math.round(geometry.naturalOffset / 2))
  const unpinnedTop = (await header.boundingBox())!.y
  expect(unpinnedTop).toBeGreaterThan(headerTop)
  await expanded.click()
  await expect(collapsed).toBeVisible()
  await expect.poll(async () => (await header.boundingBox())!.y).toBe(unpinnedTop)

  await orcaPage.getByRole('button', { name: 'Clear and close filter' }).click()
  await expect(search).toBeFocused()
  const closedTop = (await header.boundingBox())!.y
  expect(closedTop).toBeGreaterThan(unpinnedTop)
  await search.press('Enter')
  await expect(input).toBeFocused()
  await expect.poll(async () => (await header.boundingBox())!.y).toBe(closedTop)
})

test('diff editing preserves immediate input, saves, and undoes after a render update', async ({
  orcaPage,
  testRepoPath,
  registerPostElectronShutdownCleanup
}) => {
  const fixture = createGoldenWorktree(testRepoPath, 'diff-edit')
  registerPostElectronShutdownCleanup(async () => cleanupGoldenWorktree(testRepoPath, fixture))
  seedGoldenSourceEdit(fixture.worktreePath)
  await waitForSessionReady(orcaPage)
  await openGoldenSourceControl(orcaPage, testRepoPath, fixture)
  await orcaPage
    .locator('[data-testid="source-control-entry"]')
    .filter({ hasText: path.basename(GOLDEN_CHANGED_PATH) })
    .click()
  const changedLine = orcaPage
    .locator('diffs-container [data-content] [data-line-type="change-addition"]')
    .filter({ hasText: GOLDEN_ADDED_LINE })
  await changedLine.click({ timeout: 20_000 })
  await orcaPage.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowRight' : 'End')
  await orcaPage.keyboard.type(' // immediate input', { delay: 20 })
  await expect(changedLine).toHaveText(`${GOLDEN_ADDED_LINE} // immediate input`)
  await orcaPage.keyboard.press('ControlOrMeta+s')
  const diskPath = path.join(fixture.worktreePath, GOLDEN_CHANGED_PATH)
  await expect
    .poll(() => readFileSync(diskPath, 'utf8'))
    .toContain(`${GOLDEN_ADDED_LINE} // immediate input`)
  // A later edit must remain in the same document after the worker settles.
  // ast-grep-ignore: test-no-real-time-wait -- Cross the editor debounce and undo coalescing boundary before the next action.
  await orcaPage.waitForTimeout(600)
  await orcaPage.keyboard.type(' continued', { delay: 20 })
  await expect(changedLine).toHaveText(`${GOLDEN_ADDED_LINE} // immediate input continued`)
  // ast-grep-ignore: test-no-real-time-wait -- Cross the editor debounce and undo coalescing boundary before the next action.
  await orcaPage.waitForTimeout(600)
  await orcaPage.keyboard.press('ControlOrMeta+z')
  await orcaPage.keyboard.press('ControlOrMeta+s')
  await expect(changedLine).toHaveText(`${GOLDEN_ADDED_LINE} // immediate input`)
  await expect
    .poll(() => readFileSync(diskPath, 'utf8'))
    .toContain(`${GOLDEN_ADDED_LINE} // immediate input\n`)
})
