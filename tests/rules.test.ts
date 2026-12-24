import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc } from 'firebase/firestore'
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, expect, it } from 'vitest'

// Tests the real rules file, including the real owner ID.
const rules = readFileSync('firestore.rules', 'utf8')
const owner = /owner\(\) \{ return '([^']+)'/.exec(rules)![1]!
let env: RulesTestEnvironment

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-rules', firestore: { rules, host: '127.0.0.1', port: 8180 } })
})
afterAll(() => env.cleanup())

const path = (uid: string) => `users/${uid}/dailyTasks/t`

it('lets the owner read, write and delete', async () => {
  const db = env.authenticatedContext(owner).firestore()
  await assertSucceeds(setDoc(doc(db, path(owner)), { text: 'x' }))
  await assertSucceeds(getDoc(doc(db, path(owner))))
  await assertSucceeds(deleteDoc(doc(db, path(owner))))
})
it('blocks another account everywhere, even under its own ID', async () => {
  const db = env.authenticatedContext('stranger').firestore()
  for (const uid of [owner, 'stranger']) {
    await assertFails(getDoc(doc(db, path(uid))))
    await assertFails(getDocs(collection(db, `users/${uid}/collections`)))
    await assertFails(setDoc(doc(db, path(uid)), { text: 'x' }))
    await assertFails(deleteDoc(doc(db, path(uid))))
  }
})
it('blocks signed-out visitors', async () => {
  const db = env.unauthenticatedContext().firestore()
  await assertFails(getDoc(doc(db, path(owner))))
  await assertFails(setDoc(doc(db, path(owner)), { text: 'x' }))
})
it('blocks the owner outside their own data', async () => {
  const db = env.authenticatedContext(owner).firestore()
  await assertFails(setDoc(doc(db, path('stranger')), { text: 'x' }))
  await assertFails(setDoc(doc(db, 'other/x'), { text: 'x' }))
  expect(owner).toBeTruthy()
})
