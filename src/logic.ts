// Pure rules of the app: dates, what appears on a day, and ordering.

// indent: how many levels in. Missing means none.
// folded: the nested tasks tucked away under this one. Listing them by ID means a task
// that lands here later, from anywhere, is never hidden by surprise.
export type Ordered = { id: string; order: number; indent?: number; folded?: string[] }
export type DailyTask = Ordered & { text: string; date: string }
// days: weekdays it appears on, 0 = Sunday. Missing means all seven.
export type EverydayTask = Ordered & { text: string; days?: number[] }
export type Dismissal = { id: string; everydayTaskId: string; date: string }
export type Collection = Ordered & { name: string }
export type CollectionTask = Ordered & { text: string; collectionId: string }

// Dates are local-time YYYY-MM-DD strings, so they compare correctly as text.
export function dateKey(d = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

// Noon avoids daylight-saving edge cases.
export function parseKey(key: string): Date {
  const [y = 0, m = 1, d = 1] = key.split('-').map(Number)
  return new Date(y, m - 1, d, 12)
}

export function addDays(key: string, days: number): string {
  const d = parseKey(key)
  d.setDate(d.getDate() + days)
  return dateKey(d)
}

export function dayName(key: string, today: string): string {
  if (key === today) return 'Today'
  if (key === addDays(today, 1)) return 'Tomorrow'
  return parseKey(key).toLocaleDateString('en-US', { weekday: 'long' })
}

export function longDate(key: string, today: string): string {
  const near = key <= addDays(today, 1)
  return parseKey(key).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    ...(near ? { weekday: 'long' } : {}),
    ...(key.slice(0, 4) !== today.slice(0, 4) ? { year: 'numeric' } : {}),
  })
}

// Every task ends with one period.
export function withPeriod(text: string): string {
  const trimmed = text.trim()
  return /[.…]$/.test(trimmed) ? trimmed : `${trimmed}.`
}

export function byOrder(a: Ordered, b: Ordered): number {
  return a.order - b.order || (a.id < b.id ? -1 : 1)
}

// Rollover happens here, at display time. Stored dates are never rewritten.
export function dailyFor(tasks: DailyTask[], day: string, today: string): DailyTask[] {
  return tasks.filter((t) => (day === today ? t.date <= today : t.date === day)).sort(byOrder)
}

export function everydayFor(tasks: EverydayTask[], dismissals: Dismissal[], day: string): EverydayTask[] {
  const gone = new Set(dismissals.filter((d) => d.date === day).map((d) => d.everydayTaskId))
  const weekday = parseKey(day).getDay()
  return tasks.filter((t) => !gone.has(t.id) && daysOf(t).includes(weekday)).sort(byOrder)
}

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

// Monday to Sunday, as weekday numbers.
export const WEEK = [1, 2, 3, 4, 5, 6, 0]

export function daysOf(task: EverydayTask): number[] {
  return task.days ?? WEEK
}

// Turns one weekday on or off. The last one stays on, or the task would never appear.
export function toggleDay(task: EverydayTask, weekday: number): number[] {
  const days = daysOf(task)
  const next = days.includes(weekday) ? days.filter((d) => d !== weekday) : [...days, weekday]
  return next.length ? next.sort() : days
}

// The Monday-to-Sunday week containing a day.
export function weekOf(day: string): string[] {
  const monday = addDays(day, -((parseKey(day).getDay() + 6) % 7))
  return WEEK.map((_, i) => addDays(monday, i))
}

// A day of slack, so a device in a later time zone can't undo a dismissal
// that still counts as "today" on another device.
export function staleDismissals(dismissals: Dismissal[], today: string): Dismissal[] {
  const yesterday = addDays(today, -1)
  return dismissals.filter((d) => d.date < yesterday)
}

// Creation time, but always after everything already in the list.
export function nextOrder(list: Ordered[]): number {
  return Math.max(Date.now(), ...list.map((t) => t.order + 1))
}

// An item plus everything nested under it: the deeper items that directly follow.
export function withNested<T extends Ordered>(list: T[], index: number): T[] {
  const level = list[index]?.indent ?? 0
  let end = index + 1
  while (end < list.length && (list[end]!.indent ?? 0) > level) end++
  return list.slice(index, end)
}

// Tasks tucked away under a folded task. Only counts ones still nested under it.
export function hiddenIn(list: Ordered[]): Set<string> {
  const hidden = new Set<string>()
  list.forEach((item, i) => {
    if (!item.folded?.length) return
    for (const t of withNested(list, i).slice(1)) if (item.folded.includes(t.id)) hidden.add(t.id)
  })
  return hidden
}

// Evenly spaced orders for n items between two neighbors, or null if they don't fit.
export function between(before: number | undefined, after: number | undefined, n: number): number[] | null {
  const orders = Array.from({ length: n }, (_, i) =>
    before === undefined
      ? (after ?? Date.now()) - 1000 * (n - i)
      : after === undefined
        ? before + 1000 * (i + 1)
        : before + ((after - before) * (i + 1)) / (n + 1),
  )
  const all = [before ?? -Infinity, ...orders, after ?? Infinity]
  return all.every((o, i) => i === 0 || all[i - 1]! < o) ? orders : null
}

// The order changes needed to drag an item, and what's nested under it, to where
// another item is. Only the dragged items change, unless there is no number left
// between the two neighbors; then the whole list is respaced.
export function reorder(list: Ordered[], from: number, to: number): Ordered[] {
  const block = withNested(list, from)
  const target = list[to]
  if (!target || block.includes(target) || !block.length) return []
  const next = list.filter((t) => !block.includes(t))
  const at = next.indexOf(target) + (to > from ? 1 : 0)
  const before = next[at - 1]?.order
  const after = next[at]?.order
  next.splice(at, 0, ...block)
  const orders = between(before, after, block.length)
  if (orders) return block.map((t, i) => ({ id: t.id, order: orders[i]! }))
  const last = Math.max(...list.map((t) => t.order))
  return next.map((t, i) => ({ id: t.id, order: last - (next.length - 1 - i) * 1000 }))
}

// ---- Pasted lists ----

export type NewTask = { text: string; indent: number }

// One task per line. Bullets, numbers and checkboxes are dropped, and however the
// lines were indented (spaces or tabs, any width) becomes levels.
export function parseList(pasted: string): NewTask[] {
  const widths: number[] = []
  return pasted
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => {
      const width = /^\s*/.exec(line)![0].replace(/\t/g, '    ').length
      while (widths.length && widths.at(-1)! >= width) widths.pop()
      widths.push(width)
      const text = line
        .trim()
        .replace(/^(?:[-*•‣◦–]|\d{1,3}[.)])\s+/, '')
        .replace(/^\[[ xX]?\]\s+/, '')
      return { text: text.trim(), indent: widths.length - 1 }
    })
    .filter((t) => t.text)
}

// ---- Links ----

export type Part = { text: string; href?: string }

export function linkParts(text: string): Part[] {
  const parts: Part[] = []
  let at = 0
  for (const match of text.matchAll(/(?:https?:\/\/|www\.)[^\s<>"]+/gi)) {
    // Punctuation at the end belongs to the sentence, not the address.
    const url = match[0].replace(/[.,;:!?…'”)\]]+$/, '')
    if (!/\w\.\w|localhost/.test(url)) continue
    if (match.index > at) parts.push({ text: text.slice(at, match.index) })
    parts.push({ text: url.replace(/^https?:\/\//i, ''), href: /^http/i.test(url) ? url : `https://${url}` })
    at = match.index + url.length
  }
  if (at < text.length) parts.push({ text: text.slice(at) })
  return parts
}

// ---- Backup ----

// Plain text. Any list in it can be pasted straight back into Poof.
export function backupText(
  data: { dailyTasks: DailyTask[]; everydayTasks: EverydayTask[]; collections: Collection[]; collectionTasks: CollectionTask[] },
  today: string,
): string {
  const lines = (tasks: (Ordered & { text: string; days?: number[] })[]) =>
    [...tasks].sort(byOrder).map((t) => {
      const days =
        t.days && t.days.length < 7
          ? ` (${WEEK.filter((d) => t.days!.includes(d))
              .map((d) => WEEKDAYS[d]!.slice(0, 3))
              .join(', ')})`
          : ''
      return `${'  '.repeat(t.indent ?? 0)}- ${t.text}${days}`
    })
  const section = (title: string, tasks: Parameters<typeof lines>[0]) => [title, ...lines(tasks), ''].join('\n')
  const days = [...new Set(data.dailyTasks.filter((t) => t.date > today).map((t) => t.date))].sort()
  const known = new Set(data.collections.map((c) => c.id))
  const stray = data.collectionTasks.filter((t) => !known.has(t.collectionId))
  return [
    `Poof backup, ${today}\n`,
    section('EVERY DAY', data.everydayTasks),
    section('TODAY', dailyFor(data.dailyTasks, today, today)),
    ...days.map((d) => section(d, dailyFor(data.dailyTasks, d, today))),
    ...[...data.collections].sort(byOrder).map((c) =>
      section(
        c.name.toUpperCase(),
        data.collectionTasks.filter((t) => t.collectionId === c.id),
      ),
    ),
    ...(stray.length ? [section('UNFILED', stray)] : []),
  ].join('\n')
}
