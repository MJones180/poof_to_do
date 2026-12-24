import { expect, type Locator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import {
  add,
  addEveryday,
  closeSheet,
  device,
  drag,
  editEveryday,
  everyday,
  inDays,
  jump,
  openTomorrow,
  server,
  signIn,
  synced,
  test,
  texts,
  del,
  openMove,
  swipe,
} from './helpers'

test('type, Enter, type; delete and undo; nothing can be completed', async ({ page }) => {
  await signIn(page)
  await add(page, 'one', 'two', 'three')
  await expect(texts(page)).toHaveText(['one.', 'two.', 'three.'])
  await del(page, 'two')
  await expect(texts(page)).toHaveText(['one.', 'three.'])
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(texts(page)).toHaveText(['one.', 'two.', 'three.'])
  await del(page, 'two')
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0, { timeout: 7000 })
  await expect(page.getByRole('checkbox')).toHaveCount(0)
  await expect(page.getByText(/complete|done|archive|history/i)).toHaveCount(0)
})

test('dragging reorders and stays after reopening', async ({ page }) => {
  await signIn(page)
  await add(page, 'one', 'two', 'three')
  await expect(texts(page)).toHaveCount(3)
  await page.waitForTimeout(400)
  await drag(page, 'three', 'one')
  await expect(texts(page)).toHaveText(['three.', 'one.', 'two.'])
  await synced(page)
  await page.reload()
  await expect(texts(page)).toHaveText(['three.', 'one.', 'two.'])
})

test('two devices sync, and a second device opens the same list', async ({ browser, contextOptions }) => {
  const [a, b] = await Promise.all([device(browser, contextOptions), device(browser, contextOptions)])
  await add(a, 'from a')
  await expect(texts(b)).toHaveText(['from a.'])
  await del(b, 'from a')
  await expect(texts(a)).toHaveCount(0)
})

test('opens offline, works fully, and syncs after reconnecting', async ({ browser, contextOptions, browserName }) => {
  const [a, b] = await Promise.all([device(browser, contextOptions), device(browser, contextOptions)])
  await add(a, 'keep', 'remove', 'send')
  await expect(texts(b)).toHaveCount(3)
  await a.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
  await a.waitForTimeout(500)
  await a.context().setOffline(true)
  // Playwright's WebKit can't reload through a service worker while offline.
  if (browserName === 'chromium') await a.reload()
  await expect(texts(a)).toHaveText(['keep.', 'remove.', 'send.'])
  expect(await a.evaluate(() => document.fonts.load('700 20px Quicksand').then((f) => f.length))).toBe(1)
  await add(a, 'offline')
  await del(a, 'remove')
  await openMove(a, 'send')
  await a.getByRole('button', { name: 'Tomorrow' }).click()
  await expect(texts(a)).toHaveText(['keep.', 'offline.'])
  await expect(a.locator('.sync')).toHaveText('Offline, will sync')
  if (browserName === 'chromium') {
    await a.reload()
    await expect(texts(a)).toHaveText(['keep.', 'offline.'])
  }
  await expect(texts(b)).toHaveCount(3)
  await a.context().setOffline(false)
  await expect(texts(b)).toHaveText(['keep.', 'offline.'], { timeout: 25_000 })
  await openTomorrow(b)
  await expect(texts(b)).toHaveText(['send.'])
})

test('rollover: once each, on both devices, after days away', async ({ browser, contextOptions }) => {
  const [a, b] = await Promise.all([device(browser, contextOptions), device(browser, contextOptions)])
  await add(a, 'stay', 'finish')
  await addEveryday(a, 'water', 'stretch')
  await del(a, 'finish')
  await del(a, 'water', 'Delete for this day')
  await expect(everyday(a).locator('.text'), 'on the device that deleted it').toHaveText(['stretch.'])
  await expect(everyday(b).locator('.text'), 'on the other device').toHaveText(['stretch.'])
  for (const days of [1, 5]) {
    for (const p of [a, b]) {
      await jump(p, inDays(days))
      await expect(texts(p)).toHaveText(['stay.'])
      await expect(everyday(p).locator('.text')).toHaveText(['water.', 'stretch.'])
    }
  }
  await editEveryday(a)
  await a.getByRole('button', { name: 'Remove from every day: water' }).click()
  await expect(everyday(b).locator('.text')).toHaveText(['stretch.'])
})

test('switches at midnight while open', async ({ page }) => {
  await signIn(page)
  await add(page, 'late')
  await expect(texts(page)).toHaveText(['late.'])
  const before = await page.locator('main .lead').textContent()
  const d = new Date()
  await page.clock.install({ time: new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 56) })
  await page.reload()
  await expect(page.locator('main .lead')).toHaveText(before!)
  await expect(page.locator('main .lead')).not.toHaveText(before!, { timeout: 9000 })
  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible()
  await expect(texts(page)).toHaveText(['late.'])
})

test('collections: create, rename, reorder, move, confirm delete', async ({ page }) => {
  await signIn(page)
  await add(page, 'read paper')
  await page.getByRole('link', { name: 'Collections' }).click()
  await page.getByLabel('New collection').click()
  await page.keyboard.type('Books')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Ideas')
  await page.keyboard.press('Enter')
  const names = page.locator('.collections .name')
  await expect(names).toHaveText(['Books', 'Ideas'])
  await page.waitForTimeout(400)
  await drag(page, 'Ideas', 'Books')
  await expect(names).toHaveText(['Ideas', 'Books'])

  await page.getByRole('link', { name: 'Days' }).click()
  await openMove(page, 'read paper')
  await page.getByRole('button', { name: 'Books' }).click()
  await expect(texts(page)).toHaveCount(0)
  await jump(page, inDays(3))
  await page.getByRole('link', { name: 'Collections' }).click()
  await page.getByRole('link', { name: /Books/ }).click()
  await expect(texts(page)).toHaveText(['read paper.'])
  await page.getByRole('button', { name: 'Rename' }).click()
  await page.getByLabel('Collection name').fill('Reading')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Reading' })).toBeVisible()

  await openMove(page, 'read paper')
  await page.getByRole('button', { name: 'Today' }).click()
  await expect(texts(page)).toHaveCount(0)
  await add(page, 'goes too')
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await page.getByRole('button', { name: 'Keep it' }).click()
  await expect(texts(page)).toHaveText(['goes too.'])
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await page.getByRole('button', { name: 'Delete collection' }).click()
  await expect(names).toHaveText(['Ideas'])
  await page.getByRole('link', { name: 'Days' }).click()
  await expect(texts(page)).toHaveText(['read paper.'])
})

test('everyday tasks appear only on their chosen weekdays, and the week boxes jump to a day', async ({ page }) => {
  await signIn(page)
  await jump(page, new Date(2030, 0, 9, 9)) // a Wednesday
  await addEveryday(page, 'gym', 'water')
  await expect(everyday(page).getByRole('textbox')).toHaveCount(0)
  await editEveryday(page)
  const gym = page.getByRole('group', { name: 'Days for gym' })
  for (const d of ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Saturday', 'Sunday']) {
    await gym.getByRole('button', { name: d }).click()
    await expect(gym.getByRole('button', { name: d })).toHaveAttribute('aria-pressed', 'false')
  }
  await gym.getByRole('button', { name: 'Friday' }).click() // the last day stays on
  await expect(gym.getByRole('button', { name: 'Friday' })).toHaveAttribute('aria-pressed', 'true')
  await closeSheet(page)
  await expect(everyday(page).locator('.text')).toHaveText(['water.'])

  await page.getByRole('link', { name: 'Days' }).click()
  const week = page.getByRole('group', { name: 'Days of the week' }).getByRole('button')
  await expect(week).toHaveText(['Mon7', 'Tue8', 'Wed9', 'Thu10', 'Fri11', 'Sat12', 'Sun13'])
  await expect(week.nth(1)).toBeDisabled()
  await week.nth(4).click()
  await expect(page.getByRole('heading', { name: 'Friday', level: 1 })).toBeVisible()
  await expect(everyday(page).locator('.text')).toHaveText(['gym.', 'water.'])
  await add(page, 'on friday')
  await week.nth(5).click()
  await expect(everyday(page).locator('.text')).toHaveText(['water.'])
  await expect(texts(page)).toHaveCount(0)
  await week.nth(2).click()
  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible()

  const back = page.getByRole('button', { name: 'Previous week' })
  await expect(back).toBeDisabled()
  await page.getByRole('button', { name: 'Next week' }).click()
  await page.getByRole('button', { name: 'Next week' }).click()
  await expect(week).toHaveText(['Mon21', 'Tue22', 'Wed23', 'Thu24', 'Fri25', 'Sat26', 'Sun27'])
  await back.click()
  await expect(week.nth(0)).toHaveText('Mon14')
  await back.click()
  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible()
  await expect(back).toBeDisabled()
})

test('indenting: spaces, buttons, nesting that moves together, and no limit', async ({ page, isMobile }) => {
  // Tall enough that dragging from the last row doesn't auto-scroll the page.
  await page.setViewportSize({ width: isMobile ? 393 : 1280, height: 1000 })
  await signIn(page)
  const levels = async () => Object.fromEntries((await server('dailyTasks')).map((t) => [t.text.replace(/\.$/, ''), t.indent]))
  const input = page.getByLabel('Add a task')
  await add(page, 'trip', ' pack', '   socks')
  await input.click()
  await page.keyboard.type('  x')
  await input.evaluate((el: HTMLInputElement) => el.setSelectionRange(0, 0))
  await page.keyboard.press('Backspace')
  await page.getByRole('button', { name: /^Indent new task/ }).click()
  await page.getByRole('button', { name: /^Indent new task/ }).click()
  await page.getByRole('button', { name: 'Outdent new task' }).click()
  await page.keyboard.press('Enter')
  await add(page, 'other')
  await expect(texts(page)).toHaveText(['trip.', 'pack.', 'socks.', 'x.', 'other.'])
  await expect.poll(levels).toEqual({ trip: 0, pack: 1, socks: 3, x: 2, other: 0 })

  const shift = async (name: string) => {
    if (isMobile) {
      await openMove(page, name.split(': ')[1]!)
      await page
        .getByRole('dialog')
        .getByRole('button', { name: `${name}.`, exact: true })
        .click()
      await closeSheet(page)
    } else await page.getByRole('button', { name: `${name}.`, exact: true }).click()
  }
  await shift('Indent: pack')
  await expect.poll(levels).toEqual({ trip: 0, pack: 2, socks: 4, x: 3, other: 0 })
  await shift('Outdent: pack')
  await expect.poll(levels).toEqual({ trip: 0, pack: 1, socks: 3, x: 2, other: 0 })

  await page.waitForTimeout(400)
  await drag(page, 'other', 'trip')
  await expect(texts(page)).toHaveText(['other.', 'trip.', 'pack.', 'socks.', 'x.'])
  await page.waitForTimeout(300)
  await drag(page, 'trip', 'other')
  await expect(texts(page)).toHaveText(['trip.', 'pack.', 'socks.', 'x.', 'other.'])

  await openMove(page, 'pack')
  await page.getByRole('dialog').getByRole('button', { name: 'Tomorrow' }).click()
  await expect(texts(page)).toHaveText(['trip.', 'other.'])
  await openTomorrow(page)
  await expect(texts(page)).toHaveText(['pack.', 'socks.', 'x.'])
  await expect.poll(levels).toEqual({ trip: 0, pack: 0, socks: 2, x: 1, other: 0 })
  await del(page, 'pack')
  await expect(texts(page)).toHaveText(['socks.', 'x.'])

  await add(page, `${' '.repeat(60)}deep`)
  await expect(texts(page)).toHaveText(['socks.', 'x.', 'deep.'])
  await expect.poll(async () => (await levels()).deep).toBe(60)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const width = (await texts(page).last().boundingBox())!.width
  expect(width).toBeGreaterThan(40)
})

test('editing: click the words, Enter or leaving saves, Escape and empty keep the original', async ({ page }) => {
  await signIn(page)
  const edit = page.getByLabel('Edit task')
  await add(page, 'first', 'second')
  await texts(page).nth(0).click()
  await edit.fill('changed')
  await page.keyboard.press('Enter')
  await expect(texts(page)).toHaveText(['changed.', 'second.'])
  await texts(page).nth(1).click()
  await edit.fill('left')
  await page.getByRole('heading', { name: 'Today', level: 1 }).click()
  await expect(texts(page)).toHaveText(['changed.', 'left.'])
  await texts(page).nth(0).click()
  await edit.fill('nope')
  await page.keyboard.press('Escape')
  await expect(texts(page)).toHaveText(['changed.', 'left.'])
  await texts(page).nth(0).click()
  await edit.fill('')
  await page.keyboard.press('Enter')
  await expect(texts(page)).toHaveText(['changed.', 'left.'])

  await texts(page).nth(1).click()
  await edit.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(0, 0))
  await page.keyboard.type(' ')
  await page.keyboard.press('Enter')
  await expect
    .poll(async () => (await server('dailyTasks')).map((t) => [t.text, t.indent]).sort())
    .toEqual([
      ['changed.', 0],
      ['left.', 1],
    ])

  await addEveryday(page, 'water')
  await editEveryday(page)
  await page.locator('.repeating .text').click()
  await edit.fill('tea')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.locator('.repeating .text').click()
  await edit.fill('tea')
  await page.keyboard.press('Enter')
  await closeSheet(page)
  await expect(everyday(page).locator('.text')).toHaveText(['tea.'])
})

test('every task ends with exactly one period', async ({ page }) => {
  await signIn(page)
  await add(page, 'none', 'one.', 'three...', 'spaces.  ')
  const want = ['none.', 'one.', 'three...', 'spaces.']
  await expect(texts(page)).toHaveText(want)
  await expect.poll(async () => (await server('dailyTasks')).map((t) => t.text).sort()).toEqual([...want].sort())
})

test('half-typed text survives midnight', async ({ page }) => {
  await signIn(page)
  await page.getByLabel('Add a task').fill('half')
  await jump(page, inDays(1))
  await page.waitForTimeout(300)
  await expect(page.getByLabel('Add a task')).toHaveValue('half')
})

test('the main page shows Today and every collection, ready to use', async ({ page }) => {
  await signIn(page)
  await add(page, 'errand')
  for (const c of ['Books', 'Ideas']) {
    await page.getByLabel('New collection').fill(c)
    await page.keyboard.press('Enter')
  }
  const books = page.getByRole('region', { name: 'Books' })
  await books.getByLabel('Add to Books').fill('Dune')
  await page.keyboard.press('Enter')
  await books.getByLabel('Add to Books').fill(' sequel')
  await page.keyboard.press('Enter')
  await expect(books.locator('.text')).toHaveText(['Dune.', 'sequel.'])
  await openMove(books, 'Dune')
  await page.getByRole('dialog').getByRole('button', { name: 'Ideas' }).click()
  await expect(page.getByRole('region', { name: 'Ideas' }).locator('.text')).toHaveText(['Dune.', 'sequel.'])
  await expect(books.locator('.text')).toHaveCount(0)
  await expect(texts(page)).toHaveText(['errand.'])
  await page.getByRole('link', { name: 'Collections' }).click()
  await expect(page.getByRole('region', { name: 'Ideas' }).locator('.text')).toHaveText(['Dune.', 'sequel.'])
})

const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
async function dragTo(page: Page, name: string, target: Locator, at: 'top' | 'middle' | 'end' = 'middle') {
  const a = (await page.getByRole('button', { name: `Reorder ${name}` }).boundingBox())!
  const b = (await target.boundingBox())!
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
  await page.mouse.down()
  await page.mouse.move(a.x + a.width / 2 + 8, a.y + a.height / 2, { steps: 3 })
  await page.mouse.move(b.x + b.width / 2, b.y + (at === 'top' ? 6 : at === 'end' ? b.height - 12 : b.height / 2), { steps: 10 })
  await page.waitForTimeout(150)
  await page.mouse.up()
  await page.waitForTimeout(150)
}

test('dragging onto a day box and between lists', async ({ page, isMobile }) => {
  await signIn(page)
  await page.setViewportSize({ width: isMobile ? 393 : 1280, height: 1500 })
  await add(page, 'trip', ' pack', 'errand')
  for (const c of ['Books', 'Ideas']) {
    await page.getByLabel('New collection').fill(c)
    await page.keyboard.press('Enter')
  }
  await region(page, 'Books').getByLabel('Add to Books').fill('Dune')
  await page.keyboard.press('Enter')
  await expect(region(page, 'Books').locator('.text')).toHaveText(['Dune.'])
  await page.waitForTimeout(400)

  // Onto a task: lands just above it. Onto the empty part of a card: lands at the end.
  await dragTo(page, 'errand', region(page, 'Books').locator('.row'), 'top')
  await expect(region(page, 'Books').locator('.text')).toHaveText(['errand.', 'Dune.'])
  await expect(texts(page)).toHaveText(['trip.', 'pack.'])
  await page.waitForTimeout(400)
  await dragTo(page, 'trip', region(page, 'Ideas'))
  await expect(region(page, 'Ideas').locator('.text')).toHaveText(['trip.', 'pack.'])
  await page.waitForTimeout(400)
  await dragTo(page, 'errand', region(page, 'Ideas'), 'end')
  await expect(region(page, 'Ideas').locator('.text')).toHaveText(['trip.', 'pack.', 'errand.'])
  await page.waitForTimeout(400)
  await dragTo(page, 'trip', region(page, 'Tasks'))
  await expect(texts(page)).toHaveText(['trip.', 'pack.'])
  await expect
    .poll(async () => (await server('dailyTasks')).map((t) => [t.text, t.indent]).sort())
    .toEqual([
      ['pack.', 1],
      ['trip.', 0],
    ])

  await jump(page, new Date(2030, 0, 9, 9)) // a Wednesday
  await page.getByRole('link', { name: 'Days' }).click()
  const box = (d: string) => page.getByRole('button', { name: new RegExp(`^${d}`) })
  await expect(box('Wednesday')).toHaveClass(/busy/)
  await expect(box('Friday')).not.toHaveClass(/busy/)
  await page.waitForTimeout(400)
  await dragTo(page, 'trip', box('Friday'))
  await expect(texts(page)).toHaveCount(0)
  await expect(box('Friday')).toHaveClass(/busy/)
  await expect(box('Wednesday')).not.toHaveClass(/busy/)
  await box('Friday').click()
  await expect(texts(page)).toHaveText(['trip.', 'pack.'])
  // A day that's over takes nothing.
  await page.waitForTimeout(400)
  await dragTo(page, 'pack', box('Monday'))
  await expect(texts(page)).toHaveText(['trip.', 'pack.'])
})

test('says when everything is finished', async ({ page }) => {
  await signIn(page)
  const dailyDone = page.getByText('All daily tasks finished', { exact: true })
  const tasksDone = page.getByText('All tasks finished', { exact: true })
  await expect(tasksDone).toBeVisible()
  await expect(dailyDone).toHaveCount(0) // none set up yet
  await add(page, 'one')
  await addEveryday(page, 'water')
  await expect(tasksDone).toHaveCount(0)
  await expect(dailyDone).toHaveCount(0)
  await del(page, 'water', 'Delete for this day')
  await expect(dailyDone).toBeVisible()
  await expect(tasksDone).toHaveCount(0)
  await del(page, 'one')
  await expect(tasksDone).toBeVisible()
  await page.screenshot({ path: `test-results/shots/${test.info().project.name}-finished.png` })
  await page.getByRole('button', { name: 'Undo' }).last().click()
  await expect(tasksDone).toHaveCount(0)
  // Tomorrow is a fresh start: the everyday task is back, and an empty list isn't "finished".
  await page.getByRole('link', { name: 'Days' }).click()
  await openTomorrow(page)
  await expect(everyday(page).locator('.text')).toHaveText(['water.'])
  await expect(dailyDone.or(tasksDone)).toHaveCount(0)
})

test('swiping: left deletes, right moves, and short or upward swipes do nothing', async ({ page }) => {
  await signIn(page)
  await add(page, 'one', 'two')
  await addEveryday(page, 'water')
  const rows = region(page, 'Tasks').locator('.row')
  await swipe(rows.first(), -40)
  await swipe(rows.first(), 40)
  await expect(texts(page)).toHaveText(['one.', 'two.'])
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await swipe(rows.first(), -120)
  await expect(texts(page)).toHaveText(['two.'])
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(texts(page)).toHaveText(['one.', 'two.'])
  await swipe(rows.first(), 120)
  await page.getByRole('dialog').getByRole('button', { name: 'Tomorrow' }).click()
  await expect(texts(page)).toHaveText(['two.'])
  await swipe(everyday(page).locator('.row'), 120)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await swipe(everyday(page).locator('.row'), -120)
  await expect(everyday(page).locator('.row')).toHaveCount(0)
})

test('folding hides only what was folded, and search brings it back', async ({ page }) => {
  await signIn(page)
  await add(page, 'trip', ' pack', '  socks', 'after')
  // The arrow sits left of the words, levels line up, and the space to the right edits.
  const arrow = (await page.getByRole('button', { name: 'Hide nested: trip' }).boundingBox())!
  const left = async (i: number) => (await texts(page).nth(i).boundingBox())!.x
  const words = (await texts(page).first().boundingBox())!
  expect(arrow.x + arrow.width).toBeLessThanOrEqual(words.x)
  expect(await left(3)).toBeCloseTo(await left(0), 0)
  expect(await left(1)).toBeGreaterThan(await left(0))
  expect(await left(2)).toBeGreaterThan(await left(1))
  await page.mouse.click(words.x + words.width - 4, words.y + words.height / 2)
  await expect(page.getByLabel('Edit task')).toHaveValue('trip.')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Hide nested: trip' }).click()
  await expect(texts(page)).toHaveText(['trip.', 'after.'])
  await page.screenshot({ path: `test-results/shots/${test.info().project.name}-folded.png` })
  // Something new that lands under a folded task stays in view.
  await del(page, 'after')
  await add(page, ' new')
  await expect(texts(page)).toHaveText(['trip.', 'new.'])
  await page.reload()
  await expect(texts(page)).toHaveText(['trip.', 'new.'])

  await page.getByRole('button', { name: 'Search' }).click()
  await page.getByLabel('Find a task').fill('SOCK')
  await expect(page.getByRole('list', { name: 'Results' }).getByRole('listitem')).toHaveText(['socks.Today'])
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(texts(page)).toHaveText(['trip.', 'pack.', 'socks.', 'new.'])

  await page.getByRole('button', { name: 'Hide nested: trip' }).click()
  await expect(texts(page)).toHaveText(['trip.'])
  await del(page, 'trip')
  await expect(texts(page)).toHaveText(['pack.', 'socks.', 'new.'])
})

test('pasting a list makes a task per line, keeps its shape, and can be undone', async ({ page }) => {
  await signIn(page)
  const paste = (text: string) =>
    page.getByLabel('Add a task').evaluate((el, text) => {
      const data = new DataTransfer()
      data.setData('text/plain', text)
      const e = new ClipboardEvent('paste', { bubbles: true, cancelable: true })
      Object.defineProperty(e, 'clipboardData', { value: data })
      el.dispatchEvent(e)
    }, text)
  await paste('- milk\n    - oat\n\n2. bread.\n[ ] eggs')
  await expect(texts(page)).toHaveText(['milk.', 'oat.', 'bread.', 'eggs.'])
  await expect.poll(async () => (await server('dailyTasks')).filter((t) => t.indent).map((t) => t.text)).toEqual(['oat.'])
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(texts(page)).toHaveCount(0)
})

test('links open, and the rest of the task still edits', async ({ page }) => {
  await signIn(page)
  await add(page, 'read https://mjones.page/a today', 'www.example.com')
  const links = region(page, 'Tasks').getByRole('link')
  await expect(links).toHaveText(['mjones.page/a', 'www.example.com'])
  await expect(links.nth(0)).toHaveAttribute('href', 'https://mjones.page/a')
  await expect(links.nth(1)).toHaveAttribute('href', 'https://www.example.com')
  await region(page, 'Tasks').getByRole('button', { name: 'read', exact: true }).click()
  await expect(page.getByLabel('Edit task')).toHaveValue('read https://mjones.page/a today.')
})

test('keyboard shortcuts work, but never while typing', async ({ page, isMobile }) => {
  test.skip(isMobile, 'needs a keyboard')
  await signIn(page)
  await page.keyboard.press('n')
  await page.keyboard.type('not t/n?')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Enter')
  await expect(texts(page)).toHaveText(['not t/n?.'])
  await expect.poll(async () => (await server('dailyTasks')).map((t) => t.indent)).toEqual([1])
  await page.getByRole('link', { name: 'Days' }).click()
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('heading', { name: 'Tomorrow', level: 1 })).toBeVisible()
  await page.keyboard.press('t')
  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible()
  await page.keyboard.press('/')
  await expect(page.getByLabel('Find a task')).toBeFocused()
  await page.keyboard.press('Escape')
  await page.keyboard.press('?')
  await expect(page.getByRole('dialog', { name: 'Shortcuts' })).toBeVisible()
})

test('up and down step through tasks, and Enter edits', async ({ page, isMobile }) => {
  test.skip(isMobile, 'needs a keyboard')
  await signIn(page)
  await add(page, 'one', 'see www.example.com', 'three')
  await addEveryday(page, 'water')
  await page.locator('h1').click()
  const press = (...keys: string[]) => keys.reduce((p, k) => p.then(() => page.keyboard.press(k)), Promise.resolve())
  const on = (text: string) => expect(page.locator('.text:focus')).toHaveText(text)
  await press('ArrowDown')
  await on('water.')
  await press('ArrowUp') // already at the top
  await on('water.')
  await press('ArrowDown', 'ArrowDown')
  await on('see www.example.com.')
  await page.waitForTimeout(300)
  await page.screenshot({ path: 'test-results/shots/computer-arrows.png' })
  await press('ArrowDown', 'ArrowDown')
  await expect(page.getByLabel('Add a task')).toBeFocused()
  await press('ArrowUp')
  await on('three.')

  // Enter edits. Enter again saves and stays put; stepping away saves too.
  await press('Enter', 'End', 'Backspace')
  await page.keyboard.type('!')
  await press('Enter')
  await on('three!.')
  await press('ArrowUp', 'Enter')
  await expect(page.getByLabel('Edit task')).toHaveValue('see www.example.com.')
  await press('Escape')
  await on('see www.example.com.')
  await press('ArrowUp', 'Enter')
  await page.keyboard.type(' more')
  await press('ArrowDown')
  await on('see www.example.com.')
  await expect(texts(page)).toHaveText(['one. more.', 'see www.example.com.', 'three!.'])
  await expect
    .poll(async () => (await server('dailyTasks')).map((t) => t.text).sort())
    .toEqual(['one. more.', 'see www.example.com.', 'three!.'])

  // Deleting from the keyboard keeps your place.
  await press('ArrowUp')
  await on('one. more.')
  await page.getByRole('button', { name: 'Delete: one. more.' }).focus()
  await press('Enter')
  await expect(texts(page)).toHaveText(['see www.example.com.', 'three!.'])
  await press('ArrowDown')
  await on('see www.example.com.')

  // A long task that wraps: the arrows move inside it before leaving it.
  await page.getByLabel('Add a task').fill('long words '.repeat(40))
  await press('Enter')
  await expect(texts(page)).toHaveCount(3)
  await press('ArrowUp')
  await on('long words '.repeat(40).trim() + '.')
  await press('Enter', 'ArrowUp')
  await expect(page.getByLabel('Edit task')).toBeFocused()

  // The everyday popup keeps the arrows to itself.
  await press('Escape')
  await page.getByRole('button', { name: 'Edit everyday tasks' }).click()
  await page.getByRole('dialog').getByRole('textbox').last().focus()
  await press('ArrowUp')
  await expect(page.getByRole('dialog').locator('.text:focus')).toHaveText('water.')
})

test('the backup holds everything', async ({ page, isMobile }) => {
  await signIn(page)
  await add(page, 'trip', ' pack')
  await addEveryday(page, 'water')
  await page.getByLabel('New collection').fill('Books')
  await page.keyboard.press('Enter')
  await region(page, 'Books').getByLabel('Add to Books').fill('Dune')
  await page.keyboard.press('Enter')
  await expect(region(page, 'Books').locator('.text')).toHaveCount(1)
  if (isMobile) await page.evaluate(() => Object.defineProperty(navigator, 'canShare', { value: undefined }))
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download backup' }).click()])
  const text = await readFile(await file.path(), 'utf8')
  expect(text).toContain('EVERY DAY\n- water.\n')
  expect(text).toContain('TODAY\n- trip.\n  - pack.\n')
  expect(text).toContain('BOOKS\n- Dune.\n')
})

test('past days are unreachable', async ({ page }) => {
  await signIn(page)
  await page.getByRole('link', { name: 'Days' }).click()
  await expect(page.getByRole('button', { name: 'Previous week' })).toBeDisabled()
  await page.evaluate(() => {
    location.hash = '#/day/2020-01-01'
  })
  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible()
})

test('signing out hides everything', async ({ page }) => {
  await signIn(page)
  await add(page, 'private')
  await synced(page)
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
  await expect(page.getByText('private')).toHaveCount(0)
})

test('screenshots', async ({ page }, info) => {
  const shot = (name: string) => page.screenshot({ path: `test-results/shots/${info.project.name}-${name}.png` })
  await page.goto('/')
  await expect(page.getByLabel('Email')).toBeVisible()
  await page.waitForTimeout(500)
  await shot('signin')
  await signIn(page)
  await page.getByRole('link', { name: 'Collections' }).click()
  for (const c of ['Books to read', 'Trip ideas', 'House']) {
    await page.getByLabel('New collection').fill(c)
    await page.keyboard.press('Enter')
  }
  await page.getByLabel('Add to Books to read').fill('Contact')
  await page.keyboard.press('Enter')
  await page.getByLabel('Add to Books to read').fill('The Left Hand of Darkness')
  await page.keyboard.press('Enter')
  await page.getByLabel('Add to House').fill('Fix the porch light')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(500)
  await shot('collections')
  await page.getByRole('link', { name: 'Days' }).click()
  await add(
    page,
    'Email the committee about the defense date',
    'Pick up groceries',
    ' Oat milk',
    '  The barista kind',
    'Rerun the wavefront simulation with the corrected mask',
    'x',
  )
  await addEveryday(page, 'Walk Hugo', 'Read one paper')
  await del(page, 'x')
  await page.waitForTimeout(600)
  await shot('today')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await openMove(page, 'Pick')
  await page.getByRole('button', { name: 'Another day' }).click()
  await page.waitForTimeout(500)
  await shot('move')
  await closeSheet(page)
  await editEveryday(page)
  const paper = page.getByRole('group', { name: 'Days for Read one paper' })
  for (const d of ['Tuesday', 'Saturday', 'Sunday']) await paper.getByRole('button', { name: d }).click()
  await page.waitForTimeout(500)
  await shot('everyday')
  await closeSheet(page)
  await page.getByRole('link', { name: 'Home' }).click()
  await page.waitForTimeout(500)
  await page.screenshot({ path: `test-results/shots/${info.project.name}-home.png`, fullPage: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await openTomorrow(page)
  await page.waitForTimeout(500)
  await shot('tomorrow')
  await page.getByRole('button', { name: 'Today', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
