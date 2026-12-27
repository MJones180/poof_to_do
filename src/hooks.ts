import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent, PointerEvent as ReactPointerEvent } from 'react'
import { dateKey, parseKey } from './logic'

// Local date, refreshed at midnight and whenever the app comes back into view.
export function useToday(): string {
  const [today, setToday] = useState(() => dateKey())
  useEffect(() => {
    let timer: number
    const check = () => {
      setToday(dateKey())
      clearTimeout(timer)
      const now = new Date()
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime()
      // At least once a minute, in case the clock or time zone changes.
      timer = window.setTimeout(check, Math.min(midnight - now.getTime() + 20, 60_000))
    }
    check()
    window.addEventListener('focus', check)
    window.addEventListener('pageshow', check)
    document.addEventListener('visibilitychange', check)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('focus', check)
      window.removeEventListener('pageshow', check)
      document.removeEventListener('visibilitychange', check)
    }
  }, [])
  return today
}

export function useOnline(): boolean {
  return useSyncExternalStore(
    (l) => {
      window.addEventListener('online', l)
      window.addEventListener('offline', l)
      return () => {
        window.removeEventListener('online', l)
        window.removeEventListener('offline', l)
      }
    },
    () => navigator.onLine,
  )
}

// Sideways swipes on touch screens. onMove follows the finger; onEnd says how far it got.
export function useSwipe(onMove: (dx: number) => void, onEnd: (dx: number) => void) {
  const drag = useRef<{ x: number; y: number; dx: number; on: boolean } | null>(null)
  const swiped = useRef(false)
  function end(cancelled: boolean) {
    const d = drag.current
    drag.current = null
    if (d?.on) onEnd(cancelled ? 0 : d.dx)
  }
  return {
    onPointerDown(e: ReactPointerEvent) {
      swiped.current = false
      if (e.pointerType === 'mouse' || !e.isPrimary || (e.target as Element).closest('.grip, textarea')) return
      drag.current = { x: e.clientX, y: e.clientY, dx: 0, on: false }
    },
    onPointerMove(e: ReactPointerEvent) {
      const d = drag.current
      if (!d || !e.isPrimary) return
      const dx = e.clientX - d.x
      if (!d.on) {
        // Up and down is scrolling.
        if (Math.abs(e.clientY - d.y) > 10) drag.current = null
        if (!drag.current || Math.abs(dx) < 10) return
        d.on = swiped.current = true
        if (e.nativeEvent.isTrusted) e.currentTarget.setPointerCapture(e.pointerId)
      }
      d.dx = dx
      onMove(dx)
    },
    onPointerUp: (e: ReactPointerEvent) => e.isPrimary && end(false),
    onPointerCancel: (e: ReactPointerEvent) => e.isPrimary && end(true),
    // The end of a swipe isn't a tap on what's under it.
    onClickCapture(e: MouseEvent) {
      if (!swiped.current) return
      swiped.current = false
      e.stopPropagation()
      e.preventDefault()
    },
  }
}

// Hash routes, so the phone's back button works: #/ (main page), #/day, #/day/2026-12-25, #/collections, #/collections/<id>
export type Route =
  { page: 'home' } | { page: 'day'; date: string | null } | { page: 'collections' } | { page: 'collection'; id: string }

function parse(hash: string): Route {
  const [, page, value] = hash.split('/')
  if (page === 'collections') return value ? { page: 'collection', id: value } : { page: 'collections' }
  // Only real dates: February 31 would open one day and save to another.
  if (page === 'day') return { page, date: value && dateKey(parseKey(value)) === value ? value : null }
  return { page: 'home' }
}

// Always open on the main page, whatever was showing last time.
history.replaceState(null, '', location.pathname)

export function useRoute(): [Route, (path: string) => void] {
  const [route, setRoute] = useState(() => parse(location.hash))
  useEffect(() => {
    const update = () => {
      setRoute(parse(location.hash))
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', update)
    window.addEventListener('popstate', update)
    return () => {
      window.removeEventListener('hashchange', update)
      window.removeEventListener('popstate', update)
    }
  }, [])
  const go = useCallback((path: string) => {
    location.hash = `#/${path}`
  }, [])
  return [route, go]
}

// Single-key shortcuts. They stay out of the way while typing, dragging, or in a popup.
export function useShortcuts(actions: Record<string, () => void>) {
  const latest = useRef(actions)
  useEffect(() => {
    latest.current = actions
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const search = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k'
      const field = (e.target as Element).closest?.<HTMLInputElement>('input, textarea')
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z') {
        // While there's text in a box, this undoes the typing instead. A task that's open but
        // unchanged has none, as when Backspace has just deleted the one below it.
        if (field && field.dataset.same === undefined && (field.value || field.closest('.slide'))) return
        const dialog = document.querySelector('dialog[open]')
        if (dialog && !dialog.querySelector('.toast-area')) return
        e.preventDefault()
        if (!e.repeat) latest.current.undo?.()
        return
      }
      if (document.querySelector('dialog[open]')) return
      if (!search) {
        if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return
        if (field || (e.target as Element).closest?.('.grip')) return
      }
      const action = latest.current[search ? '/' : e.key.length === 1 ? e.key.toLowerCase() : e.key]
      if (!action) return
      e.preventDefault()
      action()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}

// Keys for the task you're on (outlined, not being edited).
export function rowKeys(actions: {
  indent?: number
  // Deleting asks first, so your place is kept.
  asks?: boolean
  onDelete?: () => void
  onShift?: (by: 1 | -1) => void
  onStep?: (by: 1 | -1) => void
  onMove?: () => void
  onStar?: () => void
}) {
  return (e: ReactKeyboardEvent<HTMLElement>) => {
    const text = e.target as HTMLElement
    if (!text.matches('.text')) return
    const run = (action: () => void) => {
      e.preventDefault()
      action()
    }
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (step && e.altKey) return actions.onStep && run(() => actions.onStep!(step))
    // By key position: Option turns the letter itself into µ.
    if (e.altKey && e.code === 'KeyM' && actions.onMove) return run(actions.onMove)
    if (e.altKey && e.code === 'KeyS' && actions.onStar) return run(actions.onStar)
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return
    if ((e.key === 'Delete' || e.key === 'Backspace') && actions.onDelete) {
      // Holding the key down must not clear the whole list.
      if (e.repeat) return e.preventDefault()
      return run(() => {
        const stops = [...document.querySelectorAll<HTMLElement>('main .slide .text, main .add :is(input, textarea)')]
        if (!actions.asks) stops[stops.indexOf(text) + 1]?.focus()
        actions.onDelete!()
      })
    }
    // With nothing left to outdent, Shift+Tab goes back to its usual job.
    if (e.key === 'Tab' && actions.onShift && !(e.shiftKey && !actions.indent))
      return run(() => actions.onShift!(e.shiftKey ? -1 : 1))
    if (e.key === 'Escape' && !text.closest('dialog')) text.blur()
  }
}

// Up and Down step through the tasks on screen, in the order they appear, along with the
// boxes for adding more and a suggested day. While editing, stepping away saves, just like clicking away.
export function useTaskArrows() {
  useEffect(() => {
    // Where the last step landed, to carry on from if that task then gets deleted.
    let last: { el: HTMLElement; index: number; page: string } | undefined
    const onKey = (e: KeyboardEvent) => {
      const by = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
      if (!by || e.defaultPrevented || e.isComposing || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
      const target = e.target as HTMLElement
      if (target instanceof HTMLSelectElement) return
      const inTask = target.closest('.slide')?.querySelector<HTMLElement>('.text')
      // A suggestion is one stop. Left and Right move between its buttons.
      const suggested = target.closest('.suggest')?.querySelector<HTMLElement>('button')
      const here = inTask ?? suggested ?? target.closest<HTMLElement>('.add :is(input, textarea), .found button')
      if (target.closest('.grip') || (!here && target.closest('input, textarea'))) return
      if (target instanceof HTMLTextAreaElement) {
        // In a task that wraps, the arrows move between its lines first.
        const style = getComputedStyle(target)
        const wraps = target.clientHeight > parseFloat(style.lineHeight) * 1.5
        if (wraps && target.selectionStart !== (by < 0 ? 0 : target.value.length)) return
      }
      const root = document.querySelector('dialog[open]') ?? document.querySelector('main')
      const all = '.slide .text, .add :is(input, textarea):enabled, .suggest button:first-child, .found button'
      const stops = [...(root?.querySelectorAll<HTMLElement>(all) ?? [])]
      let next: number
      if (here) next = stops.indexOf(here) + by
      else if (last && !last.el.isConnected && last.page === location.hash) next = by > 0 ? last.index : last.index - 1
      else if (by > 0) next = 0
      else return
      const el = stops[next]
      if (!el) return
      e.preventDefault()
      last = { el, index: next, page: location.hash }
      el.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}

// Outlines the task you're on with the keyboard. Browsers disagree on when to show focus
// (:focus-visible), so the row is marked here instead.
export function useOutline() {
  useEffect(() => {
    let keys = false
    const clear = () => document.querySelectorAll('[data-on]').forEach((row) => row.removeAttribute('data-on'))
    const mark = () => {
      clear()
      const text = document.activeElement
      if (keys && text?.matches('.text')) text.closest('.slide, .category-head')?.setAttribute('data-on', '')
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      keys = true
      mark()
    }
    const onPress = () => {
      keys = false
      clear()
    }
    // First in line, so the mark is ready when a key then moves the focus.
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('pointerdown', onPress, true)
    document.addEventListener('focusin', mark)
    document.addEventListener('focusout', clear)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      document.removeEventListener('pointerdown', onPress, true)
      document.removeEventListener('focusin', mark)
      document.removeEventListener('focusout', clear)
    }
  }, [])
}
