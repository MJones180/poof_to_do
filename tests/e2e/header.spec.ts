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

test('Hugo sits on the first box on Collections, clear of the title', async ({ page, isMobile }) => {
  await signIn(page)
  await page.getByRole('link', { name: 'Collections', exact: true }).click()
  const hugo = page.locator('main img[src*=hugo]')
  const check = async (box: string, shot: string) => {
    for (const width of isMobile ? [320, 365, 393] : [641, 700, 920, 1280]) {
      await page.setViewportSize({ width, height: 720 })
      await page.waitForTimeout(1200)
      const him = (await hugo.boundingBox())!
      const top = (await page.locator(box).first().boundingBox())!.y
      expect(Math.abs(him.y + him.height - top)).toBeLessThanOrEqual(7)
      const title = await page.locator('h1').evaluate((h) => {
        const range = document.createRange()
        range.selectNodeContents(h)
        return { right: range.getBoundingClientRect().right, lines: new Set([...range.getClientRects()].map((r) => r.top)).size }
      })
      expect(title.lines).toBe(1)
      expect(him.x).toBeGreaterThan(title.right)
      const header = (await page.locator('header').boundingBox())!
      expect(him.y).toBeGreaterThanOrEqual(header.y + header.height)
      await page.screenshot({ path: `test-results/shots/hugo-${shot}-${width}.png` })
    }
  }
  await check('.new-collection', 'empty')
  await page.getByLabel('New collection').click()
  await page.keyboard.type('Books')
  await page.keyboard.press('Enter')
  await expect(page.locator('main .card')).toHaveCount(1)
  await page.locator('h1').click()
  await check('main .card', 'boxes')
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
