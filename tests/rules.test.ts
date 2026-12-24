import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc } from 'firebase/firestore'
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// Tests the real rules file with its real list of people, then again with a friend added.
const real = readFileSync('firestore.rules', 'utf8')
const list = /return \[(.+)\]/.exec(real)![1]!
const withFriend = real.replace(`[${list}]`, `[${list}, 'friend']`)

describe.each([
  ['as written', real],
  ['with a friend added', withFriend],
])('rules %s', (name, rules) => {
  const people = [.../return \[(.+)\]/.exec(rules)![1]!.matchAll(/'([^']+)'/g)].map((m) => m[1]!)
  let env: RulesTestEnvironment
  beforeAll(async () => {
    const projectId = `demo-rules-${name.length}`
    env = await initializeTestEnvironment({ projectId, firestore: { rules, host: '127.0.0.1', port: 8180 } })
  })
  afterAll(() => env.cleanup())
  const path = (uid: string) => `users/${uid}/dailyTasks/t`

  it('lets each person read, write and delete their own tasks', async () => {
    expect(people.length).toBeGreaterThan(0)
    for (const uid of people) {
      const db = env.authenticatedContext(uid).firestore()
      await assertSucceeds(setDoc(doc(db, path(uid)), { text: 'x' }))
      await assertSucceeds(getDoc(doc(db, path(uid))))
      await assertSucceeds(deleteDoc(doc(db, path(uid))))
    }
  })
  it('keeps people out of each other’s tasks, and strangers out of everything', async () => {
    for (const uid of [...people, 'stranger']) {
      const db = env.authenticatedContext(uid).firestore()
      for (const other of [...people, 'stranger'].filter((o) => o !== uid || uid === 'stranger')) {
        await assertFails(getDoc(doc(db, path(other))))
        await assertFails(getDocs(collection(db, `users/${other}/collections`)))
        await assertFails(setDoc(doc(db, path(other)), { text: 'x' }))
        await assertFails(deleteDoc(doc(db, path(other))))
      }
      await assertFails(setDoc(doc(db, 'other/x'), { text: 'x' }))
      await assertFails(getDocs(collection(db, 'users')))
    }
  })
  it('blocks signed-out visitors', async () => {
    const db = env.unauthenticatedContext().firestore()
    await assertFails(getDoc(doc(db, path(people[0]!))))
    await assertFails(setDoc(doc(db, path(people[0]!)), { text: 'x' }))
  })
})
