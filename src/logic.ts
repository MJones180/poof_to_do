// Pure rules of the app: dates, what appears on a day, and ordering.

// indent: how many levels in. Missing means none.
// folded: the nested tasks tucked away under this one. Listing them by ID means a task
// that lands here later, from anywhere, is never hidden by surprise.
export type Ordered = { id: string; order: number; indent?: number; folded?: string[] }
// A task's own words. A starred one stands out in bold green.
export type Task = Ordered & { text: string; starred?: boolean }
export type DailyTask = Task & { date: string }
// When a daily task shows up. Missing fields mean all seven days, for good.
export type Repeat = {
  days?: number[] // weekdays, 0 = Sunday
  start?: string // first and last date it shows up
  end?: string
  times?: number // how many of those days a week are enough. Missing means all of them.
}
export type EverydayTask = Task & Repeat & { categoryId?: string }
// A heading that daily tasks can sit under. It lives on its own, whatever happens to them.
export type Category = Ordered & { name: string }
// Gone from one day. Done is only noted for tasks with a number of times a week, to count them.
export type Dismissal = { id: string; everydayTaskId: string; date: string; done?: boolean }
export type Collection = Ordered & { name: string; collapsed?: boolean }
export type CollectionTask = Task & { collectionId: string }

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

// Every task starts with a capital and ends with one period, or with its own ? ! or :
export function tidy(text: string): string {
  const words = capital(
    text
      .trim()
      .replace(/\s+\.$/, '.')
      .replace(/([?!:])\.$/, '$1'),
  )
  return /[.…?!:]$/.test(words) ? words : `${words}.`
}

// Collection names are all capitals, with no punctuation at the end.
export function title(name: string): string {
  const caps = name.trim().toUpperCase()
  return caps.replace(/[\s.…,;:!?]+$/, '') || caps
}

export function capital(text: string): string {
  const trimmed = text.trim()
  // Left alone: web addresses, and names that are cased on purpose, like iPhone.
  return /^(https?:|www\.)/i.test(trimmed)
    ? trimmed
    : trimmed.replace(/^([^\p{L}\p{N}]*)(\p{Ll})(?!\p{Lu})/u, (_, before: string, first: string) => before + first.toUpperCase())
}

// False once everything but the closing period has been cleared away.
export const hasWords = (text: string) => /[^\s.…]/.test(text)

// Whether nothing but closing punctuation is left.
export const onlyEnding = (text: string) => /^[\s.…?!:]*$/.test(text)

export function byOrder(a: Ordered, b: Ordered): number {
  return a.order - b.order || (a.id < b.id ? -1 : 1)
}

// Rollover happens here, at display time. Stored dates are never rewritten.
export function dailyFor(tasks: DailyTask[], day: string, today: string): DailyTask[] {
  return tasks.filter((t) => (day === today ? t.date <= today : t.date === day)).sort(byOrder)
}

export function everydayFor(tasks: EverydayTask[], dismissals: Dismissal[], day: string): EverydayTask[] {
  const gone = new Set(dismissals.filter((d) => d.date === day).map((d) => d.everydayTaskId))
  return scheduledFor(tasks, dismissals, day).filter((t) => !gone.has(t.id))
}

// What a day started out with, before anything was cleared from it. A task that was already
// done often enough on the other days of that week isn't part of it.
export function scheduledFor(tasks: EverydayTask[], dismissals: Dismissal[], day: string): EverydayTask[] {
  const others = dismissals.filter((d) => d.date !== day)
  return tasks.filter((t) => occursOn(t, day) && timesLeft(t, others, day) !== 0).sort(byOrder)
}

// How many times a week, or undefined when it's simply every day it's scheduled for.
export function timesOf(task: Repeat): number | undefined {
  return task.times && task.times < daysOf(task).length ? task.times : undefined
}

// How many times are left in the week of a day. Counted from the days it was done, never stored
// as a number, so two devices marking the same day still count once.
export function timesLeft(task: EverydayTask, dismissals: Dismissal[], day: string): number | undefined {
  const times = timesOf(task)
  if (!times) return undefined
  const week = weekOf(day)
  const done = new Set(
    dismissals.filter((d) => d.done && d.everydayTaskId === task.id && week.includes(d.date)).map((d) => d.date),
  )
  return Math.max(0, times - done.size)
}

// Tasks under each category, in order. The first group holds those without one, which
// includes any whose category was removed.
export function groupDaily(tasks: EverydayTask[], categories: Category[]): { id: string; name: string; tasks: EverydayTask[] }[] {
  const sorted = [...categories].sort(byOrder)
  const known = new Set(sorted.map((c) => c.id))
  const inGroup = (id: string) => tasks.filter((t) => (t.categoryId && known.has(t.categoryId) ? t.categoryId : '') === id)
  return [{ id: '', name: '' }, ...sorted].map(({ id, name }) => ({ id, name, tasks: inGroup(id) }))
}

export function occursOn(task: Repeat, day: string): boolean {
  if ((task.start && day < task.start) || (task.end && day > task.end)) return false
  return daysOf(task).includes(parseKey(day).getDay())
}

// "Mon-Fri", "Mon, Wed-Sun". Two days in a row are still listed one by one.
export function describeDays(days: number[]): string {
  if (days.length === 7) return 'Every day'
  const runs: number[][] = []
  WEEK.forEach((d, i) => {
    if (!days.includes(d)) return
    if (i && days.includes(WEEK[i - 1]!)) runs.at(-1)!.push(d)
    else runs.push([d])
  })
  const name = (d: number) => WEEKDAYS[d]!.slice(0, 3)
  return runs.map((r) => (r.length > 2 ? `${name(r[0]!)}-${name(r.at(-1)!)}` : r.map(name).join(', '))).join(', ')
}

export function shortDate(day: string, year = true): string {
  return parseKey(day).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}) })
}

export const describeTimes = (times: number) =>
  times === 1 ? 'Once a week' : times === 2 ? 'Twice a week' : `${times} times a week`

// Words for a schedule, such as "Mon-Fri, Dec 23 to Dec 30".
export function describeRepeat(task: Repeat): string {
  const { start, end } = task
  const times = timesOf(task)
  const each = describeDays(daysOf(task))
  const days = !times ? each : task.days && task.days.length < 7 ? `${describeTimes(times)}, ${each}` : describeTimes(times)
  if (!start || !end) return days
  const years = start.slice(0, 4) !== end.slice(0, 4)
  if (start === end && occursOn(task, start)) return `${shortDate(start, false)} only`
  return `${days}, ${shortDate(start, years)} to ${shortDate(end, years)}`
}

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

// Monday to Sunday, as weekday numbers.
export const WEEK = [1, 2, 3, 4, 5, 6, 0]

export function daysOf(task: Repeat): number[] {
  return task.days ?? WEEK
}

// Turns one weekday on or off. The last one stays on, or the task would never appear.
export function toggleDay(task: Repeat, weekday: number): number[] {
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
// that still counts as "today" on another device. Days something was done are kept
// until their week is over, because they are what's counted.
export function staleDismissals(dismissals: Dismissal[], today: string): Dismissal[] {
  const yesterday = addDays(today, -1)
  const monday = weekOf(yesterday)[0]!
  return dismissals.filter((d) => d.date < (d.done ? monday : yesterday))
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

// Where a new task goes to sit right below another on screen, and how far in. Below a task
// with nested ones showing, it becomes the first of those, or it would take them over.
export function spotBelow(list: Ordered[], index: number): { at: number; indent: number } {
  const hidden = hiddenIn(list)
  const end = index + withNested(list, index).length
  let at = index + 1
  while (at < end && hidden.has(list[at]!.id)) at++
  return { at, indent: (at < end ? list[at]! : list[index]!).indent ?? 0 }
}

// Orders for n new items at a place in a list. When its neighbors leave no room between
// them, the whole list is respaced too.
export type Room = { orders: number[]; changes: Ordered[] }
export function makeRoom(list: Ordered[], at: number, n: number): Room {
  if (at >= list.length) {
    const order = nextOrder(list)
    return { orders: Array.from({ length: n }, (_, i) => order + i), changes: [] }
  }
  const orders = between(list[at - 1]?.order, list[at]!.order, n)
  if (orders) return { orders, changes: [] }
  const last = Math.max(...list.map((t) => t.order))
  const nth = (i: number) => last - (list.length + n - 1 - i) * 1000
  return {
    orders: Array.from({ length: n }, (_, i) => nth(at + i)),
    changes: list.map((t, i) => ({ id: t.id, order: nth(i < at ? i : i + n) })),
  }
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

// One keyboard step: past the neighboring task and everything nested under it.
export function stepOrder(list: Ordered[], from: number, by: 1 | -1): Ordered[] {
  const level = list[from]?.indent ?? 0
  if (by > 0) {
    const next = from + withNested(list, from).length
    if (!list[next]) return []
    // Leaving a parent: land just inside whatever comes after it.
    return reorder(list, from, (list[next]!.indent ?? 0) < level ? next : next + withNested(list, next).length - 1)
  }
  let to = from - 1
  while (to > 0 && (list[to]!.indent ?? 0) > level) to--
  return to < 0 ? [] : reorder(list, from, to)
}

// ---- Days mentioned in a task ----

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const MONTH =
  '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)'
const NUMBERS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 }

// The day a task's words point to, or null. Only ever used as a suggestion.
export function suggestDay(text: string, today: string): string | null {
  const words = linkParts(text)
    .filter((p) => !p.href)
    .map((p) => p.text)
    .join(' ')
    .toLowerCase()
  const now = parseKey(today)
  // The next time a date comes around. Dates that don't exist, like February 30, never do.
  const upcoming = (fits: (d: Date) => boolean, limit = 366) => {
    for (let i = 0; i <= limit; i++) {
      const key = addDays(today, i)
      if (fits(parseKey(key))) return key
    }
    return null
  }
  const onDate = (month: number, date: number) => upcoming((d) => d.getMonth() === month && d.getDate() === date)
  let m: RegExpExecArray | null

  if ((m = new RegExp(`\\b${MONTH}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?!:)`).exec(words)))
    return onDate(MONTHS.indexOf(m[1]!.slice(0, 3)), Number(m[2]))
  if ((m = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}\\b`).exec(words)))
    return onDate(MONTHS.indexOf(m[2]!.slice(0, 3)), Number(m[1]))
  // Without a word like "on", 1/2 is more likely a half.
  if ((m = /\b(?:on|by|due|before|until)\s+(\d{1,2})\/(\d{1,2})\b/.exec(words))) return onDate(Number(m[1]) - 1, Number(m[2]))
  if ((m = /\b(?:on|by|due|before|until)\s+the\s+(\d{1,2})(?:st|nd|rd|th)\b/.exec(words))) {
    const date = Number(m[1])
    return upcoming((d) => d.getDate() === date, 62)
  }
  if ((m = /\bin\s+(\d{1,3}|an?|one|two|three|four|five|six)\s+(day|week)s?\b/.exec(words)))
    return addDays(today, (NUMBERS[m[1]!] ?? Number(m[1])) * (m[2] === 'week' ? 7 : 1))
  if (/\btomorrow\b/.test(words)) return addDays(today, 1)

  // "sat", "sun" and "wed" are words too, so the short forms of those need a word like "on".
  const weekday =
    /\b(?:(next|this|on|by|due|before|until|every|each|last)\s+)?(?:(sun|mon|tues|wednes|thurs|fri|satur)day|(mon|tues?|thu(?:rs?)?|fri)|(?<=(?:next|this|on|by|due|before|until)\s+)(sat|sun|wed))\b/.exec(
      words,
    )
  if (weekday && !/every|each|last/.test(weekday[1] ?? '')) {
    const name = (weekday[2] ?? weekday[3] ?? weekday[4])!.slice(0, 3)
    const index = WEEKDAYS.findIndex((d) => d.toLowerCase().startsWith(name))
    if (weekday[1] === 'next') return weekOf(addDays(today, 7))[WEEK.indexOf(index)]!
    return upcoming((d) => d.getDay() === index, 6)
  }
  if (/\bnext week\b/.test(words)) return weekOf(addDays(today, 7))[0]!
  if (/\bnext month\b/.test(words)) return dateKey(new Date(now.getFullYear(), now.getMonth() + 1, 1, 12))
  if (/\bthis weekend\b/.test(words)) return now.getDay() === 0 ? today : upcoming((d) => d.getDay() === 6, 6)
  if (/\btoday\b/.test(words)) return today
  return null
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

// Punctuation at the end belongs to the sentence, not the address. A closing bracket
// stays if it was opened inside the address, as in .../Mercury_(planet).
function trimUrl(url: string): string {
  const count = (c: string) => url.split(c).length
  while (/[.,;:!?…'”)\]]$/.test(url)) {
    if ((url.endsWith(')') && count('(') >= count(')')) || (url.endsWith(']') && count('[') >= count(']'))) break
    url = url.slice(0, -1)
  }
  return url
}

export function linkParts(text: string): Part[] {
  const parts: Part[] = []
  let at = 0
  for (const match of text.matchAll(/(?:https?:\/\/|www\.)[^\s<>"]+/gi)) {
    const url = trimUrl(match[0])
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
  data: {
    dailyTasks: DailyTask[]
    everydayTasks: EverydayTask[]
    dailyCategories?: Category[]
    collections: Collection[]
    collectionTasks: CollectionTask[]
  },
  today: string,
): string {
  const lines = (tasks: (Ordered & Repeat & { text: string })[]) =>
    [...tasks].sort(byOrder).map((t) => {
      const when = describeRepeat(t).replace(/^Every day(, )?/, '')
      return `${'  '.repeat(t.indent ?? 0)}- ${t.text}${when && ` (${when})`}`
    })
  const section = (title: string, tasks: Parameters<typeof lines>[0]) => [title, ...lines(tasks), ''].join('\n')
  const days = [...new Set(data.dailyTasks.filter((t) => t.date > today).map((t) => t.date))].sort()
  const known = new Set(data.collections.map((c) => c.id))
  const stray = data.collectionTasks.filter((t) => !known.has(t.collectionId))
  return [
    `Poof backup, ${today}\n`,
    ...groupDaily(data.everydayTasks, data.dailyCategories ?? []).map((g) =>
      section(g.id ? `DAILY: ${g.name.toUpperCase()}` : 'DAILY', g.tasks),
    ),
    section('TODAY', dailyFor(data.dailyTasks, today, today)),
    ...days.map((d) => section(d, dailyFor(data.dailyTasks, d, today))),
    ...[...data.collections].sort(byOrder).map((c) =>
      section(
        title(c.name),
        data.collectionTasks.filter((t) => t.collectionId === c.id),
      ),
    ),
    ...(stray.length ? [section('UNFILED', stray)] : []),
  ].join('\n')
}
