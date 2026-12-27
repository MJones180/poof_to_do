import { expect, type Locator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { newKey } from '../../src/crypto'
import {
  aimedDrag,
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
  everywhere,
  daily,
  openSchedule,
  uid,
} from './helpers'

test('type, Enter, type; delete and undo; nothing can be completed', async ({ page }) => {
  await signIn(page)
  await add(page, 'one', 'two', 'three')
  await expect(texts(page)).toHaveText(['One.', 'Two.', 'Three.'])
  await del(page, 'two')
  await expect(texts(page)).toHaveText(['One.', 'Three.'])
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(texts(page)).toHaveText(['One.', 'Two.', 'Three.'])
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
  await expect(texts(page)).toHaveText(['Three.', 'One.', 'Two.'])
  await synced(page)
  await page.reload()
  await expect(texts(page)).toHaveText(['Three.', 'One.', 'Two.'])
})

test('two devices sync, and a second device opens the same list', async ({ browser, contextOptions }) => {
  const [a, b] = await Promise.all([device(browser, contextOptions), device(browser, contextOptions)])
  await add(a, 'from a')
  await expect(texts(b)).toHaveText(['From a.'])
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
  await expect(texts(a)).toHaveText(['Keep.', 'Remove.', 'Send.'])
  expect(await a.evaluate(() => document.fonts.load('700 20px Quicksand').then((f) => f.length))).toBe(1)
  await add(a, 'offline')
  await del(a, 'remove')
  await openMove(a, 'send')
  await a.getByRole('button', { name: 'Tomorrow' }).click()
  await expect(texts(a)).toHaveText(['Keep.', 'Offline.'])
  await expect(a.locator('.sync')).toHaveText('Offline, will sync')
  if (browserName === 'chromium') {
    await a.reload()
    await expect(texts(a)).toHaveText(['Keep.', 'Offline.'])
  }
  await expect(texts(b)).toHaveCount(3)
  await a.context().setOffline(false)
  await expect(texts(b)).toHaveText(['Keep.', 'Offline.'], { timeout: 25_000 })
  await openTomorrow(b)
  await expect(texts(b)).toHaveText(['Send.'])
})

test('rollover: once each, on both devices, after days away', async ({ browser, contextOptions }) => {
  const [a, b] = await Promise.all([device(browser, contextOptions), device(browser, contextOptions)])
  await add(a, 'stay', 'finish')
  await addEveryday(a, 'water', 'stretch')
  await del(a, 'finish')
  await del(a, 'water', 'Delete for this day')
  await expect(everyday(a).locator('.text'), 'on the device that deleted it').toHaveText(['Stretch.'])
  await expect(everyday(b).locator('.text'), 'on the other device').toHaveText(['Stretch.'])
  for (const days of [1, 5]) {
    for (const p of [a, b]) {
      await jump(p, inDays(days))
      await expect(texts(p)).toHaveText(['Stay.'])
      await expect(everyday(p).locator('.text')).toHaveText(['Water.', 'Stretch.'])
    }
  }
  await editEveryday(a)
  const remove = a.getByRole('button', { name: 'Remove from daily: water' })
  // Asks first, and saying no or closing changes nothing.
  for (const no of ['Keep it', 'Close']) {
    await remove.click()
    await a.getByRole('dialog', { name: 'Remove daily task?' }).getByRole('button', { name: no }).click()
    await expect(a.locator('.repeating .text')).toHaveText(['Water.', 'Stretch.'])
  }
  await remove.click()
  await a.getByRole('button', { name: 'Remove task' }).click()
  await expect(a.locator('.repeating .text')).toHaveText(['Stretch.'])
  await a.getByRole('button', { name: 'Undo' }).last().click()
  await expect(a.locator('.repeating .text')).toHaveText(['Water.', 'Stretch.'])
  await remove.click()
  await a.getByRole('button', { name: 'Remove task' }).click()
  await expect(everyday(b).locator('.text')).toHaveText(['Stretch.'])
})

test('a message about a long task fits the screen', async ({ page }) => {
  await signIn(page)
  await add(page, `long ${'and longer '.repeat(12)}`)
  await expect(texts(page)).toHaveCount(1)
  await del(page, 'long and')
  const undo = page.getByRole('button', { name: 'Undo' })
  await expect(undo).toBeInViewport({ ratio: 1 })
  const box = (await page.locator('.toast').boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  await page.waitForTimeout(300)
  await page.screenshot({ path: `test-results/shots/${test.info().project.name}-toast.png` })
  await undo.click()
  await expect(texts(page)).toHaveCount(1)
})

test('a wheel turns in the corner while syncing, and spelling help is on', async ({ page, isMobile }) => {
  await signIn(page)
  const wheel = page.getByRole('img', { name: 'Syncing' })
  await synced(page)
  await expect(wheel).toHaveCount(0)
  // Hold the server's answer back. WebKit doesn't let the test do that.
  let open = () => {}
  const held = new Promise<void>((done) => (open = done))
  await page.route(/Firestore\/Write/, async (route) => {
    if (!isMobile) await held
    await route.continue().catch(() => {})
  })
  await add(page, 'slow')
  await expect(wheel).toBeVisible()
  await expect(texts(page)).toHaveText(['Slow.'])
  await page.waitForTimeout(isMobile ? 250 : 1500)
  await page.screenshot({ path: `test-results/shots/${test.info().project.name}-syncing.png` })
  if (!isMobile) await expect(wheel).toBeVisible()
  await expect(page.locator('.sync')).toHaveText('')
  open()
  await expect(wheel).toHaveCount(0, { timeout: 20_000 })
  await expect.poll(async () => (await server('dailyTasks')).map((t) => t.text)).toEqual(['Slow.'])

  // Even a quick one shows for a moment, and being offline is words instead.
  await page.unroute(/Firestore\/Write/)
  await add(page, 'quick')
  await expect(wheel).toBeVisible()
  await expect(wheel).toHaveCount(0, { timeout: 20_000 })
  await page.context().setOffline(true)
  await add(page, 'away')
  await expect(page.locator('.sync')).toHaveText('Offline, will sync')
  await expect(wheel).toHaveCount(0)
  await page.context().setOffline(false)

  const helped = async (box: Locator) => {
    await expect(box).toHaveAttribute('spellcheck', 'true')
    await expect(box).toHaveAttribute('autocorrect', 'on')
    await expect(box).toHaveAttribute('autocapitalize', 'sentences')
  }
  await helped(page.getByLabel('Add a task'))
  await helped(page.getByLabel('New collection'))
  await texts(page).first().click()
  await helped(page.getByLabel('Edit task'))
})

test('switches at midnight while open', async ({ page }) => {
  await signIn(page)
  await add(page, 'late')
  await expect(texts(page)).toHaveText(['Late.'])
  const before = await page.locator('main .lead').textContent()
  const d = new Date()
  await page.clock.install({ time: new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 56) })
  await page.reload()
  await expect(page.locator('main .lead')).toHaveText(before!)
  await expect(page.locator('main .lead')).not.toHaveText(before!, { timeout: 9000 })
  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible()
  await expect(texts(page)).toHaveText(['Late.'])
})

test('collections: create, rename, reorder, move, confirm delete', async ({ page }) => {
  await signIn(page)
  await add(page, 'read paper')
  await page.getByRole('link', { name: 'Collections' }).click()
  await page.getByLabel('New collection').click()
  await page.keyboard.type('books')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Ideas')
  await page.keyboard.press('Enter')
  const names = page.locator('.collections .name')
  await expect(names).toHaveText(['BOOKS', 'IDEAS'])
  await page.waitForTimeout(400)
  await drag(page, 'Ideas', 'Books')
  await expect(names).toHaveText(['IDEAS', 'BOOKS'])

  await page.getByRole('link', { name: 'Days' }).click()
  await openMove(page, 'read paper')
  await page.getByRole('button', { name: 'Books' }).click()
  await expect(texts(page)).toHaveCount(0)
  await jump(page, inDays(3))
  await page.getByRole('link', { name: 'Collections' }).click()
  await page.getByRole('link', { name: /Books/i }).click()
  await expect(texts(page)).toHaveText(['Read paper.'])
  await page.getByRole('button', { name: 'Rename' }).click()
  await page.getByLabel('Collection name').fill('reading')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'READING', exact: true })).toBeVisible()

  await openMove(page, 'read paper')
  await page.getByRole('button', { name: 'Today' }).click()
  await expect(texts(page)).toHaveCount(0)
  await add(page, 'goes too')
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await page.getByRole('button', { name: 'Keep it' }).click()
  await expect(texts(page)).toHaveText(['Goes too.'])
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await page.getByRole('button', { name: 'Delete collection' }).click()
  await expect(names).toHaveText(['IDEAS'])
  await page.getByRole('link', { name: 'Days' }).click()
  await expect(texts(page)).toHaveText(['Read paper.'])
})

test('everyday tasks appear only on their chosen weekdays, and the week boxes jump to a day', async ({ page }) => {
  await signIn(page)
  await jump(page, new Date(2030, 0, 9, 9)) // a Wednesday
  await addEveryday(page, 'gym', 'water')
  await expect(everyday(page).getByRole('textbox')).toHaveCount(0)
  await editEveryday(page)
  await openSchedule(page, 'gym')
  const gym = page.getByRole('group', { name: 'Days for gym' })
  for (const d of ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Saturday', 'Sunday']) {
    await gym.getByRole('button', { name: d }).click()
    await expect(gym.getByRole('button', { name: d })).toHaveAttribute('aria-pressed', 'false')
  }
  await gym.getByRole('button', { name: 'Friday' }).click() // the last day stays on
  await expect(gym.getByRole('button', { name: 'Friday' })).toHaveAttribute('aria-pressed', 'true')
  await closeSheet(page)
  await expect(everyday(page).locator('.text')).toHaveText(['Water.'])

  await page.getByRole('link', { name: 'Days' }).click()
  const week = page.getByRole('group', { name: 'Days of the week' }).getByRole('button')
  await expect(week).toHaveText(['Mon7', 'Tue8', 'Wed9', 'Thu10', 'Fri11', 'Sat12', 'Sun13'])
  await expect(week.nth(1)).toBeDisabled()
  await week.nth(4).click()
  await expect(page.getByRole('heading', { name: 'Friday', level: 1 })).toBeVisible()
  await expect(everyday(page).locator('.text')).toHaveText(['Gym.', 'Water.'])
  await add(page, 'on friday')
  await week.nth(5).click()
  await expect(everyday(page).locator('.text')).toHaveText(['Water.'])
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
  await expect(texts(page)).toHaveText(['Trip.', 'Pack.', 'Socks.', 'X.', 'Other.'])
  await expect.poll(levels).toEqual({ Trip: 0, Pack: 1, Socks: 3, X: 2, Other: 0 })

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
  await shift('Indent: Pack')
  await expect.poll(levels).toEqual({ Trip: 0, Pack: 2, Socks: 4, X: 3, Other: 0 })
  await shift('Outdent: Pack')
  await expect.poll(levels).toEqual({ Trip: 0, Pack: 1, Socks: 3, X: 2, Other: 0 })

  await page.waitForTimeout(400)
  await drag(page, 'other', 'trip')
  await expect(texts(page)).toHaveText(['Other.', 'Trip.', 'Pack.', 'Socks.', 'X.'])
  await page.waitForTimeout(300)
  await drag(page, 'trip', 'other')
  await expect(texts(page)).toHaveText(['Trip.', 'Pack.', 'Socks.', 'X.', 'Other.'])

  await openMove(page, 'pack')
  await page.getByRole('dialog').getByRole('button', { name: 'Tomorrow' }).click()
  await expect(texts(page)).toHaveText(['Trip.', 'Other.'])
  await openTomorrow(page)
  await expect(texts(page)).toHaveText(['Pack.', 'Socks.', 'X.'])
  await expect.poll(levels).toEqual({ Trip: 0, Pack: 0, Socks: 2, X: 1, Other: 0 })
  await del(page, 'pack')
  await expect(texts(page)).toHaveText(['Socks.', 'X.'])

  await add(page, `${' '.repeat(60)}deep`)
  await expect(texts(page)).toHaveText(['Socks.', 'X.', 'Deep.'])
  await expect.poll(async () => (await levels()).Deep).toBe(60)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const width = (await texts(page).last().boundingBox())!.width
  expect(width).toBeGreaterThan(40)
})

test('editing: click the words, Enter or leaving saves, Escape and leaving it empty keep the original', async ({ page }) => {
  await signIn(page)
  const edit = page.getByLabel('Edit task')
  await add(page, 'first', 'second')
  await texts(page).nth(0).click()
  await edit.fill('changed')
  await page.keyboard.press('Enter') // saves, and starts a new one below
  await page.keyboard.press('Enter') // which goes away if left empty
  await expect(texts(page)).toHaveText(['Changed.', 'Second.'])
  await texts(page).nth(1).click()
  await edit.fill('left')
  await page.getByRole('heading', { name: 'Today', level: 1 }).click()
  await expect(texts(page)).toHaveText(['Changed.', 'Left.'])
  await texts(page).nth(0).click()
  await edit.fill('nope')
  await page.keyboard.press('Escape')
  await expect(texts(page)).toHaveText(['Changed.', 'Left.'])
  await texts(page).nth(0).click()
  await edit.fill('')
  await page.locator('h1').first().click()
  await expect(texts(page)).toHaveText(['Changed.', 'Left.'])

  await texts(page).nth(1).click()
  await edit.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(0, 0))
  await page.keyboard.type(' ')
  await page.keyboard.press('Enter')
  await expect
    .poll(async () => (await server('dailyTasks')).map((t) => [t.text, t.indent]).sort())
    .toEqual([
      ['Changed.', 0],
      ['Left.', 1],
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
  await expect(everyday(page).locator('.text')).toHaveText(['Tea.'])
})

test('every task ends with exactly one period', async ({ page }) => {
  await signIn(page)
  await add(page, 'none', 'One.', 'Three...', 'spaces.  ')
  const want = ['None.', 'One.', 'Three...', 'Spaces.']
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
  await expect(books.locator('.text')).toHaveText(['Dune.', 'Sequel.'])
  await openMove(books, 'Dune')
  await page.getByRole('dialog').getByRole('button', { name: 'Ideas' }).click()
  await expect(page.getByRole('region', { name: 'Ideas' }).locator('.text')).toHaveText(['Dune.', 'Sequel.'])
  await expect(books.locator('.text')).toHaveCount(0)
  await expect(texts(page)).toHaveText(['Errand.'])
  await page.getByRole('link', { name: 'Collections' }).click()
  await expect(page.getByRole('region', { name: 'Ideas' }).locator('.text')).toHaveText(['Dune.', 'Sequel.'])
})

test('a collection can be collapsed, on every device, without touching its tasks', async ({ browser, contextOptions }) => {
  const [a, b] = await Promise.all([device(browser, contextOptions), device(browser, contextOptions)])
  for (const c of ['Books', 'Ideas']) {
    await a.getByLabel('New collection').fill(c)
    await a.keyboard.press('Enter')
  }
  const card = (page: Page, name: string) => page.getByRole('region', { name: name.toUpperCase(), exact: true })
  for (const [box, words] of [
    ['Books', 'dune'],
    ['Books', 'emma'],
    ['Ideas', 'kite'],
  ] as const) {
    await a.getByLabel(`Add to ${box}`).fill(words)
    await a.keyboard.press('Enter')
  }
  await expect(card(b, 'Books').locator('.text')).toHaveText(['Dune.', 'Emma.'])

  await a.getByRole('button', { name: 'Collapse: BOOKS' }).click()
  for (const p of [a, b]) {
    await expect(card(p, 'Books').locator('.text')).toHaveCount(0)
    await expect(card(p, 'Books').getByLabel('Add to Books')).toHaveCount(0)
    await expect(card(p, 'Books').locator('h2 small')).toHaveText('2')
    await expect(card(p, 'Ideas').locator('.text')).toHaveText(['Kite.'])
  }
  await a.waitForTimeout(400)
  await a.getByRole('heading', { name: 'IDEAS' }).scrollIntoViewIfNeeded()
  await a.screenshot({ path: `test-results/shots/${test.info().project.name}-collapsed.png` })
  await synced(a)
  expect((await server('collectionTasks')).map((t) => t.text).sort()).toEqual(['Dune.', 'Emma.', 'Kite.'])

  // Still collapsed on the Collections page and after reopening. Its own page shows everything.
  await a.getByRole('link', { name: 'Collections' }).click()
  await expect(a.getByRole('button', { name: 'Expand: BOOKS' })).toBeVisible()
  await a.reload()
  await expect(a.getByRole('button', { name: 'Expand: BOOKS' })).toBeVisible()
  await card(a, 'Books').getByRole('link', { name: 'BOOKS' }).click()
  await expect(a.locator('main .tasks .text')).toHaveText(['Dune.', 'Emma.'])

  // Something moved in shows up in the count, and opening it brings everything back.
  await openMove(card(b, 'Ideas'), 'Kite')
  await b.getByRole('dialog').getByRole('button', { name: 'Books' }).click()
  await expect(card(b, 'Books').locator('h2 small')).toHaveText('3')
  await b.getByRole('button', { name: 'Expand: BOOKS' }).click()
  await expect(card(b, 'Books').locator('.text')).toHaveText(['Dune.', 'Emma.', 'Kite.'])
})

const region = (page: Page, name: string) => page.getByRole('region', { name: new RegExp(`^${name}$`, 'i') })
async function dragTo(page: Page, name: string, target: Locator, at: 'top' | 'middle' | 'end' = 'middle') {
  await aimedDrag(page, async (mouse) => {
    const a = (await page.getByRole('button', { name: `Reorder ${name}` }).boundingBox())!
    const b = (await target.boundingBox())!
    const x = a.x + a.width / 2
    const y = a.y + a.height / 2
    await mouse.press(x, y)
    await mouse.move(x + 8, y, 3)
    await mouse.move(b.x + b.width / 2, b.y + (at === 'top' ? 6 : at === 'end' ? b.height - 12 : b.height / 2))
  })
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
  await expect(region(page, 'Books').locator('.text')).toHaveText(['Errand.', 'Dune.'])
  await expect(texts(page)).toHaveText(['Trip.', 'Pack.'])
  await page.waitForTimeout(400)
  await dragTo(page, 'trip', region(page, 'Ideas'))
  await expect(region(page, 'Ideas').locator('.text')).toHaveText(['Trip.', 'Pack.'])
  await page.waitForTimeout(400)
  await dragTo(page, 'errand', region(page, 'Ideas'), 'end')
  await expect(region(page, 'Ideas').locator('.text')).toHaveText(['Trip.', 'Pack.', 'Errand.'])
  await page.waitForTimeout(400)
  await dragTo(page, 'trip', region(page, 'Tasks'))
  await expect(texts(page)).toHaveText(['Trip.', 'Pack.'])
  await expect
    .poll(async () => (await server('dailyTasks')).map((t) => [t.text, t.indent]).sort())
    .toEqual([
      ['Pack.', 1],
      ['Trip.', 0],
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
  await expect(texts(page)).toHaveText(['Trip.', 'Pack.'])
  // A day that's over takes nothing.
  await page.waitForTimeout(400)
  await dragTo(page, 'pack', box('Monday'))
  await expect(texts(page)).toHaveText(['Trip.', 'Pack.'])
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
  // With a daily task still to do, clearing the others isn't everything.
  await addEveryday(page, 'stretch')
  await del(page, 'one')
  await expect(texts(page)).toHaveCount(0)
  await expect(everyday(page).locator('.text')).toHaveText(['Stretch.'])
  await expect(dailyDone.or(tasksDone)).toHaveCount(0)
  await del(page, 'stretch', 'Delete for this day')
  await expect(dailyDone).toBeVisible()
  await expect(tasksDone).toBeVisible()
  // Tomorrow is a fresh start: the everyday task is back, and an empty list isn't "finished".
  await page.getByRole('link', { name: 'Days' }).click()
  await openTomorrow(page)
  await expect(everyday(page).locator('.text')).toHaveText(['Water.', 'Stretch.'])
  await expect(dailyDone.or(tasksDone)).toHaveCount(0)
})

test('clearing a daily task from a later day asks first, and a day can be reset', async ({
  browser,
  contextOptions,
  isMobile,
}) => {
  const [a, b] = await Promise.all([device(browser, contextOptions), device(browser, contextOptions)])
  const daily = everyday(a).locator('.text')
  const ask = a.getByRole('dialog', { name: 'Delete for this day?' })
  const reset = a.getByRole('button', { name: 'Reset daily tasks for this day' })
  await add(a, 'errand')
  await addEveryday(a, 'water', 'stretch')
  await expect(reset).toHaveCount(0)

  // Today: straight away, as before. Reset brings back only the daily ones.
  await del(a, 'water', 'Delete for this day')
  await expect(ask).toHaveCount(0)
  await expect(daily).toHaveText(['Stretch.'])
  await a.waitForTimeout(500) // or it counts as a double click
  await del(a, 'stretch', 'Delete for this day')
  await del(a, 'errand')
  await expect(everyday(b).getByText('All daily tasks finished')).toBeVisible()
  await a.waitForTimeout(400)
  await a.screenshot({ path: `test-results/shots/${test.info().project.name}-reset.png` })
  await reset.click()
  await expect(daily).toHaveText(['Water.', 'Stretch.'])
  await expect(everyday(b).locator('.text')).toHaveText(['Water.', 'Stretch.'])
  await expect(texts(a)).toHaveCount(0)
  await expect(reset).toHaveCount(0)
  await a.getByRole('status').getByRole('button', { name: 'Undo' }).last().click()
  await expect(daily).toHaveCount(0)

  // Tomorrow: asks, and saying no or closing changes nothing.
  await openTomorrow(a)
  await expect(daily).toHaveText(['Water.', 'Stretch.'])
  await expect(reset).toHaveCount(0)
  for (const no of ['Keep it', 'Close']) {
    await del(a, 'water', 'Delete for this day')
    await expect(ask).toContainText('from tomorrow only')
    await a.waitForTimeout(400)
    await a.screenshot({ path: `test-results/shots/${test.info().project.name}-ask.png` })
    await ask.getByRole('button', { name: no }).click()
    await expect(a.locator('dialog')).toHaveCount(0) // fully closed, not just hidden
    await expect(daily).toHaveText(['Water.', 'Stretch.'])
  }
  if (isMobile) await del(a, 'water', 'Delete for this day')
  else {
    await daily.first().focus()
    await a.keyboard.press('Delete')
  }
  await ask.getByRole('button', { name: 'Delete task' }).click()
  await expect(daily).toHaveText(['Stretch.'])
  await synced(a)
  expect(await server('everydayTasks')).toHaveLength(2)

  // Resetting tomorrow leaves today's cleared ones alone, on both devices.
  await reset.click()
  await expect(daily).toHaveText(['Water.', 'Stretch.'])
  await synced(a)
  await expect(everyday(b).locator('.text')).toHaveCount(0)
  await expect(everyday(b).getByText('All daily tasks finished')).toBeVisible()
})

test('swiping: left deletes, right moves, and short or upward swipes do nothing', async ({ page }) => {
  await signIn(page)
  await add(page, 'one', 'two')
  await addEveryday(page, 'water')
  const rows = region(page, 'Tasks').locator('.row')
  await swipe(rows.first(), -40)
  await swipe(rows.first(), 40)
  await expect(texts(page)).toHaveText(['One.', 'Two.'])
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await swipe(rows.first(), -120)
  await expect(texts(page)).toHaveText(['Two.'])
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(texts(page)).toHaveText(['One.', 'Two.'])
  await swipe(rows.first(), 120)
  await page.getByRole('dialog').getByRole('button', { name: 'Tomorrow' }).click()
  await expect(texts(page)).toHaveText(['Two.'])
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
  await texts(page)
    .first()
    .click({ position: { x: words.width - 4, y: words.height / 2 } })
  await expect(page.getByLabel('Edit task')).toHaveValue('Trip.')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Hide nested: trip' }).click()
  await expect(texts(page)).toHaveText(['Trip.', 'After.'])
  await page.screenshot({ path: `test-results/shots/${test.info().project.name}-folded.png` })
  // Something new that lands under a folded task stays in view.
  await del(page, 'after')
  await add(page, ' new')
  await expect(texts(page)).toHaveText(['Trip.', 'New.'])
  await page.reload()
  await expect(texts(page)).toHaveText(['Trip.', 'New.'])

  await page.getByRole('button', { name: 'Search' }).click()
  await page.getByLabel('Find a task').fill('SOCK')
  await expect(page.getByRole('list', { name: 'Results' }).getByRole('listitem')).toHaveText(['Socks.Today'])
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(texts(page)).toHaveText(['Trip.', 'Pack.', 'Socks.', 'New.'])

  await page.getByRole('button', { name: 'Hide nested: trip' }).click()
  await expect(texts(page)).toHaveText(['Trip.'])
  await del(page, 'trip')
  await expect(texts(page)).toHaveText(['Pack.', 'Socks.', 'New.'])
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
  await expect(texts(page)).toHaveText(['Milk.', 'Oat.', 'Bread.', 'Eggs.'])
  await expect.poll(async () => (await server('dailyTasks')).filter((t) => t.indent).map((t) => t.text)).toEqual(['Oat.'])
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
  if (!test.info().project.name.includes('phone')) {
    await page.waitForTimeout(500) // the page has finished sliding in
    const fill = (l: Locator) => l.evaluate((el) => getComputedStyle(el).backgroundColor)
    for (const link of [links.nth(0), page.getByRole('button', { name: 'Edit daily tasks' })]) {
      await link.scrollIntoViewIfNeeded()
      const before = [await fill(link), JSON.stringify(await link.boundingBox())]
      await link.hover()
      await page.waitForTimeout(300)
      expect(await fill(link)).not.toBe(before[0])
      expect(JSON.stringify(await link.boundingBox())).toBe(before[1]) // nothing shifts
      await page.screenshot({
        path: `test-results/shots/hover-${link === links.nth(0) ? 'x' : (await link.textContent())!.trim().slice(0, 4)}.png`,
      })
    }
  }
  await region(page, 'Tasks').getByRole('button', { name: 'Read', exact: true }).click()
  await expect(page.getByLabel('Edit task')).toHaveValue('Read https://mjones.page/a today.')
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
  await expect(texts(page)).toHaveText(['Not t/n?'])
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
  const on = async (text: string) => {
    await expect(page.locator('.text:focus')).toHaveText(text)
    await expect(page.locator('[data-on] > .text')).toHaveText(text) // and it's outlined
  }
  await press('ArrowDown')
  await on('Water.')
  await press('ArrowUp') // already at the top
  await on('Water.')
  await press('ArrowDown', 'ArrowDown')
  await on('See www.example.com.')
  await page.waitForTimeout(300)
  await page.screenshot({ path: 'test-results/shots/computer-arrows.png' })
  await press('ArrowDown', 'ArrowDown')
  await expect(page.getByLabel('Add a task')).toBeFocused()
  await press('ArrowUp')
  await on('Three.')

  // Enter edits. Enter again saves and starts a new one, and once more comes back; stepping away saves too.
  await press('Enter')
  await page.keyboard.type('!')
  await press('Enter', 'Enter')
  await on('Three!')
  await press('ArrowUp', 'Enter')
  await expect(page.getByLabel('Edit task')).toHaveValue('See www.example.com.')
  await press('Escape')
  await on('See www.example.com.')
  await press('ArrowUp', 'Enter')
  await page.keyboard.type(' more')
  await press('ArrowDown')
  await on('See www.example.com.')
  await expect(texts(page)).toHaveText(['One more.', 'See www.example.com.', 'Three!'])
  await expect
    .poll(async () => (await server('dailyTasks')).map((t) => t.text).sort())
    .toEqual(['One more.', 'See www.example.com.', 'Three!'])

  // Deleting from the keyboard keeps your place.
  await press('ArrowUp')
  await on('One more.')
  await page.getByRole('button', { name: 'Delete: one more.' }).focus()
  await press('Enter')
  await expect(texts(page)).toHaveText(['See www.example.com.', 'Three!'])
  await press('ArrowDown')
  await on('See www.example.com.')

  // A long task that wraps: the arrows move inside it before leaving it.
  await page.getByLabel('Add a task').fill('long words '.repeat(40))
  await press('Enter')
  await expect(texts(page)).toHaveCount(3)
  await press('ArrowUp')
  await on('Long words ' + 'long words '.repeat(39).trim() + '.')
  await press('Enter', 'ArrowUp')
  await expect(page.getByLabel('Edit task')).toBeFocused()

  // The everyday popup keeps the arrows to itself.
  await press('Escape')
  await editEveryday(page)
  await page.getByLabel('New category').focus()
  await press('ArrowUp')
  await expect(page.getByRole('dialog').locator('.text:focus')).toHaveText('Water.')
  await press('ArrowUp')
  await expect(page.getByLabel('Add a daily task')).toBeFocused()
})

const press = async (page: Page, ...keys: string[]) => {
  for (const k of keys) await page.keyboard.press(k)
}

test('the outlined task: type to edit, delete, indent, reorder, move', async ({ page, isMobile }) => {
  test.skip(isMobile, 'needs a keyboard')
  await signIn(page)
  await add(page, 'one', 'two', 'three', 'www.example.com')
  await expect(texts(page)).toHaveCount(4)
  await page.locator('h1').click()
  const on = async (text: string) => {
    await expect(page.locator('.text:focus')).toHaveText(text)
    await expect(page.locator('[data-on] > .text')).toHaveText(text) // and it's outlined
  }

  // Every letter goes in, shortcuts like N and T included, and the period stays last.
  await press(page, 'ArrowDown')
  await page.keyboard.type('nt? m/z')
  await expect(page.getByLabel('Edit task')).toHaveValue('Onent? m/z.')
  await page.keyboard.type('.')
  await press(page, 'Enter', 'Enter')
  await on('Onent? m/z.')
  await press(page, 'ArrowDown', '!', 'Escape')
  await on('Two.')

  const indentOf = (n: number) =>
    expect.poll(async () => (await server('dailyTasks')).find((t) => t.text === 'Two.')?.indent).toBe(n)
  for (const [key, n] of [
    ['Tab', 1],
    ['Tab', 2],
    ['Shift+Tab', 1],
  ] as const) {
    await press(page, key)
    await indentOf(n)
  }
  await press(page, 'Shift+Tab')
  await on('Two.')
  await press(page, 'Alt+ArrowDown')
  await expect(texts(page)).toHaveText(['Onent? m/z.', 'Three.', 'Two.', 'www.example.com.'])
  await on('Two.')
  await press(page, 'Alt+ArrowDown')
  await expect(texts(page)).toHaveText(['Onent? m/z.', 'Three.', 'www.example.com.', 'Two.'])
  await press(page, 'Alt+ArrowUp')
  await expect(texts(page)).toHaveText(['Onent? m/z.', 'Three.', 'Two.', 'www.example.com.'])

  await press(page, 'Alt+KeyM')
  await page.getByRole('dialog').getByRole('button', { name: 'Tomorrow' }).click()
  await expect(texts(page)).toHaveText(['Onent? m/z.', 'Three.', 'www.example.com.'])

  // Delete goes on to the next task; holding it down stops at one.
  await page.locator('h1').click()
  await press(page, 'Escape')
  await texts(page).first().focus()
  await page.keyboard.down('Delete')
  await page.keyboard.down('Delete')
  await page.keyboard.down('Delete')
  await page.keyboard.up('Delete')
  await expect(texts(page)).toHaveText(['Three.', 'www.example.com.'])
  await on('Three.')
  await press(page, 'Escape', 't')
  await expect(texts(page)).toHaveText(['Three.', 'www.example.com.'])
})

test('undo: moves, edits, order and indents, newest first', async ({ page, isMobile }) => {
  test.skip(isMobile, 'needs a keyboard')
  await signIn(page)
  await add(page, 'one', ' under', 'two')
  await expect(texts(page)).toHaveText(['One.', 'Under.', 'Two.'])
  await page.locator('h1').click()
  await texts(page).first().focus()
  await press(page, 'Alt+ArrowDown') // reorder
  await expect(texts(page)).toHaveText(['Two.', 'One.', 'Under.'])
  await press(page, 'Tab') // indent
  await expect.poll(async () => (await server('dailyTasks')).map((t) => t.indent).sort()).toEqual([0, 1, 2])
  await page.keyboard.type(' more') // edit
  await press(page, 'Enter', 'Enter')
  await expect(texts(page)).toHaveText(['Two.', 'One more.', 'Under.'])
  await openMove(page, 'one more')
  await page.getByRole('dialog').getByRole('button', { name: 'Tomorrow' }).click()
  await expect(texts(page)).toHaveText(['Two.'])
  await del(page, 'two')
  await expect(texts(page)).toHaveCount(0)

  await press(page, 'ControlOrMeta+z')
  await expect(texts(page)).toHaveText(['Two.'])
  await press(page, 'ControlOrMeta+z')
  await expect(texts(page)).toHaveText(['Two.', 'One more.', 'Under.'])
  await press(page, 'ControlOrMeta+z')
  await expect(texts(page)).toHaveText(['Two.', 'One.', 'Under.'])
  await press(page, 'ControlOrMeta+z')
  await expect.poll(async () => (await server('dailyTasks')).map((t) => t.indent).sort()).toEqual([0, 0, 1])
  await press(page, 'ControlOrMeta+z')
  await expect(texts(page)).toHaveText(['One.', 'Under.', 'Two.'])
  await press(page, 'ControlOrMeta+z') // nothing left; adding isn't undone
  await expect(texts(page)).toHaveText(['One.', 'Under.', 'Two.'])

  // While typing it only undoes typing.
  await del(page, 'two')
  await page.getByLabel('Add a task').fill('half')
  await press(page, 'ControlOrMeta+z')
  await expect(texts(page)).toHaveText(['One.', 'Under.'])
})

test('undo never overwrites what another device changed since', async ({ browser, contextOptions }) => {
  const [a, b] = await Promise.all([device(browser, contextOptions), device(browser, contextOptions)])
  await page0(a)
  await expect(texts(b)).toHaveText(['Edited.', 'Moved.', 'Worded.'])
  const edit = async (page: Page, from: string, to: string) => {
    await daily(page).getByRole('button', { name: from, exact: true }).click()
    await page.getByLabel('Edit task').fill(to)
    await page.keyboard.press('Enter')
    await expect(texts(page).getByText(to, { exact: true })).toBeVisible()
  }
  const undo = (page: Page, about: string) =>
    page.locator('.toast', { hasText: about }).getByRole('button', { name: 'Undo' }).click()

  await edit(a, 'Edited.', 'Mine.')
  await expect(texts(b).getByText('Mine.', { exact: true })).toBeVisible()
  await edit(b, 'Mine.', 'Theirs.')
  await expect(texts(a).getByText('Theirs.', { exact: true })).toBeVisible()
  await undo(a, 'Edited')
  await expect(a.getByText('can’t be undone')).toBeVisible()
  await expect(texts(a).getByText('Theirs.', { exact: true })).toBeVisible()

  // Moved here, moved on there: undo leaves it where they put it.
  await openMove(a, 'moved')
  await a.getByRole('dialog').getByRole('button', { name: 'Tomorrow' }).click()
  await openTomorrow(b)
  await openMove(b, 'moved')
  await b.getByRole('dialog').getByRole('button', { name: 'Books' }).click()
  await expect(a.getByRole('region', { name: 'Books' }).locator('.text')).toHaveText(['Moved.'])
  await undo(a, 'Moved')
  await expect(a.getByRole('region', { name: 'Books' }).locator('.text')).toHaveText(['Moved.'])

  // Reworded after the move: undo brings it back with the new words.
  await openMove(a, 'worded')
  await a.getByRole('dialog').getByRole('button', { name: 'Tomorrow' }).click()
  await edit(b, 'Worded.', 'Reworded.')
  await undo(a, 'Moved')
  await expect(texts(a).getByText('Reworded.', { exact: true })).toBeVisible()
  await expect.poll(async () => (await everywhere()).map((t) => t.text).sort()).toEqual(['Moved.', 'Reworded.', 'Theirs.'])
})
async function page0(a: Page) {
  await a.getByLabel('New collection').fill('Books')
  await a.keyboard.press('Enter')
  await add(a, 'edited', 'moved', 'worded')
}

test('a daily task can run between two dates', async ({ page, isMobile }) => {
  await signIn(page)
  await jump(page, new Date(2026, 11, 23, 9)) // a Wednesday
  await addEveryday(page, 'antibiotics', 'water')
  await editEveryday(page)
  const when = page.getByRole('button', { name: 'When: Antibiotics.' })
  const long = page.getByLabel('How long: Antibiotics.')
  await expect(long).toHaveCount(0) // out of the way until asked for
  await openSchedule(page, 'antibiotics')
  await expect(long.locator('option')).toHaveText(['Always', 'Between dates'])
  await long.selectOption('Between dates')
  await expect(when).toHaveText('Every day, Dec 23 to Dec 29')
  // The calendar opens by itself, and stays open while two dates are picked.
  const dates = page.getByRole('button', { name: 'Dates: Antibiotics.' })
  const pick = (name: string) => page.locator('.calendar').getByRole('button', { name, exact: true }).click()
  const marked = page.locator('.calendar .within')
  await expect(marked).toHaveCount(7)
  await pick('Friday, December 25')
  await expect(page.getByText('Now pick the last day')).toBeVisible()
  await expect(when).toHaveText('Every day, Dec 23 to Dec 29') // nothing saved halfway
  await pick('Friday, December 25') // the same day twice is just that day
  await expect(when).toHaveText('Dec 25 only')
  await pick('Wednesday, December 30')
  await expect(marked).toHaveCount(0)
  await pick('Monday, December 28') // earlier than the first, so they swap
  await expect(when).toHaveText('Every day, Dec 28 to Dec 30')
  await expect(marked).toHaveText(['28', '29', '30'])
  await expect(dates).toHaveText('Dec 28, 2026 to Dec 30, 2026')
  // Closing halfway through keeps the dates it had.
  await pick('Thursday, December 24')
  await dates.click()
  await expect(page.locator('.calendar')).toHaveCount(0)
  await expect(when).toHaveText('Every day, Dec 28 to Dec 30')
  await dates.click()
  await expect(marked).toHaveCount(3)
  // A longer one, over the end of the month, just for the pictures.
  await pick('Thursday, December 24')
  await page.getByRole('button', { name: 'Next month' }).click()
  await pick('Tuesday, January 12')
  await expect(when).toHaveText('Every day, Dec 24, 2026 to Jan 12, 2027')
  await expect(marked).toHaveCount(12)
  const shot = (n: number) => page.screenshot({ path: `test-results/shots/${test.info().project.name}-range${n}.png` })
  await page.locator('.calendar').scrollIntoViewIfNeeded()
  await page.waitForTimeout(300)
  await shot(1)
  await page.getByRole('button', { name: 'Previous month' }).click()
  await page.waitForTimeout(300)
  await shot(2)
  await pick('Monday, December 28')
  if (!isMobile) {
    // The days up to the mouse light up before the second click.
    await page.locator('.calendar').getByRole('button', { name: 'Wednesday, December 30' }).hover()
    await expect(marked).toHaveCount(3)
  }
  await pick('Wednesday, December 30')
  await expect(when).toHaveText('Every day, Dec 28 to Dec 30')
  await closeSheet(page)
  const list = everyday(page).locator('.text')
  const at = async (day: string, ...tasks: string[]) => {
    await page.evaluate((d) => {
      location.hash = `#/day/${d}`
    }, day)
    await expect(list).toHaveText(tasks)
  }
  await at('2026-12-27', 'Water.')
  await at('2026-12-28', 'Antibiotics.', 'Water.')
  await at('2026-12-30', 'Antibiotics.', 'Water.')
  await at('2026-12-31', 'Water.')
  // Once it's over it stays in the popup, and can be started again.
  await jump(page, new Date(2027, 0, 4, 9))
  await editEveryday(page)
  await expect(when).toHaveText('Every day, Dec 28 to Dec 30 (ended)')
  await openSchedule(page, 'antibiotics')
  await long.selectOption('Always')
  await expect(when).toHaveText('Every day')
  await closeSheet(page)
  await at('2027-01-05', 'Antibiotics.', 'Water.')
})

test('daily tasks are never indented', async ({ page, isMobile }) => {
  await signIn(page)
  await editEveryday(page)
  const box = page.getByLabel('Add a daily task')
  await box.fill('   water')
  await page.keyboard.press('Enter')
  await expect(page.locator('.repeating .text')).toHaveText(['Water.'])
  await box.evaluate((el) => {
    const data = new DataTransfer()
    data.setData('text/plain', '- one\n  - two')
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await expect(page.locator('.repeating .text')).toHaveText(['Water.', 'One.', 'Two.'])
  await expect(page.getByRole('dialog').getByRole('button', { name: /dent/ })).toHaveCount(0)
  if (!isMobile) {
    await page.locator('.repeating .text').nth(1).focus()
    await page.keyboard.press('Tab')
  }
  await synced(page)
  expect((await server('everydayTasks')).map((t) => t.indent ?? 0)).toEqual([0, 0, 0])
})

test('a day in the words brings a suggestion, and nothing moves by itself', async ({ page }) => {
  await signIn(page)
  await jump(page, new Date(2026, 11, 23, 9)) // a Wednesday
  await add(page, 'milk')
  const ask = page.getByRole('group', { name: 'Move to another day?' })
  await expect(texts(page)).toHaveText(['Milk.'])
  await expect(ask).toHaveCount(0)
  await add(page, 'dentist friday')
  await expect(ask).toBeVisible()
  await expect(texts(page)).toHaveText(['Milk.', 'Dentist friday.'])
  await page.waitForTimeout(400)
  await page.screenshot({ path: `test-results/shots/${test.info().project.name}-suggest.png` })
  await ask.getByRole('button', { name: 'Keep here' }).click()
  await expect(ask).toHaveCount(0)
  await add(page, 'party next friday')
  await ask.getByRole('button', { name: 'Friday, January 1' }).click()
  await expect(ask).toHaveCount(0)
  await expect(texts(page)).toHaveText(['Milk.', 'Dentist friday.'])
  await page.getByRole('button', { name: 'Undo' }).last().click()
  await expect(texts(page)).toHaveText(['Milk.', 'Dentist friday.', 'Party next friday.'])
  await add(page, 'call tomorrow')
  await ask.getByRole('button', { name: 'Another day' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Tomorrow', exact: true }).click()
  await expect(texts(page)).toHaveCount(3)
})

test('every task starts with a capital', async ({ page }) => {
  await signIn(page)
  await add(page, 'milk', '3 eggs', '"quoted" words', 'iPhone case', 'www.example.com', 'élan', 'ALREADY')
  await expect(texts(page)).toHaveText([
    'Milk.',
    '3 eggs.',
    '"Quoted" words.',
    'iPhone case.',
    'www.example.com.',
    'Élan.',
    'ALREADY.',
  ])
  await expect.poll(async () => (await server('dailyTasks')).map((t) => t.text)).toContain('Milk.')
})

test('the key goes into five boxes', async ({ page }) => {
  await page.goto('/')
  const boxes = page.getByRole('group', { name: 'Your key' }).getByRole('textbox')
  const values = () => boxes.evaluateAll((all) => all.map((el) => (el as HTMLInputElement).value))
  const paste = (i: number, text: string) =>
    boxes.nth(i).evaluate((el, text) => {
      const data = new DataTransfer()
      data.setData('text/plain', text)
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
    }, text)
  const key = 'abcde-fgh12-34567-89jkm-npqrs'
  await expect(boxes).toHaveCount(5)
  await expect(boxes.first()).toBeFocused()
  // Typing flows from box to box, with or without the dashes.
  await page.keyboard.type(key.toUpperCase())
  expect(await values()).toEqual(key.split('-'))
  await page.waitForTimeout(200)
  await page.screenshot({ path: `test-results/shots/${test.info().project.name}-key.png` })
  // Backspace flows back.
  for (let i = 0; i < 7; i++) await page.keyboard.press('Backspace')
  expect(await values()).toEqual(['abcde', 'fgh12', '34567', '89j', ''])
  // Fixing one box leaves the others alone, and a full box takes no more.
  await boxes.nth(1).fill('zzzzz')
  await boxes.nth(1).press('x')
  expect(await values()).toEqual(['abcde', 'zzzzz', '34567', '89j', ''])
  // A whole key fills everything, whichever box it's pasted into.
  await paste(3, ` ${key}\n`)
  expect(await values()).toEqual(key.split('-'))
  // Part of a key fills from that box on.
  await paste(3, '11111-222')
  expect(await values()).toEqual(['abcde', 'fgh12', '34567', '11111', '222'])
  // Password managers fill the unseen box, and read the whole key from it.
  await page.locator('input[type=password]').fill(key, { force: true })
  expect(await values()).toEqual(key.split('-'))
  await expect(page.locator('input[type=password]')).toHaveValue(key)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('a typo or an unknown key is turned away', async ({ page }) => {
  await page.goto('/')
  const enter = async (typed: string) => {
    await page.getByLabel('Part 1 of 5').fill(typed)
    await page.getByRole('button', { name: 'Sign in' }).click()
  }
  await enter('hello')
  await expect(page.getByRole('status')).toHaveText('Fill in all five parts of your key.')
  await enter('hello'.repeat(5))
  await expect(page.getByRole('status')).toHaveText('That key has a typo. Check each part.')
  await enter(newKey())
  await expect(page.getByRole('status')).toHaveText('That key doesn’t match an account.')
  expect(await page.evaluate(() => localStorage.getItem('poof-lock'))).toBeNull()
  await signIn(page)
  await page.reload() // stays signed in
  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible()
  // If the browser loses the key, it's asked for again and everything is still there.
  await add(page, 'milk')
  await synced(page)
  await page.evaluate(() => localStorage.removeItem('poof-lock'))
  await signIn(page)
  await expect(texts(page)).toHaveText(['Milk.'])
})

test('words that can’t be unlocked are reported, not shown or changed', async ({ page }) => {
  await signIn(page)
  await add(page, 'fine')
  await synced(page)
  const url = `http://127.0.0.1:8180/v1/projects/demo-poof/databases/(default)/documents/users/${uid}/dailyTasks/odd`
  const headers = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }
  const fields = { text: { stringValue: 'v1.bm90IHJlYWw=' }, date: { stringValue: '2020-01-01' }, order: { integerValue: '1' } }
  await fetch(url, { method: 'PATCH', headers, body: JSON.stringify({ fields }) })
  await expect(page.getByText('1 item couldn’t be unlocked')).toBeVisible()
  await add(page, 'after')
  await expect(texts(page)).toHaveText(['Fine.', 'After.'])
  await synced(page)
  expect((await (await fetch(url, { headers })).json()).fields.text.stringValue).toBe('v1.bm90IHJlYWw=')
})

test('settings holds the backup, shortcuts and signing out', async ({ page, isMobile }) => {
  await signIn(page)
  await page.waitForTimeout(1200)
  await page.screenshot({ path: `test-results/shots/${test.info().project.name}-hugo.png` })
  await page.getByRole('button', { name: 'Settings' }).click()
  const sheet = page.getByRole('dialog', { name: 'Settings' })
  await expect(sheet.locator('.settings button:visible')).toHaveText(
    isMobile ? ['Download backup', 'Reload Poof', 'Sign out'] : ['Download backup', 'Reload Poof', 'Shortcuts', 'Sign out'],
  )
  await page.waitForTimeout(400)
  await page.screenshot({ path: `test-results/shots/${test.info().project.name}-settings.png` })
  if (isMobile) return
  await sheet.getByRole('button', { name: 'Shortcuts' }).click()
  await expect(page.getByRole('dialog', { name: 'Shortcuts' })).toBeVisible()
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
  await page.getByRole('button', { name: 'Settings' }).click()
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download backup' }).click()])
  const text = await readFile(await file.path(), 'utf8')
  expect(text).toContain('DAILY\n- Water.\n')
  expect(text).toContain('TODAY\n- Trip.\n  - Pack.\n')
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
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
  await expect(page.getByText('private')).toHaveCount(0)
})

test('screenshots', async ({ page }, info) => {
  const shot = (name: string) => page.screenshot({ path: `test-results/shots/${info.project.name}-${name}.png` })
  await page.goto('/')
  await expect(page.getByRole('group', { name: 'Your key' })).toBeVisible()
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
  await openSchedule(page, 'Read one paper')
  const paper = page.getByRole('group', { name: 'Days for Read one paper' })
  for (const d of ['Tuesday', 'Saturday', 'Sunday']) await paper.getByRole('button', { name: d }).click()
  await page.waitForTimeout(500)
  await shot('everyday')
  await expect(page.getByRole('button', { name: 'When: Read one paper' })).toHaveText('Mon, Wed-Fri')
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
