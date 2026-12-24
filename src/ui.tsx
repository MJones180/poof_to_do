// Small shared pieces: icons, dialogs, the calendar, and the poof.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { addDays, dateKey, parseKey } from './logic'

const PATHS = {
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  close: 'M6 6l12 12M18 6L6 18',
  move: 'M4 12h15M13 6l6 6-6 6',
  fold: 'M6 9l6 6 6-6',
  pencil: 'M5 19l1-4.5L16.5 4 20 7.5 9.5 18z',
  search: 'M11 5a6 6 0 100 12 6 6 0 000-12zM15.5 15.5L20 20',
  calendar: 'M5 6h14a1 1 0 011 1v12a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1zM4 11h16M8 3v4M16 3v4',
  indent: 'M4 5h16M12 12h8M4 19h16M4 9l3.5 3L4 15',
  outdent: 'M4 5h16M12 12h8M4 19h16M7.5 9L4 12l3.5 3',
  grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
}

export function Icon({ name }: { name: keyof typeof PATHS }) {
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
  children,
}: {
  title: string
  onClose: () => void
  wide?: boolean
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (!ref.current!.open) ref.current!.showModal()
    ref.current!.querySelector<HTMLElement>('[data-focus]')?.focus()
  }, [])
  return (
    <dialog
      ref={ref}
      className={wide ? 'sheet wide' : 'sheet'}
      aria-label={title}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && ref.current!.close()}
    >
      <div className="sheet-body">
        <div className="sheet-head">
          <h2>{title}</h2>
          <button className="round" type="button" aria-label="Close" onClick={() => ref.current!.close()}>
            <Icon name="close" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

export function Calendar(props: { today: string; min?: string; selected?: string; onPick: (day: string) => void }) {
  const { today, min = today, selected, onPick } = props
  const [month, setMonth] = useState(() => (selected ?? today).slice(0, 7))
  const first = parseKey(`${month}-01`)
  const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  const shift = (n: number) => setMonth(dateKey(new Date(first.getFullYear(), first.getMonth() + n, 1)).slice(0, 7))
  return (
    <div className="calendar">
      <div className="calendar-head">
        <button
          className="round"
          type="button"
          aria-label="Previous month"
          disabled={month <= min.slice(0, 7)}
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
        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
          <span key={i} aria-hidden="true">
            {d}
          </span>
        ))}
        {Array.from({ length: days }, (_, i) => {
          const day = addDays(`${month}-01`, i)
          return (
            <button
              key={day}
              type="button"
              style={i === 0 ? { gridColumnStart: first.getDay() + 1 } : undefined}
              className={day === today ? 'is-today' : undefined}
              aria-pressed={day === selected}
              aria-label={parseKey(day).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
              disabled={day < min}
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
