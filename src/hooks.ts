import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { dateKey } from './logic'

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

// Hash routes, so the phone's back button works: #/ (main page), #/day, #/day/2026-12-25, #/collections, #/collections/<id>
export type Route =
  { page: 'home' } | { page: 'day'; date: string | null } | { page: 'collections' } | { page: 'collection'; id: string }

function parse(hash: string): Route {
  const [, page, value] = hash.split('/')
  if (page === 'collections') return value ? { page: 'collection', id: value } : { page: 'collections' }
  if (page === 'day') return { page, date: /^\d{4}-\d\d-\d\d$/.test(value ?? '') ? value! : null }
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
      if (document.querySelector('dialog[open]')) return
      if (!search) {
        if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return
        if ((e.target as Element).closest?.('input, textarea, .grip')) return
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
