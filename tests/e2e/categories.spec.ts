import { expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { aimedDrag, closeSheet, del, device, editEveryday, everyday, openSchedule, server, signIn, synced, test } from './helpers'

const popup = (page: Page) => page.getByRole('dialog', { name: 'Daily' })
const group = (page: Page, name: string) => popup(page).getByRole('region', { name, exact: true })
const words = (page: Page, name: string) => group(page, name).locator('.repeating .text')
async function type(page: Page, label: string, ...lines: string[]) {
  for (const line of lines) {
    await page.getByLabel(label, { exact: true }).fill(line)
    await page.keyboard.press('Enter')
  }
}

test('categories organize daily tasks and outlast them', async ({ browser, contextOptions }) => {
  const [a, b] = await Promise.all([device(browser, contextOptions), device(browser, contextOptions)])
  await editEveryday(a)
  await expect(a.getByLabel('Category for new tasks')).toHaveCount(0)
  await type(a, 'Add a daily task', 'stretch', 'floss')
  await type(a, 'New category', 'morning', 'evening')
  await expect(group(a, 'Morning').getByText('No tasks yet')).toBeVisible()
  await openSchedule(a, 'Stretch.')
  await a.getByLabel('Category: Stretch.').selectOption('Morning')
  await expect(words(a, 'Morning')).toHaveText(['Stretch.'])
  await expect(words(a, 'No category')).toHaveText(['Floss.'])
  await a.getByLabel('Category for new tasks').selectOption('Morning')
  await type(a, 'Add a daily task', 'coffee')
  await expect(words(a, 'Morning')).toHaveText(['Stretch.', 'Coffee.'])
  await a.waitForTimeout(400)
  await a.screenshot({ path: `test-results/shots/${test.info().project.name}-categories.png` })
  await closeSheet(a)

  // The other device shows them too. Evening has nothing that day, so it stays out of the way.
  const morning = everyday(b).getByRole('group', { name: 'Morning' })
  await expect(morning.locator('.text')).toHaveText(['Stretch.', 'Coffee.'])
  await expect(everyday(b).getByText('Evening')).toHaveCount(0)
  await b.screenshot({ path: `test-results/shots/${test.info().project.name}-categories-day.png` })
  await del(everyday(b), 'Stretch.', 'Delete for this day')
  await b.waitForTimeout(500)
  await del(everyday(b), 'Coffee.', 'Delete for this day')
  await expect(morning).toContainText('Finished')
  await synced(b)
  await b.waitForTimeout(500)
  await del(everyday(b), 'Floss.', 'Delete for this day')
  await expect(everyday(b).getByText('All daily tasks finished')).toBeVisible()
  await expect(morning).toHaveCount(0)

  // Removing every task for good leaves the category.
  await editEveryday(a)
  for (const t of ['Stretch.', 'Coffee.']) {
    await a.getByRole('button', { name: `Remove from daily: ${t}` }).click()
    await a.getByRole('button', { name: 'Remove task' }).click()
  }
  await expect(group(a, 'Morning').getByText('No tasks yet')).toBeVisible()
  await synced(a)
  expect((await server('dailyCategories')).map((c) => c.name).sort()).toEqual(['Evening', 'Morning'])
})

test('removing a category keeps its tasks, and undo puts them back', async ({ page }) => {
  await signIn(page)
  await editEveryday(page)
  await type(page, 'New category', 'health')
  await page.getByLabel('Category for new tasks').selectOption('Health')
  await type(page, 'Add a daily task', 'water', 'walk')
  await group(page, 'Health').getByRole('button', { name: 'Health', exact: true }).click()
  await page.getByLabel('Edit category').fill('well-being')
  await page.keyboard.press('Enter')
  await expect(words(page, 'Well-being')).toHaveText(['Water.', 'Walk.'])
  await page.getByRole('button', { name: 'Remove category: Well-being' }).click()
  await expect(words(page, 'No category')).toHaveText(['Water.', 'Walk.'])
  // With its category gone, a new task still has somewhere to go.
  await type(page, 'Add a daily task', 'floss')
  await expect(words(page, 'No category')).toHaveText(['Water.', 'Walk.', 'Floss.'])
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(words(page, 'Well-being')).toHaveText(['Water.', 'Walk.'])
  await expect(words(page, 'No category')).toHaveText(['Floss.'])
  await synced(page)
  await page.reload()
  await expect(everyday(page).locator('.text')).toHaveText(['Floss.', 'Water.', 'Walk.'])
})

test('dragging a daily task into another category', async ({ page, isMobile }) => {
  await page.setViewportSize({ width: isMobile ? 393 : 1280, height: 1300 }) // everything in view
  await signIn(page)
  await editEveryday(page)
  await type(page, 'New category', 'morning', 'evening')
  await page.getByLabel('Category for new tasks').selectOption('Morning')
  await type(page, 'Add a daily task', 'water', 'walk')
  await page.getByLabel('Category for new tasks').selectOption('Evening')
  await type(page, 'Add a daily task', 'floss')
  await expect(words(page, 'Evening')).toHaveText(['Floss.'])
  await page.waitForTimeout(400)
  const move = (task: string, onto: string) =>
    aimedDrag(page, async (mouse) => {
      const a = (await page.getByRole('button', { name: `Reorder ${task}` }).boundingBox())!
      const target =
        onto === 'none' ? page.getByText('Drag here for no category') : page.getByRole('button', { name: `Reorder ${onto}` })
      const b = (await target.boundingBox())!
      await mouse.press(a.x + 15, a.y + 20)
      await mouse.move(a.x + 15, a.y + 30, 3)
      await mouse.move(b.x + 15, b.y + 4)
    })
  await move('Water.', 'Floss.')
  await expect(words(page, 'Evening')).toHaveText(['Water.', 'Floss.'])
  await expect(words(page, 'Morning')).toHaveText(['Walk.'])
  if (!isMobile) {
    await page.getByLabel('New category').focus()
    await page.keyboard.press('ControlOrMeta+z')
    await expect(words(page, 'Morning')).toHaveText(['Water.', 'Walk.'])
  }
  // And back out to no category, first into the empty spot, then beside another task.
  await move('Floss.', 'none')
  await expect(words(page, 'No category')).toHaveText(['Floss.'])
  await expect(page.getByText('Drag here for no category')).toHaveCount(0)
  await move('Walk.', 'Floss.')
  await expect(words(page, 'No category')).toHaveText(['Walk.', 'Floss.'])
  await synced(page)
  const out = (await server('everydayTasks')).filter((t) => t.text !== 'Water.')
  expect(out.map((t) => t.categoryId)).toEqual([undefined, undefined])
  await move('Evening', 'Morning')
  await expect(popup(page).locator('.category-head .text')).toHaveText(['Evening', 'Morning'])
})

test('in a long popup, dragging to the edge scrolls to the spot for no category', async ({ page, isMobile }) => {
  await page.setViewportSize({ width: isMobile ? 393 : 1280, height: 560 })
  await signIn(page)
  await editEveryday(page)
  await type(page, 'New category', 'morning')
  await page.getByLabel('Category for new tasks').selectOption('Morning')
  await type(page, 'Add a daily task', 'one', 'two', 'three', 'four', 'five', 'six')
  await page.waitForTimeout(400)
  const from = page.getByRole('button', { name: 'Reorder Six.' })
  await from.scrollIntoViewIfNeeded()
  const spot = page.getByText('Drag here for no category')
  await expect(spot).not.toBeInViewport()
  await aimedDrag(page, async (mouse) => {
    await from.scrollIntoViewIfNeeded()
    const a = (await from.boundingBox())!
    const box = (await popup(page).boundingBox())!
    await mouse.press(a.x + 15, a.y + 20)
    await mouse.move(a.x + 15, a.y + 10, 3)
    await mouse.move(a.x + 15, box.y + 30)
    await expect(spot).toBeInViewport({ ratio: 1 })
    await page.waitForTimeout(600)
    const b = (await spot.boundingBox())!
    await mouse.move(b.x + 40, b.y + 25, 5)
  })
  await expect(words(page, 'No category')).toHaveText(['Six.'])
})

test('categories show in the backup and in search', async ({ page, isMobile }) => {
  test.skip(isMobile, 'phones share the file instead')
  await signIn(page)
  await editEveryday(page)
  await type(page, 'New category', 'morning')
  await page.getByLabel('Category for new tasks').selectOption('Morning')
  await type(page, 'Add a daily task', 'water')
  await closeSheet(page)
  await page.getByRole('button', { name: 'Search' }).click()
  await page.getByLabel('Find a task').fill('water')
  await expect(page.getByRole('list', { name: 'Results' })).toContainText('Daily, Morning')
  await closeSheet(page)
  await page.getByRole('button', { name: 'Settings' }).click()
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download backup' }).click()])
  expect(await readFile(await file.path(), 'utf8')).toContain('DAILY: MORNING\n- Water.')
})

test('daily tasks and categories can only be added once the popup is unlocked', async ({ page, isMobile }) => {
  await signIn(page)
  await page.getByRole('button', { name: 'Edit daily tasks' }).click()
  const popup = page.getByRole('dialog')
  const boxes = popup.locator('.add textarea')
  await expect(boxes).toHaveCount(2)
  await expect(popup.getByLabel('Unlock to add a daily task')).toBeDisabled()
  await expect(popup.getByLabel('Unlock to add a category')).toBeDisabled()
  await page.waitForTimeout(400)
  await page.screenshot({ path: `test-results/shots/${test.info().project.name}-daily-shut.png` })
  // The arrow keys can't get in either.
  if (!isMobile) {
    await page.keyboard.press('ArrowDown')
    await page.keyboard.type('sneaky')
    await page.keyboard.press('Enter')
    await expect(popup.locator('.repeating .text')).toHaveCount(0)
  }
  await popup.getByRole('button', { name: 'Unlock daily tasks' }).click()
  await popup.getByLabel('Add a daily task').fill('water')
  await page.keyboard.press('Enter')
  await popup.getByLabel('New category').fill('health')
  await page.keyboard.press('Enter')
  await expect(popup.locator('.repeating .text')).toHaveText(['Water.'])
  await expect(popup.getByRole('region', { name: 'Health' })).toBeVisible()
  await page.screenshot({ path: `test-results/shots/${test.info().project.name}-daily-open.png` })
  // Half-typed words wait behind the lock.
  await popup.getByLabel('Add a daily task').fill('walk')
  await popup.getByRole('button', { name: 'Lock daily tasks', exact: true }).click()
  await expect(boxes.first()).toBeDisabled()
  await expect(popup.getByRole('button', { name: 'Add', exact: true })).toHaveCount(0)
  await popup.getByRole('button', { name: 'Unlock daily tasks' }).click()
  await expect(popup.getByLabel('Add a daily task')).toHaveValue('walk')
})
