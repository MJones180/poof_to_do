import {
  expect,
  test as base,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type Locator,
  type Page,
} from '@playwright/test'
import { cleanKey, deriveFrom, newKey, setLock, unseal } from '../../src/crypto'

let key = ''
export let uid = ''
const opened: BrowserContext[] = []
// Every test gets a brand-new account, and its extra devices are closed afterwards.
export const test = base.extend<{ account: void }>({
  account: [
    async ({}, use) => {
      key = newKey()
      const { email, password, lock } = deriveFrom(cleanKey(key)!)
      setLock(lock)
      const res = await fetch('http://127.0.0.1:9199/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      })
      uid = (await res.json()).localId
      await use()
      await Promise.all(opened.splice(0).map((c) => c.close()))
    },
    { auto: true },
  ],
})

export async function signIn(page: Page) {
  await page.goto('/')
  await page.getByLabel('Part 1 of 5').fill(key)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible()
}
export async function device(browser: Browser, options: BrowserContextOptions) {
  const context = await browser.newContext(options)
  opened.push(context)
  const page = await context.newPage()
  await signIn(page)
  return page
}
export const daily = (page: Page) => page.getByRole('region', { name: 'Tasks', exact: true })
export const everyday = (page: Page) => page.getByRole('region', { name: 'Daily', exact: true })
export const texts = (page: Page) => daily(page).locator('.text')
export async function add(page: Page, ...tasks: string[]) {
  await daily(page).getByLabel('Add a task').click()
  for (const t of tasks) {
    await page.keyboard.type(t)
    await page.keyboard.press('Enter')
  }
}
export async function synced(page: Page) {
  await expect(page.locator('.sync > span')).toHaveCount(0)
}
export async function drag(page: Page, name: string, onto: string) {
  const a = (await page.getByRole('button', { name: `Reorder ${name}` }).boundingBox())!
  const b = (await page.getByRole('button', { name: `Reorder ${onto}` }).boundingBox())!
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
  await page.mouse.down()
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2 + 8, { steps: 3 })
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 })
  // The drop target is one screen refresh behind the pointer; hands pause longer than this.
  await page.waitForTimeout(100)
  await page.mouse.up()
  // dnd-kit clears the text cursor for 50 ms after a drop; no person types that soon.
  await page.waitForTimeout(100)
}
export const jump = async (page: Page, when: Date) => {
  await page.clock.setSystemTime(when)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
}
export const inDays = (n: number) => {
  const d = new Date()
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 9)
}

// What the server really holds, read past the security rules.
export async function server(kind: string): Promise<Record<string, any>[]> {
  const out: Record<string, any>[] = []
  let token = ''
  do {
    const res = await fetch(
      `http://127.0.0.1:8180/v1/projects/demo-poof/databases/(default)/documents/users/${uid}/${kind}?pageSize=300&pageToken=${token}`,
      { headers: { Authorization: 'Bearer owner' } },
    )
    if (!res.ok) throw new Error(await res.text())
    const body = await res.json()
    for (const d of body.documents ?? []) {
      const fields = Object.entries<any>(d.fields).map(([k, v]) => [
        k,
        v.arrayValue
          ? (v.arrayValue.values ?? []).map((x: any) => x.stringValue ?? Number(x.integerValue))
          : (v.stringValue ?? Number(v.integerValue ?? v.doubleValue)),
      ])
      out.push({ id: d.name.split('/').pop(), ...Object.fromEntries(fields) })
      const added = out.at(-1)!
      // Nobody's words may ever reach the server unlocked.
      for (const k of ['text', 'movedText', 'name']) {
        if (added[k] === undefined) continue
        const words = unseal(added[k])
        if (words === null) throw new Error(`${kind}.${k} is not locked: ${added[k]}`)
        added[k] = words
      }
      added.text ??= added.movedText
      if (added.text === undefined) delete added.text
    }
    token = body.nextPageToken ?? ''
  } while (token)
  return out
}
export const everywhere = async () => [...(await server('dailyTasks')), ...(await server('collectionTasks'))]
export const editEveryday = (page: Page) => page.getByRole('button', { name: 'Edit daily tasks' }).click()
export const closeSheet = async (page: Page) => {
  await page.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}
export async function addEveryday(page: Page, ...tasks: string[]) {
  await editEveryday(page)
  for (const t of tasks) {
    await page.getByLabel('Add a daily task').fill(t)
    await page.keyboard.press('Enter')
    await expect(
      page.locator('.repeating .text').getByText(`${t.trim()[0]!.toUpperCase()}${t.trim().slice(1)}.`, { exact: true }),
    ).toBeVisible()
  }
  await closeSheet(page)
}
export async function openTomorrow(page: Page) {
  await page.evaluate(() => {
    const d = new Date()
    d.setDate(d.getDate() + 1)
    location.hash = `#/day/${d.toLocaleDateString('en-CA')}`
  })
  await expect(page.getByRole('heading', { name: 'Tomorrow', level: 1 })).toBeVisible()
}

// Slides a row by touch, the way a finger does.
export async function swipe(row: Locator, dx: number) {
  await row.evaluate((el, dx) => {
    const from = el.getBoundingClientRect()
    const target = el.querySelector('.text')!
    const x = from.left + from.width / 2
    const y = from.top + from.height / 2
    const fire = (type: string, at: number) =>
      target.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerType: 'touch',
          isPrimary: true,
          pointerId: 9,
          clientX: at,
          clientY: y,
        }),
      )
    fire('pointerdown', x)
    for (let i = 1; i <= 8; i++) fire('pointermove', x + (dx * i) / 8)
    fire('pointerup', x + dx)
  }, dx)
}
const touch = (page: Page) => page.evaluate(() => matchMedia('(hover: none)').matches)
type Scope = Page | Locator
const pageOf = (s: Scope): Page => ('page' in s ? s.page() : s)
export async function del(scope: Scope, text: string, label = 'Delete') {
  const button = pageOf(scope).getByRole('button', { name: `${label}: ${text}` })
  if (await touch(pageOf(scope))) await swipe(scope.locator('.row', { has: button }).last(), -120)
  else await scope.getByRole('button', { name: `${label}: ${text}` }).click()
}
export async function openMove(scope: Scope, text: string) {
  const button = pageOf(scope).getByRole('button', { name: `Move to: ${text}` })
  if (await touch(pageOf(scope))) await swipe(scope.locator('.row', { has: button }).last(), 120)
  else await scope.getByRole('button', { name: `Move to: ${text}` }).click()
  await expect(pageOf(scope).getByRole('dialog', { name: 'Move to' })).toBeVisible()
}

export async function openSchedule(page: Page, task: string) {
  await page.getByRole('button', { name: `When: ${task}` }).click()
}

// WebKit's simulated mouse sometimes lands far to the side. Only a drag whose pointer really was
// where it was aimed says anything about the app, so every step is checked before letting go. A drag
// that went astray is cancelled and tried again; one that was on target is never repeated.
class Missed extends Error {}
type Mouse = { press: (x: number, y: number) => Promise<void>; move: (x: number, y: number, steps?: number) => Promise<void> }
export async function aimedDrag(page: Page, steps: (mouse: Mouse) => Promise<void>) {
  await page.evaluate(() => {
    const w = window as unknown as { at?: number[] }
    if (!w.at)
      for (const t of ['pointerdown', 'pointermove'])
        addEventListener(t, (e) => (w.at = [(e as PointerEvent).clientX, (e as PointerEvent).clientY]), true)
    w.at = []
  })
  const check = async (x: number, y: number) => {
    await page.waitForTimeout(100)
    const got = await page.evaluate(() => (window as unknown as { at: number[] }).at)
    if (!(Math.abs(got[0]! - x) < 3 && Math.abs(got[1]! - y) < 3)) throw new Missed()
  }
  for (let attempt = 1; ; attempt++) {
    try {
      await steps({
        async press(x, y) {
          await page.mouse.move(x, y)
          await check(x, y)
          await page.mouse.down()
          await check(x, y)
        },
        async move(x, y, steps = 10) {
          await page.mouse.move(x, y, { steps })
          await check(x, y)
        },
      })
      await page.waitForTimeout(100)
      await page.mouse.up()
      await page.waitForTimeout(150)
      return
    } catch (e) {
      if (!(e instanceof Missed) || attempt === 8) throw e
      console.log(`simulated mouse missed (attempt ${attempt})`)
      await page.evaluate(() => document.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true })))
      await page.mouse.up()
      await page.waitForTimeout(500)
    }
  }
}
