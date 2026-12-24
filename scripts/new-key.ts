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

NEXT
  1. Save the key, then add the user in Firebase with the details above.
  2. Copy their User UID into the list in firestore.rules.
  3. Run: npm run deploy:rules
  Full steps are in ADDING-USERS.md. Close this window when you're done.
`)
