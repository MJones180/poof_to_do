// One key per person does two jobs: it signs them in, and it locks the words of their
// tasks before they leave the device. Neither the key nor the words ever reach the server.
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js'
import { hkdf } from '@noble/hashes/hkdf.js'
import { sha256 } from '@noble/hashes/sha2.js'

const utf8 = new TextEncoder()
const toBase64 = (bytes: Uint8Array) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''))
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n))

// ---- Keys ----

// 24 random characters (120 bits, far beyond guessing) and one that catches typos.
// The letters i, l, o and u are left out because they're easy to misread.
const LETTERS = '0123456789abcdefghjkmnpqrstvwxyz'
const LENGTH = 25

function checkLetter(body: string): string {
  let sum = 0
  for (let i = 0; i < body.length; i++) sum += (2 * i + 1) * LETTERS.indexOf(body[i]!)
  return LETTERS[sum % 32]!
}

export function newKey(): string {
  const body = Array.from(random(LENGTH - 1), (b) => LETTERS[b % 32]).join('')
  return (body + checkLetter(body)).replace(/.{5}(?=.)/g, '$&-')
}

// Forgives spaces, dashes, capitals and lookalikes. Null means there's a typo.
export function cleanKey(typed: string): string | null {
  const key = typed.toLowerCase().replace(/[\s-]/g, '').replace(/o/g, '0').replace(/[il]/g, '1')
  if (key.length !== LENGTH || [...key].some((c) => !LETTERS.includes(c))) return null
  return checkLetter(key.slice(0, -1)) === key.at(-1) ? key : null
}

// Three unrelated secrets from one key. Knowing the sign-in details, as Firebase does,
// says nothing about the key itself or the one that locks the tasks.
export function deriveFrom(key: string) {
  const part = (use: string, bytes: number) => hkdf(sha256, utf8.encode(key), utf8.encode('poof/v1'), utf8.encode(use), bytes)
  const id = Array.from(part('account', 16), (b) => b.toString(16).padStart(2, '0')).join('')
  return { email: `${id}@poof.example`, password: toBase64(part('password', 32)), lock: part('tasks', 32) }
}

// ---- This device ----

const SAVED = 'poof-lock'
let lock: Uint8Array | null = null
const opened = new Map<string, string>()

export function setLock(next: Uint8Array | null) {
  lock = next
  opened.clear()
}

export function saveLock(email: string, next: Uint8Array) {
  localStorage.setItem(SAVED, JSON.stringify({ email, lock: toBase64(next) }))
}

// Gets ready to read this account's tasks. False means the key has to be entered again.
// Always goes by what's saved, since another tab may have signed in as someone else.
export function loadLock(email: string | null): boolean {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVED) ?? 'null') as { email: string; lock: string } | null
    if (!saved || saved.email !== email) return false
    if (!lock || toBase64(lock) !== saved.lock) setLock(fromBase64(saved.lock))
    return true
  } catch {
    return false
  }
}

export function forgetLock() {
  localStorage.removeItem(SAVED)
  setLock(null)
}

// Half-typed tasks, kept on this device (locked too) so leaving the page doesn't lose them.
const DRAFT = 'poof-draft:'
export function saveDraft(place: string, text: string) {
  if (text) localStorage.setItem(DRAFT + place, seal(text))
  else localStorage.removeItem(DRAFT + place)
}
export function loadDraft(place: string, today: string): string {
  const read = (key: string) => unseal(localStorage.getItem(key) ?? '') ?? ''
  const own = read(DRAFT + place)
  if (own || place !== 'today') return own
  // One started on a later day's page comes along once that day arrives.
  for (const key of Object.keys(localStorage).sort()) {
    const day = key.startsWith(DRAFT) ? key.slice(DRAFT.length) : ''
    if (!/^\d{4}-\d\d-\d\d$/.test(day) || day > today) continue
    const text = read(key)
    localStorage.removeItem(key)
    if (!text) continue
    saveDraft('today', text)
    return text
  }
  return ''
}
export function forgetDrafts() {
  for (const key of Object.keys(localStorage)) if (key.startsWith(DRAFT)) localStorage.removeItem(key)
}

// ---- Words ----

const PREFIX = 'v1.'
const NONCE = 24
const BLOCK = 64

export function seal(text: string): string {
  if (!lock) throw new Error('No key')
  // Rounded up to 64 bytes, so the length doesn't hint at the words.
  const words = utf8.encode(text)
  const padded = new Uint8Array((Math.floor(words.length / BLOCK) + 1) * BLOCK)
  padded.set(words)
  padded[words.length] = 0x80
  const nonce = random(NONCE)
  const locked = xchacha20poly1305(lock, nonce).encrypt(padded)
  const all = new Uint8Array(NONCE + locked.length)
  all.set(nonce)
  all.set(locked, NONCE)
  const sealed = PREFIX + toBase64(all)
  opened.set(sealed, text)
  return sealed
}

// Null means it was locked with another key, or damaged.
export function unseal(sealed: string): string | null {
  const known = opened.get(sealed)
  if (known !== undefined) return known
  if (!lock || !sealed.startsWith(PREFIX)) return null
  try {
    const all = fromBase64(sealed.slice(PREFIX.length))
    const padded = xchacha20poly1305(lock, all.subarray(0, NONCE)).decrypt(all.subarray(NONCE))
    const text = new TextDecoder().decode(padded.subarray(0, padded.lastIndexOf(0x80)))
    if (opened.size > 20_000) opened.clear()
    opened.set(sealed, text)
    return text
  } catch {
    return null
  }
}
