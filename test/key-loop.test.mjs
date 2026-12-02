import assert from 'node:assert/strict'
import { test } from 'node:test'
import { classify, envRefOf, listRefsOf, resolveConfig, step } from '../index.js'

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
