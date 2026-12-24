// The key in five boxes, the way it's printed. Typing moves along by itself, and pasting
// the whole key into any box fills them all.
import { useRef, useState, type KeyboardEvent } from 'react'

const PARTS = 5
const SIZE = 5
const clean = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '')

export function KeyInput({ onChange }: { onChange: (key: string) => void }) {
  const [parts, setParts] = useState<string[]>(() => Array(PARTS).fill(''))
  const boxes = useRef<(HTMLInputElement | null)[]>([])

  function save(next: string[]) {
    setParts(next)
    onChange(next.join('-'))
  }
  function focus(i: number, at?: number) {
    const box = boxes.current[Math.max(0, Math.min(i, PARTS - 1))]!
    box.focus()
    if (at !== undefined) box.setSelectionRange(at, at)
  }

  // Lays text out from one box onwards. A whole key always starts at the first.
  function spread(from: number, text: string) {
    const start = text.length >= PARTS * SIZE ? 0 : from
    const next = [...parts]
    let last = start
    for (let i = start, at = 0; i < PARTS && at < text.length; i++, at += SIZE) {
      next[i] = text.slice(at, at + SIZE)
      last = next[i]!.length === SIZE ? i + 1 : i
    }
    save(next)
    focus(last)
  }

  function type(i: number, value: string) {
    const text = clean(value)
    const old = parts[i]!
    if (text.length <= SIZE) {
      save(parts.map((p, j) => (j === i ? text : p)))
      if (text.length === SIZE && old.length < SIZE) focus(i + 1)
    } else if (text.length > old.length + 1) spread(i, text)
    // One letter too many carries on in the next box, if that's still empty.
    else if (text.startsWith(old) && parts[i + 1] === '') spread(i, text)
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>, i: number) {
    const { selectionStart: from, selectionEnd: to, value } = e.currentTarget
    if (from !== to || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
    const before = parts[i - 1]
    if (e.key === 'Backspace' && from === 0 && before !== undefined) {
      e.preventDefault()
      save(parts.map((p, j) => (j === i - 1 ? p.slice(0, -1) : p)))
      focus(i - 1)
    } else if (e.key === 'ArrowLeft' && from === 0 && before !== undefined) {
      e.preventDefault()
      focus(i - 1, before.length)
    } else if (e.key === 'ArrowRight' && from === value.length && i < PARTS - 1) {
      e.preventDefault()
      focus(i + 1, 0)
    }
  }

  return (
    <fieldset className="key">
      <legend>Your key</legend>
      {parts.map((part, i) => (
        <input
          key={i}
          ref={(el) => {
            boxes.current[i] = el
          }}
          aria-label={`Part ${i + 1} of ${PARTS}`}
          value={part}
          autoFocus={i === 0}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          onChange={(e) => type(i, e.target.value)}
          onPaste={(e) => {
            const text = clean(e.clipboardData.getData('text/plain'))
            if (text.length <= SIZE) return
            e.preventDefault()
            spread(i, text)
          }}
          onKeyDown={(e) => onKeyDown(e, i)}
        />
      ))}
      {/* Password managers save and fill one box, so the whole key is mirrored in this unseen one. */}
      <input
        className="key-whole"
        type="password"
        name="password"
        autoComplete="current-password"
        aria-hidden="true"
        tabIndex={-1}
        value={parts.some(Boolean) ? parts.join('-') : ''}
        onChange={(e) => spread(0, clean(e.target.value))}
      />
    </fieldset>
  )
}
