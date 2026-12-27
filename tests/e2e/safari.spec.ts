import { devices, expect } from '@playwright/test'
import { add, addEveryday, editEveryday, signIn, test, texts } from './helpers'

// The installed Mac app runs on Safari's engine, at desktop size.
const { defaultBrowserType: _, ...safari } = devices['Desktop Safari']
test.use({ ...safari, browserName: 'webkit' })

test('the task reached with the arrow keys is outlined in Safari', async ({ page, isMobile }) => {
  test.skip(isMobile, 'needs a keyboard')
  test.skip(test.info().project.name === 'phone', 'the same engine and size either way')
  await signIn(page)
  await add(page, 'one', 'two')
  await expect(texts(page)).toHaveCount(2)
  const outlined = page.locator('[data-on]')
  const ring = () => outlined.evaluate((el) => getComputedStyle(el).boxShadow)
  await page.locator('h1').click()
  for (const [key, text] of [
    ['ArrowDown', 'One.'],
    ['ArrowDown', 'Two.'],
    ['ArrowUp', 'One.'],
  ] as const) {
    await page.keyboard.press(key)
    await expect(outlined).toHaveText(text)
    expect(await ring()).toContain('rgb(0, 183, 255)')
  }
  // Clicking elsewhere, or typing in a box, takes it away. Saving with Enter brings it back.
  await page.locator('h1').click()
  await expect(outlined).toHaveCount(0)
  await texts(page).first().click()
  await expect(outlined).toHaveCount(0)
  await page.keyboard.press('Enter') // starts a new one below
  await page.keyboard.press('Enter')
  await expect(outlined).toHaveText('One.')

  await addEveryday(page, 'water')
  await editEveryday(page)
  const box = (await page.getByLabel('Add a daily task').boundingBox())!
  const row = (await page.getByRole('dialog').locator('.repeating .text').boundingBox())!
  expect(box.y).toBeLessThan(row.y)
  await page.waitForTimeout(400)
  await page.screenshot({ path: 'test-results/shots/safari-daily.png' })
})

test('a suggested day can be answered with the keyboard in Safari', async ({ page }) => {
  test.skip(test.info().project.name === 'phone', 'the same engine and size either way')
  await signIn(page)
  const box = page.getByLabel('Add a task')
  const suggestion = page.getByRole('group', { name: 'Move to another day?' })
  await add(page, 'call mom tomorrow')
  await expect(suggestion).toBeVisible()
  await page.keyboard.press('ArrowDown')
  const first = suggestion.getByRole('button', { name: 'Tomorrow' })
  await expect(first).toBeFocused()
  await expect(first).toHaveCSS('outline-style', 'solid')
  await page.keyboard.press('Enter')
  await expect(texts(page)).toHaveCount(0)
  await expect(box).toBeFocused()

  await page.keyboard.type('water plants tomorrow')
  await page.keyboard.press('Enter')
  await expect(suggestion).toBeVisible()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  const popup = page.getByRole('dialog', { name: 'Move to' })
  await expect(popup).toBeVisible()
  // Escape goes back to the question, not to nowhere.
  await page.keyboard.press('Escape')
  await expect(popup).toHaveCount(0)
  await expect(suggestion.getByRole('button', { name: 'Another day' })).toBeFocused()
})
