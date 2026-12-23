import { expect } from '@playwright/test'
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
} from './helpers'

test('type, Enter, type; delete and undo; nothing can be completed', async ({ page }) => {
  await signIn(page)
  await add(page, 'one', 'two', 'three')
  await expect(texts(page)).toHaveText(['one.', 'two.', 'three.'])
  await page.getByRole('button', { name: 'Delete: two' }).click()
  await expect(texts(page)).toHaveText(['one.', 'three.'])
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(texts(page)).toHaveText(['one.', 'two.', 'three.'])
  await page.getByRole('button', { name: 'Delete: two' }).click()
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
  await b.getByRole('button', { name: 'Delete: from a' }).click()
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
  await a.getByRole('button', { name: 'Delete: remove' }).click()
  await a.getByRole('button', { name: 'Move to: send' }).click()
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
  await a.getByRole('button', { name: 'Delete: finish' }).click()
  await a.getByRole('button', { name: 'Delete for this day: water' }).click()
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
  await page.getByRole('button', { name: 'Move to: read paper' }).click()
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

  await page.getByRole('button', { name: 'Move to: read paper' }).click()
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
      await page.getByRole('button', { name: `Move to: ${name.split(': ')[1]}` }).click()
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

  await page.getByRole('button', { name: 'Move to: pack' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Tomorrow' }).click()
  await expect(texts(page)).toHaveText(['trip.', 'other.'])
  await openTomorrow(page)
  await expect(texts(page)).toHaveText(['pack.', 'socks.', 'x.'])
  await expect.poll(levels).toEqual({ trip: 0, pack: 0, socks: 2, x: 1, other: 0 })
  await page.getByRole('button', { name: 'Delete: pack' }).click()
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
  await books.getByRole('button', { name: 'Move to: Dune' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Ideas' }).click()
  await expect(page.getByRole('region', { name: 'Ideas' }).locator('.text')).toHaveText(['Dune.', 'sequel.'])
  await expect(books.locator('.text')).toHaveCount(0)
  await expect(texts(page)).toHaveText(['errand.'])
  await page.getByRole('link', { name: 'Collections' }).click()
  await expect(page.getByRole('region', { name: 'Ideas' }).locator('.text')).toHaveText(['Dune.', 'sequel.'])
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
  await page.getByRole('button', { name: 'Delete: x' }).click()
  await page.waitForTimeout(600)
  await shot('today')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole('button', { name: 'Move to: Pick' }).click()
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
