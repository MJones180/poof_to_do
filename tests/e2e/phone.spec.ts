import { expect, type Page } from '@playwright/test'
import { add, addEveryday, everyday, server, signIn, synced, test, texts } from './helpers'

test('on a phone, the button beside a task moves, indents and deletes it', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'for touch screens')
  await signIn(page)
  await add(page, 'one', 'two', 'three')
  await addEveryday(page, 'water')
  await page.waitForTimeout(400)
  const more = (t: string) => page.getByRole('button', { name: `Move to: ${t}` })
  for (const t of ['One.', 'Two.', 'Three.']) {
    const box = (await more(t).boundingBox())!
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(40)
  }
  await page.screenshot({ path: 'test-results/shots/phone-options.png' })
  await more('Two.').tap()
  const popup = page.getByRole('dialog', { name: 'Move to' })
  await expect(popup.getByRole('button', { name: 'Indent: Two.' })).toBeInViewport({ ratio: 1 })
  await popup.getByRole('button', { name: 'Indent: Two.' }).tap()
  await expect.poll(async () => (await server('dailyTasks')).find((t) => t.text === 'Two.')?.indent).toBe(1)
  await page.waitForTimeout(400)
  await page.screenshot({ path: 'test-results/shots/phone-options-open.png' })
  await popup.getByRole('button', { name: 'Tomorrow' }).tap()
  await expect(texts(page)).toHaveText(['One.', 'Three.'])
  await more('One.').tap()
  await popup.getByRole('button', { name: 'Delete this task' }).tap()
  await expect(texts(page)).toHaveText(['Three.'])
  await page.getByRole('button', { name: 'Undo' }).last().tap()
  await expect(texts(page)).toHaveText(['One.', 'Three.'])
  await everyday(page).getByRole('button', { name: 'Delete for this day: Water.' }).tap()
  await expect(everyday(page).locator('.text')).toHaveCount(0)
})

// A finger on the screen. Safari's engine on a Mac can't make real touch events.
async function finger(page: Page, moves: [number, number][], lift = true) {
  await page.evaluate(
    ([moves, lift]) => {
      const at = document.querySelector('h1')!
      const fire = (type: string, touches: object[]) =>
        at.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { touches }))
      moves.forEach(([clientX, clientY], i) => fire(i ? 'touchmove' : 'touchstart', [{ clientX, clientY }]))
      if (lift) fire('touchend', [])
    },
    [moves, lift] as const,
  )
}

test('pulling down reloads the installed app, and loses nothing', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
  await signIn(page)
  await add(page, 'keep')
  await synced(page)
  await page.evaluate(() => ((window as { same?: boolean }).same = true))
  const same = () => page.evaluate(() => (window as { same?: boolean }).same)

  // Too short, sideways, or pushed back up: nothing happens.
  await finger(page, [
    [100, 100],
    [100, 150],
  ])
  await finger(page, [
    [100, 100],
    [160, 110],
    [260, 300],
  ])
  await finger(page, [
    [100, 100],
    [100, 260],
    [100, 105],
  ])
  await expect(page.locator('.pull')).toHaveCount(0)
  await page.waitForTimeout(1500)
  expect(await same()).toBe(true)

  await finger(
    page,
    [
      [100, 100],
      [100, 150],
    ],
    false,
  )
  await expect(page.getByRole('img', { name: 'Pull to reload' })).toBeVisible()
  await finger(
    page,
    [
      [100, 100],
      [100, 200],
    ],
    false,
  )
  await expect(page.getByRole('img', { name: 'Let go to reload' })).toBeVisible()
  await page.screenshot({ path: `test-results/shots/${test.info().project.name}-pull.png` })

  // Half-typed words, an open edit and a change made just before all survive.
  await page.getByLabel('New collection').fill('half')
  await add(page, 'last second')
  await texts(page).first().click()
  await page.getByLabel('Edit task').fill('Kept')
  await page.evaluate(() => scrollTo(0, 0)) // farther down, a pull is just scrolling
  await finger(page, [
    [100, 100],
    [100, 150],
    [100, 210],
  ])
  await expect(page.getByRole('img', { name: 'Reloading' })).toBeVisible()
  await expect.poll(async () => await same().catch(() => true), { timeout: 15_000 }).toBeUndefined()
  await expect(texts(page)).toHaveText(['Kept.', 'Last second.'])
  await expect(page.getByLabel('New collection')).toHaveValue('half')
})

test('Settings can reload too', async ({ page }) => {
  await signIn(page)
  await add(page, 'keep')
  await page.evaluate(() => ((window as { same?: boolean }).same = true))
  await finger(page, [
    [100, 100],
    [100, 300],
  ]) // the browser has its own
  await expect(page.locator('.pull')).toHaveCount(0)
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.waitForTimeout(400)
  await page.screenshot({ path: `test-results/shots/${test.info().project.name}-settings-reload.png` })
  await page.getByRole('button', { name: 'Reload Poof' }).click()
  await expect
    .poll(async () => await page.evaluate(() => (window as { same?: boolean }).same).catch(() => true), { timeout: 15_000 })
    .toBeUndefined()
  await expect(texts(page)).toHaveText(['Keep.'])
})
