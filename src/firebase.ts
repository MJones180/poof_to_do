import { initializeApp } from 'firebase/app'
import { connectAuthEmulator, indexedDBLocalPersistence, initializeAuth } from 'firebase/auth'
import {
  connectFirestoreEmulator,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore'

const env = import.meta.env
const emulator = env.VITE_EMULATOR === '1'

const app = initializeApp(
  emulator
    ? { apiKey: 'demo', projectId: 'demo-poof', appId: 'demo' }
    : {
        apiKey: env.VITE_FIREBASE_API_KEY,
        authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
        projectId: env.VITE_FIREBASE_PROJECT_ID,
        appId: env.VITE_FIREBASE_APP_ID,
      },
)

// On opening, Firebase asks the server about the saved sign-in before anything else can start,
// even tasks already on the device. On a weak signal it waits 30 seconds or more, so here it gets
// two, and then counts as being offline: the saved sign-in is used, and checked again afterwards.
const PATIENCE = 2000
const realFetch = window.fetch
let gaveUp = false
const tooSlow = new Promise<never>((_, reject) =>
  setTimeout(() => {
    gaveUp = true
    reject(new TypeError('The connection is too slow'))
  }, PATIENCE),
)
tooSlow.catch(() => {})
window.fetch = (input, init) => {
  const answer = realFetch(input, init)
  if (!/(identitytoolkit|securetoken)\.googleapis\.com/.test(input instanceof Request ? input.url : String(input))) return answer
  // The whole answer has to arrive: it can also stall halfway.
  const whole = answer.then(async (res) => new Response(await res.text(), res))
  return Promise.race([whole, tooSlow])
}

export const auth = initializeAuth(app, { persistence: indexedDBLocalPersistence })
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
})

if (emulator) {
  connectAuthEmulator(auth, `http://127.0.0.1:${import.meta.env.VITE_AUTH_PORT ?? 9099}`, { disableWarnings: true })
  connectFirestoreEmulator(db, '127.0.0.1', Number(import.meta.env.VITE_FIRESTORE_PORT ?? 8080))
}

void auth.authStateReady().then(() => {
  window.fetch = realFetch
  // Signs out if the account turns out to be gone.
  if (gaveUp) auth.currentUser?.reload().catch(() => {})
})
