import { useEffect, useRef, useState, type RefObject, type ClipboardEvent, type PointerEvent, type ReactNode } from 'react'
import { Sortable } from './dnd'
import { hiddenIn, linkParts, parseList, withNested, type NewTask, type Ordered } from './logic'
import { Icon, isDoubleTap, poof } from './ui'

const SWIPE = 72

// On touch screens a row slides: left to delete, right to move.
export function Slide({ onLeft, onRight, children }: { onLeft?: () => void; onRight?: () => void; children: ReactNode }) {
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
      poof(box.current!)
      onLeft!()
    }
  }

  return (
    <div
      ref={box}
      className="slide swipes"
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

export function AddForm({ label, onAdd, nested }: { label: string; onAdd: (items: NewTask[]) => void; nested?: boolean }) {
  const [text, setText] = useState('')
  const [indent, setIndent] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  // Keeps the phone keyboard open when a button is tapped.
  const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault()

  // Several pasted lines become several tasks.
  function paste(e: ClipboardEvent<HTMLInputElement>) {
    const pasted = e.clipboardData.getData('text/plain')
    if (!/\S\s*\n\s*\S/.test(pasted)) return
    e.preventDefault()
    const { selectionStart, selectionEnd } = e.currentTarget
    const items = parseList(pasted)
    const typed = text.slice(0, selectionStart ?? 0) + text.slice(selectionEnd ?? 0)
    if (typed.trim()) items.unshift({ text: typed.trim(), indent: 0 })
    onAdd(items.map((t) => ({ ...t, indent: t.indent + indent })))
    setText('')
    setIndent(0)
  }

  return (
    <form
      className="add"
      onSubmit={(e) => {
        e.preventDefault()
        if (text.trim()) {
          onAdd([{ text: text.trim(), indent }])
          setText('')
          setIndent(0)
        }
        input.current!.focus()
      }}
    >
      <input
        ref={input}
        onPaste={paste}
        style={{ paddingLeft: `min(${indent * 24}px, 40%)` }}
        value={text}
        onChange={(e) => {
          // Each space typed at the start is one level in.
          const value = e.target.value
          const rest = value.trimStart()
          if (nested) setIndent(indent + value.length - rest.length)
          setText(rest)
        }}
        onKeyDown={(e) => {
          const { selectionStart, selectionEnd } = e.currentTarget
          // Tab indents once there's something typed; before that it moves on as usual.
          if (e.key === 'Tab' && nested && (e.shiftKey ? indent : text)) {
            e.preventDefault()
            setIndent(indent + (e.shiftKey ? -1 : 1))
          }
          if (e.key !== 'Backspace' || !indent || selectionStart || selectionEnd) return
          e.preventDefault()
          setIndent(indent - 1)
        }}
        placeholder={label}
        aria-label={label}
        enterKeyHint="done"
        autoComplete="off"
      />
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
      <button className="button" type="submit" hidden={!text.trim()} onPointerDown={keepFocus}>
        Add
      </button>
    </form>
  )
}

// Touch screens have no arrow keys, so there's nothing to stay focused for.
const hasMouse = () => matchMedia('(hover: hover)').matches

// Links open; everything else in the task starts an edit.
function Words({ text, tucked, focused, onEdit }: { text: string; tucked?: number; focused: boolean; onEdit: () => void }) {
  const box = useRef<HTMLElement>(null)
  // Finishing an edit from the keyboard leaves you on the task, ready for the arrow keys.
  useEffect(() => {
    if (focused) box.current?.focus()
  }, [focused])
  const parts = linkParts(text)
  if (!parts.some((p) => p.href)) {
    return (
      <button
        ref={box as RefObject<HTMLButtonElement>}
        className="text"
        type="button"
        title="Edit"
        data-tucked={tucked || undefined}
        onClick={onEdit}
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
      onClick={onEdit}
      onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && (e.preventDefault(), onEdit())}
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
  onSave: (text: string) => void
  onShift?: (by: 1 | -1) => void
  tucked?: number
}) {
  const { text, onSave, onShift } = props
  const [draft, setDraft] = useState<string | null>(null)
  const [stay, setStay] = useState(false)
  if (draft === null) {
    return <Words text={text} tucked={props.tucked} focused={stay} onEdit={() => (setStay(false), setDraft(text))} />
  }
  function save() {
    const next = draft!.trim()
    if (next && next !== text) onSave(next)
    setDraft(null)
  }
  return (
    <span className="text editing" data-value={draft}>
      <textarea
        aria-label="Edit task"
        rows={1}
        value={draft}
        enterKeyHint="done"
        autoFocus
        onFocus={(e) => e.target.setSelectionRange(text.length, text.length)}
        onBlur={save}
        onChange={(e) => {
          const value = e.target.value.replace(/\s*\n\s*/g, ' ')
          const rest = value.trimStart()
          if (value !== rest && draft) onShift?.(1)
          setDraft(rest)
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          const { selectionStart, selectionEnd } = e.currentTarget
          if (e.key === 'Enter') {
            e.preventDefault()
            setStay(hasMouse())
            save()
          } else if (e.key === 'Tab' && onShift) {
            e.preventDefault()
            onShift(e.shiftKey ? -1 : 1)
          } else if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            setStay(hasMouse())
            setDraft(null)
          } else if (e.key === 'Backspace' && !selectionStart && !selectionEnd) {
            onShift?.(-1)
          }
        }}
      />
    </span>
  )
}

export function DeleteButton({ label, text, onDelete }: { label: string; text: string; onDelete: () => void }) {
  return (
    <button
      className="round"
      type="button"
      title={label}
      aria-label={`${label}: ${text}`}
      onClick={(e) => {
        if (isDoubleTap(e)) return
        poof(e.currentTarget)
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
            <Slide onLeft={() => props.onDelete(task)} onRight={() => props.onMove(task)}>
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
              <button
                className="round"
                type="button"
                title="Move to"
                aria-label={`Move to: ${task.text}`}
                onClick={() => props.onMove(task)}
              >
                <Icon name="move" />
              </button>
              <DeleteButton label="Delete" text={task.text} onDelete={() => props.onDelete(task)} />
            </Slide>
          )
        }}
      </Sortable>
      <AddForm label={props.addLabel} onAdd={props.onAdd} nested />
    </>
  )
}
