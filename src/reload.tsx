// Starting over when something seems stuck: from Settings, or by pulling down on an iPhone.
import { useEffect, useState } from 'react'

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

// Saves what's being edited, picks up a new version if there is one, and reloads.
export async function reload() {
  ;(document.activeElement as HTMLElement | null)?.blur()
  const worker = navigator.serviceWorker
  const update = async () => {
    const found = await worker?.getRegistration()
    await found?.update()
    if (found?.installing || found?.waiting)
      await new Promise((done) => worker.addEventListener('controllerchange', done, { once: true }))
  }
  // Long enough for the last change to be stored on the device, and never stuck on a bad connection.
  await Promise.all([wait(800), Promise.race([update().catch(() => {}), wait(4000)])])
  location.reload()
}

const FAR = 90

// Safari's own pull to refresh is missing once Poof is on the Home Screen, so this stands in for it.
export function PullToReload() {
  const [pulled, setPulled] = useState(0)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!(navigator as { standalone?: boolean }).standalone) return
    let from: { x: number; y: number } | null = null
    let far = 0
    const pull = (by: number) => setPulled((far = by))
    const start = (e: TouchEvent) => {
      const free = scrollY <= 0 && e.touches.length === 1 && !document.querySelector('dialog[open]')
      const touch = e.touches[0]!
      from = free && !(e.target as Element).closest('.grip, textarea') ? { x: touch.clientX, y: touch.clientY } : null
    }
    const move = (e: TouchEvent) => {
      if (!from) return
      const down = e.touches[0]!.clientY - from.y
      const across = Math.abs(e.touches[0]!.clientX - from.x)
      // Scrolling, swiping a task and a second finger aren't pulls.
      if (scrollY > 0 || e.touches.length > 1 || (!far && across > 10 && across > down)) {
        from = null
        return pull(0)
      }
      pull(down > 16 ? Math.min(down, FAR) : 0)
    }
    const end = (e: Event) => {
      const go = from && far >= FAR && e.type === 'touchend'
      from = null
      pull(0)
      if (!go) return
      stop()
      setBusy(true)
      void reload()
    }
    const all = { touchstart: start, touchmove: move, touchend: end, touchcancel: end } as Record<string, (e: never) => void>
    const each = (act: 'addEventListener' | 'removeEventListener') =>
      Object.entries(all).forEach(([type, on]) => document[act](type, on as EventListener, { passive: true }))
    const stop = () => each('removeEventListener')
    each('addEventListener')
    return stop
  }, [])
  if (!pulled && !busy) return null
  const part = busy ? 1 : pulled / FAR
  return (
    <span
      className={busy ? 'syncing pull' : 'syncing pull held'}
      role="img"
      aria-label={busy ? 'Reloading' : part < 1 ? 'Pull to reload' : 'Let go to reload'}
      style={{ opacity: part < 1 ? part * 0.6 : 1, rotate: busy ? undefined : `${part}turn` }}
    />
  )
}
