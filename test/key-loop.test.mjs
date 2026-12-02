import assert from 'node:assert/strict'
import { test } from 'node:test'
import { classify, decodeReset, encodeReset, envRefOf, keyUsable, listRefsOf, parsePref, pickKey, resolveConfig, step } from '../index.js'

test('envRefOf builds the key slot name from the provider id', () => {
  assert.equal(envRefOf('token-harbor'), 'TOKEN_HARBOR_API_KEY')
  assert.equal(envRefOf('deepseek-official'), 'DEEPSEEK_API_KEY')
})

test('listRefsOf lists the default slot then nine backups', () => {
  const refs = listRefsOf('X_API_KEY')
  assert.equal(refs.length, 10)
  assert.equal(refs[0], 'X_API_KEY_DEFAULT')
  assert.equal(refs[9], 'X_API_KEY_CHAIN_9')
})

test('classify recognises key problems by status', () => {
  assert.equal(classify({ status: 401 }), 'AUTH')
  assert.equal(classify({ status: 402 }), 'QUOTA')
  assert.equal(classify({ status: 429 }), 'RATE_LIMIT')
  assert.equal(classify({ status: 500, message: 'boom' }), undefined)
  assert.equal(classify(null), undefined)
})

test('step walks the keys in order and then stops', () => {
  const keys = [{ ref: 'A', value: 'a' }, { ref: 'B', value: 'b' }, { ref: 'C', value: 'c' }]
  const failed = new Set()
  assert.equal(step(keys, 'a', failed).next.ref, 'B')
  assert.equal(step(keys, 'b', failed).next.ref, 'C')
  assert.equal(step(keys, 'c', failed).next, undefined)
})

test('resolveConfig skips disabled providers', () => {
  const cfg = resolveConfig({ providers: { one: {}, two: { enabled: false } } })
  assert.deepEqual(Object.keys(cfg.providers), ['one'])
  assert.equal(cfg.providers.one.activeRef, 'ONE_API_KEY')
})

const NOW = Date.parse('2026-12-02T12:00:00Z')
const none = { early: 0, rpd: 0, tpdK: 0 }

test('parsePref reads the page setting and defaults to everything off', () => {
  assert.deepEqual(parsePref(undefined), { early: 0, ret: false, notify: false })
  assert.deepEqual(parsePref('f-090100000000000000'), { early: 90, ret: true, notify: false })
  assert.deepEqual(parsePref('f-000011'), { early: 0, ret: false, notify: true })
})

test('keyUsable: rejected keys are never usable', () => {
  assert.equal(keyUsable({ markers: { REJECTED: 'at-2026-12-02T11:00:00Z' } }, none, NOW), false)
})

test('keyUsable: a rate-limited key comes back after the cooldown', () => {
  assert.equal(keyUsable({ markers: { RATELIMITED: 'at-2026-12-02T11:59:30Z' } }, none, NOW), false)
  assert.equal(keyUsable({ markers: { RATELIMITED: 'at-2026-12-02T11:50:00Z' } }, none, NOW), true)
})

test('keyUsable: provider usage decides, and the early threshold applies', () => {
  assert.equal(keyUsable({ markers: {}, windows: [{ pct: 85, spent: false }] }, { ...none, early: 90 }, NOW), true)
  assert.equal(keyUsable({ markers: {}, windows: [{ pct: 91, spent: false }] }, { ...none, early: 90 }, NOW), false)
  assert.equal(keyUsable({ markers: {}, windows: [{ pct: 99, spent: false }] }, none, NOW), true)
  assert.equal(keyUsable({ markers: {}, windows: [{ pct: 100, spent: true }] }, none, NOW), false)
  // the highest window counts
  assert.equal(keyUsable({ markers: {}, windows: [{ pct: 10, spent: false }, { pct: 95, spent: false }] }, { ...none, early: 90 }, NOW), false)
})

test('keyUsable: a limit marker is cleared by fresh usage but stays without it', () => {
  const markers = { LIMIT: 'at-2026-12-02T08:00:00Z' }
  assert.equal(keyUsable({ markers, windows: [{ pct: 3, spent: false }] }, none, NOW), true)
  assert.equal(keyUsable({ markers }, none, NOW), false)
})

test('keyUsable: daily request and token limits', () => {
  assert.equal(keyUsable({ markers: {}, requests: 199 }, { ...none, rpd: 200 }, NOW), true)
  assert.equal(keyUsable({ markers: {}, requests: 200 }, { ...none, rpd: 200 }, NOW), false)
  assert.equal(keyUsable({ markers: {}, tokens: 499999 }, { ...none, tpdK: 500 }, NOW), true)
  assert.equal(keyUsable({ markers: {}, tokens: 500000 }, { ...none, tpdK: 500 }, NOW), false)
})

test('pickKey: stays put while the key in use is usable', () => {
  const keys = [{ ref: 'A', value: 'a', usable: true }, { ref: 'B', value: 'b', usable: true }]
  assert.equal(pickKey(keys, 'b', false), undefined)
})

test('pickKey: moves to the first usable key when the one in use is not', () => {
  const keys = [{ ref: 'A', value: 'a', usable: true }, { ref: 'B', value: 'b', usable: false }, { ref: 'C', value: 'c', usable: true }]
  assert.equal(pickKey(keys, 'b', false).ref, 'A')
})

test('pickKey: returns to the main key after a reset only when asked to', () => {
  const keys = [{ ref: 'A', value: 'a', usable: true }, { ref: 'B', value: 'b', usable: true }]
  assert.equal(pickKey(keys, 'b', true).ref, 'A')
  assert.equal(pickKey(keys, 'a', true), undefined)
})

test('pickKey: does nothing when no key is usable or the key in use is unlisted', () => {
  assert.equal(pickKey([{ ref: 'A', value: 'a', usable: false }], 'a', true), undefined)
  assert.equal(pickKey([{ ref: 'A', value: 'a', usable: true }], 'zzz', true), undefined)
})

test('reset times survive encoding', () => {
  const ms = Date.parse('2026-12-03T00:00:00Z')
  const enc = encodeReset(ms)
  assert.equal(enc.length, 19)
  assert.equal(decodeReset(enc), ms)
})
