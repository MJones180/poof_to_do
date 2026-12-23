import { onAuthStateChanged, sendPasswordResetEmail, signInWithEmailAndPassword, type User } from 'firebase/auth'
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import * as store from './data'
import { auth } from './firebase'
import { useOnline, useRoute, useToday } from './hooks'
import {
  addDays,
  byOrder,
  dailyFor,
  dayName,
  daysOf,
  everydayFor,
  longDate,
  parseKey,
  staleDismissals,
  toggleDay,
  WEEK,
  weekOf,
  withNested,
  type Collection,
  type CollectionTask,
  type DailyTask,
  type EverydayTask,
} from './logic'
import { AddForm, DeleteButton, depth, IndentButtons, level, Sortable, TaskList, TaskText } from './TaskList'
import { Calendar, Icon, isDoubleTap, poof, Sheet } from './ui'

export function App() {
  const [user, setUser] = useState<User | null>()
  useEffect(() => onAuthStateChanged(auth, setUser), [])
  if (user === undefined) return null
  return user ? <Main uid={user.uid} /> : <SignIn />
}

function SignIn() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  async function run(action: () => Promise<unknown>, success = '') {
    setBusy(true)
    setMessage('')
    try {
      await action()
      setMessage(success)
    } catch (error) {
      const code = (error as { code?: string }).code
      setMessage(
        code === 'auth/network-request-failed'
          ? 'You’re offline. Connect once to sign in.'
          : code === 'auth/too-many-requests'
            ? 'Too many tries. Wait a few minutes and try again.'
            : 'That email and password don’t match.',
      )
    }
    setBusy(false)
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    void run(() => signInWithEmailAndPassword(auth, email, password))
  }

  return (
    <main className="signin">
      <h1>Poof</h1>
      <form onSubmit={submit}>
        <label>
          Email
          <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          Password
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <button className="button" disabled={busy}>
          Sign in
        </button>
        <button
          className="link"
          type="button"
          disabled={busy}
          onClick={() =>
            email
              ? void run(() => sendPasswordResetEmail(auth, email), 'Check your email for a reset link.')
              : setMessage('Type your email first.')
          }
        >
          Forgot password?
        </button>
      </form>
      <p className="message" role="status">
        {message}
      </p>
    </main>
  )
}

type Toast = { text: string; undo?: () => void; id: string }
type Open =
  | { sheet: 'move'; task: DailyTask | CollectionTask }
  | { sheet: 'pick-day' }
  | { sheet: 'everyday' }
  | { sheet: 'delete-collection'; collection: Collection }

// Tasks whose collection was deleted on another device show up here instead of vanishing.
const UNFILED = 'unfiled'
const NONE: CollectionTask[] = []

function Main({ uid }: { uid: string }) {
  const { data, ready, denied } = store.useData(uid)
  const today = useToday()
  const [route, go] = useRoute()
  const [open, setOpen] = useState<Open | null>(null)
  const [toasts, setToasts] = useState<Toast[]>([])
  const failed = store.useFailedWrites()

  // Every deletion keeps its own Undo for the full 5 seconds.
  const hide = useCallback((id: string) => setToasts((all) => all.filter((t) => t.id !== id)), [])
  const show = useCallback(
    (text: string, undo?: () => void) => {
      const id = crypto.randomUUID()
      setToasts((all) => [...all.filter((t) => t.undo), { text, undo, id }])
      setTimeout(hide, 5000, id)
    },
    [hide],
  )
  useEffect(() => {
    if (failed) show('A change couldn’t be saved')
  }, [failed, show])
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

  if (denied) {
    return (
      <main className="signin">
        <h1>Poof</h1>
        <p>This account can’t use this app.</p>
        <button className="button" type="button" onClick={() => void store.signOut()}>
          Sign out
        </button>
      </main>
    )
  }
  if (!ready) return null

  const close = () => setOpen(null)
  const goDay = (d: string) => go(d > today ? `day/${d}` : 'day')

  // The open task as it is now, with what's nested under it.
  function blockOf(task: DailyTask | CollectionTask): (DailyTask | CollectionTask)[] {
    const list: (DailyTask | CollectionTask)[] =
      'date' in task ? daily : (byCollection.get(task.collectionId) ?? tasksIn(UNFILED))
    const index = list.findIndex((t) => t.id === task.id)
    return index < 0 ? [task] : withNested(list, index)
  }

  function move(task: DailyTask | CollectionTask, target: store.Target) {
    const tasks = blockOf(task)
    const list = 'date' in target ? dailyFor(data.dailyTasks, target.date, today) : tasksIn(target.collectionId)
    store.moveTasks(tasks, target, list)
    close()
    const name =
      'date' in target
        ? target.date <= addDays(today, 1)
          ? dayName(target.date, today).toLowerCase()
          : longDate(target.date, today)
        : collections.find((c) => c.id === target.collectionId)?.name
    show(`Moved ${tasks.length > 1 ? `${tasks.length} tasks ` : ''}to ${name}`)
  }

  const openMove = (task: DailyTask | CollectionTask) => setOpen({ sheet: 'move', task })
  const onDelete = (task: DailyTask | CollectionTask) => show(`Deleted “${task.text}”`, store.deleteTask(task))

  const dayCard = (
    <div className="card">
      <section className="everyday" aria-label="Every day">
        <div className="everyday-head">
          <h2>Every day</h2>
          <button className="link" type="button" aria-label="Edit everyday tasks" onClick={() => setOpen({ sheet: 'everyday' })}>
            Edit
          </button>
        </div>
        {everyday.length > 0 && (
          <ul className="tasks" style={depth(everyday)}>
            {everyday.map((task) => (
              <li className="row" key={task.id} style={level(task)}>
                <TaskText text={task.text} onSave={(text) => store.editEveryday(task.id, text)} />
                <DeleteButton
                  label="Delete for this day"
                  text={task.text}
                  onDelete={() => show(`Deleted “${task.text}” for this day`, store.dismissEveryday(task.id, day))}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-label="Tasks">
        <TaskList
          tasks={daily}
          addLabel="Add a task"
          onAdd={(text, indent) => store.addDaily(text, indent, day, daily)}
          onShift={(tasks, by) => store.shiftIndent('dailyTasks', tasks, by)}
          onReorder={(changes) => store.saveOrder('dailyTasks', changes)}
          onEdit={store.editTask}
          onDelete={onDelete}
          onMove={openMove}
        />
      </section>
    </div>
  )

  const collectionList = (id: string, addLabel: string) => (
    <TaskList
      tasks={tasksIn(id)}
      addLabel={addLabel}
      onAdd={(text, indent) => store.addCollectionTask(text, indent, id, tasksIn(id))}
      onShift={(tasks, by) => store.shiftIndent('collectionTasks', tasks, by)}
      onReorder={(changes) => store.saveOrder('collectionTasks', changes)}
      onEdit={store.editTask}
      onDelete={onDelete}
      onMove={openMove}
    />
  )
  const collectionCard = (id: string, name: string) => (
    <section className="card" aria-label={name}>
      <h2>
        <a className="name" href={`#/collections/${id}`}>
          {name}
        </a>
      </h2>
      {collectionList(id, `Add to ${name}`)}
    </section>
  )
  const collectionCards = (
    <>
      <Sortable
        items={collections}
        label={(c) => c.name}
        onReorder={(changes) => store.saveOrder('collections', changes)}
        className="collections"
        grid
      >
        {(c) => collectionCard(c.id, c.name)}
      </Sortable>
      {tasksIn(UNFILED).length > 0 && <div className="collections unfiled">{collectionCard(UNFILED, 'Unfiled')}</div>}
    </>
  )
  // Shown inside the everyday popup while it's open, since nothing behind a popup can be clicked.
  const toastArea = (
    <div className="toast-area" role="status">
      {toasts.map((toast) => (
        <div className="toast" key={toast.id}>
          <span>{toast.text}</span>
          {toast.undo && (
            <button
              type="button"
              onClick={() => {
                toast.undo!()
                hide(toast.id)
              }}
            >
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
      </header>

      {route.page === 'home' && (
        <main key="home">
          <div className="title">
            <div>
              <h1>Today</h1>
              <p className="lead">{longDate(today, today)}</p>
            </div>
          </div>
          {dayCard}
          <h2 className="divider">Collections</h2>
          {collectionCards}
          <div className="new-collection">
            <AddForm label="New collection" onAdd={(name) => store.addCollection(name, collections)} />
          </div>
        </main>
      )}

      {route.page === 'day' && (
        <main>
          <Week day={day} today={today} onPick={goDay} />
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
            {dayCard}
          </div>
        </main>
      )}

      {route.page === 'collections' && (
        <main>
          <div className="title">
            <h1>Collections</h1>
          </div>
          {collectionCards}
          <div className="new-collection">
            <AddForm label="New collection" onAdd={(name) => store.addCollection(name, collections)} />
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
                name={current?.name ?? 'Unfiled'}
                onRename={current && ((name) => store.renameCollection(current.id, name))}
                onDelete={current && (() => setOpen({ sheet: 'delete-collection', collection: current }))}
              />
              <section className="card" aria-label="Tasks">
                {collectionList(collectionId, 'Add a task')}
              </section>
            </>
          ) : (
            <p className="lead">This collection was deleted.</p>
          )}
        </main>
      )}

      <footer>
        <button className="link" type="button" onClick={() => void store.signOut()}>
          Sign out
        </button>
      </footer>

      {open?.sheet === 'move' && (
        <MoveSheet
          task={blockOf(open.task)[0]!}
          onShift={(by) => store.shiftIndent('date' in open.task ? 'dailyTasks' : 'collectionTasks', blockOf(open.task), by)}
          today={today}
          collections={collections}
          onMove={(target) => move(open.task, target)}
          onClose={close}
        />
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
        <Sheet title="Every day" onClose={close} wide>
          <p className="sheet-text">Choose which days each task shows up.</p>
          <Sortable
            items={repeating}
            label={(t) => t.text}
            onReorder={(changes) => store.saveOrder('everydayTasks', changes)}
            className="tasks repeating"
          >
            {(task) => (
              <>
                <TaskText
                  text={task.text}
                  onSave={(text) => store.editEveryday(task.id, text)}
                  onShift={(by) => store.shiftIndent('everydayTasks', withNested(repeating, repeating.indexOf(task)), by)}
                />
                <IndentButtons
                  text={task.text}
                  indent={task.indent ?? 0}
                  onShift={(by) => store.shiftIndent('everydayTasks', withNested(repeating, repeating.indexOf(task)), by)}
                />
                <Weekdays task={task} />
                <button
                  className="link"
                  type="button"
                  aria-label={`Remove from every day: ${task.text}`}
                  onClick={(e) => {
                    if (isDoubleTap(e)) return
                    poof(e.currentTarget)
                    show(`Removed “${task.text}”`, store.removeEveryday(task))
                  }}
                >
                  Remove
                </button>
              </>
            )}
          </Sortable>
          <AddForm label="Add an everyday task" onAdd={(text, indent) => store.addEveryday(text, indent, repeating)} nested />
          {toastArea}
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
                store.deleteCollection(open.collection.id, tasksIn(open.collection.id))
                close()
                go('collections')
                show('Collection deleted')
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

function Week({ day, today, onPick }: { day: string; today: string; onPick: (day: string) => void }) {
  const week = weekOf(day)
  return (
    <div className="week">
      <button
        className="round"
        type="button"
        aria-label="Previous week"
        disabled={week[0]! <= today}
        onClick={() => onPick(addDays(week[0]!, -7))}
      >
        <Icon name="left" />
      </button>
      <div className="week-days" role="group" aria-label="Days of the week">
        {week.map((d) => {
          const date = parseKey(d)
          return (
            <button
              key={d}
              type="button"
              className={d === today ? 'is-today' : undefined}
              aria-current={d === day ? 'date' : undefined}
              aria-label={date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
              disabled={d < today}
              onClick={() => onPick(d)}
            >
              <span>{date.toLocaleDateString('en-US', { weekday: 'short' })}</span>
              <strong>{date.getDate()}</strong>
            </button>
          )
        })}
      </div>
      <button className="round" type="button" aria-label="Next week" onClick={() => onPick(addDays(week[0]!, 7))}>
        <Icon name="right" />
      </button>
    </div>
  )
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

function Weekdays({ task }: { task: EverydayTask }) {
  const days = daysOf(task)
  return (
    <span className="weekdays" role="group" aria-label={`Days for ${task.text}`}>
      {WEEK.map((d) => (
        <button
          key={d}
          type="button"
          title={WEEKDAYS[d]}
          aria-label={WEEKDAYS[d]}
          aria-pressed={days.includes(d)}
          onClick={() => {
            const next = toggleDay(task, d)
            if (next !== days) store.setEverydayDays(task.id, next)
          }}
        >
          {WEEKDAYS[d]![0]}
        </button>
      ))}
    </span>
  )
}

function describeLoss(name: string, count: number) {
  if (!count) return `“${name}” is empty.`
  return `“${name}” and its ${count === 1 ? 'task' : `${count} tasks`} will be gone for good.`
}

function SyncStatus() {
  const online = useOnline()
  const pending = store.usePending()
  if (online && !pending) return <span className="sync" role="status" />
  return (
    <span className="sync" role="status">
      <span key={String(online)} className={online ? 'waiting' : 'offline'}>
        {online ? 'Syncing' : pending ? 'Offline, will sync' : 'Offline'}
      </span>
    </span>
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
  function save() {
    if (draft?.trim() && draft.trim() !== name) onRename!(draft.trim())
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
          <button className="button quiet" type="button" onClick={() => setDraft(name)}>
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
  onClose: () => void
}) {
  const { task, today, onMove } = props
  const [calendar, setCalendar] = useState(false)
  const from = 'date' in task ? (task.date < today ? today : task.date) : null
  const tomorrow = addDays(today, 1)
  const others = props.collections.filter((c) => !('collectionId' in task) || c.id !== task.collectionId)
  return (
    <Sheet title="Move to" onClose={props.onClose}>
      <p className="sheet-text">{task.text}</p>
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
      <div className="sheet-indent">
        <h3>Indentation</h3>
        <IndentButtons text={task.text} indent={task.indent ?? 0} onShift={props.onShift} />
      </div>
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
    </Sheet>
  )
}
