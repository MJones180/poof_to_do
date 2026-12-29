import { describe, expect, it, vi } from 'vitest'
import { cleanKey, deriveFrom, newKey, seal, setLock, unseal } from '../src/crypto'
import {
  capital,
  groupDaily,
  describeRepeat,
  occursOn,
  stepOrder,
  suggestDay,
  type EverydayTask,
  hiddenIn,
  linkParts,
  parseList,
  tidy,
  title,
  withNested,
  toggleDay,
  weekOf,
  addDays,
  dailyFor,
  dateKey,
  everydayFor,
  nextOrder,
  reorder,
  staleDismissals,
  scheduledFor,
  timesLeft,
  byOrder,
  makeRoom,
  spotBelow,
} from '../src/logic'

const task = (id: string, date: string, order = 1) => ({ id, text: id, date, order })

it('adds a period only when there isn’t one', () => {
  expect(['a', 'a.', ' a ', 'a. ', 'a...', 'a…'].map(tidy)).toEqual(['A.', 'A.', 'A.', 'A.', 'A...', 'A…'])
  // Nor after a question mark, exclamation mark or colon, including ones saved with a period before.
  expect(['a?', 'a!', 'a?!', 'a?.', 'a! .', 'a?...', 'a? b', 'a:', 'a:.', 'a: b'].map(tidy)).toEqual([
    'A?',
    'A!',
    'A?!',
    'A?',
    'A!',
    'A?...',
    'A? b.',
    'A:',
    'A:',
    'A: b.',
  ])
})

it('puts collection names in capitals, without punctuation at the end', () => {
  expect(['books', 'Books.', ' to buy: ', 'what?!', 'a.b...', 'c++', 'mr. fox (old)', '???'].map(title)).toEqual([
    'BOOKS',
    'BOOKS',
    'TO BUY',
    'WHAT',
    'A.B',
    'C++',
    'MR. FOX (OLD)',
    '???',
  ])
})

it('reads pasted lists however they were indented', () => {
  expect(parseList('- a\n\t* b\n\t\t1. c\n  d\n\n[x] e').map((t) => `${t.indent}${t.text}`)).toEqual([
    '0a',
    '1b',
    '2c',
    '1d',
    '0e',
  ])
  expect(parseList('  - a\n  - b').map((t) => t.indent)).toEqual([0, 0])
  expect(parseList('3.5 miles\n-5 degrees').map((t) => t.text)).toEqual(['3.5 miles', '-5 degrees'])
})

it('finds links without the punctuation around them', () => {
  expect(linkParts('see (https://a.com/x?y=1). ok').filter((p) => p.href)).toEqual([
    { text: 'a.com/x?y=1', href: 'https://a.com/x?y=1' },
  ])
  expect(linkParts('(see https://a.org/Mercury_(planet)).').find((p) => p.href)?.href).toBe('https://a.org/Mercury_(planet)')
  expect(linkParts('www.b.org.').map((p) => p.text)).toEqual(['www.b.org', '.'])
  expect(linkParts('no links, really...').some((p) => p.href)).toBe(false)
})

it('hides only the nested tasks that were folded', () => {
  const list = [
    { id: 'a', order: 1, folded: ['b', 'gone', 'd'] },
    { id: 'b', order: 2, indent: 1 },
    { id: 'c', order: 3, indent: 1 },
    { id: 'd', order: 4 },
  ]
  expect([...hiddenIn(list)]).toEqual(['b'])
})

describe('dates', () => {
  it('uses the local date, not UTC', () => {
    expect(dateKey(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-31')
    expect(dateKey(new Date(2026, 0, 1, 0, 1))).toBe('2026-01-01')
  })
  it('steps over months, leap days and clock changes', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
    expect(addDays('2026-03-08', 1)).toBe('2026-03-09')
    expect(addDays('2026-11-01', 1)).toBe('2026-11-02')
  })
})

describe('rollover', () => {
  const tasks = [task('old', '2026-12-01', 3), task('now', '2026-12-10', 1), task('next', '2026-12-11', 2)]
  it('shows older tasks today, once, in their saved order', () => {
    expect(dailyFor(tasks, '2026-12-10', '2026-12-10').map((t) => t.id)).toEqual(['now', 'old'])
  })
  it('shows only that day’s own tasks on future days', () => {
    expect(dailyFor(tasks, '2026-12-11', '2026-12-10').map((t) => t.id)).toEqual(['next'])
  })
  it('works after several days away', () => {
    expect(dailyFor(tasks, '2026-12-20', '2026-12-20')).toHaveLength(3)
  })
})

describe('everyday tasks', () => {
  const tasks = [{ id: 'a', text: 'a', order: 1 }]
  const gone = [{ id: '2026-12-10_a', everydayTaskId: 'a', date: '2026-12-10' }]
  it('hides only the dismissed day', () => {
    expect(everydayFor(tasks, gone, '2026-12-10')).toHaveLength(0)
    expect(everydayFor(tasks, gone, '2026-12-11')).toHaveLength(1)
  })
  it('shows only on its chosen weekdays', () => {
    const gym = [{ id: 'g', text: 'gym', order: 1, days: [1, 3] }]
    // 2026-12-21 is a Monday.
    expect(weekOf('2026-12-21').map((d) => everydayFor(gym, [], d).length)).toEqual([1, 0, 1, 0, 0, 0, 0])
  })
  it('toggles weekdays but always keeps one', () => {
    expect(toggleDay({ id: 'a', text: 'a', order: 1 } as EverydayTask, 0)).toEqual([1, 2, 3, 4, 5, 6])
    expect(toggleDay({ id: 'a', text: 'a', order: 1, days: [2] } as EverydayTask, 2)).toEqual([2])
    expect(toggleDay({ id: 'a', text: 'a', order: 1, days: [2] } as EverydayTask, 0)).toEqual([0, 2])
  })
  it('builds Monday-to-Sunday weeks', () => {
    const week = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']
    for (const d of week) expect(weekOf(d)).toEqual(week)
  })
  it('never cleans up dismissals for today or later', () => {
    expect(staleDismissals(gone, '2026-12-09')).toHaveLength(0)
    expect(staleDismissals(gone, '2026-12-10')).toHaveLength(0)
    expect(staleDismissals(gone, '2026-12-12')).toHaveLength(1)
  })
})

describe('a number of times a week', () => {
  const gym: EverydayTask = { id: 'g', text: 'gym', order: 1, times: 3 }
  const off = (date: string, done = true) => ({ id: `${date}_g`, everydayTaskId: 'g', date, ...(done && { done }) })
  // 2026-12-28 is a Monday.
  const two = [off('2026-12-28'), off('2026-12-29', false), off('2026-12-30')]
  it('counts the days it was done, not the ones skipped', () => {
    expect(timesLeft(gym, two, '2026-12-31')).toBe(1)
    expect(timesLeft({ ...gym, times: undefined }, two, '2026-12-31')).toBeUndefined()
    expect(everydayFor([gym], two, '2026-12-29')).toHaveLength(0)
    expect(everydayFor([gym], two, '2026-12-31')).toHaveLength(1)
  })
  it('is gone for the rest of the week once done often enough, and back in full on Monday', () => {
    const three = [...two, off('2027-01-01')]
    expect(scheduledFor([gym], three, '2027-01-01')).toHaveLength(1) // so that day can still be reset
    expect(everydayFor([gym], three, '2027-01-01')).toHaveLength(0)
    expect(scheduledFor([gym], three, '2027-01-02')).toHaveLength(0)
    expect(everydayFor([gym], three, '2027-01-04')).toHaveLength(1)
    expect(timesLeft(gym, three, '2027-01-04')).toBe(3)
  })
  it('keeps what it counts until the week is over', () => {
    expect(staleDismissals(two, '2027-01-03').map((d) => d.date)).toEqual(['2026-12-29'])
    expect(staleDismissals(two, '2027-01-04').map((d) => d.date)).toEqual(['2026-12-29'])
    expect(staleDismissals(two, '2027-01-05')).toHaveLength(3)
  })
})

describe('ordering', () => {
  const apply = (list: { id: string; order: number }[], from: number, to: number) => {
    const changes = new Map(reorder(list, from, to).map((c) => [c.id, c.order]))
    return list.map((t) => ({ ...t, order: changes.get(t.id) ?? t.order })).sort(byOrder)
  }
  it('matches every possible drag', () => {
    const list = ['a', 'b', 'c', 'd'].map((id, i) => ({ id, order: 1000 + i }))
    for (let from = 0; from < 4; from++)
      for (let to = 0; to < 4; to++) {
        const want = list.map((t) => t.id)
        want.splice(to, 0, ...want.splice(from, 1))
        expect(apply(list, from, to).map((t) => t.id)).toEqual(want)
      }
  })
  it('survives endless dragging into the same gap', () => {
    let list = ['a', 'b', 'c'].map((id, i) => ({ id, order: Date.now() + i }))
    for (let i = 0; i < 300; i++) {
      const want = [list[0]!.id, list[2]!.id, list[1]!.id]
      list = apply(list, 2, 1)
      expect(list.map((t) => t.id)).toEqual(want)
    }
  })
  it('drags nested items along, in order, everywhere', () => {
    const list = [0, 0, 1, 5, 1, 0].map((indent, i) => ({ id: 'abcdef'[i]!, order: 1000 + i, indent }))
    expect(
      withNested(list, 1)
        .map((t) => t.id)
        .join(''),
    ).toBe('bcde')
    expect(
      withNested(list, 2)
        .map((t) => t.id)
        .join(''),
    ).toBe('cd')
    const ids = (from: number, to: number) =>
      apply(list, from, to)
        .map((t) => t.id)
        .join('')
    expect(ids(1, 0)).toBe('bcdeaf')
    expect(ids(1, 5)).toBe('afbcde')
    expect(ids(1, 3)).toBe('abcdef')
    expect(ids(0, 2)).toBe('bcadef')
    for (let f = 0; f < 6; f++) for (let t = 0; t < 6; t++) expect([...ids(f, t)].sort().join('')).toBe('abcdef')
  })
  it('adds after everything, even if another clock runs ahead', () => {
    vi.setSystemTime(1000)
    expect(nextOrder([])).toBe(1000)
    expect(nextOrder([{ id: 'a', order: 5000 }])).toBe(5001)
    vi.useRealTimers()
  })
})

describe('repeating', () => {
  const days = (repeat: Parameters<typeof occursOn>[0], from: string, n: number) =>
    Array.from({ length: n }, (_, i) => addDays(from, i)).filter((d) => occursOn(repeat, d))

  it('only between its first and last date, both included', () => {
    const range = { start: '2026-12-30', end: '2027-01-02' }
    expect(days(range, '2026-12-25', 20)).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'])
    expect(days({ ...range, days: [5] }, '2026-12-25', 20)).toEqual(['2027-01-01'])
  })
  it('tasks from before schedules existed still show every week', () => {
    expect(days({}, '2026-12-21', 7)).toHaveLength(7)
    expect(days({ days: [3] }, '2026-12-21', 14)).toEqual(['2026-12-23', '2026-12-30'])
  })
  it('describes a schedule', () => {
    const cases: [Parameters<typeof describeRepeat>[0], string][] = [
      [{}, 'Every day'],
      [{ days: [1, 2, 3, 4, 5] }, 'Mon-Fri'],
      [{ days: [0, 1, 3, 4, 5, 6] }, 'Mon, Wed-Sun'],
      [{ days: [0, 1, 2, 3, 5, 6] }, 'Mon-Wed, Fri-Sun'],
      [{ days: [0, 6] }, 'Sat, Sun'],
      [{ days: [5, 1] }, 'Mon, Fri'],
      [{ days: [0, 1] }, 'Mon, Sun'],
      [{ days: [3] }, 'Wed'],
      [{ times: 1 }, 'Once a week'],
      [{ times: 2, days: [1, 2, 3, 4, 5] }, 'Twice a week, Mon-Fri'],
      [{ times: 3, start: '2026-12-01', end: '2026-12-23' }, '3 times a week, Dec 1 to Dec 23'],
      [{ times: 3, days: [1, 3, 5] }, 'Mon, Wed, Fri'],
      [{ days: [1, 2, 3, 4, 5], start: '2026-12-01', end: '2026-12-23' }, 'Mon-Fri, Dec 1 to Dec 23'],
      [{ start: '2026-12-23', end: '2027-01-05' }, 'Every day, Dec 23, 2026 to Jan 5, 2027'],
    ]
    for (const [repeat, words] of cases) expect(describeRepeat(repeat)).toBe(words)
  })
})

it.each([
  // Wednesday, December 23, 2026
  ['call dentist friday.', '2026-12-25'],
  ['Call on Wednesday', '2026-12-23'],
  ['next friday lunch', '2027-01-01'],
  ['call mon', '2026-12-28'],
  ['pack by sat', '2026-12-26'],
  ['she sat in the sun', null],
  ['every friday', null],
  ['last friday notes', null],
  ['fridays are fun', null],
  ['tomorrow call mom', '2026-12-24'],
  ['rent jan 1st', '2027-01-01'],
  ['taxes April 15', '2027-04-15'],
  ['party 5 may', '2027-05-05'],
  ['due 1/15', '2027-01-15'],
  ['add 1/2 cup flour', null],
  ['pay on the 1st', '2027-01-01'],
  ['read the 5th chapter', null],
  ['check in 3 days', '2026-12-26'],
  ['check in two weeks', '2027-01-06'],
  ['next week plan', '2026-12-28'],
  ['next month budget', '2027-01-01'],
  ['clean this weekend', '2026-12-26'],
  ['feb 30 party', null],
  ['may be late', null],
  ['read https://a.com/friday', null],
  ['do it today', '2026-12-23'],
  ['milk', null],
])('suggests a day for "%s"', (text, day) => {
  expect(suggestDay(text, '2026-12-23')).toBe(day)
})

it('steps a task past its neighbors and what is nested under them', () => {
  const list = [
    { id: 'a', order: 1 },
    { id: 'b', order: 2, indent: 1 },
    { id: 'c', order: 3 },
    { id: 'd', order: 4 },
  ]
  const after = (from: number, by: 1 | -1) => {
    const o = new Map(stepOrder(list, from, by).map((c) => [c.id, c.order]))
    return list
      .map((t) => ({ ...t, order: o.get(t.id) ?? t.order }))
      .sort((x, y) => x.order - y.order)
      .map((t) => t.id)
      .join('')
  }
  expect([after(2, -1), after(0, 1), after(3, 1), after(0, -1), after(1, 1), after(2, 1)]).toEqual([
    'cabd',
    'cabd',
    'abcd',
    'abcd',
    'acbd',
    'abdc',
  ])
})

describe('keys', () => {
  const key = newKey()
  it('forgives how a key is typed but catches typos', () => {
    const clean = cleanKey(key)!
    expect(clean).toHaveLength(25)
    expect(cleanKey(` ${key.toUpperCase().replaceAll('0', 'O').replaceAll('1', 'l').replaceAll('-', ' ')} `)).toBe(clean)
    for (let i = 0; i < 25; i++) {
      for (const c of '07ahz') if (clean[i] !== c) expect(cleanKey(clean.slice(0, i) + c + clean.slice(i + 1))).toBeNull()
    }
    expect([cleanKey(''), cleanKey('password'), cleanKey(clean.slice(1))]).toEqual([null, null, null])
  })
  it('always gives the same sign-in, or everyone would be locked out', () => {
    // Fixed values: if this ever fails, existing keys would stop working.
    const { email, password, lock } = deriveFrom('0'.repeat(25))
    expect([email, password, btoa(String.fromCharCode(...lock))]).toMatchInlineSnapshot(`
      [
        "20ea19f73de1b87e1cb62a6f7f606620@poof.example",
        "QWzDtLfMvrnqcesdSK9DOnx+nJB8aWIEZStaY0KcOAQ=",
        "ZTNMiTnWfqWD4IZ/3D96RSfWuj5qHwkgSrM7qbZLwdA=",
      ]
    `)
  })
  it('locks words so only the same key opens them', () => {
    setLock(deriveFrom(cleanKey(key)!).lock)
    const texts = ['', 'Milk.', 'Élan 🎉', 'x'.repeat(63), 'x'.repeat(64), 'long '.repeat(5000)]
    const sealed = texts.map(seal)
    setLock(deriveFrom(cleanKey(key)!).lock) // also empties the cache of known words
    expect(sealed.map(unseal)).toEqual(texts)
    expect(seal('Milk.')).not.toBe(seal('Milk.'))
    expect(seal('a').length).toBe(seal('a much longer task than that').length)
    const damaged = sealed[1]!.slice(0, 50) + (sealed[1]![50] === 'A' ? 'B' : 'A') + sealed[1]!.slice(51)
    expect(unseal(damaged)).toBeNull()
    setLock(deriveFrom(cleanKey(newKey())!).lock)
    expect([...sealed, 'Milk.', 'v1.', 'v1.???'].map(unseal)).toEqual(Array(9).fill(null))
  })
})

describe('daily categories', () => {
  const task = (id: string, order: number, categoryId?: string) => ({ id, order, text: `${id}.`, categoryId })
  const am = { id: 'am', order: 2, name: 'Morning' }
  const pm = { id: 'pm', order: 1, name: 'Evening' }
  it('groups tasks, and keeps the ones whose category is gone', () => {
    const groups = groupDaily([task('a', 1), task('b', 2, 'am'), task('c', 3, 'deleted')], [am, pm])
    expect(groups.map((g) => [g.name, g.tasks.map((t) => t.id)])).toEqual([
      ['', ['a', 'c']],
      ['Evening', []],
      ['Morning', ['b']],
    ])
  })
  it('names them without a period', () => {
    expect(capital(' morning ')).toBe('Morning')
  })
  it('a single day reads as one date, unless the task never falls on it', () => {
    expect(describeRepeat({ start: '2026-12-28', end: '2026-12-28' })).toBe('Dec 28 only')
    expect(describeRepeat({ days: [2], start: '2026-12-28', end: '2026-12-28' })).toBe('Tue, Dec 28 to Dec 28')
  })
})

describe('a new task below another', () => {
  const item = (id: string, order: number, indent = 0, folded?: string[]) => ({ id, order, indent, folded })
  const list = [item('a', 1), item('b', 2, 1), item('c', 3, 2), item('d', 4)]
  it('goes first among nested tasks, or else level with the task', () => {
    expect(spotBelow(list, 0)).toEqual({ at: 1, indent: 1 })
    expect(spotBelow(list, 2)).toEqual({ at: 3, indent: 2 })
    expect(spotBelow(list, 3)).toEqual({ at: 4, indent: 0 })
  })
  it('goes after what is folded away', () => {
    expect(spotBelow([item('a', 1, 0, ['b', 'c']), ...list.slice(1)], 0)).toEqual({ at: 3, indent: 0 })
    expect(spotBelow([item('a', 1, 0, ['b']), ...list.slice(1)], 0)).toEqual({ at: 2, indent: 2 })
  })
  it('makes room when there is none, keeping the order', () => {
    expect(makeRoom(list, 1, 1)).toEqual({ orders: [1.5], changes: [] })
    const tight = [item('a', 1), item('b', 1), item('c', 2)]
    const { orders, changes } = makeRoom(tight, 1, 2)
    const all = [changes[0]!.order, ...orders, changes[1]!.order, changes[2]!.order]
    expect(all).toEqual([...all].sort((x, y) => x - y))
    expect(new Set(all).size).toBe(5)
    expect(makeRoom(tight, 3, 2).orders[0]).toBeGreaterThan(2)
  })
})
