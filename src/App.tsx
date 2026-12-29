import { onAuthStateChanged, signInWithEmailAndPassword, type User } from 'firebase/auth'
import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { cleanKey, deriveFrom, forgetLock, loadLock, saveLock, setLock } from './crypto'
import * as store from './data'
import { KeyInput } from './KeyInput'
import { auth } from './firebase'
import { rowKeys, useOnline, useRoute, useShortcuts, useOutline, useSwipe, useTaskArrows, useToday } from './hooks'
import {
  addDays,
  backupText,
  between,
  capital,
  byOrder,
  dailyFor,
  describeRepeat,
  dayName,
  daysOf,
  describeTimes,
  scheduledFor,
  timesLeft,
  timesOf,
  everydayFor,
  groupDaily,
  hasWords,
  nextOrder,
  shortDate,
  longDate,
  parseKey,
  staleDismissals,
  stepOrder,
  suggestDay,
  toggleDay,
  tidy,
  title,
  WEEK,
  WEEKDAYS,
  weekOf,
  withNested,
  type Category,
  type Collection,
  type CollectionTask,
  type DailyTask,
  type EverydayTask,
  type NewTask,
  type Ordered,
  type Repeat,
  type Room,
} from './logic'
import { PullToReload, reload } from './reload'
import { depth, DragArea, DropCard, level, Sortable, useDropZone } from './dnd'
import { SPELLING, AddForm, DeleteButton, IndentButtons, Slide, StarButton, TaskList, TaskRows, TaskText } from './TaskList'
import { Calendar, Icon, Sheet } from './ui'

export function App() {
  const [user, setUser] = useState<User | null>()
  const uid = useRef<string>(undefined)
  useEffect(
    () =>
      onAuthStateChanged(auth, (next) => {
        // Signed out or switched to someone else in another tab: start afresh, so nothing
        // of one person's (key, undo steps, open lists) carries over to the next.
        if (uid.current && uid.current !== next?.uid && !store.isLeaving()) {
          setUser(null)
          return location.reload()
        }
        uid.current = next?.uid
        setUser(next)
      }),
    [],
  )
  // Signing in to the same account again doesn't count as a change, so check once more.
  const [, recheck] = useReducer((n: number) => n + 1, 0)
  // While signing out the page is about to reload, so show nothing that could be typed into.
  if (store.isLeaving()) return null
  if (user === undefined) return <Loading />
  return user && loadLock(user.email) ? <Main uid={user.uid} /> : <SignIn onDone={recheck} />
}

// Only shows if it takes more than a moment.
function Loading() {
  return (
    <main className="signin">
      <p className="message slow">Loading your tasks</p>
    </main>
  )
}

function SignIn({ onDone }: { onDone: () => void }) {
  const [typed, setTyped] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (typed.replace(/-/g, '').length < 25) return setMessage('Fill in all five parts of your key.')
    const key = cleanKey(typed)
    if (!key) return setMessage('That key has a typo. Check each part.')
    setBusy(true)
    setMessage('')
    const { email, password, lock } = deriveFrom(key)
    try {
      // Saved first, because the app opens the moment sign-in goes through.
      setLock(lock)
      saveLock(email, lock)
      await signInWithEmailAndPassword(auth, email, password)
      onDone()
    } catch (error) {
      forgetLock()
      const code = (error as { code?: string }).code
      setMessage(
        code === 'auth/network-request-failed'
          ? 'You’re offline. Connect once to sign in.'
          : code === 'auth/too-many-requests'
            ? 'Too many tries. Wait a few minutes and try again.'
            : /credential|not-found|wrong-password|disabled/.test(code ?? '')
              ? 'That key doesn’t match an account.'
              : 'Couldn’t sign in. Try again in a moment.',
      )
      setBusy(false)
    }
  }

  return (
    <main className="signin">
      <h1 className="logo">
        <Icon name="logo" />
        Poof
      </h1>
      <form onSubmit={(e) => void submit(e)}>
        {/* Password managers want a name to save the key under. */}
        <input type="text" name="username" autoComplete="username" value="Poof" readOnly hidden />
        <KeyInput onChange={setTyped} />
        <button className="button" disabled={busy}>
          Sign in
        </button>
      </form>
      <p className="message" role="status">
        {message}
      </p>
    </main>
  )
}

type Toast = { text: string; undo: boolean; kind?: string; id: string }
// Returns false if there was nothing left to undo.
type Undo = () => boolean | void
type Open =
  | { sheet: 'move'; task: DailyTask | CollectionTask }
  | { sheet: 'pick-day' }
  | { sheet: 'everyday'; unlocked?: boolean } // locked each time it's opened
  | { sheet: 'remove-daily'; task: EverydayTask }
  | { sheet: 'skip-daily'; task: EverydayTask; date: string }
  | { sheet: 'search' }
  | { sheet: 'shortcuts' }
  | { sheet: 'settings' }
  | { sheet: 'delete-collection'; collection: Collection }

// Tasks whose collection was deleted on another device show up here instead of vanishing.
const UNFILED = 'unfiled'
const NONE: CollectionTask[] = []

function Main({ uid }: { uid: string }) {
  const [reloading, setReloading] = useState(false)
  const { data, ready, waiting, denied, unreadable } = store.useData(uid)
  const today = useToday()
  const [route, go] = useRoute()
  const [open, setOpen] = useState<Open | null>(null)
  const [toasts, setToasts] = useState<Toast[]>([])
  const failed = store.useFailedWrites()

  // What each change needs to be undone, newest last. ⌘Z works through all of them.
  const steps = useRef<{ id: string; undo: Undo }[]>([])
  const remember = useCallback((undo: Undo) => {
    const id = crypto.randomUUID()
    steps.current = [...steps.current.slice(-49), { id, undo }]
    return id
  }, [])
  const latest = useRef(data)
  useEffect(() => {
    latest.current = data
  })
  const [suggestion, setSuggestion] = useState<{ id: string; date: string } | null>(null)

  // Every deletion keeps its own Undo for the full 5 seconds. Moves and edits come in
  // bursts, so only the newest of each shows.
  const hide = useCallback((id: string) => setToasts((all) => all.filter((t) => t.id !== id)), [])
  const show = useCallback(
    (text: string, undo?: Undo, kind?: string) => {
      const id = undo ? remember(undo) : crypto.randomUUID()
      setToasts((all) => [...all.filter((t) => t.undo && (!kind || t.kind !== kind)), { text, undo: !!undo, kind, id }])
      setTimeout(hide, 5000, id)
    },
    [hide, remember],
  )
  function undo(id = steps.current.at(-1)?.id) {
    const step = steps.current.find((s) => s.id === id)
    if (!step) return true
    steps.current = steps.current.filter((s) => s !== step)
    hide(step.id)
    if (step.undo() !== false) return true
    show('It has changed since, so it can’t be undone')
    return false
  }
  useEffect(() => {
    if (failed) show('A change couldn’t be saved')
  }, [failed, show])
  useEffect(() => {
    if (unreadable) show(`${unreadable === 1 ? '1 item' : `${unreadable} items`} couldn’t be unlocked`)
  }, [unreadable, show])
  useEffect(() => {
    const stale = staleDismissals(data.everydayDismissals, today)
    if (stale.length) store.clearDismissals(stale)
  }, [data.everydayDismissals, today])

  // A day that has passed becomes today.
  const day = route.page === 'day' && route.date && route.date > today ? route.date : today
  const daily = useMemo(() => dailyFor(data.dailyTasks, day, today), [data.dailyTasks, day, today])
  const everyday = useMemo(
    () => everydayFor(data.everydayTasks, data.everydayDismissals, day),
    [data.everydayTasks, data.everydayDismissals, day],
  )
  const repeating = useMemo(() => [...data.everydayTasks].sort(byOrder), [data.everydayTasks])
  const groups = useMemo(() => groupDaily(repeating, data.dailyCategories), [repeating, data.dailyCategories])
  const categories = useMemo(() => [...data.dailyCategories].sort(byOrder), [data.dailyCategories])
  // Where new daily tasks go. Falls back to no category if that one is removed.
  const [picked, setPicked] = useState('')
  const addTo = categories.some((c) => c.id === picked) ? picked : ''
  const collections = useMemo(() => [...data.collections].sort(byOrder), [data.collections])
  const byCollection = useMemo(() => {
    const lists = new Map<string, CollectionTask[]>(data.collections.map((c) => [c.id, []]))
    for (const t of [...data.collectionTasks].sort(byOrder)) {
      const id = lists.has(t.collectionId) ? t.collectionId : UNFILED
      if (!lists.has(id)) lists.set(id, [])
      lists.get(id)!.push(t)
    }
    return lists
  }, [data.collections, data.collectionTasks])
  const tasksIn = (id: string) => byCollection.get(id) ?? NONE
  const collectionId = route.page === 'collection' ? route.id : ''
  const current = collections.find((c) => c.id === collectionId)
  const busyDays = useMemo(() => new Set(data.dailyTasks.map((t) => (t.date < today ? today : t.date))), [data.dailyTasks, today])
  const goDay = (d: string) => go(d > today ? `day/${d}` : 'day')

  useTaskArrows()
  useOutline()
  useShortcuts({
    n: () => document.querySelector<HTMLElement>('main .add textarea')?.focus(),
    t: () => go(route.page === 'day' ? 'day' : ''),
    '/': () => setOpen({ sheet: 'search' }),
    '?': () => setOpen({ sheet: 'shortcuts' }),
    undo: () => steps.current.length > 0 && undo() && show('Undone'),
    ...(route.page === 'day' && {
      ArrowRight: () => goDay(addDays(day, 1)),
      ArrowLeft: () => day > today && goDay(addDays(day, -1)),
    }),
  })

  if (denied) {
    return (
      <main className="signin">
        <h1 className="logo">
          <Icon name="logo" />
          Poof
        </h1>
        <p>This account can’t use this app.</p>
        <button className="button" type="button" onClick={() => void store.signOut()}>
          Sign out
        </button>
      </main>
    )
  }
  if (!ready) return <Loading />

  const close = () => setOpen(null)

  // Changes some fields, and remembers how to put them back. Undo leaves alone anything
  // that has been changed again since, here or on another device.
  function change(kind: store.OrderedKind, patches: store.Patch[]): Undo {
    const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
    const items = new Map((data[kind] as Ordered[]).map((t) => [t.id, t as store.Patch]))
    const before = patches.flatMap(({ id, ...fields }) => {
      const item = items.get(id)
      return item ? [Object.fromEntries([['id', id], ...Object.keys(fields).map((k) => [k, item[k]])]) as store.Patch] : []
    })
    store.patch(kind, patches)
    return () => {
      const now = new Map((latest.current[kind] as Ordered[]).map((t) => [t.id, t as store.Patch]))
      const mine = before.filter(({ id }) => {
        const { id: _, ...fields } = patches.find((p) => p.id === id)!
        return now.has(id) && Object.entries(fields).every(([k, v]) => same(now.get(id)![k], v))
      })
      if (!mine.length) return false
      store.patch(kind, mine)
    }
  }
  const saveOrder = (kind: store.OrderedKind, changes: Ordered[]) => {
    if (changes.length) remember(change(kind, changes))
  }
  function shift(kind: store.OrderedKind, tasks: Ordered[], by: 1 | -1) {
    if (!tasks.length || (tasks[0]!.indent ?? 0) + by < 0) return
    remember(
      change(
        kind,
        tasks.map((t) => ({ id: t.id, indent: (t.indent ?? 0) + by })),
      ),
    )
  }
  function star(kind: store.OrderedKind, task: { id: string; starred?: boolean }) {
    remember(change(kind, [{ id: task.id, starred: task.starred ? undefined : true }]))
  }
  const findTask = (id: string) => [...latest.current.dailyTasks, ...latest.current.collectionTasks].find((t) => t.id === id)
  function edit(task: DailyTask | CollectionTask, words: string) {
    const text = tidy(words)
    if (text === task.text || auth.currentUser?.uid !== uid) return
    store.editTask(task, text)
    const undoEdit = () => {
      const now = findTask(task.id)
      if (now?.text !== text) return false
      store.editTask(now, task.text)
    }
    show(`Edited “${text}”`, undoEdit, 'edit')
  }
  function editEveryday(task: EverydayTask, words: string) {
    const text = tidy(words)
    if (text !== task.text && auth.currentUser?.uid === uid)
      show(`Edited “${text}”`, change('everydayTasks', [{ id: task.id, text }]), 'edit')
  }

  // Dropped from one category into another, above a task or at the end.
  function recategorize(taskId: string, list: string, beforeId?: string) {
    const categoryId = list.slice(list.indexOf(':') + 1)
    const there = groups.find((g) => g.id === categoryId)?.tasks ?? []
    const at = beforeId ? there.findIndex((t) => t.id === beforeId) : -1
    const order = (at < 0 ? null : between(there[at - 1]?.order, there[at]!.order, 1))?.[0] ?? nextOrder(there)
    remember(change('everydayTasks', [{ id: taskId, categoryId: categoryId || undefined, order }]))
  }
  function dropCategory(category: Category) {
    show(`Removed “${category.name}”, kept its tasks`, store.removeCategory(category))
  }

  // The open task as it is now, with what's nested under it.
  function blockOf(task: DailyTask | CollectionTask): (DailyTask | CollectionTask)[] {
    const list: (DailyTask | CollectionTask)[] =
      'date' in task ? daily : (byCollection.get(task.collectionId) ?? tasksIn(UNFILED))
    const index = list.findIndex((t) => t.id === task.id)
    return index < 0 ? [task] : withNested(list, index)
  }

  function move(task: DailyTask | CollectionTask, target: store.Target, beforeId?: string) {
    const tasks = blockOf(task)
    const list = 'date' in target ? dailyFor(data.dailyTasks, target.date, today) : tasksIn(target.collectionId)
    store.moveTasks(tasks, target, list, beforeId)
    close()
    const name =
      'date' in target
        ? target.date <= addDays(today, 1)
          ? dayName(target.date, today).toLowerCase()
          : longDate(target.date, today)
        : collections.find((c) => c.id === target.collectionId)?.name
    const undoMove = () => {
      const now = new Map(tasks.flatMap(({ id }) => findTask(id) ?? []).map((t) => [t.id, t]))
      // Only what is still where this move put it.
      const here = tasks.filter(({ id }) => {
        const t = now.get(id)
        return (
          t &&
          ('date' in target
            ? 'date' in t && t.date === target.date
            : 'collectionId' in t && t.collectionId === target.collectionId)
        )
      })
      if (!here.length) return false
      store.putBack(here, now)
    }
    show(`Moved ${tasks.length > 1 ? `${tasks.length} tasks ` : ''}to ${name}`, undoMove, 'move')
  }

  function dropInto(taskId: string, list: string, beforeId?: string) {
    const task = [...data.dailyTasks, ...data.collectionTasks].find((t) => t.id === taskId)
    const [kind, value] = list.split(':') as [string, string]
    if (task) move(task, kind === 'day' ? { date: value } : { collectionId: value }, beforeId)
  }

  // Pasting a whole list can be undone in one tap.
  // Anything reworded or moved since then stays.
  const added = (items: NewTask[], { ids, undo }: ReturnType<typeof store.addDaily>, place: object = {}) => {
    if (items.length < 2) return
    const same = (id: string) => {
      const now = findTask(id) ?? latest.current.everydayTasks.find((t) => t.id === id)
      const then = { text: tidy(items[ids.indexOf(id)]!.text), ...place }
      return !!now && Object.entries(then).every(([k, v]) => (now as store.Patch)[k] === v)
    }
    show(`Added ${items.length} tasks`, () => {
      if (!ids.some(same)) return false
      undo((id) => !same(id))
    })
  }
  // Leaving a half-typed task adds it, but not once someone else is signed in.
  const mine = () => auth.currentUser?.uid === uid
  function addToDay(items: NewTask[], room?: Room) {
    if (!mine()) return []
    const made = store.addDaily(items, day, daily, room)
    added(items, made, { date: day })
    const date = items.length === 1 ? suggestDay(items[0]!.text, today) : null
    setSuggestion(date && date !== day ? { id: made.ids[0]!, date } : null)
    return made.ids
  }
  function addToCollection(id: string, items: NewTask[], room?: Room) {
    if (!mine()) return []
    const made = store.addCollectionTasks(items, id, tasksIn(id), room)
    added(items, made, { collectionId: id })
    return made.ids
  }
  function addToDaily(categoryId: string, items: NewTask[], room?: Room) {
    if (!mine()) return []
    const place = categoryId ? { categoryId } : {}
    const made = store.addEveryday(items, repeating, place, room)
    added(items, made, place)
    return made.ids
  }

  // Goes to where a task is, brings it out if it's folded away, and points it out.
  function reveal(task: DailyTask | CollectionTask | EverydayTask) {
    close()
    if ('date' in task) goDay(task.date)
    else if ('collectionId' in task) go(`collections/${byCollection.has(task.collectionId) ? task.collectionId : UNFILED}`)
    else setOpen({ sheet: 'everyday' })
    for (const kind of ['dailyTasks', 'collectionTasks'] as const)
      for (const t of data[kind]) if (t.folded?.includes(task.id)) store.setFolded(kind, t.id, [])
    setTimeout(() => {
      const row = document.querySelector(`[data-id="${task.id}"]`)
      row?.scrollIntoView({ block: 'center' })
      row?.animate([{ boxShadow: '0 0 0 3px var(--primary-1)' }, { boxShadow: '0 0 0 3px transparent' }], {
        duration: 1800,
        easing: 'ease-in',
      })
    }, 250)
  }

  const openMove = (task: DailyTask | CollectionTask) => setOpen({ sheet: 'move', task })
  // Whether a deleted task is around again, changed, because another device moved it.
  // Undo then leaves it be, rather than doubling it or bringing back older words.
  const cameBack = (task: DailyTask | CollectionTask) => {
    const now = findTask(task.id)
    return !!now && JSON.stringify(now) !== JSON.stringify(task)
  }
  const onDelete = (task: DailyTask | CollectionTask, done = false) => {
    const restore = store.deleteTask(task)
    show(`${done ? 'Done with' : 'Deleted'} “${task.text}”`, () => (cameBack(task) ? false : restore()))
  }

  const skip = (task: EverydayTask, date: string) =>
    show(`Skipped “${task.text}” for ${date === today ? 'today' : 'this day'}`, store.dismissEveryday(task.id, date))
  // Tasks with a number of times a week also count this one.
  function finish(task: EverydayTask) {
    const left = timesLeft(task, data.everydayDismissals, day)
    const rest = left === undefined ? 'for today' : left > 1 ? `for today, ${left - 1} left this week` : 'for this week'
    show(`Done with “${task.text}” ${rest}`, store.dismissEveryday(task.id, day, left !== undefined))
  }
  // A later day can't be done yet, only skipped. That is more likely a slip, so it asks first.
  const later = day > today
  const dismiss = (task: EverydayTask) => (later ? setOpen({ sheet: 'skip-daily', task, date: day }) : finish(task))
  const scheduled = scheduledFor(data.everydayTasks, data.everydayDismissals, day)
  const cleared = data.everydayDismissals.filter((d) => d.date === day && scheduled.some((t) => t.id === d.everydayTaskId))

  // Goes away by itself once the task is moved or deleted.
  // So does a day that has arrived.
  const suggested = suggestion && suggestion.date >= today && suggestion.date !== day && daily.find((t) => t.id === suggestion.id)
  // Answered from the keyboard, you're back where you were typing. A tap must not open a phone's keyboard.
  const backToAdding = (e: { detail: number }) => {
    if (!e.detail) document.querySelector<HTMLElement>('main .add textarea')?.focus()
  }
  function suggestKeys(e: KeyboardEvent<HTMLElement>) {
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
    const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!by && e.key !== 'Escape') return
    // Otherwise Left and Right would change the day.
    e.preventDefault()
    if (by) {
      const buttons = [...e.currentTarget.querySelectorAll('button')]
      buttons[buttons.indexOf(e.target as HTMLButtonElement) + by]?.focus()
    } else {
      setSuggestion(null)
      backToAdding({ detail: 0 })
    }
  }
  const dayCard = (
    <DropCard list={`day:${day}`}>
      <section className="everyday" aria-label="Daily" data-later={later || undefined}>
        <div className="everyday-head">
          <h2>Daily</h2>
          <div className="chips">
            {cleared.length > 0 && (
              <button
                className="chip"
                type="button"
                title="Bring back the daily tasks cleared from this day"
                aria-label="Reset daily tasks for this day"
                onClick={() => show('Daily tasks reset for this day', store.resetEveryday(cleared))}
              >
                <Icon name="reset" />
                Reset
              </button>
            )}
            <button className="chip" type="button" aria-label="Edit daily tasks" onClick={() => setOpen({ sheet: 'everyday' })}>
              <Icon name="pencil" />
              Edit
            </button>
          </div>
        </div>
        {everyday.length > 0 &&
          groupDaily(scheduled, data.dailyCategories).map((group) => {
            // A category stays put while its tasks are cleared, but only on days it has some.
            const left = group.tasks.filter((t) => everyday.includes(t))
            if (!group.tasks.length) return null
            return (
              <div key={group.id} className="group" role={group.id ? 'group' : undefined} aria-label={group.name || undefined}>
                {group.id && (
                  <h3>
                    {group.name}
                    {!left.length && <small>Finished</small>}
                  </h3>
                )}
                <ul className="tasks" style={depth(left)}>
                  {left.map((task) => {
                    const times = timesLeft(task, data.everydayDismissals, day)
                    const skippable = times !== undefined && !later
                    return (
                      <li className="row" key={task.id} style={level(task)}>
                        <Slide
                          asks={later}
                          starred={task.starred}
                          onLeft={() => dismiss(task)}
                          onRight={skippable ? () => skip(task, day) : undefined}
                          onKeyDown={rowKeys({ asks: later, onDelete: () => dismiss(task) })}
                        >
                          <TaskText text={task.text} note={times === undefined ? undefined : `${times} left`} />
                          {skippable && (
                            <DeleteButton icon="skip" label="Skip for today" text={task.text} onDelete={() => skip(task, day)} />
                          )}
                          <DeleteButton
                            icon={later ? 'skip' : undefined}
                            asks={later}
                            label={later ? 'Skip for this day' : 'Done for today'}
                            text={task.text}
                            onDelete={() => dismiss(task)}
                          />
                        </Slide>
                      </li>
                    )
                  })}
                </ul>
              </div>
            )
          })}
        {!everyday.length && scheduled.length > 0 && <p className="finished">All daily tasks finished</p>}
      </section>
      <section aria-label="Tasks">
        {/* Only once the daily ones are cleared too. A later day with nothing on it isn't finished, just empty. */}
        {!daily.length && !everyday.length && day === today && !waiting && <p className="finished">All tasks finished</p>}
        <TaskList
          list={`day:${day}`}
          tasks={daily}
          addLabel="Add a task"
          place={day === today ? 'today' : day}
          onAdd={addToDay}
          onFold={(task, folded) => store.setFolded('dailyTasks', task.id, folded)}
          onShift={(tasks, by) => shift('dailyTasks', tasks, by)}
          onReorder={(changes) => saveOrder('dailyTasks', changes)}
          onEdit={edit}
          onDelete={onDelete}
          onMove={openMove}
          onStar={(task) => star('dailyTasks', task)}
        />
        {suggestion && suggested && (
          <div className="suggest" role="group" aria-label="Move to another day?" onKeyDown={suggestKeys}>
            <p>
              Move “<span>{suggested.text}</span>” to another day?
            </p>
            <div className="choices">
              <button
                className="button"
                type="button"
                onClick={(e) => {
                  move(suggested, { date: suggestion.date })
                  backToAdding(e)
                }}
              >
                {dayLabel(suggestion.date, today)}
              </button>
              <button className="button quiet" type="button" onClick={() => openMove(suggested)}>
                Another day
              </button>
              <button
                className="button quiet"
                type="button"
                onClick={(e) => {
                  setSuggestion(null)
                  backToAdding(e)
                }}
              >
                Keep here
              </button>
            </div>
          </div>
        )}
      </section>
    </DropCard>
  )

  const collectionList = (id: string, addLabel: string) => (
    <TaskList
      list={`collection:${id}`}
      place={id}
      tasks={tasksIn(id)}
      addLabel={addLabel}
      onAdd={(items, room) => addToCollection(id, items, room)}
      onFold={(task, folded) => store.setFolded('collectionTasks', task.id, folded)}
      onShift={(tasks, by) => shift('collectionTasks', tasks, by)}
      onReorder={(changes) => saveOrder('collectionTasks', changes)}
      onEdit={edit}
      onDelete={onDelete}
      onMove={openMove}
      onStar={(task) => star('collectionTasks', task)}
    />
  )
  // Collapsing only hides the list here. Its own page always shows everything.
  const collectionCard = (id: string, name: string, collapsed?: boolean) => (
    <DropCard list={`collection:${id}`} disabled={id === UNFILED} label={name}>
      <h2 className={collapsed ? 'collapsed' : undefined}>
        {id !== UNFILED && (
          <button
            className="fold"
            type="button"
            aria-expanded={!collapsed}
            aria-label={`${collapsed ? 'Expand' : 'Collapse'}: ${name}`}
            onClick={() => store.setCollapsed(id, !collapsed)}
          >
            <Icon name="fold" />
          </button>
        )}
        <a className="name" href={`#/collections/${id}`}>
          {name}
        </a>
        {collapsed && tasksIn(id).length > 0 && <small title="Tasks hidden">{tasksIn(id).length}</small>}
      </h2>
      {!collapsed && collectionList(id, `Add to ${name}`)}
    </DropCard>
  )
  const collectionCards = (
    <>
      <Sortable
        list="cards"
        items={collections}
        label={(c) => c.name}
        onReorder={(changes) => saveOrder('collections', changes)}
        className="collections"
      >
        {(c, handle) => (
          <>
            {handle}
            {collectionCard(c.id, c.name, c.collapsed)}
          </>
        )}
      </Sortable>
      {tasksIn(UNFILED).length > 0 && <div className="collections unfiled">{collectionCard(UNFILED, 'UNFILED')}</div>}
    </>
  )
  const unlocked = open?.sheet === 'everyday' && !!open.unlocked
  const dailyRows = (group: { id: string; tasks: EverydayTask[] }) => (
    <TaskRows
      list={`daily:${group.id}`}
      tasks={group.tasks}
      onReorder={(changes) => saveOrder('everydayTasks', changes)}
      onInsert={(items, room) => addToDaily(group.id, items, room)}
      className="tasks repeating"
    >
      {(task, handle, onNext) => (
        <div
          className={task.starred ? 'slide starred' : 'slide'}
          onKeyDown={rowKeys({
            onStep: unlocked
              ? (by) => saveOrder('everydayTasks', stepOrder(group.tasks, group.tasks.indexOf(task), by))
              : undefined,
            onStar: unlocked ? () => star('everydayTasks', task) : undefined,
          })}
        >
          {handle}
          <TaskText
            text={task.text}
            onSave={unlocked ? (text) => editEveryday(task, text) : undefined}
            onNext={onNext}
            onDelete={() => setOpen({ sheet: 'remove-daily', task })}
            asks
          />
          {unlocked ? (
            <Schedule
              task={task}
              today={today}
              categories={categories}
              onCategory={(id) => remember(change('everydayTasks', [{ id: task.id, categoryId: id || undefined }]))}
              onChange={(repeat) => remember(change('everydayTasks', [{ id: task.id, ...repeat }]))}
            />
          ) : (
            <span className="when fixed">{repeatText(task, today)}</span>
          )}
          <span className="ends">
            <StarButton text={task.text} starred={task.starred} onStar={() => star('everydayTasks', task)} />
            <button
              className="link remove"
              type="button"
              aria-label={`Remove from daily: ${task.text}`}
              onClick={() => setOpen({ sheet: 'remove-daily', task })}
            >
              Remove
            </button>
          </span>
        </div>
      )}
    </TaskRows>
  )
  // Shown inside the everyday popup while it's open, since nothing behind a popup can be clicked.
  const toastArea = (
    <div className="toast-area" role="status">
      {/* Only the newest few, so clearing a long list doesn't cover it. Using one brings back the one before. */}
      {toasts.slice(-3).map((toast) => (
        <div className="toast" key={toast.id}>
          <span>{toast.text}</span>
          {toast.undo && (
            <button type="button" onClick={() => undo(toast.id)}>
              Undo
            </button>
          )}
        </div>
      ))}
    </div>
  )

  return (
    <>
      <header>
        <a className="wordmark" href="#/">
          <Icon name="logo" />
          Poof
        </a>
        <nav>
          <a href="#/" aria-current={route.page === 'home' ? 'page' : undefined}>
            Home
          </a>
          <a href="#/day" aria-current={route.page === 'day' ? 'page' : undefined}>
            Days
          </a>
          <a href="#/collections" aria-current={route.page.startsWith('collection') ? 'page' : undefined}>
            Collections
          </a>
        </nav>
        <SyncStatus />
        <PullToReload />
        <div className="tools">
          <button className="round" type="button" title="Search" aria-label="Search" onClick={() => setOpen({ sheet: 'search' })}>
            <Icon name="search" />
          </button>
          <button
            className="round"
            type="button"
            title="Settings"
            aria-label="Settings"
            onClick={() => setOpen({ sheet: 'settings' })}
          >
            <Icon name="cog" />
          </button>
        </div>
      </header>

      {waiting && (
        <p className="notice" role="status">
          Can’t reach your tasks yet. They’ll appear here once you’re connected.
        </p>
      )}

      <DragArea onDropInto={dropInto}>
        {route.page === 'home' && (
          <main key="home">
            <div className="title">
              <div>
                <h1>Today</h1>
                <p className="lead">{longDate(today, today)}</p>
              </div>
            </div>
            <div className="hugo">
              <img src="/images/hugo.webp" width="313" height="400" alt="" />
              {dayCard}
            </div>
            <h2 className="divider">Collections</h2>
            {collectionCards}
            <div className="new-collection">
              <AddForm
                label="New collection"
                place="collections"
                icon="plus"
                onAdd={(items) =>
                  store.addCollections(
                    items.map((t) => t.text),
                    collections,
                  )
                }
              />
            </div>
          </main>
        )}

        {route.page === 'day' && (
          <main>
            <Week day={day} today={today} busy={busyDays} onPick={goDay} />
            {/* The key stays put at midnight, so half-typed text survives. */}
            <div className="page" key={day === today ? 'today' : day}>
              <div className="title">
                <div>
                  <h1>{dayName(day, today)}</h1>
                  <p className="lead">{longDate(day, today)}</p>
                </div>
                <div className="day-nav">
                  {day !== today && (
                    <button className="button" type="button" onClick={() => goDay(today)}>
                      Today
                    </button>
                  )}
                  <button
                    className="round solid"
                    type="button"
                    aria-label="Pick a day"
                    onClick={() => setOpen({ sheet: 'pick-day' })}
                  >
                    <Icon name="calendar" />
                  </button>
                </div>
              </div>
              <div className="hugo middle">
                <img src="/images/hugo.webp" width="313" height="400" alt="" />
                {dayCard}
              </div>
            </div>
          </main>
        )}

        {route.page === 'collections' && (
          <main>
            <div className="title">
              <h1>Collections</h1>
            </div>
            <div className="hugo boxes">
              <img src="/images/hugo.webp" width="313" height="400" alt="" />
              {collectionCards}
              <div className="new-collection">
                <AddForm
                  label="New collection"
                  place="collections"
                  icon="plus"
                  onAdd={(items) =>
                    store.addCollections(
                      items.map((t) => t.text),
                      collections,
                    )
                  }
                />
              </div>
            </div>
          </main>
        )}

        {route.page === 'collection' && (
          <main key={collectionId}>
            <a className="back" href="#/collections">
              <Icon name="left" />
              Collections
            </a>
            {current || collectionId === UNFILED ? (
              <>
                <CollectionTitle
                  name={current?.name ?? 'UNFILED'}
                  onRename={current && ((name) => remember(change('collections', [{ id: current.id, name }])))}
                  onDelete={current && (() => setOpen({ sheet: 'delete-collection', collection: current }))}
                />
                <DropCard list={`collection:${collectionId}`} label="Tasks">
                  {collectionList(collectionId, 'Add a task')}
                </DropCard>
              </>
            ) : (
              <p className="lead">This collection was deleted.</p>
            )}
          </main>
        )}
      </DragArea>

      {open?.sheet === 'settings' && (
        <Sheet title="Settings" onClose={close}>
          <div className="settings">
            <button type="button" onClick={() => void saveFile(`poof-${today}.txt`, backupText(data, today))}>
              <Icon name="download" />
              Download backup
            </button>
            <button
              type="button"
              disabled={reloading}
              onClick={() => {
                setReloading(true)
                void reload()
              }}
            >
              <Icon name="reload" />
              {reloading ? 'Reloading…' : 'Reload Poof'}
            </button>
            <button className="keys" type="button" onClick={() => setOpen({ sheet: 'shortcuts' })}>
              <Icon name="keys" />
              Shortcuts
            </button>
            <button type="button" onClick={() => void store.signOut()}>
              <Icon name="leave" />
              Sign out
            </button>
          </div>
          <Unsynced />
        </Sheet>
      )}
      {open?.sheet === 'move' && (
        <MoveSheet
          task={blockOf(open.task)[0]!}
          onShift={(by) => shift('date' in open.task ? 'dailyTasks' : 'collectionTasks', blockOf(open.task), by)}
          onStar={() => star('date' in open.task ? 'dailyTasks' : 'collectionTasks', blockOf(open.task)[0]!)}
          today={today}
          collections={collections}
          onMove={(target) => move(open.task, target)}
          onDelete={() => {
            close()
            // As it is now: it may have been indented since the popup opened.
            onDelete(blockOf(open.task)[0]!)
          }}
          onClose={close}
        />
      )}
      {open?.sheet === 'search' && (
        <Sheet title="Search" onClose={close} wide>
          <Search data={data} collections={collections} today={today} onPick={reveal} />
        </Sheet>
      )}
      {open?.sheet === 'shortcuts' && (
        <Sheet title="Shortcuts" onClose={close}>
          <dl className="shortcuts">
            {SHORTCUTS.map(([key, what]) => (
              <div key={key}>
                <dt>{key}</dt>
                <dd>{what}</dd>
              </div>
            ))}
          </dl>
        </Sheet>
      )}
      {open?.sheet === 'pick-day' && (
        <Sheet title="Pick a day" onClose={close}>
          <Calendar
            today={today}
            selected={day}
            onPick={(d) => {
              close()
              goDay(d)
            }}
          />
        </Sheet>
      )}
      {open?.sheet === 'everyday' && (
        <Sheet
          title="Daily"
          onClose={close}
          wide
          action={
            <button
              className="round lock"
              type="button"
              title={unlocked ? 'Lock' : 'Unlock to edit'}
              aria-label={unlocked ? 'Lock daily tasks' : 'Unlock daily tasks'}
              onClick={() => {
                // Phones can leave the cursor in place here. Leaving the task saves it.
                const field = document.activeElement
                if (field instanceof HTMLTextAreaElement) field.blur()
                setOpen({ sheet: 'everyday', unlocked: !unlocked })
              }}
            >
              <Icon name={unlocked ? 'unlock' : 'lock'} />
            </button>
          }
        >
          <p className="sheet-text">
            These come back on their own. {unlocked ? 'Tap a schedule to change it.' : 'Tap the lock to add or change them.'}
          </p>
          <div className="new-daily">
            <AddForm label="Add a daily task" place="daily" locked={!unlocked} onAdd={(items) => addToDaily(addTo, items)} />
            {categories.length > 0 && (
              <label className={unlocked ? 'add-to' : 'add-to shut'}>
                Add to
                <CategoryMenu
                  label="Category for new tasks"
                  value={addTo}
                  categories={categories}
                  disabled={!unlocked}
                  onChange={setPicked}
                />
              </label>
            )}
          </div>
          <div className={unlocked ? undefined : 'locked'}>
            <DragArea onDropInto={recategorize}>
              {/* Stays when empty, so a task can be dragged back out of its category. */}
              {(groups[0]!.tasks.length > 0 || (unlocked && categories.length > 0)) && (
                <DailyGroup id="">
                  {groups[0]!.tasks.length ? dailyRows(groups[0]!) : <p className="uncategorized">Drag here for no category</p>}
                </DailyGroup>
              )}
              <Sortable
                list="cards"
                items={categories}
                label={(c) => c.name}
                onReorder={(changes) => saveOrder('dailyCategories', changes)}
                className="categories"
              >
                {(category, handle) => {
                  const group = groups.find((g) => g.id === category.id)!
                  return (
                    <DailyGroup id={category.id} name={category.name}>
                      <div className="category-head">
                        {handle}
                        <TaskText
                          text={category.name}
                          label="Edit category"
                          onSave={
                            unlocked
                              ? (name) => {
                                  if (capital(name) !== category.name && auth.currentUser?.uid === uid)
                                    remember(change('dailyCategories', [{ id: category.id, name: capital(name) }]))
                                }
                              : undefined
                          }
                        />
                        <button
                          className="link remove"
                          type="button"
                          aria-label={`Remove category: ${category.name}`}
                          onClick={() => dropCategory(category)}
                        >
                          Remove category
                        </button>
                      </div>
                      {group.tasks.length ? dailyRows(group) : <p className="empty">No tasks yet</p>}
                    </DailyGroup>
                  )
                }}
              </Sortable>
            </DragArea>
          </div>
          <div className="new-category">
            <AddForm
              label={unlocked ? 'New category' : 'Add a category'}
              place="categories"
              icon="plus"
              locked={!unlocked}
              onAdd={(items) =>
                store.addCategories(
                  items.map((t) => t.text),
                  categories,
                )
              }
            />
          </div>
          {toastArea}
        </Sheet>
      )}
      {open?.sheet === 'remove-daily' && (
        <Sheet title="Remove daily task?" onClose={() => setOpen({ sheet: 'everyday', unlocked: true })}>
          <p className="sheet-text">“{open.task.text}” will stop coming back.</p>
          <div className="choices">
            <button
              className="button"
              type="button"
              onClick={() => {
                show(`Removed “${open.task.text}”`, store.removeEveryday(open.task))
                setOpen({ sheet: 'everyday', unlocked: true })
              }}
            >
              Remove task
            </button>
            <button className="button quiet" type="button" onClick={() => setOpen({ sheet: 'everyday', unlocked: true })}>
              Keep it
            </button>
          </div>
        </Sheet>
      )}
      {open?.sheet === 'skip-daily' && (
        <Sheet title="Skip for this day?" onClose={close}>
          <p className="sheet-text">
            “{open.task.text}” will be gone from {dayLabel(open.date, today).replace('Tom', 'tom')} only.
          </p>
          <div className="choices">
            <button
              className="button"
              type="button"
              onClick={() => {
                skip(open.task, open.date)
                close()
              }}
            >
              Skip task
            </button>
            <button className="button quiet" type="button" onClick={close}>
              Keep it
            </button>
          </div>
        </Sheet>
      )}
      {open?.sheet === 'delete-collection' && (
        <Sheet title="Delete collection?" onClose={close}>
          <p className="sheet-text">{describeLoss(open.collection.name, tasksIn(open.collection.id).length)}</p>
          <div className="choices">
            <button
              className="button"
              type="button"
              onClick={() => {
                const { name, id } = open.collection
                const tasks = tasksIn(id)
                const restore = store.deleteCollection(open.collection, tasks)
                show(`Deleted “${name}”`, () => restore((taskId) => tasks.some((t) => t.id === taskId && cameBack(t))))
                close()
                go('collections')
              }}
            >
              Delete collection
            </button>
            <button className="button quiet" type="button" onClick={close}>
              Keep it
            </button>
          </div>
        </Sheet>
      )}

      {open?.sheet !== 'everyday' && toastArea}
    </>
  )
}

// How far to swipe before the week changes.
const TURN = 50

function Week({ day, today, busy, onPick }: { day: string; today: string; busy: Set<string>; onPick: (day: string) => void }) {
  const week = weekOf(day)
  const first = week[0]! <= today
  const turn = (by: 1 | -1) => onPick(addDays(week[0]!, by * 7))
  // On touch screens the days slide with the finger: left for the next week, right for the one before.
  const days = useRef<HTMLDivElement>(null)
  const settling = useRef<Animation>(null)
  const place = (x: number) => {
    // There's no going back past this week, so it only gives a little.
    days.current!.style.translate = x ? `${x > 0 && first ? x / 5 : x}px` : ''
  }
  const slide = useSwipe(
    (dx) => {
      settling.current?.cancel()
      settling.current = null
      days.current!.parentElement!.toggleAttribute('data-swiping', true)
      place(dx)
    },
    (dx) => {
      const el = days.current!
      const from = getComputedStyle(el).translate
      place(0)
      const by = dx <= -TURN ? 1 : dx >= TURN && !first ? -1 : 0
      if (by) turn(by)
      // The new week follows in from the side it was on.
      const start = by ? `${by * el.offsetWidth}px` : from
      const still = matchMedia('(prefers-reduced-motion: reduce)').matches
      const back = el.animate({ translate: [start, '0px'] }, { duration: still ? 0 : 250, easing: 'cubic-bezier(.2, .9, .3, 1)' })
      settling.current = back
      back.onfinish = () => el.parentElement?.removeAttribute('data-swiping')
    },
  )
  return (
    <div className="week">
      <button className="round" type="button" aria-label="Previous week" disabled={first} onClick={() => turn(-1)}>
        <Icon name="left" />
      </button>
      <div className="week-view" {...slide}>
        <div ref={days} className="week-days" role="group" aria-label="Days of the week">
          {week.map((d) => (
            <DayBox key={d} day={d} today={today} current={d === day} busy={busy.has(d)} onPick={onPick} />
          ))}
        </div>
      </div>
      <button className="round" type="button" aria-label="Next week" onClick={() => turn(1)}>
        <Icon name="right" />
      </button>
    </div>
  )
}

function DayBox(props: { day: string; today: string; current: boolean; busy: boolean; onPick: (day: string) => void }) {
  const { day, today, current, busy } = props
  const { ref, over } = useDropZone('day', `day:${day}`, day < today)
  const date = parseKey(day)
  const label = date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
  return (
    <button
      ref={ref}
      type="button"
      className={`${day === today ? 'is-today' : ''}${busy ? ' busy' : ''}${over ? ' drop' : ''}`}
      aria-current={current ? 'date' : undefined}
      aria-label={busy ? `${label}, has tasks` : label}
      disabled={day < today}
      onClick={() => props.onPick(day)}
    >
      <span>{date.toLocaleDateString('en-US', { weekday: 'short' })}</span>
      <strong>{date.getDate()}</strong>
    </button>
  )
}

const SHORTCUTS = [
  ['N', 'New task'],
  ['T', 'Today'],
  ['↑ ↓', 'Previous or next task'],
  ['Enter', 'Edit the task, or just start typing'],
  ['↓, then ← →', 'Choose a suggested day, right after adding a task'],
  ['Enter, at the start', 'New task above'],
  ['Enter, at the end', 'New task below'],
  ['Delete', 'Delete the task, or check off a daily one'],
  ['⌥M', 'Move the task'],
  ['⌥S', 'Star the task'],
  ['Tab', 'Indent the task'],
  ['Shift Tab', 'Outdent the task'],
  ['⌥↑ ⌥↓', 'Reorder the task'],
  ['⌘Z', 'Undo'],
  ['← →', 'Previous or next day, on Days'],
  ['/ or ⌘K', 'Search'],
  ['Esc', 'Leave the task, for N, T, / and ?'],
  ['?', 'Show this list'],
]

type Found = DailyTask | CollectionTask | EverydayTask

function Search(props: { data: store.Data; collections: Collection[]; today: string; onPick: (task: Found) => void }) {
  const { data, today } = props
  const [query, setQuery] = useState('')
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const all: Found[] = [
    ...dailyFirst(data.dailyTasks),
    ...[...data.everydayTasks].sort(byOrder),
    ...[...data.collectionTasks].sort(byOrder),
  ]
  const found = words.length ? all.filter((t) => words.every((w) => t.text.toLowerCase().includes(w))) : []
  const where = (t: Found) =>
    'date' in t
      ? t.date <= addDays(today, 1)
        ? dayName(t.date < today ? today : t.date, today)
        : longDate(t.date, today)
      : 'collectionId' in t
        ? (props.collections.find((c) => c.id === t.collectionId)?.name ?? 'UNFILED')
        : ['Daily', data.dailyCategories.find((c) => c.id === t.categoryId)?.name].filter(Boolean).join(', ')
  return (
    <>
      <form
        className="add"
        onSubmit={(e) => {
          e.preventDefault()
          if (found[0]) props.onPick(found[0])
        }}
      >
        <input
          data-focus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Find a task"
          aria-label="Find a task"
          enterKeyHint="search"
          autoComplete="off"
        />
      </form>
      <ul className="found" aria-label="Results">
        {found.slice(0, 50).map((t) => (
          <li key={t.id}>
            <button type="button" onClick={() => props.onPick(t)}>
              <span>{t.text}</span>
              <small>{where(t)}</small>
            </button>
          </li>
        ))}
      </ul>
      {words.length > 0 && !found.length && <p>No tasks match.</p>}
      {found.length > 50 && <p>Showing the first 50. Add a word to narrow it down.</p>}
    </>
  )
}

const dailyFirst = (tasks: DailyTask[]) => [...tasks].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : byOrder(a, b)))

// Phones get the share sheet (Save to Files, AirDrop); computers get a download.
async function saveFile(name: string, text: string) {
  const file = new File([text], name, { type: 'text/plain' })
  if (matchMedia('(hover: none)').matches && navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file] }).catch(() => {})
    return
  }
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
}

function DailyGroup({ id, name, children }: { id: string; name?: string; children: ReactNode }) {
  const { ref, over } = useDropZone('list', `daily:${id}`)
  return (
    <section ref={ref} className={over ? 'category drop' : 'category'} aria-label={name ?? 'No category'}>
      {children}
    </section>
  )
}

function CategoryMenu(props: {
  label: string
  value: string
  categories: Category[]
  disabled?: boolean
  onChange: (id: string) => void
}) {
  return (
    <select
      aria-label={props.label}
      value={props.value}
      disabled={props.disabled}
      onChange={(e) => props.onChange(e.target.value)}
    >
      <option value="">No category</option>
      {props.categories.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </select>
  )
}

const repeatText = (task: EverydayTask, today: string) => describeRepeat(task) + (task.end && task.end < today ? ' (ended)' : '')

function Schedule(props: {
  task: EverydayTask
  today: string
  categories: Category[]
  onCategory: (id: string) => void
  onChange: (repeat: Repeat) => void
}) {
  const { task, today, categories, onChange } = props
  const [open, setOpen] = useState(false)
  const [calendar, setCalendar] = useState(false)
  // The first of the two dates, until the second is picked. Nothing is saved before then.
  const [first, setFirst] = useState<string | null>(null)
  const [pointed, setPointed] = useState<string | null>(null)
  const { text, start, end } = task
  const days = daysOf(task)
  // Either date can come first.
  const pair = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a])

  function pick(date: string) {
    setPointed(null)
    if (!first) return setFirst(date)
    const [from, to] = pair(first, date)
    setFirst(null)
    onChange({ start: from, end: to })
  }

  return (
    <>
      <button
        className="link when"
        type="button"
        aria-expanded={open}
        aria-label={`When: ${text}`}
        onClick={() => setOpen(!open)}
      >
        {repeatText(task, today)}
        <Icon name="fold" />
      </button>
      {open && (
        <div className="schedule">
          <span className="weekdays" role="group" aria-label={`Days for ${text}`}>
            {WEEK.map((d) => (
              <button
                key={d}
                type="button"
                title={WEEKDAYS[d]}
                aria-label={WEEKDAYS[d]}
                aria-pressed={days.includes(d)}
                onClick={() => {
                  const next = toggleDay(task, d)
                  if (next !== days) onChange({ days: next })
                }}
              >
                {WEEKDAYS[d]![0]}
              </button>
            ))}
          </span>
          {days.length > 1 && (
            <div className="range">
              <select
                aria-label={`How often: ${text}`}
                value={timesOf(task) ?? ''}
                onChange={(e) => onChange({ times: Number(e.target.value) || undefined })}
              >
                <option value="">{days.length === 7 ? 'Every day' : 'All of these days'}</option>
                {days.slice(1).map((_, i) => (
                  <option key={i} value={i + 1}>
                    {describeTimes(i + 1)}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="range">
            <select
              aria-label={`How long: ${text}`}
              value={start && end ? 'range' : 'always'}
              onChange={(e) => {
                setFirst(null)
                setCalendar(e.target.value === 'range')
                onChange(
                  e.target.value === 'range' ? { start: today, end: addDays(today, 6) } : { start: undefined, end: undefined },
                )
              }}
            >
              <option value="always">Always</option>
              <option value="range">Between dates</option>
            </select>
            {start && end && (
              <button
                type="button"
                className="date"
                aria-label={`Dates: ${text}`}
                aria-expanded={calendar}
                onClick={() => {
                  setFirst(null)
                  setCalendar(!calendar)
                }}
              >
                {first ? `${shortDate(first)} to …` : `${shortDate(start)} to ${shortDate(end)}`}
              </button>
            )}
          </div>
          {categories.length > 0 && (
            <div className="range">
              <CategoryMenu
                label={`Category: ${text}`}
                value={categories.some((c) => c.id === task.categoryId) ? task.categoryId! : ''}
                categories={categories}
                onChange={props.onCategory}
              />
            </div>
          )}
          {calendar && start && end && (
            <div>
              <p className="hint" role="status">
                {first ? 'Now pick the last day' : 'Pick the first day, then the last'}
              </p>
              <Calendar
                today={today}
                range={first ? pair(first, pointed ?? first) : [start, end]}
                onPick={pick}
                onPoint={first ? setPointed : undefined}
              />
            </div>
          )}
        </div>
      )}
    </>
  )
}

const dayLabel = (date: string, today: string) =>
  date <= addDays(today, 1)
    ? dayName(date, today)
    : parseKey(date).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })

function describeLoss(name: string, count: number) {
  if (!count) return `“${name}” is empty.`
  return `“${name}” and its ${count === 1 ? 'task' : `${count} tasks`} will be deleted on all your devices.`
}

// Signing out keeps unsynced changes on this device (see signOut), so say so.
function Unsynced() {
  const online = useOnline()
  const pending = store.usePending()
  if (online || !pending) return null
  return (
    <p className="sheet-text">Some changes haven’t synced. If you sign out now, they’ll sync the next time you sign in here.</p>
  )
}

// Being offline is spelled out in the header. Syncing is a small wheel in the corner of the screen.
function SyncStatus() {
  const online = useOnline()
  const pending = store.usePending()
  const syncing = online && pending
  // Most syncs take a blink, so the wheel stays long enough to be seen.
  const [wheel, setWheel] = useState(syncing)
  useEffect(() => {
    if (syncing) return setWheel(true)
    const timer = setTimeout(setWheel, online ? 700 : 0, false)
    return () => clearTimeout(timer)
  }, [syncing, online])
  return (
    <>
      <span className="sync" role="status" data-pending={pending || undefined}>
        {!online && <span className="offline">{pending ? 'Offline, will sync' : 'Offline'}</span>}
      </span>
      {wheel && <span className="syncing" role="img" aria-label="Syncing" title="Syncing" />}
    </>
  )
}

function CollectionTitle({
  name,
  onRename,
  onDelete,
}: {
  name: string
  onRename?: (name: string) => void
  onDelete?: () => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const from = useRef('')
  function save() {
    // Compared with the name when renaming began: it may have changed elsewhere since.
    if (draft && hasWords(draft) && title(draft) !== from.current) onRename!(title(draft))
    setDraft(null)
  }
  if (draft !== null) {
    return (
      <form
        className="title"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <input
          className="rename"
          aria-label="Collection name"
          {...SPELLING}
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && setDraft(null)}
        />
        <div className="day-nav">
          <button className="button" type="submit">
            Save
          </button>
          <button className="button quiet" type="button" onClick={() => setDraft(null)}>
            Cancel
          </button>
        </div>
      </form>
    )
  }
  return (
    <div className="title">
      <h1>{name}</h1>
      <div className="day-nav">
        {onRename && (
          <button
            className="button quiet"
            type="button"
            onClick={() => {
              from.current = name
              setDraft(name)
            }}
          >
            Rename
          </button>
        )}
        {onDelete && (
          <button className="button quiet" type="button" onClick={onDelete}>
            Delete
          </button>
        )}
      </div>
    </div>
  )
}

function MoveSheet(props: {
  task: DailyTask | CollectionTask
  today: string
  collections: Collection[]
  onMove: (target: store.Target) => void
  onShift: (by: 1 | -1) => void
  onStar: () => void
  onDelete: () => void
  onClose: () => void
}) {
  const { task, today, onMove } = props
  const [calendar, setCalendar] = useState(false)
  const from = 'date' in task ? (task.date < today ? today : task.date) : null
  const tomorrow = addDays(today, 1)
  const others = props.collections.filter((c) => !('collectionId' in task) || c.id !== task.collectionId)
  return (
    <Sheet title="Move to" onClose={props.onClose}>
      <p className={task.starred ? 'sheet-text starred' : 'sheet-text'}>{task.text}</p>
      <div className="sheet-indent">
        <h3>Star</h3>
        <StarButton text={task.text} starred={task.starred} onStar={props.onStar} />
      </div>
      <div className="sheet-indent">
        <h3>Indentation</h3>
        <IndentButtons text={task.text} indent={task.indent ?? 0} onShift={props.onShift} />
      </div>
      <div className="choices">
        {from !== today && (
          <button className="button" type="button" onClick={() => onMove({ date: today })}>
            Today
          </button>
        )}
        {from !== tomorrow && (
          <button className="button" type="button" onClick={() => onMove({ date: tomorrow })}>
            Tomorrow
          </button>
        )}
        {!calendar && (
          <button className="button quiet" type="button" onClick={() => setCalendar(true)}>
            Another day
          </button>
        )}
      </div>
      {calendar && (
        <Calendar
          today={today}
          selected={from ?? undefined}
          onPick={(date) => (date === from ? props.onClose() : onMove({ date }))}
        />
      )}
      {others.length > 0 && (
        <>
          <h3>Collections</h3>
          <div className="choices">
            {others.map((c) => (
              <button key={c.id} className="button quiet" type="button" onClick={() => onMove({ collectionId: c.id })}>
                {c.name}
              </button>
            ))}
          </div>
        </>
      )}
      <button className="link sheet-delete" type="button" onClick={props.onDelete}>
        Delete this task
      </button>
    </Sheet>
  )
}
