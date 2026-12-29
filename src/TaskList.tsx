import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
  type ChangeEvent,
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { level, Sortable } from './dnd'
import { loadDraft, saveDraft } from './crypto'
import { rowKeys, useSwipe } from './hooks'
import {
  byOrder,
  dateKey,
  hasWords,
  hiddenIn,
  linkParts,
  makeRoom,
  onlyEnding,
  parseList,
  spotBelow,
  stepOrder,
  withNested,
  type NewTask,
  type Ordered,
  type Room,
  type Task,
} from './logic'
import { Icon, isDoubleTap, poof, type IconName } from './ui'

const SWIPE = 72

// The browser's own spelling help. Single-line boxes only get it when asked.
export const SPELLING = { spellCheck: true, autoCorrect: 'on', autoCapitalize: 'sentences' }

// Enter finishes instead of starting a new line. The line break is let in and taken back out,
// because a phone corrects the last word just before it. Returns null if this wasn't Enter.
function entered({ target, nativeEvent }: ChangeEvent<HTMLTextAreaElement>): string | null {
  const { value, selectionStart: at } = target
  const typed = (nativeEvent as InputEvent).inputType
  if (value[at - 1] !== '\n' || !typed?.startsWith('insert') || typed === 'insertFromPaste') return null
  return value.slice(0, at - 1) + value.slice(at)
}
const oneLine = (text: string) => text.replace(/\s*\n\s*/g, ' ')

// On touch screens a row slides: left when it's done, right to move.
export function Slide(props: {
  onLeft?: () => void
  onRight?: () => void
  onKeyDown?: (e: KeyboardEvent<HTMLElement>) => void
  // Deleting asks first, so nothing is gone yet.
  asks?: boolean
  starred?: boolean
  children: ReactNode
}) {
  const { onLeft, onRight, children } = props
  const box = useRef<HTMLDivElement>(null)

  function show(dx: number) {
    const row = box.current!.parentElement!
    box.current!.style.transform = dx ? `translateX(${dx}px)` : ''
    if (dx) row.dataset.swipe = dx < 0 ? 'left' : 'right'
    else delete row.dataset.swipe
    row.toggleAttribute('data-ready', Math.abs(dx) >= SWIPE)
  }
  const swipe = useSwipe(
    (dx) => show((dx < 0 && !onLeft) || (dx > 0 && !onRight) ? 0 : dx),
    (dx) => {
      show(0)
      if (dx >= SWIPE) onRight?.()
      else if (dx <= -SWIPE && onLeft) {
        if (!props.asks) poof(box.current!)
        onLeft()
      }
    },
  )

  return (
    <div ref={box} className={`slide swipes${props.starred ? ' starred' : ''}`} onKeyDown={props.onKeyDown} {...swipe}>
      {children}
    </div>
  )
}

export function StarButton(props: { text: string; starred?: boolean; onStar: () => void }) {
  return (
    <button
      className="round star"
      type="button"
      title={props.starred ? 'Remove star' : 'Star'}
      aria-label={`Star: ${props.text}`}
      aria-pressed={!!props.starred}
      onClick={props.onStar}
    >
      <Icon name="star" />
    </button>
  )
}

export function IndentButtons(props: { text: string; indent: number; onShift: (by: 1 | -1) => void }) {
  const { text, indent, onShift } = props
  return (
    <>
      <button
        className="round shift"
        type="button"
        title="Outdent"
        aria-label={`Outdent: ${text}`}
        disabled={!indent}
        onClick={() => onShift(-1)}
      >
        <Icon name="outdent" />
      </button>
      <button className="round shift" type="button" title="Indent" aria-label={`Indent: ${text}`} onClick={() => onShift(1)}>
        <Icon name="indent" />
      </button>
    </>
  )
}

// Several pasted lines as tasks, after anything typed already. Null when it's just words.
function pastedTasks(e: ClipboardEvent<HTMLTextAreaElement>, text: string): NewTask[] | null {
  const pasted = e.clipboardData.getData('text/plain')
  if (!/\S\s*\n\s*\S/.test(pasted)) return null
  const items = parseList(pasted).filter((t) => hasWords(t.text))
  if (!items.length) return null
  e.preventDefault()
  const { selectionStart, selectionEnd } = e.currentTarget
  const typed = text.slice(0, selectionStart) + text.slice(selectionEnd)
  if (hasWords(typed)) items.unshift({ text: typed.trim(), indent: 0 })
  return items
}

export function AddForm(props: {
  label: string
  place: string
  onAdd: (items: NewTask[]) => void
  nested?: boolean
  icon?: 'plus'
  locked?: boolean // nothing can be added until it's unlocked
}) {
  const { place, onAdd, nested, locked } = props
  const label = locked ? `Unlock to ${props.label[0]!.toLowerCase()}${props.label.slice(1)}` : props.label
  const [text, setDraft] = useState(() => loadDraft(place, dateKey()))
  function setText(next: string) {
    setDraft(next)
    saveDraft(place, next)
  }
  const [indent, setIndent] = useState(0)
  const input = useRef<HTMLTextAreaElement>(null)
  // Keeps the phone keyboard open when a button is tapped.
  const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault()

  // Several pasted lines become several tasks.
  function submit(words = text) {
    if (locked) return
    if (hasWords(words)) {
      onAdd([{ text: words.trim(), indent }])
      setText('')
      setIndent(0)
    } else setText(words)
    input.current!.focus()
  }

  function paste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const items = pastedTasks(e, text)
    if (!items) return
    onAdd(items.map((t) => ({ ...t, indent: t.indent + indent })))
    setText('')
    setIndent(0)
  }

  return (
    <form
      className={`add${props.icon ? ' add-new' : ''}${text.length > 24 ? ' long' : ''}${locked ? ' shut' : ''}`}
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      {locked ? <Icon name="lock" /> : props.icon && <Icon name={props.icon} />}
      <span className="editing" data-value={text} style={{ paddingLeft: `min(${indent * 24}px, 40%)` }}>
        <textarea
          ref={input}
          rows={1}
          disabled={locked}
          onPaste={paste}
          value={text}
          onChange={(e) => {
            // Each space typed at the start is one level in.
            const done = entered(e)
            if (done !== null) return submit(done)
            const value = oneLine(e.target.value)
            const rest = value.trimStart()
            if (nested) setIndent(indent + value.length - rest.length)
            setText(rest)
          }}
          onKeyDown={(e) => {
            const { selectionStart, selectionEnd } = e.currentTarget
            // With words selected, the line break would replace them.
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && selectionStart !== selectionEnd) {
              e.preventDefault()
              submit()
            }
            // Tab indents once there's something typed; before that it moves on as usual.
            if (e.key === 'Tab' && nested && (e.shiftKey ? indent : text)) {
              e.preventDefault()
              setIndent(indent + (e.shiftKey ? -1 : 1))
            }
            // Holding the key down clears the words, and stops there.
            if (e.key !== 'Backspace' || e.repeat || !indent || selectionStart || selectionEnd) return
            e.preventDefault()
            setIndent(indent - 1)
          }}
          placeholder={label}
          aria-label={label}
          enterKeyHint="done"
          autoComplete="off"
          {...SPELLING}
        />
      </span>
      {nested && (
        <>
          {indent > 0 && (
            <button
              className="round"
              type="button"
              title="Outdent"
              aria-label="Outdent new task"
              onPointerDown={keepFocus}
              onClick={() => setIndent(indent - 1)}
            >
              <Icon name="outdent" />
            </button>
          )}
          <button
            className="round"
            type="button"
            title="Indent"
            aria-label={`Indent new task, now level ${indent}`}
            onPointerDown={keepFocus}
            onClick={() => setIndent(indent + 1)}
          >
            <Icon name="indent" />
          </button>
        </>
      )}
      <button className="button" type="submit" hidden={locked || !hasWords(text)} onPointerDown={keepFocus}>
        Add
      </button>
    </form>
  )
}

// Touch screens have no arrow keys, so there's nothing to stay focused for.
const hasMouse = () => matchMedia('(hover: hover)').matches

// Holding Backspace clears the words and stops there; only a new press deletes the task.
// A phone's keyboard may not say when a key is held, so there it takes a short pause.
let lastBackspace = 0
function pressedAnew(e: KeyboardEvent) {
  const gap = e.timeStamp - lastBackspace
  lastBackspace = e.timeStamp
  return !e.repeat && (hasMouse() || gap > 250)
}

// Links open; everything else in the task starts an edit.
function Words({
  text,
  tucked,
  focused,
  locked,
  note,
  onEdit,
}: {
  text: string
  tucked?: number
  focused: boolean
  locked?: boolean
  note?: string
  onEdit: (typed?: string) => void
}) {
  const box = useRef<HTMLElement>(null)
  // Finishing an edit from the keyboard leaves you on the task, ready for the arrow keys.
  useEffect(() => {
    if (focused) box.current?.focus()
  }, [focused])
  // On a task you've reached with the arrow keys, typing goes straight into it.
  const type = (e: KeyboardEvent<HTMLElement>) => {
    if (e.target !== e.currentTarget || e.metaKey || e.ctrlKey || e.altKey || e.nativeEvent.isComposing) return
    if (e.key.length !== 1 && e.key !== 'Enter') return
    e.preventDefault()
    if (!e.repeat) onEdit(e.key === 'Enter' ? '' : e.key)
  }
  const parts = linkParts(text)
  // Still reachable with the arrow keys, and its links still open.
  if (locked) {
    return (
      <span className="text fixed" tabIndex={-1} data-note={note}>
        {parts.map((p, i) =>
          p.href ? (
            <a key={i} href={p.href} target="_blank" rel="noreferrer" title={p.href}>
              {p.text}
            </a>
          ) : (
            p.text
          ),
        )}
      </span>
    )
  }
  if (!parts.some((p) => p.href)) {
    return (
      <button
        ref={box as RefObject<HTMLButtonElement>}
        className="text"
        onKeyDown={type}
        type="button"
        title="Edit"
        data-tucked={tucked || undefined}
        onClick={() => onEdit()}
      >
        {text}
      </button>
    )
  }
  return (
    <span
      ref={box}
      className="text"
      title="Edit"
      tabIndex={-1}
      data-tucked={tucked || undefined}
      onClick={() => onEdit()}
      onKeyDown={type}
    >
      {parts.map((p, i) =>
        p.href ? (
          <a key={i} href={p.href} target="_blank" rel="noreferrer" title={p.href} onClick={(e) => e.stopPropagation()}>
            {p.text}
          </a>
        ) : (
          <span key={i} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), onEdit())}>
            {p.text}
          </span>
        ),
      )}
    </span>
  )
}

// Click the words to change them. Enter or clicking away saves, Escape cancels.
// Enter at the start or end also starts a new task above or below. With no words left, Enter or Backspace deletes.
export function TaskText(props: {
  text: string
  label?: string
  onSave?: (text: string) => void // without it, the words can't be edited
  onShift?: (by: 1 | -1) => void
  onNext?: (above: boolean) => void
  onDelete?: () => void
  asks?: boolean // deleting asks first
  tucked?: number
  note?: string // a few words after a task that can't be edited here
}) {
  const { text, onSave, onShift, onNext, onDelete } = props
  const [draft, setDraft] = useState<string | null>(null)
  const [stay, setStay] = useState(false)
  const caret = useRef(0)
  // Whether Backspace was pressed here, rather than held since the task below was deleted.
  const pressed = useRef(false)
  // What's being typed, and the words it started from. Saving only when those differ means
  // just looking at a task never overwrites an edit that arrived from another device.
  const live = useRef<{ from: string; text: string } | null>(null)
  const latest = useRef(onSave)
  useEffect(() => {
    latest.current = onSave
  })
  const commit = useCallback(() => {
    const next = live.current?.text.trim()
    if (!next || !hasWords(next) || next === live.current!.from) return
    live.current!.from = next
    latest.current?.(next)
  }, [])
  const editing = draft !== null
  // Leaving in any way saves too: another app, the back button, or a closed tab.
  useEffect(() => {
    if (!editing) return
    const onHide = () => document.visibilityState === 'hidden' && commit()
    const onClose = (e: BeforeUnloadEvent) => {
      const { from, text } = live.current ?? { from: '', text: '' }
      if (text.trim() && text.trim() !== from) e.preventDefault()
    }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('beforeunload', onClose)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('beforeunload', onClose)
      commit()
    }
  }, [editing, commit])
  // Editing starts just before the closing period, so more words fit into the sentence.
  function start(typed = '') {
    const at = /[^.]\.$/.test(text) ? text.length - 1 : text.length
    caret.current = at + typed.length
    setStay(false)
    pressed.current = false
    const words = text.slice(0, at) + typed + text.slice(at)
    live.current = { from: text, text: words }
    setDraft(words)
  }
  if (draft === null) {
    return <Words text={text} tucked={props.tucked} focused={stay} locked={!onSave} note={props.note} onEdit={start} />
  }
  function save() {
    commit()
    setDraft(null)
  }
  // Cleared on purpose, rather than a task that was only ever "?".
  const cleared = (words: string) => !!onDelete && words !== text && onlyEnding(words)
  function remove(row: Element, then: 'edit' | 'focus') {
    live.current = null
    setStay(false)
    setDraft(null)
    if (props.asks) return onDelete!()
    poof(row)
    // On to the task above (at its end, to go on typing), or else the box for adding more.
    const above = row.previousElementSibling?.querySelector<HTMLElement>('.text')
    const box = row.parentElement!.parentElement!.querySelector<HTMLElement>('.add textarea')
    onDelete!()
    if (!hasMouse()) return
    if (!above) box?.focus()
    else if (then === 'edit') above.click()
    else above.focus()
  }
  return (
    <span className="text editing" data-value={draft}>
      <textarea
        aria-label={props.label ?? 'Edit task'}
        data-same={draft === text || undefined}
        rows={1}
        value={draft}
        enterKeyHint="done"
        {...SPELLING}
        autoFocus
        onFocus={(e) => e.target.setSelectionRange(caret.current, caret.current)}
        onBlur={save}
        onChange={(e) => {
          const done = entered(e)
          if (done !== null) {
            if (cleared(done)) return remove(e.target.closest('.row')!, 'focus')
            if (live.current) live.current.text = done
            save()
            const at = e.target.selectionStart - 1
            if (onNext && hasWords(done) && (!at || onlyEnding(done.slice(at)))) {
              setStay(false)
              onNext(!at)
            }
            return
          }
          const value = oneLine(e.target.value)
          const rest = value.trimStart()
          if (value !== rest && rest === draft) onShift?.(1)
          if (live.current) live.current.text = rest
          setDraft(rest)
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          const { selectionStart, selectionEnd } = e.currentTarget
          if (e.key === '.' && selectionStart === selectionEnd && draft.slice(selectionStart) === '.') {
            // Typing the period that's already there steps over it.
            e.preventDefault()
            e.currentTarget.setSelectionRange(draft.length, draft.length)
          } else if (e.key === 'Enter') {
            if (e.repeat) return e.preventDefault()
            setStay(hasMouse())
            if (selectionStart === selectionEnd) return
            e.preventDefault()
            if (cleared(draft)) remove(e.currentTarget.closest('.row')!, 'focus')
            else save()
          } else if (e.key === 'Tab' && onShift) {
            e.preventDefault()
            onShift(e.shiftKey ? -1 : 1)
          } else if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            setStay(hasMouse())
            live.current = null
            setDraft(null)
          } else if (e.key === 'Backspace') {
            const anew = pressedAnew(e)
            if (e.repeat && !pressed.current) return e.preventDefault()
            pressed.current = true
            // Without words, "." counts as empty wherever the cursor is; "?" and "!" could be the task itself.
            const empty = selectionStart === selectionEnd && (hasWords(draft) ? !selectionEnd && onlyEnding(draft) : true)
            if (empty && onDelete) {
              e.preventDefault()
              if (anew) remove(e.currentTarget.closest('.row')!, 'edit')
            } else if (!e.repeat && !selectionStart && !selectionEnd) onShift?.(-1)
          }
        }}
      />
    </span>
  )
}

export function DeleteButton(props: { label: string; text: string; icon?: IconName; asks?: boolean; onDelete: () => void }) {
  const { label, text, onDelete } = props
  return (
    <button
      className="round"
      type="button"
      title={label}
      aria-label={`${label}: ${text}`}
      onClick={(e) => {
        if (isDoubleTap(e)) return
        if (!props.asks) poof(e.currentTarget)
        onDelete()
      }}
    >
      <Icon name={props.icon ?? 'check'} />
    </button>
  )
}

// A task being typed right above or below another. Enter adds it and starts the next one.
function NewRow(props: {
  indent: number
  nested?: boolean
  onIndent: (indent: number) => void
  onAdd: (items: NewTask[], more: boolean) => void
  // Afterwards, back to the task it was started from, or the last one added: on it, or typing in it.
  onClose: (then?: 'focus' | 'edit') => void
}) {
  const { indent, nested, onIndent } = props
  const [text, setText] = useState('')
  const live = useRef('')
  const latest = useRef(props)
  useEffect(() => {
    latest.current = props
  })
  function type(next: string) {
    live.current = next
    setText(next)
  }
  // Adds what's typed. Returns false if there was nothing.
  const flush = useCallback((more: boolean) => {
    const words = live.current.trim()
    live.current = ''
    if (!hasWords(words)) return false
    latest.current.onAdd([{ text: words, indent: latest.current.indent }], more)
    return true
  }, [])
  // Clicking away closes this row, which moves everything below it. That waits until the
  // click has landed, or it would miss what it was aimed at.
  const box = useRef<HTMLTextAreaElement>(null)
  const press = useRef({ down: false, at: -Infinity, timer: 0 })
  const finish = useCallback(() => {
    if (document.activeElement === box.current) return
    flush(false)
    latest.current.onClose()
  }, [flush])
  useEffect(() => {
    const p = press.current
    const onDown = () => {
      p.down = true
    }
    const onUp = () => {
      p.down = false
      p.at = performance.now()
      if (document.activeElement !== box.current) p.timer = window.setTimeout(finish, 50)
    }
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('pointerup', onUp, true)
    document.addEventListener('pointercancel', onUp, true)
    return () => {
      clearTimeout(p.timer)
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('pointerup', onUp, true)
      document.removeEventListener('pointercancel', onUp, true)
    }
  }, [finish])
  function blurred() {
    const p = press.current
    if (p.down) return
    // A tap only takes the cursor away just after the finger lifts.
    if (performance.now() - p.at < 500) p.timer = window.setTimeout(finish, 50)
    else {
      flush(false)
      props.onClose()
    }
  }
  // Leaving in any way saves, as when editing.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState !== 'hidden') return
      flush(false)
      latest.current.onClose()
    }
    const onUnload = (e: BeforeUnloadEvent) => hasWords(live.current) && e.preventDefault()
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('beforeunload', onUnload)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('beforeunload', onUnload)
      flush(false)
    }
  }, [flush])
  function leave(then: 'focus' | 'edit') {
    live.current = ''
    props.onClose(then)
  }
  function enter(words: string) {
    live.current = words
    if (flush(true)) setText('')
    else leave('focus')
  }
  return (
    <li className="row" style={level({ id: '', order: 0, indent })}>
      <div className="slide">
        {/* Lines the words up with the tasks around it. */}
        <span className="grip" style={{ visibility: 'hidden' }} />
        <span className="text editing" data-value={text}>
          <textarea
            ref={box}
            aria-label="New task"
            data-same={!text || undefined}
            placeholder="New task"
            rows={1}
            value={text}
            enterKeyHint="done"
            autoComplete="off"
            {...SPELLING}
            autoFocus
            onBlur={blurred}
            onPaste={(e) => {
              const pasted = pastedTasks(e, text)
              if (!pasted) return
              type('')
              props.onAdd(
                pasted.map((t) => ({ ...t, indent: nested ? t.indent + indent : 0 })),
                true,
              )
            }}
            onChange={(e) => {
              const done = entered(e)
              if (done !== null) return enter(done)
              const value = oneLine(e.target.value)
              const rest = value.trimStart()
              if (nested && rest.length < value.length) onIndent(indent + value.length - rest.length)
              type(rest)
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              const { selectionStart, selectionEnd } = e.currentTarget
              if (e.key === 'Enter' && (e.repeat || selectionStart !== selectionEnd)) {
                e.preventDefault()
                if (!e.repeat) enter(text)
              } else if (e.key === 'Tab' && nested) {
                e.preventDefault()
                onIndent(Math.max(0, indent + (e.shiftKey ? -1 : 1)))
              } else if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                leave('focus')
              } else if (e.key === 'Backspace') {
                const anew = pressedAnew(e)
                if (selectionStart || selectionEnd) return
                if (onlyEnding(text)) {
                  e.preventDefault()
                  if (anew) leave('edit')
                } else if (!e.repeat && indent) onIndent(indent - 1)
              }
            }}
          />
        </span>
      </div>
    </li>
  )
}

type Draft = { from: string; above: boolean; indent: number; made: Ordered[]; moves: { id: string; from: number; to: number }[] }

// A list of tasks where a new one can be started above or below any other.
export function TaskRows<T extends Task>(props: {
  list: string
  tasks: T[]
  className: string
  nested?: boolean
  onReorder: (changes: Ordered[]) => void
  onInsert: (items: NewTask[], room: Room) => string[]
  children: (task: T, handle: ReactNode, onNext: (above: boolean) => void) => ReactNode
}) {
  const { tasks, nested } = props
  // made: tasks just added this way, and moves: orders just changed to fit them in. Both take
  // a moment to show up in the list, and the next task can be typed before then.
  const [draft, setDraft] = useState<Draft | null>(null)
  const above = draft?.above ? draft.from : undefined
  const below = draft ? [...draft.made.map((t) => t.id).reverse(), ...(draft.above ? [] : [draft.from])] : []
  // The task to land on, if it was added so recently that it isn't in the list yet.
  const awaited = useRef<{ id: string; from: Element | null } | null>(null)
  useEffect(() => {
    const { id, from } = awaited.current ?? {}
    const text = id && document.querySelector<HTMLElement>(`[data-id="${id}"] .text`)
    if (!text) return
    awaited.current = null
    // Unless you've moved on in the meantime.
    if (document.activeElement === from) text.focus()
  }, [tasks])

  function insert(items: NewTask[], more: boolean) {
    const { made, moves } = draft ?? { made: [], moves: [] }
    const known = new Set(tasks.map((t) => t.id))
    const settled = (t: Ordered) => ({
      ...t,
      order: moves.reduce((order, m) => (m.id === t.id && m.from === order ? m.to : order), t.order),
    })
    const all = [...tasks, ...made.filter((t) => !known.has(t.id))].map(settled).sort(byOrder)
    const next = above ? all.findIndex((t) => t.id === above) : -1
    const last = below.map((id) => all.findIndex((t) => t.id === id)).find((i) => i >= 0)
    const room = makeRoom(all, next >= 0 ? next : last === undefined ? all.length : spotBelow(all, last).at, items.length)
    const ids = props.onInsert(items, room)
    if (!more || !draft || !ids.length) return setDraft(null)
    const orders = new Map(room.changes.map((c) => [c.id, c.order]))
    const added = items.map((t, i) => ({ id: ids[i]!, order: room.orders[i]!, indent: t.indent }))
    const after = [...all.map((t) => ({ ...t, order: orders.get(t.id) ?? t.order })), ...added].sort(byOrder)
    setDraft({
      from: draft.from,
      above: draft.above,
      made: [...made, ...added],
      moves: [...moves, ...all.flatMap((t) => (orders.has(t.id) ? [{ id: t.id, from: t.order, to: orders.get(t.id)! }] : []))],
      indent: next >= 0 ? added.at(-1)!.indent : spotBelow(after, after.indexOf(added.at(-1)!)).indent,
    })
  }
  function close(then?: 'focus' | 'edit') {
    setDraft(null)
    if (!then || !hasMouse()) return
    const row = [...(above ? [above] : []), ...below].map((id) => document.querySelector(`[data-id="${id}"]`)).find(Boolean)
    const text = row?.querySelector<HTMLElement>('.text')
    if (then === 'edit') text?.click()
    else {
      text?.focus()
      const newest = above ?? below[0]!
      awaited.current = tasks.some((t) => t.id === newest) ? null : { id: newest, from: document.activeElement }
    }
  }

  return (
    <Sortable
      list={props.list}
      items={tasks}
      label={(t) => t.text}
      onReorder={props.onReorder}
      className={props.className}
      extra={
        draft
          ? {
              above,
              below,
              row: (
                <NewRow
                  key="new"
                  indent={draft.indent}
                  nested={nested}
                  onIndent={(indent) => setDraft({ ...draft, indent })}
                  onAdd={insert}
                  onClose={close}
                />
              ),
            }
          : undefined
      }
    >
      {(task, handle) =>
        props.children(task, handle, (above) => {
          const at = tasks.findIndex((t) => t.id === task.id)
          const indent = above ? (task.indent ?? 0) : spotBelow(tasks, at).indent
          setDraft({ from: task.id, above, made: [], moves: [], indent: nested ? indent : 0 })
        })
      }
    </Sortable>
  )
}

export function TaskList<T extends Task>(props: {
  list: string
  tasks: T[]
  addLabel: string
  place: string
  onAdd: (items: NewTask[], room?: Room) => string[]
  onReorder: (changes: Ordered[]) => void
  onShift: (tasks: T[], by: 1 | -1) => void
  onEdit: (task: T, text: string) => void
  onFold: (task: T, folded: string[]) => void
  onDelete: (task: T, done?: boolean) => void // done only changes what it's called
  onMove: (task: T) => void
  onStar: (task: T) => void
}) {
  const { tasks } = props
  const hidden = hiddenIn(tasks)
  return (
    <>
      <TaskRows list={props.list} tasks={tasks} className="tasks" nested onReorder={props.onReorder} onInsert={props.onAdd}>
        {(task, handle, onNext) => {
          const block = withNested(
            tasks,
            tasks.findIndex((t) => t.id === task.id),
          )
          const nested = block.slice(1)
          const tucked = nested.filter((t) => hidden.has(t.id) && task.folded?.includes(t.id))
          const shift = (by: 1 | -1) => props.onShift(block, by)
          return (
            <Slide
              starred={task.starred}
              onLeft={() => props.onDelete(task, true)}
              onRight={() => props.onMove(task)}
              onKeyDown={rowKeys({
                indent: task.indent,
                onDelete: () => props.onDelete(task),
                onShift: shift,
                onStep: (by) => props.onReorder(stepOrder(tasks, tasks.indexOf(block[0]!), by)),
                onMove: () => props.onMove(task),
                onStar: () => props.onStar(task),
              })}
            >
              {handle}
              {nested.length > 0 && (
                <button
                  className="fold"
                  type="button"
                  aria-expanded={!tucked.length}
                  aria-label={`${tucked.length ? 'Show' : 'Hide'} nested: ${task.text}`}
                  onClick={() => props.onFold(task, tucked.length ? [] : nested.map((t) => t.id))}
                >
                  <Icon name="fold" />
                </button>
              )}
              <TaskText
                text={task.text}
                onSave={(text) => props.onEdit(task, text)}
                onShift={shift}
                onNext={onNext}
                onDelete={() => props.onDelete(task)}
                tucked={tucked.length}
              />
              <StarButton text={task.text} starred={task.starred} onStar={() => props.onStar(task)} />
              <IndentButtons text={task.text} indent={task.indent ?? 0} onShift={shift} />
              {/* The only button on touch screens, where it stands for everything in its popup. */}
              <button
                className="round options"
                type="button"
                title="Move to"
                aria-label={`Move to: ${task.text}`}
                onClick={() => props.onMove(task)}
              >
                <Icon name="move" />
                <Icon name="more" />
              </button>
              <DeleteButton label="Done" text={task.text} onDelete={() => props.onDelete(task, true)} />
            </Slide>
          )
        }}
      </TaskRows>
      <AddForm label={props.addLabel} place={props.place} onAdd={props.onAdd} nested />
    </>
  )
}
