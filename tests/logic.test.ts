import { describe, expect, it, vi } from 'vitest'
import {
  hiddenIn,
  linkParts,
  parseList,
  withPeriod,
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
  byOrder,
} from '../src/logic'

const task = (id: string, date: string, order = 1) => ({ id, text: id, date, order })

it('adds a period only when there isn’t one', () => {
  expect(['a', 'a.', ' a ', 'a. ', 'a...', 'a…'].map(withPeriod)).toEqual(['a.', 'a.', 'a.', 'a.', 'a...', 'a…'])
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
    expect(toggleDay({ id: 'a', text: 'a', order: 1 }, 0)).toEqual([1, 2, 3, 4, 5, 6])
    expect(toggleDay({ id: 'a', text: 'a', order: 1, days: [2] }, 2)).toEqual([2])
    expect(toggleDay({ id: 'a', text: 'a', order: 1, days: [2] }, 0)).toEqual([0, 2])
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
