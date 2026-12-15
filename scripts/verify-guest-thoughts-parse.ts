import assert from 'node:assert/strict'
import { parseGuestThoughtsPayload } from '../lib/onboarding/guest-thoughts'

function run() {
  assert.deepEqual(parseGuestThoughtsPayload('[]'), [])
  assert.deepEqual(parseGuestThoughtsPayload('["a","b"]'), ['a', 'b'])
  assert.deepEqual(parseGuestThoughtsPayload(['  x  ', '', 'y']), ['x', 'y'])
  assert.deepEqual(parseGuestThoughtsPayload('not-json'), [])
  assert.deepEqual(parseGuestThoughtsPayload(null), [])
  const long = 'z'.repeat(9000)
  const parsed = parseGuestThoughtsPayload([long])
  assert.equal(parsed.length, 1)
  assert.equal(parsed[0].length, 8000)
  console.log('guest-thoughts parse: ok')
}

run()
