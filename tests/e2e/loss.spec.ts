import { expect } from '@playwright/test'
import { cleanKey, deriveFrom, newKey, unseal, setLock } from '../../src/crypto'
import { add, addEveryday, device, everywhere, server, signIn, synced, test, texts } from './helpers'

// Ways to lose something without ever pressing delete.

test('looking at a task without changing it never undoes an edit made elsewhere', async ({ browser, contextOptions }) => {
  const [a, b] = await Promise.all([device(browser, contextOptions), device(browser, contextOptions)])
  await add(a, 'milk')
  await expect(texts(b)).toHaveText(['Milk.'])
  await texts(b).click()
  await expect(b.getByLabel('Edit task')).toBeFocused()
  await texts(a).click()
  await a.getByLabel('Edit task').fill('Oat milk')
  await a.keyboard.press('Enter')
  await a.keyboard.press('Enter')
  await synced(a)
  await b.waitForTimeout(800)
  await b.getByLabel('Edit task').blur()
  await b.waitForTimeout(500)
  await expect(texts(a)).toHaveText(['Oat milk.'])
  await expect(texts(b)).toHaveText(['Oat milk.'])
})

test('an edit survives the back button and leaving the app', async ({ page }) => {
  await signIn(page)
  await add(page, 'one', 'two')
  await page.getByRole('link', { name: 'Days' }).click()
  await texts(page).nth(0).click()
  await page.getByLabel('Edit task').fill('one changed')
  await page.goBack()
  await expect(texts(page)).toHaveText(['One changed.', 'Two.'])
  await texts(page).nth(1).click()
  await page.getByLabel('Edit task').fill('two changed')
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect.poll(async () => (await server('dailyTasks')).map((t) => t.text).sort()).toEqual(['One changed.', 'Two changed.'])
})

test('a half-typed task survives changing pages and reopening', async ({ page }) => {
  await signIn(page)
  const box = page.getByLabel('Add a task').first()
  await box.fill('call the den')
  await page.getByRole('link', { name: 'Collections' }).click()
  await page.getByRole('link', { name: 'Home' }).click()
  await expect(box).toHaveValue('call the den')
  await page.reload()
  await expect(box).toHaveValue('call the den')
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('call the den')
  await box.press('Enter')
  await expect(texts(page)).toHaveText(['Call the den.'])
  await page.reload()
  await expect(texts(page)).toHaveText(['Call the den.'])
  await expect(box).toHaveValue('')
})

test('deleting a collection can be undone', async ({ page }) => {
  await signIn(page)
  await page.getByLabel('New collection').fill('trip')
  await page.keyboard.press('Enter')
  await page.getByRole('link', { name: 'trip' }).click()
  await add(page, 'tent', 'map')
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await page.getByRole('button', { name: 'Delete collection' }).click()
  await synced(page)
  expect([await everywhere(), await server('collections')]).toEqual([[], []])
  await page.getByRole('button', { name: 'Undo' }).last().click()
  await page.getByRole('link', { name: 'trip' }).click()
  await expect(texts(page)).toHaveText(['Tent.', 'Map.'])
})

test('a second person signing in leaves no other tab using the first person’s key', async ({ page, context }) => {
  await signIn(page)
  await add(page, 'mine')
  await addEveryday(page, 'water')
  await synced(page)
  const other = await context.newPage()
  await other.goto('/')
  await expect(texts(other)).toHaveText(['Mine.'])
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByLabel('Part 1 of 5')).toBeVisible()
  const friend = newKey()
  const { email, password, lock } = deriveFrom(cleanKey(friend)!)
  const res = await fetch('http://127.0.0.1:9199/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  const uid = (await res.json()).localId
  await page.getByLabel('Part 1 of 5').fill(friend)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible()
  await expect(texts(page)).toHaveCount(0)
  // The other tab switches to the friend too. What's written there must open with their key.
  await expect(texts(other)).toHaveCount(0)
  await other.waitForTimeout(1500)
  await add(other, 'from the other tab')
  await expect(texts(page)).toHaveText(['From the other tab.'])
  const url = `http://127.0.0.1:8180/v1/projects/demo-poof/databases/(default)/documents/users/${uid}/dailyTasks`
  await expect
    .poll(async () => ((await (await fetch(url, { headers: { Authorization: 'Bearer owner' } })).json()).documents ?? []).length)
    .toBe(1)
  const docs = (await (await fetch(url, { headers: { Authorization: 'Bearer owner' } })).json()).documents
  setLock(lock)
  expect(unseal(docs[0].fields.text.stringValue)).toBe('From the other tab.')
})
