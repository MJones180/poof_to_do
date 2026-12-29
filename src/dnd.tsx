// Dragging: one area holds many lists, so tasks can cross between them.
import {
  closestCenter,
  DndContext,
  DragOverlay,
  KeyboardCode,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  useDndContext,
  useDndMonitor,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DroppableContainer,
  type KeyboardCoordinateGetter,
} from '@dnd-kit/core'
import { rectSortingStrategy, SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { byOrder, hiddenIn, reorder, withNested, type Ordered } from './logic'
import { Icon } from './ui'

// A list is named after where its tasks live: "day:2026-12-25" or "collection:<id>".
type Info = { type: 'item' | 'list' | 'day'; list: string; label?: string; count?: number }
const info = (c: { data: { current?: unknown } } | null | undefined) => c?.data.current as Info | undefined
const CARDS = 'cards'

// The day box under the pointer, or the spot in the list under the pointer.
const collide: CollisionDetection = (args) => {
  const only = (test: (i: Info) => boolean) => args.droppableContainers.filter((c) => test(info(c)!))
  const own = info(args.active)!.list
  const nearest = () => closestCenter({ ...args, droppableContainers: only((i) => i.type === 'item' && i.list === own) })
  if (own === CARDS || !args.pointerCoordinates) return nearest()
  const hits = pointerWithin({ ...args, droppableContainers: only((i) => i.type !== 'item') })
  const hit = hits[0]
  if (!hit) {
    // Just past the edge of its own card still counts. Farther away, a drop does nothing.
    const card = args.droppableRects.get(`list/${own}`)
    const { y } = args.pointerCoordinates
    return card && (y < card.top - 60 || y > card.bottom + 60) ? [] : nearest()
  }
  const target = info(args.droppableContainers.find((c) => c.id === hit.id))!
  if (target.type === 'day') return [hit]
  if (target.list === own) return nearest()
  // Another list: go above the first task that's below the pointer, or else at the end.
  const { y } = args.pointerCoordinates
  const below = only((i) => i.type === 'item' && i.list === target.list)
    .map((c) => ({ id: c.id, rect: args.droppableRects.get(c.id) }))
    .filter((c) => c.rect && c.rect.top + c.rect.height / 2 > y)
    .sort((a, b) => a.rect!.top - b.rect!.top)
  return [below[0] ? { id: below[0].id } : hit]
}

// Arrow keys step through the list the item is in.
const step: KeyboardCoordinateGetter = (event, { context }) => {
  const by = { [KeyboardCode.Down]: 1, [KeyboardCode.Right]: 1, [KeyboardCode.Up]: -1, [KeyboardCode.Left]: -1 }[event.code]
  if (!by || !context.active) return
  event.preventDefault()
  const own = info(context.active)!.list
  const rects = context.droppableContainers
    .getEnabled()
    .filter((c: DroppableContainer) => info(c)!.type === 'item' && info(c)!.list === own)
    .map((c) => ({ id: c.id, rect: context.droppableRects.get(c.id)! }))
    .filter((c) => c.rect)
    .sort((a, b) => a.rect.top - b.rect.top || a.rect.left - b.rect.left)
  const at = rects.findIndex((c) => c.id === (context.over?.id ?? context.active!.id))
  const next = rects[at + by]
  return next && { x: next.rect.left, y: next.rect.top }
}

export function DragArea({
  onDropInto,
  children,
}: {
  onDropInto?: (taskId: string, list: string, beforeId?: string) => void
  children: ReactNode
}) {
  const [dragged, setDragged] = useState<Info | null>(null)
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: step }),
  )
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collide}
      onDragStart={({ active }) => setDragged(info(active) ?? null)}
      onDragCancel={() => setDragged(null)}
      onDragEnd={({ active, over }) => {
        setDragged(null)
        const from = info(active)
        const to = info(over)
        // Moves within one list are handled by that list.
        if (!from || !to || from.list === to.list) return
        onDropInto?.(String(active.id), to.list, to.type === 'item' ? String(over!.id) : undefined)
      }}
    >
      {children}
      <DragOverlay dropAnimation={null}>
        {dragged && (
          <div className="lifted">
            <span>{dragged.label}</span>
            {!!dragged.count && <b>+{dragged.count}</b>}
          </div>
        )}
      </DragOverlay>
    </DndContext>
  )
}

// Marks an area where tasks can be dropped, like a day box or a whole card.
export function useDropZone(type: 'list' | 'day', list: string, disabled = false) {
  const { setNodeRef, isOver, active } = useDroppable({ id: `${type}/${list}`, data: { type, list } satisfies Info, disabled })
  return { ref: setNodeRef, over: isOver && info(active)?.list !== list }
}

export function DropCard({ list, disabled, ...rest }: { list: string; disabled?: boolean; label?: string; children: ReactNode }) {
  const { ref, over } = useDropZone('list', list, disabled)
  return (
    <section ref={ref} className={over ? 'card drop' : 'card'} aria-label={rest.label}>
      {rest.children}
    </section>
  )
}

// Levels are drawn closer together in deeply nested lists, so there is no limit.
export const depth = (items: Ordered[]) => ({ '--depth': Math.max(1, ...items.map((t) => t.indent ?? 0)) }) as CSSProperties
export const level = (item: Ordered) => ({ '--indent': item.indent ?? 0 }) as CSSProperties

// Any list that can be dragged into order.
export function Sortable<T extends Ordered>(props: {
  list: string
  items: T[]
  label: (item: T) => string
  onReorder: (changes: Ordered[]) => void
  className: string
  children: (item: T, handle: ReactNode) => ReactNode
  // An extra row, above one item, or else below the first of these that's on screen.
  extra?: { above?: string; below: string[]; row: ReactNode }
}) {
  const { items, list, extra } = props
  // Holds the dropped position until the saved order comes back from the cache.
  const [dropped, setDropped] = useState<T[] | null>(null)
  useEffect(() => setDropped(null), [items])
  const all = dropped ?? items
  const hidden = hiddenIn(all)
  const shown = all.filter((t) => !hidden.has(t.id))
  const above = shown.find((t) => t.id === extra?.above)?.id
  const anchor = above ? undefined : extra?.below.find((id) => shown.some((t) => t.id === id))
  const { active } = useDndContext()
  const at = active ? shown.findIndex((t) => t.id === active.id) : -1
  const carried = at < 0 ? [] : withNested(shown, at).slice(1)

  useDndMonitor({
    onDragEnd({ active, over }) {
      if (!over || active.id === over.id) return
      const from = all.findIndex((t) => t.id === active.id)
      let to = all.findIndex((t) => t.id === over.id)
      if (from < 0 || to < 0) return
      // Dropping below a folded task means below everything folded into it.
      if (to > from) while (all[to + 1] && hidden.has(all[to + 1]!.id)) to++
      const changes = reorder(all, from, to)
      if (!changes.length) return
      const orders = new Map(changes.map((c) => [c.id, c.order]))
      setDropped(all.map((t) => ({ ...t, order: orders.get(t.id) ?? t.order })).sort(byOrder))
      props.onReorder(changes)
    },
  })

  return (
    <SortableContext items={shown} strategy={list === CARDS ? rectSortingStrategy : verticalListSortingStrategy}>
      <ul className={props.className} style={depth(shown)}>
        {/* One flat list, so the extra row stays in place (and keeps the cursor) as tasks arrive around it. */}
        {shown.flatMap((item) => [
          ...(item.id === above ? [extra!.row] : []),
          <Row
            key={item.id}
            item={item}
            data={{ type: 'item', list, label: props.label(item), count: withNested(all, all.indexOf(item)).length - 1 }}
            carried={carried.includes(item)}
          >
            {(handle) => props.children(item, handle)}
          </Row>,
          ...(item.id === anchor ? [extra!.row] : []),
        ])}
      </ul>
    </SortableContext>
  )
}

function Row({
  item,
  data,
  carried,
  children,
}: {
  item: Ordered
  data: Info
  carried: boolean
  children: (handle: ReactNode) => ReactNode
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging, isOver, active } =
    useSortable({
      id: item.id,
      data,
    })
  const incoming = isOver && info(active)?.list !== data.list
  return (
    <li
      ref={setNodeRef}
      data-id={item.id}
      className={`row${isDragging || carried ? ' carried' : ''}${incoming ? ' drop-above' : ''}`}
      style={{ ...level(item), transform: CSS.Translate.toString(transform), transition }}
    >
      {children(
        <button
          ref={setActivatorNodeRef}
          className="grip"
          type="button"
          {...attributes}
          {...listeners}
          aria-label={`Reorder ${data.label}`}
        >
          <Icon name="grip" />
        </button>,
      )}
    </li>
  )
}
