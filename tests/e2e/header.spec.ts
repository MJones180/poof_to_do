import { expect } from '@playwright/test'
import { add, signIn, test, texts } from './helpers'

const ring = 'rgb(0, 183, 255)'

test('the header stays at the top, clear of what is scrolled to', async ({ page }) => {
  await signIn(page)
  await add(page, ...Array.from({ length: 20 }, (_, i) => `task ${i + 1}`))
  await expect(texts(page)).toHaveCount(20)
  await page.evaluate(() => scrollTo(0, 500))
  const link = page.getByRole('link', { name: 'Days' })
  await expect(link).toBeInViewport({ ratio: 1 })
  const under = (await page.locator('header').boundingBox())!
  await texts(page).first().focus()
  await expect.poll(async () => (await texts(page).first().boundingBox())!.y).toBeGreaterThan(under.y + under.height)
  await page.evaluate(() => scrollTo(0, 500))
  await link.click()
  await expect(link).toHaveAttribute('aria-current', 'page')
})

test('Hugo is on all three pages, without widening them', async ({ page }) => {
  await signIn(page)
  for (const name of ['Home', 'Days', 'Collections']) {
    await page.getByRole('link', { name, exact: true }).click()
    const hugo = page.locator('main img[src*=hugo]')
    await expect(hugo).toHaveCount(1)
    await expect(hugo).toBeInViewport()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  }
})

test('the border around a task goes away once a new one is started below', async ({ page, isMobile }) => {
  test.skip(isMobile, 'needs a keyboard')
  await signIn(page)
  await add(page, 'one', 'two')
  await expect(texts(page)).toHaveCount(2)
  // Which rows have a border, whichever part of the row draws it.
  const bordered = () =>
    page.locator('main .tasks .row').evaluateAll(
      (rows, ring) =>
        rows.flatMap((row, i) => {
          const drawn = [row, ...row.querySelectorAll('.slide, .text')].flatMap((el) => [
            getComputedStyle(el).boxShadow,
            getComputedStyle(el, '::before').boxShadow,
          ])
          return drawn.some((s) => s.includes(ring)) ? [i] : []
        }),
      ring,
    )
  await texts(page).first().click()
  await expect.poll(bordered).toEqual([0])
  await page.keyboard.press('Enter')
  await expect.poll(bordered).toEqual([1])
  await page.keyboard.type('new')
  await page.keyboard.press('Enter')
  await expect.poll(bordered).toEqual([2])
  await page.locator('h1').click()
  await expect.poll(bordered).toEqual([])
})
