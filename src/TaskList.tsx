import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import {
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { byOrder, reorder, withNested, type Ordered } from './logic'
import { Icon, isDoubleTap, poof } from './ui'

// Levels are drawn closer together in deeply nested lists, so there is no limit.
export const depth = (items: Ordered[]) => ({ '--depth': Math.max(1, ...items.map((t) => t.indent ?? 0)) }) as CSSProperties
export const level = (item: Ordered) => ({ '--indent': item.indent ?? 0 }) as CSSProperties

// Any list that can be dragged into order.
export function Sortable<T extends Ordered>(props: {
  items: T[]
  label: (item: T) => string
  onReorder: (changes: Ordered[]) => void
  className: string
  grid?: boolean
  children: (item: T) => ReactNode
}) {
  const { items, grid } = props
  // Holds the dropped position until the saved order comes back from the cache.
  const [dropped, setDropped] = useState<T[] | null>(null)
  useEffect(() => setDropped(null), [items])
  const shown = dropped ?? items
  const [dragged, setDragged] = useState<string | null>(null)
  const carried = dragged
    ? withNested(
        shown,
        shown.findIndex((t) => t.id === dragged),
      ).slice(1)
    : []
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  function onDragEnd({ active, over }: DragEndEvent) {
    setDragged(null)
    if (!over || active.id === over.id) return
    const from = shown.findIndex((t) => t.id === active.id)
    const to = shown.findIndex((t) => t.id === over.id)
    if (from < 0 || to < 0) return
    const changes = reorder(shown, from, to)
    if (!changes.length) return
    const orders = new Map(changes.map((c) => [c.id, c.order]))
    setDropped(shown.map((t) => ({ ...t, order: orders.get(t.id) ?? t.order })).sort(byOrder))
    props.onReorder(changes)
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={grid ? [] : [({ transform }) => ({ ...transform, x: 0 })]}
      onDragStart={({ active }) => setDragged(String(active.id))}
      onDragCancel={() => setDragged(null)}
      onDragEnd={onDragEnd}
    >
      <SortableContext items={shown} strategy={grid ? rectSortingStrategy : verticalListSortingStrategy}>
        <ul className={props.className} style={depth(shown)}>
          {shown.map((item) => (
            <Row key={item.id} item={item} label={props.label(item)} carried={carried.includes(item)}>
              {props.children(item)}
            </Row>
          ))}
        </ul>
      </SortableContext>
    </DndContext>
  )
}

function Row({ item, label, carried, children }: { item: Ordered; label: string; carried: boolean; children: ReactNode }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
  })
  return (
    <li
      ref={setNodeRef}
      className={isDragging ? 'row dragging' : carried ? 'row carried' : 'row'}
      style={{ ...level(item), transform: CSS.Translate.toString(transform), transition }}
    >
      <button
        ref={setActivatorNodeRef}
        className="grip"
        type="button"
        {...attributes}
        {...listeners}
        aria-label={`Reorder ${label}`}
      >
        <Icon name="grip" />
      </button>
      {children}
    </li>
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

export function AddForm({
  label,
  onAdd,
  nested,
}: {
  label: string
  onAdd: (text: string, indent: number) => void
  nested?: boolean
}) {
  const [text, setText] = useState('')
  const [indent, setIndent] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  // Keeps the phone keyboard open when a button is tapped.
  const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault()
  return (
    <form
      className="add"
      onSubmit={(e) => {
        e.preventDefault()
        if (text.trim()) {
          onAdd(text.trim(), indent)
          setText('')
          setIndent(0)
        }
        input.current!.focus()
      }}
    >
      <input
        ref={input}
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

// Click the words to change them. Enter or clicking away saves, Escape cancels.
export function TaskText(props: { text: string; onSave: (text: string) => void; onShift?: (by: 1 | -1) => void }) {
  const { text, onSave, onShift } = props
  const [draft, setDraft] = useState<string | null>(null)
  if (draft === null) {
    return (
      <button className="text" type="button" title="Edit" onClick={() => setDraft(text)}>
        {text}
      </button>
    )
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
            save()
          } else if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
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
  tasks: T[]
  addLabel: string
  onAdd: (text: string, indent: number) => void
  onReorder: (changes: Ordered[]) => void
  onShift: (tasks: T[], by: 1 | -1) => void
  onEdit: (task: T, text: string) => void
  onDelete: (task: T) => void
  onMove: (task: T) => void
}) {
  return (
    <>
      <Sortable items={props.tasks} label={(t) => t.text} onReorder={props.onReorder} className="tasks">
        {(task) => (
          <>
            <TaskText
              text={task.text}
              onSave={(text) => props.onEdit(task, text)}
              onShift={(by) => props.onShift(withNested(props.tasks, props.tasks.indexOf(task)), by)}
            />
            <IndentButtons
              text={task.text}
              indent={task.indent ?? 0}
              onShift={(by) => props.onShift(withNested(props.tasks, props.tasks.indexOf(task)), by)}
            />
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
          </>
        )}
      </Sortable>
      <AddForm label={props.addLabel} onAdd={props.onAdd} nested />
    </>
  )
}
