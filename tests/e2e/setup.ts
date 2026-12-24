import { readFileSync } from 'node:fs'

// Each test uses its own account, so relax the list of people to "anyone, in their own folder".
// The real rules are covered by tests/rules.test.ts.
export default async function setup() {
  const content = readFileSync('firestore.rules', 'utf8').replace('in people()', 'in [request.auth.uid]')
  const res = await fetch('http://127.0.0.1:8180/emulator/v1/projects/demo-poof:securityRules', {
    method: 'PUT',
    body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content }] } }),
  })
  if (!res.ok) throw new Error(await res.text())
}
