import { expect, type Locator, type Page } from '@playwright/test'
import {
  add,
  addEveryday,
  daily,
  device,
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

const edit = (page: Page) => page.getByLabel('Edit task')
const fresh = (page: Page) => page.getByRole('textbox', { name: 'New task' })
const inOrder = async (kind = 'dailyTasks') =>
  (await server(kind)).sort((a, b) => a.order - b.order).map((t) => `${' '.repeat(t.indent ?? 0)}${t.text}`)
// Waits like a person would, so a phone doesn't take it for a held key.
const backspace = async (page: Page) => {
  await page.waitForTimeout(300)
  await page.keyboard.press('Backspace')
}
const caret = (page: Page, at: number) => edit(page).evaluate((el: HTMLTextAreaElement, at) => el.setSelectionRange(at, at), at)

test('Enter at the end of a task starts a new one right below', async ({ page, isMobile }) => {
  await signIn(page)
  await add(page, 'one', 'two', 'three')
  await expect(texts(page)).toHaveCount(3)

  // Before the closing period, and several in a row, typed quickly.
  await texts(page).first().click()
  await page.keyboard.press('Enter')
  await expect(fresh(page)).toBeFocused()
  await page.waitForTimeout(350)
  await page.screenshot({ path: `test-results/shots/${test.info().project.name}-new-below.png` })
  for (const t of ['a', 'b', 'c', 'd']) {
    await page.keyboard.type(t)
    await page.keyboard.press('Enter')
    await expect(fresh(page)).toBeFocused()
  }
  await expect(texts(page).filter({ hasText: 'D.' })).toBeVisible()
  await page.keyboard.press('Enter') // nothing typed: done
  await expect(fresh(page)).toHaveCount(0)
  await expect(texts(page)).toHaveText(['One.', 'A.', 'B.', 'C.', 'D.', 'Two.', 'Three.'])
  if (!isMobile) await expect(texts(page).nth(4)).toBeFocused()

  // After the period, with an edit saved on the way. Clicking away keeps the new one.
  await texts(page).nth(5).click()
  await caret(page, 3)
  await page.keyboard.type(' more')
  await caret(page, 9)
  await page.keyboard.press('Enter')
  await page.keyboard.type('kept')
  await page.locator('h1').click()
  await expect(texts(page)).toHaveText(['One.', 'A.', 'B.', 'C.', 'D.', 'Two more.', 'Kept.', 'Three.'])
  await expect(fresh(page)).toHaveCount(0)

  // In the middle, Enter only saves. Escape drops what's typed, and an empty one leaves nothing.
  await texts(page).nth(7).click()
  await caret(page, 2)
  await page.keyboard.press('Enter')
  await expect(edit(page)).toHaveCount(0)
  await expect(fresh(page)).toHaveCount(0)
  await texts(page).nth(7).click()
  await page.keyboard.press('Enter')
  await page.keyboard.type('dropped')
  await page.keyboard.press('Escape')
  await expect(fresh(page)).toHaveCount(0)
  await texts(page).nth(7).click()
  await page.keyboard.press('Enter')
  await page.locator('h1').click()
  await expect(fresh(page)).toHaveCount(0)
  await synced(page)
  const all = ['One.', 'A.', 'B.', 'C.', 'D.', 'Two more.', 'Kept.', 'Three.']
  await expect.poll(() => inOrder()).toEqual(all)
  await page.reload()
  await expect(texts(page)).toHaveText(all)
})

test('Enter at the start of a task starts a new one right above', async ({ page, isMobile }) => {
  await signIn(page)
  await add(page, 'one', 'two', 'three')
  await expect(texts(page)).toHaveCount(3)
  const above = async (n: number) => {
    await texts(page).nth(n).click()
    await caret(page, 0)
    await page.keyboard.press('Enter')
    await expect(fresh(page)).toBeFocused()
  }
  // Several in a row stay in the order they're typed.
  await above(1)
  const y = async (at: Locator) => (await at.boundingBox())!.y
  await page.waitForTimeout(350)
  expect(await y(fresh(page))).toBeGreaterThan(await y(texts(page).nth(0)))
  expect(await y(fresh(page))).toBeLessThan(await y(texts(page).filter({ hasText: 'Two.' })))
  await page.screenshot({ path: `test-results/shots/${test.info().project.name}-new-above.png` })
  for (const t of ['a', 'b', 'c']) {
    await page.keyboard.type(t)
    await page.keyboard.press('Enter')
    await expect(fresh(page)).toBeFocused()
  }
  await expect(texts(page).filter({ hasText: 'C.' })).toBeVisible()
  await page.keyboard.press('Enter') // nothing typed: back on the task it started from
  await expect(fresh(page)).toHaveCount(0)
  await expect(texts(page)).toHaveText(['One.', 'A.', 'B.', 'C.', 'Two.', 'Three.'])
  if (!isMobile) await expect(texts(page).nth(4)).toBeFocused()

  // Above the very first one, with an edit saved on the way. Clicking away keeps the new one.
  await texts(page).first().click()
  await edit(page).fill('One more.')
  await caret(page, 0)
  await page.keyboard.press('Enter')
  await page.keyboard.type('top')
  await page.locator('h1').click()
  const all = ['Top.', 'One more.', 'A.', 'B.', 'C.', 'Two.', 'Three.']
  await expect(texts(page)).toHaveText(all)
  // Escape drops it.
  await above(3)
  await page.keyboard.type('dropped')
  await page.keyboard.press('Escape')
  await expect(fresh(page)).toHaveCount(0)
  await expect(texts(page)).toHaveText(all)
  await synced(page)
  await expect.poll(() => inOrder()).toEqual(all)

  // Above a nested task, it's nested just as far.
  await texts(page).nth(2).click()
  await caret(page, 0)
  await page.keyboard.press('Space')
  await page.keyboard.press('Escape')
  await above(2)
  await page.keyboard.type('sibling')
  await page.locator('h1').click()
  await synced(page)
  await expect.poll(() => inOrder()).toEqual(['Top.', 'One more.', ' Sibling.', ' A.', 'B.', 'C.', 'Two.', 'Three.'])
})

test('clicking away from a new task lands where it was aimed', async ({ page, isMobile }) => {
  await signIn(page)
  await add(page, 'one', 'two', 'three', 'four')
  await expect(texts(page)).toHaveCount(4)
  const press = async (at: Locator) => {
    const box = (await at.boundingBox())!
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
    if (isMobile) return page.touchscreen.tap(x, y)
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.waitForTimeout(120)
    await page.mouse.up()
  }
  // Empty, it goes away once the click is through.
  await texts(page).first().click()
  await page.keyboard.press('Enter')
  await expect(fresh(page)).toBeFocused()
  await page.waitForTimeout(700)
  if (isMobile) {
    await press(page.getByRole('button', { name: 'Move to: Three.' }))
    await expect(page.getByRole('dialog')).toContainText('Three.')
    await page.getByRole('button', { name: 'Delete this task' }).tap()
  } else await press(page.getByRole('button', { name: 'Done: Three.' }))
  await expect(fresh(page)).toHaveCount(0)
  await expect(texts(page)).toHaveText(['One.', 'Two.', 'Four.'])
  // With words, it's added, and the click opens the task it was on.
  await texts(page).first().click()
  await page.keyboard.press('Enter')
  await page.keyboard.type('new')
  await page.waitForTimeout(700)
  await press(daily(page).getByRole('button', { name: 'Four.', exact: true }))
  await expect(edit(page)).toHaveValue('Four.')
  await expect(edit(page)).toBeFocused()
  await synced(page)
  await expect.poll(() => inOrder()).toEqual(['One.', 'New.', 'Two.', 'Four.'])
  // Clicking back into it keeps it open.
  await page.keyboard.press('Escape')
  await texts(page).first().click()
  await page.keyboard.press('Enter')
  await press(fresh(page))
  await page.waitForTimeout(200)
  await expect(fresh(page)).toBeFocused()
})

test('new tasks below keep the shape of nested ones, and never run out of room', async ({ page }) => {
  await signIn(page)
  // Pasted together, so their orders are right next to each other.
  await daily(page).getByLabel('Add a task').click()
  await daily(page)
    .getByLabel('Add a task')
    .evaluate((el) => {
      const clipboardData = new DataTransfer()
      clipboardData.setData('text/plain', 'parent\n  child\n  other\nlast')
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
    })
  await expect(texts(page)).toHaveCount(4)
  await texts(page).first().click()
  await page.keyboard.press('Enter')
  const many = Array.from({ length: 30 }, (_, i) => `n${i}`)
  for (const t of many) {
    await page.keyboard.type(t)
    await page.keyboard.press('Enter')
  }
  await page.keyboard.press('Enter')
  const made = many.map((t) => ` ${t.toUpperCase()}.`)
  await synced(page)
  await expect.poll(() => inOrder()).toEqual(['Parent.', ...made, ' Child.', ' Other.', 'Last.'])

  // Below a folded task, it goes after everything tucked away.
  await page.getByRole('button', { name: 'Hide nested: Parent.' }).click()
  await expect(texts(page)).toHaveCount(2)
  await texts(page).first().click()
  await page.keyboard.press('Enter')
  await page.keyboard.type('after')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await expect(texts(page)).toHaveCount(3)
  await synced(page)
  await expect.poll(() => inOrder()).toEqual(['Parent.', ...made, ' Child.', ' Other.', 'After.', 'Last.'])
})

test('Backspace deletes a task once its words are gone', async ({ page, isMobile }) => {
  await signIn(page)
  await add(page, 'one', 'two', 'huh?')
  await expect(texts(page)).toHaveCount(3)
  // Only the period is left. It isn't deleted until one more press.
  await texts(page).nth(1).click()
  for (let i = 0; i < 3; i++) await backspace(page)
  await expect(edit(page)).toHaveValue('.')
  await expect(texts(page)).toHaveCount(3)
  await backspace(page)
  await expect(texts(page)).toHaveCount(2)
  await expect(page.locator('.toast')).toContainText('Deleted “Two.”')
  if (isMobile) await page.getByRole('button', { name: 'Undo' }).last().tap()
  else {
    // Now at the end of the task above, where ⌘Z still brings it back.
    await expect(edit(page)).toHaveValue('One.')
    await page.keyboard.press('ControlOrMeta+z')
  }
  await expect(texts(page)).toHaveCount(3)
  await page.locator('h1').click()
  await expect(texts(page)).toHaveText(['One.', 'Two.', 'Huh?'])

  // Completely empty, and with a question mark left behind the cursor.
  await texts(page).nth(0).click()
  await edit(page).fill('')
  await backspace(page)
  await expect(texts(page)).toHaveText(['Two.', 'Huh?'])
  await texts(page).nth(1).click()
  await edit(page).fill('?')
  await caret(page, 0)
  await backspace(page)
  await expect(page.locator('.toast').last()).toContainText('Deleted “Huh?”')
  await page.locator('h1').click()
  await expect(texts(page)).toHaveText(['Two.'])
  await synced(page)
  expect(await inOrder()).toEqual(['Two.'])
})

test('Enter deletes a task once its words are gone', async ({ page, isMobile }) => {
  await signIn(page)
  await add(page, 'one', 'two', 'huh?', 'four')
  await expect(texts(page)).toHaveCount(4)
  const clearTo = async (n: number, left: string) => {
    await texts(page).nth(n).click()
    await edit(page).fill(left)
    await page.keyboard.press('Enter')
  }
  await clearTo(1, '.')
  await expect(texts(page)).toHaveText(['One.', 'Huh?', 'Four.'])
  await expect(page.locator('.toast')).toContainText('Deleted “Two.”')
  await expect(edit(page)).toHaveCount(0)
  await expect(fresh(page)).toHaveCount(0)
  if (!isMobile) {
    await expect(texts(page).first()).toBeFocused()
    await page.keyboard.press('ControlOrMeta+z')
  } else await page.getByRole('button', { name: 'Undo' }).last().tap()
  await expect(texts(page)).toHaveText(['One.', 'Two.', 'Huh?', 'Four.'])
  await clearTo(2, '?')
  await expect(texts(page)).toHaveText(['One.', 'Two.', 'Four.'])
  await clearTo(0, '')
  await expect(texts(page)).toHaveText(['Two.', 'Four.'])
  if (!isMobile) await expect(page.getByLabel('Add a task')).toBeFocused()

  // Escape and clicking away still bring the words back.
  await texts(page).first().click()
  await edit(page).fill('')
  await page.keyboard.press('Escape')
  await texts(page).first().click()
  await edit(page).fill('.')
  await page.locator('h1').click()
  await expect(texts(page)).toHaveText(['Two.', 'Four.'])
  // A task that is only a question mark can be opened and left with Enter.
  await add(page, '?')
  await texts(page).nth(2).click()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await expect(texts(page)).toHaveText(['Two.', 'Four.', '?'])
  await synced(page)
  expect(await inOrder()).toEqual(['Two.', 'Four.', '?'])
})

// Everything the keys can do, in random order and at full speed, checked against a plain list.
for (const seed of [1, 2, 3, 4]) {
  test(`random keys, seed ${seed}`, async ({ page }) => {
    const errors: string[] = []
    // Playwright's own check of where a click lands can fail in WebKit. That isn't the app.
    page.on('pageerror', (e) => e.stack?.includes('expectHitTarget') || errors.push(e.stack ?? e.message))
    let state = seed * 7919
    const rand = (max: number) => {
      state = (state * 1103515245 + 12345) & 0x7fffffff
      return Math.floor((state / 0x7fffffff) * max) % max
    }
    await signIn(page)
    await add(page, 'a0', 'a1', 'a2')
    let list = ['A0.', 'A1.', 'A2.']
    const starred = new Set<string>()
    const log: string[] = []
    const check = () => expect(texts(page), log.join('\n')).toHaveText(list)
    await check()
    let n = 3
    for (let step = 0; step < 45; step++) {
      const roll = rand(100)
      const at = rand(list.length)
      const name = list[at]!
      log.push(`${roll} on ${name}`)
      if (roll < 45 || list.length < 3) {
        const above = rand(3) === 0
        await texts(page).nth(at).click()
        if (above) await caret(page, 0)
        await page.keyboard.press('Enter')
        const many = 1 + rand(4)
        for (let i = 0; i < many; i++) {
          await page.keyboard.type(`a${n}`)
          if (i < many - 1 || rand(2)) await page.keyboard.press('Enter')
          list.splice(at + (above ? 0 : 1) + i, 0, `A${n++}.`)
        }
        if (rand(2)) await page.locator('h1').click()
        else {
          await page.keyboard.press('Enter')
          if (await fresh(page).count()) await page.keyboard.press('Enter')
        }
        await expect(fresh(page)).toHaveCount(0)
      } else if (roll < 75) {
        await texts(page).nth(at).click()
        await edit(page).fill(rand(2) ? '' : '.')
        if (rand(2)) await page.keyboard.press('Enter')
        else await backspace(page)
        const before = list
        list = list.filter((t) => t !== name)
        await check()
        if (rand(2)) {
          await page
            .locator('.toast', { hasText: `Deleted “${name}”` })
            .getByRole('button', { name: 'Undo' })
            .click()
          list = before
        }
        await page.locator('h1').click()
      } else if (roll < 90) {
        await page.getByRole('button', { name: `Star: ${name}`, exact: true }).dispatchEvent('click')
        if (!starred.delete(name)) starred.add(name)
      } else {
        await synced(page)
        await page.reload()
      }
      await check()
    }
    await synced(page)
    await expect.poll(() => inOrder(), log.join('\n')).toEqual(list)
    const lit = (await server('dailyTasks')).filter((t) => t.starred).map((t) => t.text)
    expect(lit.sort()).toEqual(list.filter((t) => starred.has(t)).sort())
    expect(errors).toEqual([])
  })
}

test('holding Backspace clears the words but never deletes', async ({ page, isMobile }) => {
  test.skip(isMobile, 'needs a keyboard')
  await signIn(page)
  await add(page, 'one', 'two')
  await expect(texts(page)).toHaveCount(2)
  await texts(page).nth(1).click()
  for (let i = 0; i < 12; i++) await page.keyboard.down('Backspace')
  await page.keyboard.up('Backspace')
  await expect(edit(page)).toHaveValue('.')
  // Deleted with a new press that's then held: the task above keeps its words.
  for (let i = 0; i < 12; i++) await page.keyboard.down('Backspace')
  await page.keyboard.up('Backspace')
  await expect(edit(page)).toHaveValue('One.')
  // Backing out of an empty new task goes back above too, and deletes nothing.
  await page.keyboard.press('Enter')
  await expect(fresh(page)).toBeFocused()
  await page.keyboard.press('Backspace')
  await expect(edit(page)).toHaveValue('One.')
  await expect(texts(page)).toHaveCount(1)
})

test('starring makes a task bold green, everywhere it goes', async ({ page, isMobile }) => {
  await signIn(page)
  await add(page, 'plain', 'shiny')
  const star = async () => {
    if (isMobile) {
      await page.getByRole('button', { name: 'Move to: Shiny.' }).tap()
      await page.getByRole('dialog').getByRole('button', { name: 'Star: Shiny.' }).tap()
      await page.waitForTimeout(400)
      await page.screenshot({ path: 'test-results/shots/phone-star-sheet.png' })
      await page.getByRole('button', { name: 'Close' }).tap()
    } else {
      await texts(page).nth(1).hover()
      await page.getByRole('button', { name: 'Star: Shiny.' }).click()
    }
  }
  const green = async (text: string | RegExp, on = true) => {
    const words = daily(page).locator('.text', { hasText: text })
    await expect(words).toHaveCSS('color', on ? 'rgb(67, 170, 139)' : 'rgb(0, 54, 77)')
    await expect(words).toHaveCSS('font-weight', on ? '700' : '400')
  }
  await star()
  await green('Shiny.')
  await green('Plain.', false)
  await page.waitForTimeout(300)
  await page.screenshot({ path: `test-results/shots/${test.info().project.name}-star.png` })
  await star()
  await green('Shiny.', false)
  await star()
  // Moved to a collection and back by undo, deleted and brought back.
  await page.getByLabel('New collection').fill('shop')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Move to: Shiny.' }).click({ force: true })
  await page.getByRole('dialog').getByRole('button', { name: 'SHOP' }).click()
  await expect.poll(async () => (await server('collectionTasks'))[0]?.starred).toBe(true)
  await page.getByRole('button', { name: 'Undo' }).last().click()
  await green('Shiny.')
  await texts(page).nth(1).click()
  await edit(page).fill('')
  await backspace(page)
  await expect(texts(page)).toHaveCount(1)
  await page.getByRole('button', { name: 'Undo' }).last().click()
  await page.locator('h1').click()
  await green('Shiny.')
  await synced(page)
  await page.reload()
  await green('Shiny.')
})

test('daily tasks: a star, a new one below, and asking before removal', async ({ page }) => {
  await signIn(page)
  await addEveryday(page, 'water', 'stretch')
  await editEveryday(page)
  const popup = page.getByRole('dialog', { name: 'Daily' })
  const rows = popup.locator('.repeating .text')
  await rows.first().hover()
  await popup.getByRole('button', { name: 'Star: Water.' }).click()
  await rows.first().click()
  await page.keyboard.press('Enter')
  await expect(fresh(page)).toBeFocused()
  await page.waitForTimeout(400)
  await page.screenshot({ path: `test-results/shots/${test.info().project.name}-daily-new.png` })
  await page.keyboard.type('read')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await expect(rows).toHaveText(['Water.', 'Read.', 'Stretch.'])
  await rows.nth(1).click()
  await edit(page).fill('')
  await backspace(page)
  const ask = page.getByRole('dialog', { name: 'Remove daily task?' })
  await ask.getByRole('button', { name: 'Keep it' }).click()
  await expect(rows).toHaveText(['Water.', 'Read.', 'Stretch.'])
  // Locked again, nothing can be starred or added.
  await popup.getByRole('button', { name: 'Lock daily tasks' }).click()
  await expect(popup.getByRole('button', { name: 'Star: Water.' })).toBeHidden()
  await popup.getByRole('button', { name: 'Close' }).click()
  await expect(everyday(page).locator('.text').first()).toHaveCSS('color', 'rgb(67, 170, 139)')
})

// A finger across the days of the week.
const slide = (page: Page, dx: number, dy = 0, pointerType = 'touch') =>
  page.locator('.week-days').evaluate(
    (el, [dx, dy, pointerType]) => {
      const box = el.getBoundingClientRect()
      const [x, y] = [box.left + box.width / 2, box.top + box.height / 2]
      const at = el.querySelector('button:enabled')!
      const fire = (type: string, part: number) =>
        at.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            pointerType,
            isPrimary: true,
            pointerId: 9,
            clientX: x + dx * part,
            clientY: y + dy * part,
          }),
        )
      fire('pointerdown', 0)
      for (let i = 1; i <= 8; i++) fire('pointermove', i / 8)
      fire('pointerup', 1)
      at.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    },
    [dx, dy, pointerType] as const,
  )

test('swiping the days changes the week', async ({ page, isMobile }) => {
  await signIn(page)
  await page.goto('/#/day')
  await page.getByRole('link', { name: 'Days' }).click()
  const first = page.locator('.week-days button').first()
  const monday = (n: number) => {
    const d = inDays(0)
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + n * 7)
    return new RegExp(`^${d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}`)
  }
  await expect(first).toHaveAccessibleName(monday(0))
  await slide(page, 150) // nothing before this week
  await expect(first).toHaveAccessibleName(monday(0))
  await slide(page, -150)
  await expect(first).toHaveAccessibleName(monday(1))
  await slide(page, -150)
  await expect(first).toHaveAccessibleName(monday(2))
  await slide(page, -20, 90) // scrolling
  await expect(first).toHaveAccessibleName(monday(2))
  await slide(page, 150)
  await expect(first).toHaveAccessibleName(monday(1))
  await slide(page, 150)
  await expect(first).toHaveAccessibleName(monday(0))
  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible()
  await expect(page.locator('[data-swiping]')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  // Tapping a day still opens it.
  await page.getByRole('button', { name: 'Next week' }).click()
  const third = page.locator('.week-days button').nth(2)
  if (isMobile) await third.tap()
  else await third.click()
  await expect(third).toHaveAttribute('aria-current', 'date')
})

test('a half-typed new task survives leaving the page', async ({ page }) => {
  await signIn(page)
  await openTomorrow(page)
  await add(page, 'one')
  await texts(page).first().click()
  await page.keyboard.press('Enter')
  await page.keyboard.type('half')
  await page.evaluate(() => (location.hash = '#/collections'))
  await expect(page.getByRole('heading', { name: 'Collections', level: 1 })).toBeVisible()
  await synced(page)
  await expect.poll(() => inOrder()).toEqual(['One.', 'Half.'])
  const [one, half] = (await server('dailyTasks')).sort((a, b) => a.order - b.order)
  expect(half!.date).toBe(one!.date)
})

test('a real finger can swipe the days, starting on any of them', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chrome can make real touches')
  const page = await device(browser, { viewport: { width: 390, height: 750 }, hasTouch: true, isMobile: true })
  // A Wednesday, so the week has past days in it.
  const wednesday = inDays(0)
  wednesday.setDate(wednesday.getDate() + ((10 - wednesday.getDay()) % 7) + 7)
  await jump(page, wednesday)
  await page.getByRole('link', { name: 'Days' }).tap()
  const days = page.locator('.week-days button')
  await expect(days.first()).toBeDisabled()
  const touch = await page.context().newCDPSession(page)
  const swipeFrom = async (n: number, dx: number, shot?: string) => {
    const box = (await days.nth(n).boundingBox())!
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
    const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: number) =>
      touch.send('Input.dispatchTouchEvent', { type, touchPoints: at === undefined ? [] : [{ x: at, y: y + 3 }] })
    await send('touchStart', x)
    for (let i = 1; i <= 10; i++) await send('touchMove', x + (dx * i) / 10)
    if (shot) await page.screenshot({ path: `test-results/shots/${shot}.png` })
    await send('touchEnd')
    await page.waitForTimeout(400)
  }
  const first = await days.first().getAttribute('aria-label')
  await swipeFrom(5, -150, 'phone-week-swipe')
  await expect(days.first()).not.toHaveAttribute('aria-label', first!)
  await expect(days.first()).toBeEnabled()
  await swipeFrom(1, 150)
  await expect(days.first()).toHaveAttribute('aria-label', first!)
  await swipeFrom(1, -40) // too short
  await expect(days.first()).toHaveAttribute('aria-label', first!)
  await swipeFrom(1, -60) // from a day that has passed
  await expect(days.first()).not.toHaveAttribute('aria-label', first!)
  await page.screenshot({ path: 'test-results/shots/phone-week-after.png' })
})
