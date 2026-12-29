// Small shared pieces: icons, dialogs, the calendar, and the poof.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { addDays, dateKey, parseKey } from './logic'

const PATHS = {
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  close: 'M6 6l12 12M18 6L6 18',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  skip: 'M6 5.5l9 6.5-9 6.5zM18.5 5.5v13',
  move: 'M4 12h15M13 6l6 6-6 6',
  fold: 'M6 9l6 6 6-6',
  cog: 'M10.3 5.6L10.6 2.9L13.4 2.9L13.7 5.6L15.3 6.3L17.4 4.6L19.4 6.6L17.7 8.7L18.4 10.3L21.1 10.6L21.1 13.4L18.4 13.7L17.7 15.3L19.4 17.4L17.4 19.4L15.3 17.7L13.7 18.4L13.4 21.1L10.6 21.1L10.3 18.4L8.7 17.7L6.6 19.4L4.6 17.4L6.3 15.3L5.6 13.7L2.9 13.4L2.9 10.6L5.6 10.3L6.3 8.7L4.6 6.6L6.6 4.6L8.7 6.3zM12 9.2a2.8 2.8 0 100 5.6 2.8 2.8 0 000-5.6z',
  download: 'M12 4v11M7 11l5 5 5-5M5 20h14',
  keys: 'M4 6h16a1 1 0 011 1v10a1 1 0 01-1 1H4a1 1 0 01-1-1V7a1 1 0 011-1zM7 10h.01M12 10h.01M17 10h.01M8 14h8',
  leave: 'M14 4H6a1 1 0 00-1 1v14a1 1 0 001 1h8M10 12h11M17 8l4 4-4 4',
  logo: 'M9.53 7.99A3.14 3.14 0 0 1 14.79 9.90A2.90 2.90 0 0 1 15.91 14.95A2.65 2.65 0 0 1 12.87 18.58A2.90 2.90 0 0 1 7.70 18.35A2.90 2.90 0 0 1 4.92 13.99A2.15 2.15 0 0 1 5.91 10.29A2.40 2.40 0 0 1 9.53 7.99zM18.6 6.4l1.8-1.8M20 10.2h1.6M15.2 4.6V3',
  plus: 'M12 5v14M5 12h14',
  reset: 'M4 9h10a5.5 5.5 0 010 11H8M4 9l4.5-4.5M4 9l4.5 4.5',
  star: 'M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  reload: 'M19.5 12a7.5 7.5 0 11-2.2-5.3L20 9.4M20 4v5.4h-5.4',
  lock: 'M6 11h12a1 1 0 011 1v7a1 1 0 01-1 1H6a1 1 0 01-1-1v-7a1 1 0 011-1zM8 11V8a4 4 0 018 0v3',
  unlock: 'M6 11h12a1 1 0 011 1v7a1 1 0 01-1 1H6a1 1 0 01-1-1v-7a1 1 0 011-1zM8 11V7a4 4 0 017.7-1.5',
  pencil: 'M5 19l1-4.5L16.5 4 20 7.5 9.5 18z',
  search: 'M11 5a6 6 0 100 12 6 6 0 000-12zM15.5 15.5L20 20',
  calendar: 'M5 6h14a1 1 0 011 1v12a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1zM4 11h16M8 3v4M16 3v4',
  indent: 'M4 5h16M12 12h8M4 19h16M4 9l3.5 3L4 15',
  outdent: 'M4 5h16M12 12h8M4 19h16M7.5 9L4 12l3.5 3',
  grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
}

export type IconName = keyof typeof PATHS

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className={`icon icon-${name}`} viewBox="0 0 24 24" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  )
}

export function Sheet({
  title,
  onClose,
  wide,
  action,
  children,
}: {
  title: string
  onClose: () => void
  wide?: boolean
  action?: ReactNode
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  // Selecting text and letting go outside isn't a click outside.
  const outside = useRef(false)
  useEffect(() => {
    if (!ref.current!.open) ref.current!.showModal()
    // Otherwise the popup itself, so no button looks picked before you've chosen one.
    ;(ref.current!.querySelector<HTMLElement>('[data-focus]') ?? ref.current!).focus()
  }, [])
  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      className={wide ? 'sheet wide' : 'sheet'}
      aria-label={title}
      onClose={onClose}
      onPointerDown={(e) => {
        outside.current = e.target === e.currentTarget
      }}
      onClick={(e) => outside.current && e.target === e.currentTarget && ref.current!.close()}
    >
      <div className="sheet-body">
        <div className="sheet-head">
          <h2>{title}</h2>
          {action}
          <button className="round" type="button" aria-label="Close" onClick={() => ref.current!.close()}>
            <Icon name="close" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

// Shows one selected day, or a range: its first and last day, and everything between.
export function Calendar(props: {
  today: string
  selected?: string
  range?: [first: string, last: string]
  onPick: (day: string) => void
  onPoint?: (day: string) => void
}) {
  const { today, selected, range, onPick } = props
  const [month, setMonth] = useState(() => {
    const from = range?.[0] ?? selected ?? today
    return (from < today ? today : from).slice(0, 7)
  })
  const first = parseKey(`${month}-01`)
  const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  const shift = (n: number) => setMonth(dateKey(new Date(first.getFullYear(), first.getMonth() + n, 1)).slice(0, 7))
  return (
    <div className={range ? 'calendar ranged' : 'calendar'}>
      <div className="calendar-head">
        <button
          className="round"
          type="button"
          aria-label="Previous month"
          disabled={month <= today.slice(0, 7)}
          onClick={() => shift(-1)}
        >
          <Icon name="left" />
        </button>
        <strong>{first.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</strong>
        <button className="round" type="button" aria-label="Next month" onClick={() => shift(1)}>
          <Icon name="right" />
        </button>
      </div>
      <div className="calendar-grid">
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
          <span key={i} aria-hidden="true">
            {d}
          </span>
        ))}
        {Array.from({ length: days }, (_, i) => {
          const day = addDays(`${month}-01`, i)
          const weekday = parseKey(day).getDay()
          const [start, end] = range ?? []
          const look = [
            day === today && 'is-today',
            start && end && start !== end && day >= start && day <= end && 'within',
            day === start && 'first',
            day === end && 'last',
            // The highlight is rounded off where a week or the month breaks it.
            (weekday === 1 || i === 0) && 'opens',
            (weekday === 0 || i === days - 1) && 'closes',
          ]
          return (
            <button
              key={day}
              type="button"
              style={i === 0 ? { gridColumnStart: ((first.getDay() + 6) % 7) + 1 } : undefined}
              className={look.filter(Boolean).join(' ') || undefined}
              aria-pressed={range ? day === start || day === end : day === selected}
              aria-label={parseKey(day).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
              disabled={day < today}
              onPointerEnter={(e) => e.pointerType === 'mouse' && props.onPoint?.(day)}
              onClick={() => onPick(day)}
            >
              {i + 1}
            </button>
          )
        })}
      </div>
    </div>
  )
}

// Deleting a row slides the next one under the pointer, so the second half of a
// double tap would delete that one too. This spots that second tap.
let lastTap: { x: number; y: number } | null = null
let forget = 0
export function isDoubleTap(e: { clientX: number; clientY: number; detail: number }) {
  const repeat = e.detail > 0 && !!lastTap && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 24
  lastTap = { x: e.clientX, y: e.clientY }
  clearTimeout(forget)
  forget = window.setTimeout(() => (lastTap = null), 450)
  return repeat
}

// A few dots that scatter and fade where a task was.
export function poof(from: Element) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const box = from.getBoundingClientRect()
  for (let i = 0; i < 7; i++) {
    const dot = document.createElement('i')
    dot.className = 'poof'
    dot.style.left = `${box.left + box.width / 2}px`
    dot.style.top = `${box.top + box.height / 2}px`
    document.body.append(dot)
    const angle = (i / 7) * Math.PI * 2 + Math.random() * 0.6
    const reach = 18 + Math.random() * 16
    dot
      .animate(
        [
          { transform: 'translate(-50%, -50%) scale(1)', opacity: 0.9 },
          {
            transform: `translate(calc(-50% + ${Math.cos(angle) * reach}px), calc(-50% + ${Math.sin(angle) * reach}px)) scale(0)`,
            opacity: 0,
          },
        ],
        { duration: 450, easing: 'cubic-bezier(.2, .9, .3, 1)' },
      )
      .finished.finally(() => dot.remove())
  }
}
