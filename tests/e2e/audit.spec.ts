import { expect } from '@playwright/test'
import {
  add,
  del,
  device,
  everywhere,
  inDays,
  jump,
  openMove,
  openTomorrow,
  server,
  signIn,
  synced,
  test,
  texts,
} from './helpers'

test('clearing the words of a task leaves it as it was', async ({ page }) => {
  await signIn(page)
  await add(page, 'milk')
  await texts(page).click()
  await page.getByLabel('Edit task').fill('.')
  await page.getByLabel('Edit task').blur()
  await expect(texts(page)).toHaveText(['Milk.'])
  // A stray space before the period doesn't stay.
  await texts(page).click()
  await page.keyboard.type(' ')
  await page.getByLabel('Edit task').blur()
  await expect(texts(page)).toHaveText(['Milk.'])
  await synced(page)
  expect((await everywhere()).map((t) => t.text)).toEqual(['Milk.'])
})

test('undoing a deleted collection never doubles a task moved out of it elsewhere', async ({ browser, contextOptions }) => {
  const [a, b] = await Promise.all([device(browser, contextOptions), device(browser, contextOptions)])
  await a.getByLabel('New collection').fill('trip')
  await a.keyboard.press('Enter')
  await a.getByRole('link', { name: 'trip' }).click()
  await add(a, 'tent', 'map')
  await synced(a)
  await b.getByRole('link', { name: 'trip' }).click()
  await expect(texts(b)).toHaveText(['Tent.', 'Map.'])
  await b.context().setOffline(true)
  await openMove(b.locator('main'), 'Tent.')
  await b.getByRole('dialog').getByRole('button', { name: 'Today' }).click()
  await a.getByRole('button', { name: 'Delete', exact: true }).click()
  await a.getByRole('button', { name: 'Delete collection' }).click()
  await synced(a)
  await b.context().setOffline(false)
  await expect.poll(async () => (await everywhere()).map((t) => t.text)).toEqual(['Tent.'])
  await a.waitForTimeout(500)
  await a.keyboard.press('ControlOrMeta+z')
  await expect.poll(async () => (await everywhere()).map((t) => t.text).sort()).toEqual(['Map.', 'Tent.'])
  expect((await server('dailyTasks')).map((t) => t.text)).toEqual(['Tent.'])
})

test('undoing a delete never overwrites a task that came back changed', async ({ browser, contextOptions }) => {
  const [a, b] = await Promise.all([device(browser, contextOptions), device(browser, contextOptions)])
  await add(a, 'tent')
  await expect(texts(b)).toHaveText(['Tent.'])
  await synced(a)
  await b.context().setOffline(true)
  await texts(b).click()
  await b.getByLabel('Edit task').fill('big tent')
  await b.getByLabel('Edit task').blur()
  await openMove(b.locator('main'), 'Big tent.')
  await b.getByRole('dialog').getByRole('button', { name: 'Tomorrow' }).click()
  await del(a.locator('main'), 'Tent.')
  await synced(a)
  await b.context().setOffline(false)
  await expect.poll(async () => (await everywhere()).map((t) => t.text)).toEqual(['Big tent.'])
  await a.waitForTimeout(500)
  await a.keyboard.press('ControlOrMeta+z')
  await a.waitForTimeout(700)
  expect((await everywhere()).map((t) => t.text)).toEqual(['Big tent.'])
})

test('a half-typed task for tomorrow is still there once tomorrow comes', async ({ page }) => {
  await page.clock.install({ time: inDays(0) })
  await signIn(page)
  await openTomorrow(page)
  await page.getByLabel('Add a task').fill('call the den')
  await jump(page, inDays(1))
  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible()
  await expect(page.getByLabel('Add a task')).toHaveValue('call the den')
})

test.describe(() => {
  // Otherwise Safari's engine sends requests past the block below.
  test.use({ serviceWorkers: 'block' })
  test('a device that can’t reach the server yet says so, instead of “finished”', async ({ page, context }) => {
    await signIn(page)
    await add(page, 'milk')
    await synced(page)
    await page.goto('about:blank')
    // The saved copy is gone, as on a new device, and the connection is too slow to load it.
    const wipe = await context.newPage()
    await wipe.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: '<p>' }))
    await wipe.goto('/icons/x')
    await wipe.evaluate(async () => {
      for (const d of await indexedDB.databases())
        if (d.name!.startsWith('firestore'))
          await new Promise((r) => {
            const q = indexedDB.deleteDatabase(d.name!)
            q.onsuccess = q.onblocked = q.onerror = r
          })
    })
    await wipe.close()
    await context.route('**/127.0.0.1:8180/**', (r) => r.abort())
    await page.goto('/')
    await expect(page.getByText(/reach your tasks/)).toBeVisible({ timeout: 25000 })
    await expect(page.getByText('All tasks finished')).toHaveCount(0)
    await context.unroute('**/127.0.0.1:8180/**')
    await expect(texts(page)).toHaveText(['Milk.'], { timeout: 25000 })
    await expect(page.getByText(/reach your tasks/)).toHaveCount(0)
  })
})

test('arrow keys reach the search results', async ({ page, isMobile }) => {
  test.skip(isMobile)
  await signIn(page)
  await add(page, 'milk one', 'milk two')
  await page.getByRole('button', { name: 'Search' }).click()
  await page.getByLabel('Find a task').fill('milk')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('button', { name: /Milk two/ }).last()).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  await expect(page.getByLabel('Find a task')).toBeFocused()
})
