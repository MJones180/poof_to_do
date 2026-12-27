import { expect, type Page } from '@playwright/test'
import { add, server, signIn, synced, test, texts, uid } from './helpers'

// A weak signal: requests go out, but no answer comes back, or only the start of one.
async function weaken(page: Page, how: 'silent' | 'halfway', ports: string[]) {
  await page.addInitScript(
    ([how, ports]) => {
      const w = window as unknown as { weak: boolean; held: string[] }
      w.weak = true
      w.held = []
      const stuck = (url: string) => w.weak && ports.some((p) => url.includes(p)) && !!w.held.push(url)
      const real = window.fetch
      window.fetch = (input, init) => {
        if (!stuck(input instanceof Request ? input.url : String(input))) return real(input, init)
        return how === 'silent' ? new Promise(() => {}) : Promise.resolve(new Response(new ReadableStream()))
      }
      const send = XMLHttpRequest.prototype.send
      const open = XMLHttpRequest.prototype.open
      const urls = new WeakMap<XMLHttpRequest, string>()
      XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, ...args: any[]) {
        urls.set(this, String(args[1]))
        return (open as any).apply(this, args)
      }
      XMLHttpRequest.prototype.send = function (body) {
        if (!stuck(urls.get(this) ?? '')) send.call(this, body)
      }
    },
    [how, ports] as const,
  )
}
const held = (page: Page) => page.evaluate(() => (window as unknown as { held: string[] }).held.join(' '))

for (const how of ['silent', 'halfway'] as const)
  test(`opens with saved tasks on a weak signal (${how})`, async ({ page }) => {
    await signIn(page)
    await add(page, 'one')
    await synced(page)
    await weaken(page, how, ['9199', '8180'])
    await page.reload()
    await expect(texts(page)).toHaveText(['One.'], { timeout: 6000 })
    expect(await held(page)).toContain('accounts:lookup')
    // Still works, and what's added waits for the signal.
    await add(page, 'two')
    await expect(texts(page)).toHaveText(['One.', 'Two.'])
  })

test('opens on a weak signal after hours away, then syncs', async ({ page }) => {
  await signIn(page)
  await add(page, 'one')
  await synced(page)
  await weaken(page, 'silent', ['9199'])
  // The saved sign-in needs renewing after an hour.
  await page.clock.setSystemTime(Date.now() + 2 * 3600_000)
  await page.reload()
  await expect(page.locator('main h1')).toHaveText('Today', { timeout: 6000 })
  expect(await held(page)).toContain('securetoken')
  await page.evaluate(() => ((window as unknown as { weak: boolean }).weak = false))
  await add(page, 'two')
  await expect.poll(async () => (await server('dailyTasks')).map((t) => t.text), { timeout: 40_000 }).toContain('Two.')
})

test('an account that is gone still ends at the sign-in screen after a slow start', async ({ page }) => {
  await signIn(page)
  await fetch('http://127.0.0.1:9199/identitytoolkit.googleapis.com/v1/projects/demo-poof/accounts:delete', {
    method: 'POST',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ localId: uid }),
  })
  // Answers, but only after the app has stopped waiting.
  await page.addInitScript(() => {
    const real = window.fetch
    window.fetch = async (input, init) => {
      if (String(input).includes('9199')) await new Promise((done) => setTimeout(done, 3000))
      return real(input, init)
    }
  })
  await page.reload()
  await expect(page.getByLabel('Part 1 of 5')).toBeVisible({ timeout: 25_000 })
})
