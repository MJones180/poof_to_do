// Nothing may vanish, double or change unless the user did it.
import { expect, type Page } from '@playwright/test'
import {
  add,
  addEveryday,
  closeSheet,
  daily,
  device,
  drag,
  editEveryday,
  everyday,
  everywhere,
  inDays,
  jump,
  openTomorrow,
  server,
  signIn,
  synced,
  test,
  texts,
  uid,
  del,
  openMove,
  openSchedule,
} from './helpers'

const offline = (page: Page, value: boolean) => page.context().setOffline(value)
const moveTo = async (page: Page, task: string, place: string) => {
  await openMove(page, `${task}`)
  await page
    .getByRole('dialog')
    .getByRole('button', { name: new RegExp(`^${place}$`, 'i') })
    .click()
}
const names = async () => (await everywhere()).map((t) => t.text.replace(/\.$/, '')).sort()
async function addCollection(page: Page, name: string) {
  await page.getByRole('link', { name: 'Collections' }).click()
  await page.getByLabel('New collection').fill(name)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('link', { name })).toBeVisible()
  await page.getByRole('link', { name: 'Days' }).click()
}

test('a double tap deletes only one task, and each deletion has its own Undo', async ({ page, isMobile }) => {
  test.skip(isMobile, 'phones swipe instead')
  await signIn(page)
  await add(page, 'one', 'two', 'three', 'four')
  await expect(texts(page)).toHaveCount(4)
  await page.waitForTimeout(400)
  const box = (await page.getByRole('button', { name: 'Delete: one' }).boundingBox())!
  await page.mouse.dblclick(box.x + 22, box.y + 22, { delay: 20 })
  await page.waitForTimeout(300)
  await expect(texts(page)).toHaveText(['Two.', 'Three.', 'Four.'])
  await del(page, 'three')
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(2)
  await page.getByRole('button', { name: 'Undo' }).first().click()
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(texts(page)).toHaveText(['One.', 'Two.', 'Three.', 'Four.'])
  await expect.poll(names).toEqual(['Four', 'One', 'Three', 'Two'])
})

for (const first of ['a', 'b'] as const) {
  test(`offline conflicts, ${first} reconnects first: moves never lose or double a task`, async ({ browser, contextOptions }) => {
    const [a, b] = await Promise.all([device(browser, contextOptions), device(browser, contextOptions)])
    await addCollection(a, 'Books')
    await addCollection(a, 'Ideas')
    await add(a, 'both-move', 'day-or-list', 'delete-vs-move', 'reordered', 'bystander')
    await expect(texts(b)).toHaveCount(5)
    await synced(a)
    await Promise.all([offline(a, true), offline(b, true)])

    await moveTo(a, 'both-move', 'Books')
    await moveTo(b, 'both-move', 'Ideas')
    await moveTo(a, 'day-or-list', 'Tomorrow')
    await moveTo(b, 'day-or-list', 'Books')
    await del(a, 'delete-vs-move')
    await moveTo(b, 'delete-vs-move', 'Ideas')
    await a.waitForTimeout(400)
    await drag(a, 'bystander', 'reordered')
    await add(a, 'new-a')
    await add(b, 'new-b')

    const [early, late] = first === 'a' ? [a, b] : [b, a]
    await offline(early, false)
    await expect(early.locator('.sync[data-pending], .sync .offline')).toHaveCount(0, { timeout: 25_000 })
    await offline(late, false)
    await expect(late.locator('.sync[data-pending], .sync .offline')).toHaveCount(0, { timeout: 25_000 })
    const want = ['Both-move', 'Bystander', 'Day-or-list', 'Delete-vs-move', 'New-a', 'New-b', 'Reordered']
    await expect.poll(names).toEqual(want)
    for (const p of [a, b]) await expect(texts(p)).toHaveCount(4)
    expect(await texts(a).allTextContents()).toEqual(await texts(b).allTextContents())
  })
}

test('offline edits and moves of the same task both survive', async ({ browser, contextOptions }) => {
  const [a, b] = await Promise.all([device(browser, contextOptions), device(browser, contextOptions)])
  await addCollection(a, 'Books')
  await add(a, 'stay-kind', 'change-kind', 'moved-after-delete')
  await expect(texts(b)).toHaveCount(3)
  await synced(a)
  await Promise.all([offline(a, true), offline(b, true)])
  for (const t of ['Stay-kind', 'Change-kind']) {
    await texts(a)
      .getByText(`${t}.`, { exact: true })
      .or(a.getByRole('button', { name: `${t}.`, exact: true }))
      .first()
      .click()
    await a.getByLabel('Edit task').fill(`${t} edited`)
    await a.keyboard.press('Enter')
  }
  await del(a, 'moved-after-delete')
  await moveTo(b, 'stay-kind', 'Tomorrow')
  await moveTo(b, 'change-kind', 'Books')
  await moveTo(b, 'moved-after-delete', 'Tomorrow')
  await offline(b, false)
  await expect(b.locator('.sync[data-pending], .sync .offline')).toHaveCount(0, { timeout: 25_000 })
  await offline(a, false)
  await expect(a.locator('.sync[data-pending], .sync .offline')).toHaveCount(0, { timeout: 25_000 })
  // a's delete reached the server last, so it wins; the edits are kept wherever the tasks went.
  await expect.poll(names).toEqual(['Change-kind edited', 'Stay-kind edited'])
  expect((await server('collectionTasks')).map((t) => t.text)).toEqual(['Change-kind edited.'])
  await expect(texts(b)).toHaveCount(0)
})

test('a move brings back a task deleted elsewhere, words included', async ({ browser, contextOptions }) => {
  const [a, b] = await Promise.all([device(browser, contextOptions), device(browser, contextOptions)])
  await add(a, 'keep me')
  await expect(texts(b)).toHaveCount(1)
  await offline(b, true)
  await moveTo(b, 'keep me', 'Tomorrow')
  await del(a, 'keep me')
  await synced(a)
  await offline(b, false)
  await expect(b.locator('.sync[data-pending], .sync .offline')).toHaveCount(0, { timeout: 25_000 })
  await openTomorrow(a)
  await expect(texts(a)).toHaveText(['Keep me.'])
})

test('a task added offline to a collection deleted elsewhere is kept under Unfiled', async ({ browser, contextOptions }) => {
  const [a, b] = await Promise.all([device(browser, contextOptions), device(browser, contextOptions)])
  await addCollection(a, 'Doomed')
  await addCollection(a, 'Safe')
  await b.getByRole('link', { name: 'Collections' }).click()
  await b.getByRole('link', { name: 'Doomed' }).click()
  await offline(b, true)
  await add(b, 'late addition')
  await expect(texts(b)).toHaveCount(1)
  await a.getByRole('link', { name: 'Collections' }).click()
  await a.getByRole('link', { name: 'Doomed' }).click()
  await a.getByRole('button', { name: 'Delete', exact: true }).click()
  await a.getByRole('button', { name: 'Delete collection' }).click()
  await offline(b, false)
  await a.getByRole('link', { name: /UNFILED/ }).click({ timeout: 25_000 })
  await expect(texts(a)).toHaveText(['Late addition.'])
  await moveTo(a, 'late addition', 'Safe')
  await expect.poll(async () => (await server('collections')).map((c) => c.name)).toEqual(['SAFE'])
  expect(await names()).toEqual(['Late addition'])
})

test('fast typing, two tabs and signing out offline lose nothing', async ({ page, browserName }) => {
  await signIn(page)
  const many = Array.from({ length: 40 }, (_, i) => `Task ${String(i).padStart(2, '0')}.`)
  await add(page, ...many)
  await expect(texts(page)).toHaveText(many)
  const tab = await page.context().newPage()
  await tab.goto('/')
  await expect(texts(tab)).toHaveText(many)
  await add(tab, 'from second tab')
  await expect(texts(page)).toHaveCount(41)
  await expect.poll(names).toHaveLength(41)
  await tab.close()
  if (browserName !== 'chromium') return // Playwright's WebKit can't reload offline.
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
  await page.waitForTimeout(500)
  await offline(page, true)
  await add(page, 'offline then signed out')
  await expect(texts(page)).toHaveCount(42)
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
  await offline(page, false)
  await signIn(page)
  await expect(texts(page)).toHaveCount(42)
  await expect.poll(names, { timeout: 25_000 }).toHaveLength(42)
})

test('closing the tab in the middle of an edit asks first', async ({ page }) => {
  await signIn(page)
  await add(page, 'milk')
  let asked = 0
  page.on('dialog', (d) => {
    asked++
    void d.accept()
  })
  await texts(page).click()
  await page.reload()
  expect(asked).toBe(0) // nothing typed, nothing to lose
  await texts(page).click()
  await page.getByLabel('Edit task').press('End')
  await page.keyboard.type(' and eggs')
  await page.reload()
  expect(asked).toBe(1)
})

test('day changes and idle devices write nothing to tasks', async ({ browser, contextOptions }) => {
  const [a, b] = await Promise.all([device(browser, contextOptions), device(browser, contextOptions)])
  await addCollection(a, 'Books')
  await add(a, 'one', 'two', 'three')
  await addEveryday(a, 'water')
  await expect(everyday(b).locator('.text')).toHaveCount(1)
  await moveTo(a, 'two', 'Books')
  await expect(texts(b)).toHaveCount(2)
  const all = async () => JSON.stringify([await everywhere(), await server('everydayTasks'), await server('collections')])
  await synced(a)
  const before = await all()
  for (const days of [1, 2, 9, 40, 400]) {
    await Promise.all([jump(a, inDays(days)), jump(b, inDays(days))])
    await expect(texts(a)).toHaveText(['One.', 'Three.'])
    await expect(texts(b)).toHaveText(['One.', 'Three.'])
  }
  await a.waitForTimeout(500)
  expect(await all()).toBe(before)
})

// ---- Random use by three devices, checked against the server ----

const SEEDS = Number(process.env.SEEDS ?? 8)
for (let n = 1; n <= SEEDS; n++) {
  const seed = n + Number(process.env.SEED_BASE ?? 0)
  test(`random use, seed ${seed}`, async ({ browser, contextOptions, browserName }) => {
    test.skip(browserName !== 'chromium', 'reopens the app offline')
    test.setTimeout(60_000)
    let state = seed * 7919
    const rand = (max: number) => {
      state = (state * 1103515245 + 12345) & 0x7fffffff
      return Math.floor((state / 0x7fffffff) * max) % max
    }
    const devices = await Promise.all([1, 2, 3].map(() => device(browser, contextOptions)))
    await addCollection(devices[0]!, 'Books')
    await addCollection(devices[0]!, 'Ideas')
    await addEveryday(devices[0]!, 'water', 'stretch')
    for (const p of devices) {
      await expect(everyday(p).locator('.text')).toHaveCount(2)
      await p.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
    }

    const added: string[] = []
    const deletedBy = new Map<string, number>()
    const movedBy = new Map<string, Set<number>>()
    const down = new Set<number>()
    const log: string[] = []
    let day = 0

    // Clicks by label inside the page, so a click either really happened or didn't.
    const press = (page: Page, label: string) =>
      page.evaluate((l) => {
        const scope = document.querySelector('dialog[open]') ?? document
        const all = [...scope.querySelectorAll<HTMLElement>('button')]
        const hit = all.find((b) => b.getAttribute('aria-label') === l || b.textContent === l)
        hit?.click()
        return !!hit
      }, label)
    const visit = async (page: Page, where: number) => {
      const hash = [
        '#/',
        `#/day/${await page.evaluate(() => {
          const d = new Date()
          d.setDate(d.getDate() + 1)
          return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
        })}`,
      ][where]
      if (hash)
        await page.evaluate((h) => {
          location.hash = h
        }, hash)
      else {
        await page.evaluate(() => {
          location.hash = '#/collections'
        })
        await page.getByRole('link', { name: where === 2 ? /^BOOKS/ : /^IDEAS/ }).click()
      }
      await expect(daily(page)).toBeVisible()
      await page.waitForTimeout(30)
    }

    for (let step = 0; step < 70; step++) {
      const who = rand(3)
      const page = devices[who]!
      const roll = rand(100)
      if (roll < 10) {
        const off = !down.has(who)
        if (off) down.add(who)
        else down.delete(who)
        await offline(page, off)
        log.push(`${who} ${off ? 'offline' : 'online'}`)
        continue
      }
      if (roll < 15) {
        await page.reload()
        await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible()
        log.push(`${who} reopened`)
        continue
      }
      if (roll < 18) {
        day++
        for (const p of devices) await jump(p, inDays(day))
        log.push(`day ${day}`)
        continue
      }
      await visit(page, rand(4))
      const shown = await texts(page).allTextContents()
      if (roll < 50 || !shown.length) {
        const text = `T${added.length}.`
        await daily(page)
          .getByLabel('Add a task')
          .fill(' '.repeat(rand(4)) + text)
        await page.keyboard.press('Enter')
        await expect(texts(page).getByText(text, { exact: true })).toBeVisible()
        added.push(text)
        log.push(`${who} added ${text}`)
        continue
      }
      const text = shown[rand(shown.length)]!
      if (roll < 62) {
        if (!(await press(page, `Delete: ${text}`))) continue
        if (rand(3) === 0) {
          await expect(texts(page).getByText(text, { exact: true })).toHaveCount(0)
          await page
            .locator('.toast', { hasText: `“${text}”` })
            .getByRole('button', { name: 'Undo' })
            .click()
          await expect(texts(page).getByText(text, { exact: true })).toBeVisible()
          movedBy.set(text, (movedBy.get(text) ?? new Set()).add(who))
          log.push(`${who} deleted and undid ${text}`)
        } else {
          deletedBy.set(text, who)
          log.push(`${who} deleted ${text}`)
        }
      } else if (roll < 85) {
        if (!(await press(page, `Move to: ${text}`))) continue
        const to = ['Today', 'Tomorrow', 'BOOKS', 'IDEAS'][rand(4)]!
        const moved = await page.getByRole('dialog').getByRole('button', { name: to, exact: true }).count()
        await press(page, moved ? to : 'Close')
        await expect(page.getByRole('dialog')).toHaveCount(0)
        if (moved) {
          // Nested tasks travel with it.
          await expect(texts(page).getByText(text, { exact: true })).toHaveCount(0)
          const left = await texts(page).allTextContents()
          for (const t of shown.filter((t) => !left.includes(t))) movedBy.set(t, (movedBy.get(t) ?? new Set()).add(who))
          const said = await page.locator('.toast').last().textContent()
          const count = Number(/Moved (\d+) tasks/.exec(said ?? '')?.[1] ?? 1)
          if (count > shown.length - left.length) for (const t of added) movedBy.set(t, (movedBy.get(t) ?? new Set()).add(who))
          log.push(`${who} moved ${text} to ${to}`)
          if (rand(3) === 0) {
            await page.locator('.toast', { hasText: 'Moved' }).getByRole('button', { name: 'Undo' }).click()
            await expect(texts(page).getByText(text, { exact: true })).toBeVisible()
            log.push(`${who} undid that move`)
          }
        }
      } else if (roll < 89) {
        const way = rand(3) ? 'Indent' : 'Outdent'
        await press(page, `${way}: ${text}`)
        log.push(`${who} ${way} ${text}`)
      } else if (roll < 91) {
        const did = (await press(page, `Hide nested: ${text}`)) || (await press(page, `Show nested: ${text}`))
        if (did) log.push(`${who} folded ${text}`)
      } else if (roll < 94) {
        await page.getByRole('button', { name: `Reorder ${text}`, exact: true }).focus()
        for (const key of ['Space', rand(2) ? 'ArrowUp' : 'ArrowDown', 'Space']) {
          await page.keyboard.press(key)
          await page.waitForTimeout(40)
        }
        log.push(`${who} reordered ${text}`)
      } else {
        await page.evaluate(() => {
          location.hash = '#/'
        })
        await press(page, 'Delete for this day: Water.')
        log.push(`${who} dismissed water`)
        await editEveryday(page)
        const weekday = ['Monday', 'Thursday', 'Sunday'][rand(3)]!
        await openSchedule(page, 'stretch')
        await page.getByRole('group', { name: 'Days for stretch' }).getByRole('button', { name: weekday }).click()
        await page.getByLabel('How long: Stretch.').selectOption(rand(2) ? 'Always' : 'Between dates')
        await closeSheet(page)
        log.push(`${who} toggled stretch on ${weekday}`)
      }
    }

    for (const p of devices) await offline(p, false)
    for (const p of devices) {
      await p.evaluate(() => {
        location.hash = '#/'
      })
      await expect(p.locator('.sync[data-pending], .sync .offline')).toHaveCount(0, { timeout: 30_000 })
    }
    // Bring out everything that's folded, so the lists can be compared in full.
    for (;;) {
      const folded = devices[0]!.getByRole('button', { name: /^Show nested/ })
      const n = await folded.count()
      if (!n) break
      await folded.first().click()
      await expect(folded).not.toHaveCount(n)
    }
    const history = () => log.join('\n')
    const found = await everywhere()
    const count = (text: string) => found.filter((t) => t.text === text).length
    for (const text of added) {
      const by = deletedBy.get(text)
      if (by === undefined) expect(count(text), `${text} was never deleted\n${history()}`).toBe(1)
      else {
        // Another device moving or restoring it may legitimately outlive the delete, but only once.
        const contested = [...(movedBy.get(text) ?? [])].some((w) => w !== by)
        expect(count(text), `${text} was deleted\n${history()}`).toBeLessThanOrEqual(contested ? 1 : 0)
      }
    }
    expect(
      found.filter((t) => !added.includes(t.text)),
      'nothing unexpected',
    ).toEqual([])
    for (const t of found)
      expect(
        Object.keys(t)
          .filter((k) => !['movedText', 'folded'].includes(k))
          .sort(),
      ).toEqual(['id', 'indent', 'order', 'text', 'date' in t ? 'date' : 'collectionId'].sort())
    expect((await server('everydayTasks')).map((t) => t.text).sort()).toEqual(['Stretch.', 'Water.'])
    expect((await server('collections')).map((t) => t.name).sort()).toEqual(['BOOKS', 'IDEAS'])

    // Every device shows exactly what the server holds.
    const today = await devices[0]!.evaluate(() => new Date().toLocaleDateString('en-CA'))
    const want = found
      .filter((t) => 'date' in t && t.date <= today)
      .sort((x, y) => x.order - y.order || (x.id < y.id ? -1 : 1))
      .map((t) => t.text)
    for (const p of devices) await expect(texts(p)).toHaveText(want)
    console.log(
      `seed ${seed} user ${uid.slice(0, 4)}: ${added.length} added, ${deletedBy.size} deleted, ${found.length} left, ${log.length} actions`,
    )
  })
}
