import { expect } from '@playwright/test'
import { addEveryday, closeSheet, editEveryday, everyday, signIn, test } from './helpers'

test('daily tasks are only edited in their popup, once it is unlocked', async ({ page, isMobile }) => {
  await signIn(page)
  await addEveryday(page, 'water')
  await editEveryday(page)
  await page.getByLabel('Add a daily task').fill('see https://mjones.page/a')
  await page.keyboard.press('Enter')
  await page.getByLabel('New category').fill('morning')
  await page.keyboard.press('Enter')
  await closeSheet(page)
  const shot = (name: string) => page.screenshot({ path: `test-results/shots/${test.info().project.name}-${name}.png` })
  const edit = page.getByLabel('Edit task')

  // On the day, clicking or typing changes nothing. Links and clearing still work.
  const row = everyday(page).locator('.text')
  await row.first().click()
  await expect(edit).toHaveCount(0)
  await expect(row.nth(1).getByRole('link')).toHaveAttribute('href', 'https://mjones.page/a')
  if (!isMobile) {
    await page.locator('h1').click()
    await page.keyboard.press('ArrowDown')
    await expect(page.locator('[data-on] > .text')).toHaveText('Water.')
    await page.keyboard.press('Enter')
    await page.keyboard.type('z')
    await expect(edit).toHaveCount(0)
    await expect(row.first()).toHaveText('Water.')
  }

  // Where the first task sits below the popup's title, however far it's scrolled.
  const place = () =>
    sheet.evaluate((el) => {
      const [title, task] = ['h2', '.repeating .text'].map((q) => el.querySelector(q)!.getBoundingClientRect())
      return { x: task!.x - title!.x, y: task!.y - title!.y }
    })

  // The popup opens locked: nothing in it can be added or changed.
  await page.getByRole('button', { name: 'Edit daily tasks' }).click()
  const sheet = page.getByRole('dialog', { name: 'Daily' })
  const lock = sheet.getByRole('button', { name: 'Lock daily tasks', exact: true })
  const unlock = sheet.getByRole('button', { name: 'Unlock daily tasks' })
  const controls = sheet.getByRole('button', { name: /^(Remove from daily|When|Reorder)/ })
  await expect(sheet.locator('.category-head .text')).toHaveText('Morning')
  await expect(sheet.locator('.add textarea:enabled')).toHaveCount(0)
  await expect(sheet.getByLabel('Category for new tasks')).toBeDisabled()
  await expect(controls).toHaveCount(0)
  await sheet.locator('.category-head .text').click()
  await sheet.locator('.repeating .text').first().click()
  await expect(sheet.getByLabel(/^Edit (task|category)/)).toHaveCount(0)
  await page.waitForTimeout(400)
  await shot('locked')
  const before = await place()

  // Locking again saves what's being typed.
  await unlock.click()
  await expect(controls).not.toHaveCount(0)
  await page.waitForTimeout(300)
  await shot('unlocked')
  const after = await place()
  expect(Math.abs(after.x - before.x)).toBeLessThan(1)
  expect(Math.abs(after.y - before.y)).toBeLessThan(4)
  await sheet.locator('.repeating .text').first().click()
  await edit.fill('Tea')
  await lock.click()
  await expect(edit).toHaveCount(0)
  await expect(sheet.locator('.repeating .text').first()).toHaveText('Tea.')
  await expect(controls).toHaveCount(0)

  // It stays unlocked through the question before removing, and locks once closed.
  await unlock.click()
  await sheet.getByRole('button', { name: 'Remove from daily: Tea' }).click()
  await page.getByRole('button', { name: 'Keep it' }).click()
  await expect(lock).toBeVisible()
  await closeSheet(page)
  await expect(row.first()).toHaveText('Tea.')
  await page.getByRole('button', { name: 'Edit daily tasks' }).click()
  await expect(unlock).toBeVisible()
})
