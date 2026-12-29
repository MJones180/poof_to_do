import { expect, type Page } from '@playwright/test'
import {
  add,
  addEveryday,
  closeSheet,
  del,
  device,
  editEveryday,
  everywhere,
  openSchedule,
  signIn,
  synced,
  test,
  texts,
  uid,
} from './helpers'

// Puts something in the database the way a damaged or newer copy of the app might.
async function plant(path: string, fields: object) {
  const url = `http://127.0.0.1:8180/v1/projects/demo-poof/databases/(default)/documents/users/${uid}/${path}`
  const headers = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }
  const res = await fetch(url, { method: 'PATCH', headers, body: JSON.stringify({ fields }) })
  if (!res.ok) throw new Error(await res.text())
}
const pasteInto = (page: Page, label: string, text: string) =>
  page.getByLabel(label).evaluate((el, text) => {
    const data = new DataTransfer()
    data.setData('text/plain', text)
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  }, text)

test('undoing a pasted list keeps what has been changed since', async ({ browser, contextOptions, browserName }) => {
  test.skip(browserName === 'webkit', 'pasting is simulated in Chrome only')
  const [a, b] = await Promise.all([device(browser, contextOptions), device(browser, contextOptions)])
  await pasteInto(a, 'Add a task', 'milk\neggs\nbread')
  await expect(texts(b)).toHaveText(['Milk.', 'Eggs.', 'Bread.'])
  await texts(b).nth(1).click()
  await b.getByLabel('Edit task').fill('a dozen eggs')
  await b.getByLabel('Edit task').blur()
  await expect(texts(a)).toHaveText(['Milk.', 'A dozen eggs.', 'Bread.'])
  await a.keyboard.press('ControlOrMeta+z')
  await expect(texts(a)).toHaveText(['A dozen eggs.'])
  await synced(a)
  expect((await everywhere()).map((t) => t.text)).toEqual(['A dozen eggs.'])
})

test('items with their words missing are reported, and the rest still works', async ({ page }) => {
  await signIn(page)
  await add(page, 'fine')
  await synced(page)
  await plant('dailyTasks/odd', { date: { stringValue: '2020-01-01' }, order: { integerValue: '1' } })
  await plant('collections/odd', { order: { integerValue: '1' } })
  await expect(page.getByText('2 items couldn’t be unlocked')).toBeVisible()
  await expect(texts(page)).toHaveText(['Fine.'])
})

test('a crash shows a way back instead of a blank page', async ({ page }) => {
  await signIn(page)
  await plant('everydayTasks/odd', { days: { integerValue: '3' }, order: { integerValue: '1' } })
  await addEveryday(page, 'water').catch(() => {})
  const { seal } = await import('../../src/crypto')
  await plant('everydayTasks/odd', {
    text: { stringValue: seal('odd') },
    days: { integerValue: '3' },
    order: { integerValue: '1' },
  })
  await expect(page.getByText(/tasks are safe/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Reload' })).toBeVisible()
})

test('a lone period is not a task', async ({ page }) => {
  await signIn(page)
  await add(page, '.')
  await expect(page.getByText('All tasks finished')).toBeVisible()
  await page.getByLabel('Add a task').fill('')
  await add(page, 'milk')
  await expect(texts(page)).toHaveText(['Milk.'])
})

test('holding Backspace or replacing the words never changes the level', async ({ page, isMobile }) => {
  test.skip(isMobile)
  await signIn(page)
  await add(page, 'groceries', ' milk')
  await synced(page)
  await texts(page).nth(1).click()
  for (let i = 0; i < 12; i++) await page.keyboard.down('Backspace')
  await page.keyboard.up('Backspace')
  await page.keyboard.press('Escape')
  const level = async () => {
    await synced(page)
    return (await everywhere()).find((t) => t.text === 'Milk.')!.indent
  }
  expect(await level()).toBe(1)
  await texts(page).nth(1).click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type(' ')
  await page.keyboard.press('Escape')
  expect(await level()).toBe(1)
})

test('selecting text and letting go outside a popup doesn’t close it', async ({ page, isMobile }) => {
  test.skip(isMobile)
  await signIn(page)
  await page.getByRole('button', { name: 'Search' }).click()
  await page.getByLabel('Find a task').fill('milk')
  const box = (await page.getByLabel('Find a task').boundingBox())!
  await page.mouse.move(box.x + 30, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(20, box.y + box.height / 2, { steps: 5 })
  await page.mouse.up()
  await page.waitForTimeout(400)
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.mouse.click(20, 300)
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('arrow keys on the date menu don’t jump to another task', async ({ page, isMobile }) => {
  test.skip(isMobile)
  await signIn(page)
  await addEveryday(page, 'water', 'walk')
  await editEveryday(page)
  await openSchedule(page, 'Water.')
  const menu = page.getByLabel('How long: Water.')
  await menu.focus()
  await page.evaluate(() =>
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })),
  )
  await expect(menu).toBeFocused()
  await closeSheet(page)
})

test('clearing a long list never buries the page in Undo messages', async ({ page, isMobile }) => {
  await signIn(page)
  await add(page, 'one', 'two', 'three', 'four', 'five', 'six')
  for (const t of ['One.', 'Two.', 'Three.', 'Four.', 'Five.']) {
    await del(page, t)
    // The mouse stays put while the list moves up, so anything faster counts as a double click.
    await page.waitForTimeout(isMobile ? 120 : 500)
  }
  await expect(texts(page)).toHaveText(['Six.'])
  await expect(page.locator('.toast')).toHaveCount(3)
  // Using one brings the next one back into reach.
  await page.getByRole('button', { name: 'Undo' }).last().click()
  await expect(texts(page)).toHaveText(['Five.', 'Six.'])
  await expect(page.getByText('Done with “Two.”')).toBeVisible()
})

test('calendars start on Monday, like the week boxes, and a made-up date opens today', async ({ page }) => {
  await signIn(page)
  await page.getByRole('link', { name: 'Days' }).click()
  await page.getByRole('button', { name: 'Pick a day' }).click()
  await page.getByRole('button', { name: 'Next month' }).click()
  const lefts = await page.locator('.calendar-grid').evaluate((grid) => {
    const left = (el: Element) => Math.round(el.getBoundingClientRect().left + el.getBoundingClientRect().width / 2)
    const monday = [...grid.querySelectorAll('button')].find((b) => b.getAttribute('aria-label')!.startsWith('Monday'))!
    return [left(grid.children[0]!), left(monday), grid.children[0]!.textContent]
  })
  expect(Math.abs((lefts[0] as number) - (lefts[1] as number))).toBeLessThanOrEqual(1)
  expect(lefts[2]).toBe('M')
  await closeSheet(page)
  await page.evaluate(() => (location.hash = '#/day/2031-02-31'))
  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible()
})
