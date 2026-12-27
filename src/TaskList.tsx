import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
  type ChangeEvent,
  type ClipboardEvent,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import { Sortable } from './dnd'
import { loadDraft, saveDraft } from './crypto'
import { rowKeys } from './hooks'
import { dateKey, hasWords, hiddenIn, linkParts, parseList, stepOrder, withNested, type NewTask, type Ordered } from './logic'
import { Icon, isDoubleTap, poof } from './ui'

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

// On touch screens a row slides: left to delete, right to move.
export function Slide(props: {
  onLeft?: () => void
  onRight?: () => void
  onKeyDown?: (e: KeyboardEvent<HTMLElement>) => void
  // Deleting asks first, so nothing is gone yet.
  asks?: boolean
  children: ReactNode
}) {
  const { onLeft, onRight, children } = props
  const box = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; dx: number; on: boolean } | null>(null)
  const swiped = useRef(false)

  function show(dx: number) {
    const row = box.current!.parentElement!
    box.current!.style.transform = dx ? `translateX(${dx}px)` : ''
    if (dx) row.dataset.swipe = dx < 0 ? 'left' : 'right'
    else delete row.dataset.swipe
    row.toggleAttribute('data-ready', Math.abs(dx) >= SWIPE)
  }
  function start(e: PointerEvent) {
    swiped.current = false
    if (e.pointerType === 'mouse' || !e.isPrimary || (e.target as Element).closest('.grip, textarea')) return
    drag.current = { x: e.clientX, y: e.clientY, dx: 0, on: false }
  }
  function move(e: PointerEvent) {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.x
    if (!d.on) {
      // Up and down is scrolling.
      if (Math.abs(e.clientY - d.y) > 10) drag.current = null
      if (!drag.current || Math.abs(dx) < 10) return
      d.on = swiped.current = true
      if (e.nativeEvent.isTrusted) box.current!.setPointerCapture(e.pointerId)
    }
    d.dx = (dx < 0 && !onLeft) || (dx > 0 && !onRight) ? 0 : dx
    show(d.dx)
  }
  function end(cancelled: boolean) {
    const d = drag.current
    drag.current = null
    if (!d?.on) return
    show(0)
    if (cancelled || Math.abs(d.dx) < SWIPE) return
    if (d.dx > 0) onRight!()
    else {
      if (!props.asks) poof(box.current!)
      onLeft!()
    }
  }

  return (
    <div
      ref={box}
      className="slide swipes"
      onKeyDown={props.onKeyDown}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={() => end(false)}
      onPointerCancel={() => end(true)}
      // The end of a swipe isn't a tap on the words.
      onClickCapture={(e) => {
        if (!swiped.current) return
        swiped.current = false
        e.stopPropagation()
        e.preventDefault()
      }}
    >
      {children}
    </div>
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
    const pasted = e.clipboardData.getData('text/plain')
    if (!/\S\s*\n\s*\S/.test(pasted)) return
    e.preventDefault()
    const { selectionStart, selectionEnd } = e.currentTarget
    const items = parseList(pasted).filter((t) => hasWords(t.text))
    const typed = text.slice(0, selectionStart ?? 0) + text.slice(selectionEnd ?? 0)
    if (typed.trim()) items.unshift({ text: typed.trim(), indent: 0 })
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

// Links open; everything else in the task starts an edit.
function Words({
  text,
  tucked,
  focused,
  locked,
  onEdit,
}: {
  text: string
  tucked?: number
  focused: boolean
  locked?: boolean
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
      <span className="text fixed" tabIndex={-1}>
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
export function TaskText(props: {
  text: string
  label?: string
  onSave?: (text: string) => void // without it, the words can't be edited
  onShift?: (by: 1 | -1) => void
  tucked?: number
}) {
  const { text, onSave, onShift } = props
  const [draft, setDraft] = useState<string | null>(null)
  const [stay, setStay] = useState(false)
  const caret = useRef(0)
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
    const words = text.slice(0, at) + typed + text.slice(at)
    live.current = { from: text, text: words }
    setDraft(words)
  }
  if (draft === null) {
    return <Words text={text} tucked={props.tucked} focused={stay} locked={!onSave} onEdit={start} />
  }
  function save() {
    commit()
    setDraft(null)
  }
  return (
    <span className="text editing" data-value={draft}>
      <textarea
        aria-label={props.label ?? 'Edit task'}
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
            if (live.current) live.current.text = done
            return save()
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
            setStay(hasMouse())
            if (selectionStart === selectionEnd) return
            e.preventDefault()
            save()
          } else if (e.key === 'Tab' && onShift) {
            e.preventDefault()
            onShift(e.shiftKey ? -1 : 1)
          } else if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            setStay(hasMouse())
            live.current = null
            setDraft(null)
          } else if (e.key === 'Backspace' && !e.repeat && !selectionStart && !selectionEnd) {
            onShift?.(-1)
          }
        }}
      />
    </span>
  )
}

export function DeleteButton(props: { label: string; text: string; asks?: boolean; onDelete: () => void }) {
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
      <Icon name="close" />
    </button>
  )
}

export function TaskList<T extends Ordered & { text: string }>(props: {
  list: string
  tasks: T[]
  addLabel: string
  place: string
  onAdd: (items: NewTask[]) => void
  onReorder: (changes: Ordered[]) => void
  onShift: (tasks: T[], by: 1 | -1) => void
  onEdit: (task: T, text: string) => void
  onFold: (task: T, folded: string[]) => void
  onDelete: (task: T) => void
  onMove: (task: T) => void
}) {
  const { tasks } = props
  const hidden = hiddenIn(tasks)
  return (
    <>
      <Sortable list={props.list} items={tasks} label={(t) => t.text} onReorder={props.onReorder} className="tasks">
        {(task, handle) => {
          const block = withNested(
            tasks,
            tasks.findIndex((t) => t.id === task.id),
          )
          const nested = block.slice(1)
          const tucked = nested.filter((t) => hidden.has(t.id) && task.folded?.includes(t.id))
          const shift = (by: 1 | -1) => props.onShift(block, by)
          return (
            <Slide
              onLeft={() => props.onDelete(task)}
              onRight={() => props.onMove(task)}
              onKeyDown={rowKeys({
                indent: task.indent,
                onDelete: () => props.onDelete(task),
                onShift: shift,
                onStep: (by) => props.onReorder(stepOrder(tasks, tasks.indexOf(block[0]!), by)),
                onMove: () => props.onMove(task),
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
              <TaskText text={task.text} onSave={(text) => props.onEdit(task, text)} onShift={shift} tucked={tucked.length} />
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
              <DeleteButton label="Delete" text={task.text} onDelete={() => props.onDelete(task)} />
            </Slide>
          )
        }}
      </Sortable>
      <AddForm label={props.addLabel} place={props.place} onAdd={props.onAdd} nested />
    </>
  )
}
