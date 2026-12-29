import { signOut as authSignOut } from 'firebase/auth'
import {
  clearIndexedDbPersistence,
  collection,
  deleteDoc,
  deleteField,
  doc,
  onSnapshot,
  setDoc,
  terminate,
  updateDoc,
  waitForPendingWrites,
  writeBatch,
  type DocumentData,
  type WriteBatch,
} from 'firebase/firestore'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { forgetDrafts, forgetLock, seal, unseal } from './crypto'
import { auth, db } from './firebase'
import {
  between,
  capital,
  nextOrder,
  tidy,
  title,
  type Category,
  type Collection,
  type CollectionTask,
  type DailyTask,
  type Dismissal,
  type EverydayTask,
  type NewTask,
  type Ordered,
  type Room,
  type Task,
} from './logic'

const EMPTY = {
  dailyTasks: [] as DailyTask[],
  everydayTasks: [] as EverydayTask[],
  everydayDismissals: [] as Dismissal[],
  dailyCategories: [] as Category[],
  collections: [] as Collection[],
  collectionTasks: [] as CollectionTask[],
}
export type Data = typeof EMPTY
type Kind = keyof Data
export type OrderedKind = Exclude<Kind, 'everydayDismissals'>

const col = (kind: Kind) => collection(db, 'users', auth.currentUser!.uid, kind)
const ref = (kind: Kind, id: string) => doc(col(kind), id)

// ---- Reading ----

// These hold a person's own words. They are locked on the way out and unlocked on the way in.
const NAMED: Kind[] = ['collections', 'dailyCategories']
const WORDS = ['text', 'movedText', 'name']
const locked = <T extends object>(fields: T): T =>
  Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, WORDS.includes(k) && typeof v === 'string' ? seal(v) : v])) as T

// movedText is a spare copy of the words, written by a move (see moveTasks). It only
// matters if the task was deleted elsewhere and the move brought it back.
// Null means the words are missing or can't be unlocked. Such an item is left out, never written over.
function read(kind: Kind, id: string, { movedText, ...fields }: DocumentData) {
  const text = fields.text ?? movedText
  const words = text === undefined ? {} : { text: unseal(text) }
  const name = fields.name === undefined ? {} : { name: unseal(fields.name) }
  if (words.text === null || name.name === null) return null
  if (kind !== 'everydayDismissals' && (NAMED.includes(kind) ? name.name : words.text) === undefined) return null
  return {
    ...fields,
    id,
    ...(name.name === undefined ? {} : { name: kind === 'dailyCategories' ? capital(name.name) : title(name.name) }),
    ...(words.text === undefined ? {} : { text: tidy(words.text) }),
  }
}

export function useData(uid: string) {
  const [data, setData] = useState<Partial<Data>>({})
  const [denied, setDenied] = useState(false)
  // Whether the server has answered. Until then, an empty list may just not have loaded.
  const [reached, setReached] = useState(false)
  const [unreadable, setUnreadable] = useState<Partial<Record<Kind, number>>>({})
  useEffect(() => {
    setData({})
    setDenied(false)
    setReached(false)
    watchPending()
    let over = false
    const stops = new Map<Kind, () => void>()
    const listen = (kind: Kind) => {
      let first = true
      stops.set(
        kind,
        onSnapshot(
          collection(db, 'users', uid, kind),
          // One list is enough to tell when the server has answered.
          { includeMetadataChanges: kind === 'collections' },
          (snap) => {
            if (kind === 'collections' && !snap.metadata.fromCache) setReached(true)
            if (!first && !snap.docChanges().length) return
            first = false
            const docs = snap.docs.map((d) => read(kind, d.id, d.data()))
            const good = docs.filter((d) => d !== null)
            // Daily tasks are a flat list. Older ones may still have an indent saved.
            if (kind === 'everydayTasks') good.forEach((d) => delete (d as Ordered).indent)
            setUnreadable((old) => ({ ...old, [kind]: docs.length - good.length }))
            setData((old) => ({ ...old, [kind]: good }))
          },
          (error) => {
            console.error(error)
            if (error.code === 'permission-denied') setDenied(true)
            // An error ends the live updates for good, so start them again.
            else setTimeout(() => over || listen(kind), 5000)
          },
        ),
      )
    }
    ;(Object.keys(EMPTY) as Kind[]).forEach(listen)
    return () => {
      over = true
      stops.forEach((stop) => stop())
    }
  }, [uid])
  // Categories only add headings, so nothing waits for them.
  const ready = (Object.keys(EMPTY) as Kind[]).every((kind) => data[kind] || kind === 'dailyCategories')
  const waiting = ready && !reached && Object.values(data).every((list) => !list.length)
  return { data: { ...EMPTY, ...data }, ready, waiting, denied, unreadable: Object.values(unreadable).reduce((a, b) => a + b, 0) }
}

// ---- Sync status ----

let pending = false
let failed = 0
let ticket = 0
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((l) => l())
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}
export const usePending = () => useSyncExternalStore(subscribe, () => pending)
export const useFailedWrites = () => useSyncExternalStore(subscribe, () => failed)

// Also covers changes left over from an earlier offline session.
function watchPending() {
  const mine = ++ticket
  pending = true
  notify()
  waitForPendingWrites(db).then(
    () => {
      if (mine !== ticket) return
      pending = false
      notify()
    },
    () => {},
  )
}

// ---- Writing ----
// Writes hit the local cache at once. Their promises only resolve when the
// server confirms, so nothing here waits for them.

function send(write: Promise<void>) {
  write.catch((error) => {
    console.error(error)
    // not-found: the item was already deleted or moved on another device.
    if (error.code === 'not-found') return
    failed++
    notify()
  })
  watchPending()
}

// Adds tasks after everything in the list, or where room was made for them. Returns their IDs,
// and a function that takes them back out.
type TaskKind = 'dailyTasks' | 'everydayTasks' | 'collectionTasks'
function addAll(kind: TaskKind, items: NewTask[], place: object, list: Ordered[], room?: Room) {
  if (room?.changes.length) patch(kind, room.changes)
  const order = nextOrder(list)
  const refs = items.map(() => doc(col(kind)))
  for (let i = 0; i < items.length; i += 400) {
    const batch = writeBatch(db)
    items.slice(i, i + 400).forEach(({ text, indent }, j) => {
      batch.set(refs[i + j]!, locked({ text: tidy(text), indent, ...place, order: room?.orders[i + j] ?? order + i + j }))
    })
    send(batch.commit())
  }
  return {
    ids: refs.map((r) => r.id),
    undo: (keep: (id: string) => boolean) => refs.forEach((r) => keep(r.id) || send(deleteDoc(r))),
  }
}

export const addDaily = (items: NewTask[], date: string, list: Ordered[], room?: Room) =>
  addAll('dailyTasks', items, { date }, list, room)
export const addEveryday = (items: NewTask[], list: Ordered[], place: { categoryId?: string }, room?: Room) =>
  addAll(
    'everydayTasks',
    items.map((t) => ({ ...t, indent: 0 })),
    place,
    list,
    room,
  )
export const addCollectionTasks = (items: NewTask[], collectionId: string, list: Ordered[], room?: Room) =>
  addAll('collectionTasks', items, { collectionId }, list, room)

export function addCollections(names: string[], list: Ordered[]) {
  const order = nextOrder(list)
  names.forEach((name, i) => send(setDoc(doc(col('collections')), locked({ name: title(name), order: order + i }))))
}

export function addCategories(names: string[], list: Ordered[]) {
  const order = nextOrder(list)
  names.forEach((name, i) => send(setDoc(doc(col('dailyCategories')), locked({ name: capital(name), order: order + i }))))
}

// Its tasks aren't touched. They show up without a category, and go back under it on undo.
export function removeCategory({ id, ...fields }: Category) {
  send(deleteDoc(ref('dailyCategories', id)))
  return () => send(setDoc(ref('dailyCategories', id), locked(fields)))
}

// Tucks nested tasks away, or brings them back when the list is empty.
export function setFolded(kind: 'dailyTasks' | 'collectionTasks', id: string, folded: string[]) {
  send(updateDoc(ref(kind, id), { folded }))
}

export function setCollapsed(id: string, collapsed: boolean) {
  send(updateDoc(ref('collections', id), { collapsed }))
}

// Changes only the fields given, so edits made to the rest elsewhere are kept.
export type Patch = { id: string } & Record<string, unknown>
export function patch(kind: OrderedKind, patches: Patch[]) {
  for (let i = 0; i < patches.length; i += 400) {
    const part = patches.slice(i, i + 400)
    const mine = ++change
    const batch = writeBatch(db)
    for (const { id, ...fields } of part) {
      const values = Object.entries(locked(fields)).map(([k, v]) => [k, v === undefined ? deleteField() : v])
      batch.update(ref(kind, id), Object.fromEntries(values))
      Object.keys(fields).forEach((k) => changed.set(`${id}/${k}`, mine))
    }
    send(
      batch.commit().catch((error) => {
        if (error.code !== 'not-found' || part.length < 2) throw error
        // One of these was deleted or moved on another device, which turns away the whole batch.
        // Save the rest one by one, except what has been changed again since.
        for (const { id, ...fields } of part) {
          const still = Object.entries(fields).filter(([k]) => changed.get(`${id}/${k}`) === mine)
          if (still.length) patch(kind, [{ id, ...Object.fromEntries(still) }])
        }
      }),
    )
  }
}
// Which change last touched each field.
let change = 0
const changed = new Map<string, number>()

export type Target = { date: string } | { collectionId: string }

// A task has the same ID wherever it lives. Putting it somewhere always writes the
// whole task there and clears the other place, in one atomic write. So whatever
// order offline devices sync in, a moved task is never lost and never doubled.
function place(tasks: (DailyTask | CollectionTask)[]) {
  const batch = writeBatch(db)
  for (const { id, ...fields } of tasks) {
    const [to, other] =
      'date' in fields ? (['dailyTasks', 'collectionTasks'] as const) : (['collectionTasks', 'dailyTasks'] as const)
    batch.set(ref(to, id), locked(fields))
    batch.delete(ref(other, id))
  }
  send(batch.commit())
}

// What goes along with the words when a task is written somewhere new.
const extras = ({ folded, starred }: Task) => ({ ...(folded && { folded }), ...(starred && { starred }) })

// Moves a task and what's nested under it, keeping their shape. They go to the end of
// the list, or just above another task and at its level.
export function moveTasks(tasks: (DailyTask | CollectionTask)[], target: Target, list: Ordered[], beforeId?: string) {
  const at = beforeId ? list.findIndex((t) => t.id === beforeId) : -1
  const spots = at < 0 ? null : between(list[at - 1]?.order, list[at]!.order, tasks.length)
  const base = spots ? (list[at]!.indent ?? 0) : 0
  const order = nextOrder(list)
  const level = tasks[0]?.indent ?? 0
  const moved = tasks.map((task, i) => ({
    task,
    fields: { ...target, indent: (task.indent ?? 0) - level + base, order: spots?.[i] ?? order + i },
  }))
  // Firestore allows 500 writes at once, and each task takes two.
  for (let i = 0; i < moved.length; i += 200) {
    const batch = writeBatch(db)
    for (const { task, fields } of moved.slice(i, i + 200)) {
      const from = 'date' in task ? 'dailyTasks' : 'collectionTasks'
      const to = 'date' in target ? 'dailyTasks' : 'collectionTasks'
      // Staying in the same place, leave the words alone: another device may have edited them.
      if (from === to) batch.set(ref(to, task.id), locked({ ...fields, movedText: task.text }), { merge: true })
      else batch.set(ref(to, task.id), locked({ ...fields, text: task.text, ...extras(task) }))
      batch.delete(ref(to === 'dailyTasks' ? 'collectionTasks' : 'dailyTasks', task.id))
    }
    send(batch.commit())
  }
}

// Undoes a move: puts tasks back where they were, keeping any words changed since.
export function putBack(before: (DailyTask | CollectionTask)[], now: Map<string, DailyTask | CollectionTask>) {
  for (let i = 0; i < before.length; i += 200) {
    const batch = writeBatch(db)
    for (const { id, ...fields } of before.slice(i, i + 200)) {
      const current = now.get(id)!
      const [to, other] =
        'date' in fields ? (['dailyTasks', 'collectionTasks'] as const) : (['collectionTasks', 'dailyTasks'] as const)
      const { text: _, folded: __, starred: ___, ...spot } = fields
      if ('date' in current === 'date' in fields)
        batch.set(ref(to, id), locked({ ...spot, movedText: current.text }), { merge: true })
      else batch.set(ref(to, id), locked({ ...spot, text: current.text, ...extras(current) }))
      batch.delete(ref(other, id))
    }
    send(batch.commit())
  }
}

// Changes only the words, so it can't undo a move or reorder made elsewhere.
export function editTask(task: DailyTask | CollectionTask, text: string) {
  const [here, there] =
    'date' in task ? (['dailyTasks', 'collectionTasks'] as const) : (['collectionTasks', 'dailyTasks'] as const)
  const change = locked({ text: tidy(text) })
  send(
    updateDoc(ref(here, task.id), change).catch((error) => {
      // Moved on another device in the meantime: follow it there.
      if (error.code !== 'not-found') throw error
      return updateDoc(ref(there, task.id), change)
    }),
  )
}

// Deletes return a function that undoes them.

export function deleteTask(task: DailyTask | CollectionTask) {
  send(deleteDoc(ref('date' in task ? 'dailyTasks' : 'collectionTasks', task.id)))
  return () => place([task])
}

export function removeEveryday({ id, ...fields }: EverydayTask) {
  send(deleteDoc(ref('everydayTasks', id)))
  return () => send(setDoc(ref('everydayTasks', id), locked(fields)))
}

export function dismissEveryday(everydayTaskId: string, date: string, done = false) {
  const target = ref('everydayDismissals', `${date}_${everydayTaskId}`)
  send(setDoc(target, { everydayTaskId, date, ...(done && { done }) }))
  return () => send(deleteDoc(target))
}

// Brings back everything that was cleared from a day.
export function resetEveryday(dismissals: Dismissal[]) {
  clearDismissals(dismissals)
  return () => dismissals.forEach(({ id, ...fields }) => send(setDoc(ref('everydayDismissals', id), fields)))
}

export function clearDismissals(stale: Dismissal[]) {
  stale.forEach((d) => send(deleteDoc(ref('everydayDismissals', d.id))))
}

// Undoing skips tasks that have turned up somewhere else in the meantime.
export function deleteCollection({ id, ...fields }: Collection, tasks: CollectionTask[]) {
  const docs = [
    ...tasks.map(({ id, ...task }) => ({ at: ref('collectionTasks', id), fields: task as object })),
    { at: ref('collections', id), fields },
  ]
  const each = (write: (batch: WriteBatch, item: (typeof docs)[number]) => void) => {
    for (let i = 0; i < docs.length; i += 400) {
      const batch = writeBatch(db)
      docs.slice(i, i + 400).forEach((item) => write(batch, item))
      send(batch.commit())
    }
  }
  each((batch, { at }) => batch.delete(at))
  return (elsewhere: (id: string) => boolean) =>
    each((batch, { at, fields }) => elsewhere(at.id) || batch.set(at, locked(fields)))
}

// Wipes this device's copy too, unless it holds changes that haven't synced yet.
let leaving = false
export const isLeaving = () => leaving
export async function signOut() {
  leaving = true
  // Ask again rather than trust the indicator: another tab may have made changes.
  const synced = await Promise.race([
    waitForPendingWrites(db).then(() => navigator.onLine),
    new Promise<boolean>((resolve) => setTimeout(resolve, 1500, false)),
  ])
  await authSignOut(auth)
  forgetLock()
  forgetDrafts()
  if (synced) {
    await terminate(db)
    // Another open tab can hold this up. The words left behind are locked either way.
    await Promise.race([clearIndexedDbPersistence(db).catch(() => {}), new Promise((done) => setTimeout(done, 3000))])
  }
  location.reload()
}
