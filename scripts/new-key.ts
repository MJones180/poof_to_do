// Makes a key for one person, and the matching details for the Firebase console.
import { cleanKey, deriveFrom, newKey } from '../src/crypto.ts'

const key = newKey()
const { email, password } = deriveFrom(cleanKey(key)!)
console.log(`
KEY (save it in a password manager; it can't be recovered)
  ${key}

FIREBASE CONSOLE > Authentication > Users > Add user
  Email     ${email}
  Password  ${password}

Only the person using this key should see it. Afterwards, close this window.
`)
