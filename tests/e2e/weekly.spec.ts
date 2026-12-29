import { expect, type Locator } from '@playwright/test'
import {
  add,
  addEveryday,
  closeSheet,
  del,
  device,
  editEveryday,
  everyday,
  jump,
  openSchedule,
  server,
  signIn,
  swipe,
  synced,
  test,
  texts,
} from './helpers'

test('a daily task can be done a number of times a week', async ({ browser, contextOptions, isMobile }) => {
  const a = await device(browser, contextOptions)
  const monday = (n: number) => new Date(2027, 0, 4 + n, 9)
  await jump(a, monday(0))
  await addEveryday(a, 'gym', 'water')
  await editEveryday(a)
  await openSchedule(a, 'gym')
  await a.getByLabel('How often: Gym.').selectOption('3 times a week')
  await expect(a.getByRole('button', { name: 'When: Gym.' })).toHaveText('3 times a week')
  const shot = (name: string) => a.screenshot({ path: `test-results/shots/${test.info().project.name}-weekly-${name}.png` })
  await a.waitForTimeout(400)
  await shot('schedule')
  await closeSheet(a)

  const gym = everyday(a).locator('.text', { hasText: 'Gym.' })
  const left = (n: number) => expect(gym).toHaveAttribute('data-note', `${n} left`)
  await left(3)
  // Only the counted one can be skipped today.
  await expect(a.getByRole('button', { name: 'Skip for today: Water.' })).toHaveCount(0)
  await gym.hover()
  await a.waitForTimeout(400)
  await shot('today')

  // Done counts once, and both Undo and Reset give it back.
  await del(a, 'Gym.', 'Done for today')
  await expect(gym).toHaveCount(0)
  await expect(a.locator('.toast').last()).toContainText('2 left this week')
  await a.getByRole('button', { name: 'Undo' }).last().click()
  await left(3)
  await a.waitForTimeout(500)
  await del(a, 'Gym.', 'Done for today')
  await expect(gym).toHaveCount(0)
  await a.getByRole('button', { name: 'Reset daily tasks for this day' }).click()
  await left(3)
  await a.waitForTimeout(500)
  await del(a, 'Gym.', 'Done for today')
  await expect(gym).toHaveCount(0)

  // Skipping leaves the count alone.
  await jump(a, monday(1))
  await left(2)
  if (isMobile) await swipe(everyday(a).locator('.row', { hasText: 'Gym.' }), 120)
  else await a.getByRole('button', { name: 'Skip for today: Gym.' }).click()
  await expect(gym).toHaveCount(0)

  await jump(a, monday(3))
  await left(2)
  await del(a, 'Gym.', 'Done for today')
  await expect(gym).toHaveCount(0)
  await jump(a, monday(4))
  await left(1)
  // Later days can only be skipped.
  await a.evaluate(() => (location.hash = '#/day/2027-01-09'))
  await left(1)
  await expect(a.getByRole('button', { name: /^Done for today/ })).toHaveCount(0)
  await a.evaluate(() => (location.hash = '#/'))
  await a.waitForTimeout(500)
  await del(a, 'Gym.', 'Done for today')
  await expect(a.locator('.toast').last()).toContainText('for this week')

  // Gone for the rest of the week, on another device too, and back on Monday.
  await jump(a, monday(6))
  await expect(everyday(a).locator('.text')).toHaveText(['Water.'])
  await synced(a)
  expect((await server('everydayDismissals')).filter((d) => d.done)).toHaveLength(3)
  const b = await device(browser, contextOptions)
  await jump(b, monday(6))
  await expect(everyday(b).locator('.text')).toHaveText(['Water.'])
  await jump(a, monday(7))
  await left(3)
})

test('a task is checked off, with its button clear of the edge', async ({ page, isMobile }) => {
  await signIn(page)
  await add(page, 'errand', 'letter')
  await addEveryday(page, 'water')
  const button = page.getByRole('button', { name: 'Done: Errand.' })
  await expect(button.locator('.icon-check')).toHaveCount(1)
  if (!isMobile) {
    const right = async (at: Locator) => {
      const box = (await at.boundingBox())!
      return box.x + box.width
    }
    for (const at of [button, page.getByRole('button', { name: 'Done for today: Water.' })]) {
      await at.hover()
      const row = page.locator('main .row', { has: page.locator('.slide:hover') })
      expect((await right(row)) - (await right(at))).toBeGreaterThanOrEqual(6)
      await page.waitForTimeout(400)
      await page.screenshot({ path: `test-results/shots/checked-${at === button ? 'task' : 'daily'}.png` })
    }
  }
  await del(page, 'Errand.')
  await expect(texts(page)).toHaveText(['Letter.'])
  await expect(page.locator('.toast').last()).toContainText('Done with “Errand.”')
})
