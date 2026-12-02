/**
 * llm-key-loop v2 — walk one provider's own API keys, never another provider.
 *
 * Order per provider:  DEFAULT -> CHAIN_1 -> CHAIN_2 -> CHAIN_3 -> … -> stop
 *
 * - The adapter reads the ACTIVE slot `<PROVIDER>_API_KEY`. This plugin only
 *   ever writes into that slot; it never writes into the key list itself, so no
 *   key can be lost.
 * - The key list is `<PROVIDER>_API_KEY_DEFAULT`, then `<PROVIDER>_API_KEY_CHAIN_1..9`
 *   (only refs that hold a value; duplicates are skipped).
 * - On first start, if `_DEFAULT` is empty, the current active key is copied
 *   into it, so your default key is preserved.
 * - When a request fails with a key problem (spent allowance / quota, rejected
 *   key, rate limit), the key in use is marked failed for this turn and the next
 *   key that has not failed in this turn is activated, wrapping around the list.
 *   When every key has failed in the same turn the plugin STOPS and lets the
 *   error show. It never switches to a different provider.
 * - A new turn (your next message) starts a fresh lap from the key that is
 *   active now.
 *
 * No key value is ever logged. Status is printed as `[llm-key-loop]` lines and
 * written (without key values) to ~/.dsh/llm-key-loop-status.json.
 *
 * @module dsh-llm-key-loop
 */

import { readFile, readdir, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'

const name = 'llm-key-loop'
const inject = ['agents', 'credentials']

const MAX_CHAIN = 9
const DSH_HOME = process.env.DSH_HOME && process.env.DSH_HOME.length > 0 ? process.env.DSH_HOME : join(homedir(), '.dsh')
const CREDENTIALS_FILE = join(DSH_HOME, '.credentials.yaml')
const STATUS_FILE = join(DSH_HOME, 'llm-key-loop-status.json')
const COUNTS_FILE = join(DSH_HOME, 'llm-key-loop-counts.json')

/** Codes the host already uses for key problems. */
const KEY_CODES = new Set(['QUOTA', 'AUTH', 'RATE_LIMIT', 'ACCOUNT_QUOTA', 'ACCOUNT_TOKEN_INVALID'])
/** Codes that are never a key problem; switching keys cannot help. */
const NEVER = new Set(['ABORTED', 'CONTEXT_WINDOW_EXCEEDED', 'INVALID_REQUEST', 'EMPTY_RESPONSE', 'TIMEOUT', 'TRANSPORT', 'SERVER'])

const QUOTA_TAGS = [
  'plan_allowance_exhausted', 'allowance_exhausted', 'allowance used up', 'allowance is used up',
  'allowance for this period', 'pass allowance', 'insufficient_quota', 'insufficient quota',
  'insufficient balance', 'insufficient_balance', 'insufficient_credits', 'quota_exceeded',
  'quota exceeded', 'quota exhausted', 'usage_limit_reached', 'usage limit reached',
  'monthly usage limit', 'out of credits', 'credits exhausted', 'balance exhausted',
  'payment_required', 'payment required', 'billing',
]
const AUTH_TAGS = ['invalid_api_key', 'incorrect api key', 'invalid api key', 'unauthorized', 'authentication_error', 'api key expired', 'key revoked']
const RATE_TAGS = ['rate_limit_exceeded', 'rate limit', 'too many requests']

/** Default active-slot reference for a provider route id, e.g. token-harbor -> TOKEN_HARBOR_API_KEY. */
const REF_ALIASES = { 'deepseek-official': 'DEEPSEEK_API_KEY' }
function envRefOf(provider) {
  if (REF_ALIASES[provider]) return REF_ALIASES[provider]
  return `${provider.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_API_KEY`
}

/** The ordered list refs for a provider: DEFAULT, CHAIN_1..9. */
function listRefsOf(activeRef) {
  const refs = [`${activeRef}_DEFAULT`]
  for (let i = 1; i <= MAX_CHAIN; i += 1) refs.push(`${activeRef}_CHAIN_${i}`)
  return refs
}

/**
 * Decide whether a failure is a key problem.
 * @returns 'QUOTA' | 'AUTH' | 'RATE_LIMIT' | undefined
 */
function classify(failure) {
  if (failure === null || typeof failure !== 'object') return undefined
  const code = typeof failure.code === 'string' ? failure.code : ''
  if (NEVER.has(code)) return undefined
  if (KEY_CODES.has(code)) return code === 'ACCOUNT_QUOTA' ? 'QUOTA' : code === 'ACCOUNT_TOKEN_INVALID' ? 'AUTH' : code
  const status = typeof failure.status === 'number' ? failure.status : undefined
  if (status === 401 || status === 403) return 'AUTH'
  if (status === 402) return 'QUOTA'
  if (status === 429) return 'RATE_LIMIT'
  const text = `${code} ${typeof failure.message === 'string' ? failure.message : ''}`.toLowerCase()
  if (/\b(?:401|403)\b/.test(text)) return 'AUTH'
  for (const tag of AUTH_TAGS) if (text.includes(tag)) return 'AUTH'
  if (/\b402\b/.test(text)) return 'QUOTA'
  for (const tag of QUOTA_TAGS) if (text.includes(tag)) return 'QUOTA'
  if (/\b429\b/.test(text)) return 'RATE_LIMIT'
  for (const tag of RATE_TAGS) if (text.includes(tag)) return 'RATE_LIMIT'
  return undefined
}

/** Merge config over defaults. */
function resolveConfig(raw) {
  const src = raw !== null && typeof raw === 'object' ? raw : {}
  const providers = {}
  const rawProviders = src.providers !== null && typeof src.providers === 'object' ? src.providers : {}
  for (const [id, p] of Object.entries(rawProviders)) {
    const cfg = p !== null && typeof p === 'object' ? p : {}
    if (cfg.enabled === false) continue
    providers[id] = {
      activeRef: typeof cfg.activeRef === 'string' && cfg.activeRef ? cfg.activeRef : envRefOf(id),
    }
  }
  return { providers }
}

/**
 * Pure loop step, exported for tests.
 * @param keys - ordered `{ ref, value }` list (deduped, non-empty).
 * @param activeValue - value now in the active slot.
 * @param failed - Set of refs that already failed this turn (mutated: current key is added).
 * @returns `{ next, current }` — next `{ref,value,index}` to activate, or `next: undefined` to stop.
 */
function step(keys, activeValue, failed) {
  let current = keys.findIndex((k) => k.value === activeValue)
  if (current >= 0) failed.add(keys[current].ref)
  const start = current >= 0 ? current + 1 : 0
  for (let s = 0; s < keys.length; s += 1) {
    const index = (start + s) % keys.length
    if (!failed.has(keys[index].ref)) return { current, next: { ...keys[index], index } }
  }
  return { current, next: undefined }
}

// ── Switching rules (pure, unit-tested) ─────────────────────────────────────────
/** `<ACTIVE>_PREF` = `f-EEERN…` written by the Key Loop page: EEE switch-early percent (000 = off), R go back to the first usable key, N desktop notifications. */
function parsePref(value) {
  const m = typeof value === 'string' ? value.match(/^f-(\d{3})([01])([01])/) : null
  return m ? { early: Math.min(100, Number(m[1])), ret: m[2] === '1', notify: m[3] === '1' } : { early: 0, ret: false, notify: false }
}
/** A key marked rate-limited is tried again after this long. */
const RATE_COOLDOWN_MS = 120_000
const markerTime = (v) => {
  const m = typeof v === 'string' ? v.match(/^at-(.+)$/) : null
  const t = m ? Date.parse(m[1]) : Number.NaN
  return Number.isNaN(t) ? undefined : t
}
/**
 * Can this key take the next request?
 * @param info - `{ markers: { LIMIT, REJECTED, RATELIMITED } (stored values), windows?: [{ pct, spent }] (fresh provider usage), requests, tokens (today) }`
 * @param rules - `{ early (0 = off), rpd (0 = none), tpdK (thousand tokens, 0 = none) }`
 */
function keyUsable(info, rules, now = Date.now()) {
  if (info.markers?.REJECTED !== undefined) return false
  const rl = info.markers?.RATELIMITED
  if (rl !== undefined) {
    const t = markerTime(rl)
    if (t === undefined || now - t < RATE_COOLDOWN_MS) return false
  }
  if (rules.rpd > 0 && (info.requests ?? 0) >= rules.rpd) return false
  if (rules.tpdK > 0 && (info.tokens ?? 0) >= rules.tpdK * 1000) return false
  const w = info.windows
  if (Array.isArray(w) && w.length > 0) {
    if (w.some((x) => x.spent)) return false
    if (rules.early > 0 && Math.max(...w.map((x) => x.pct)) >= rules.early) return false
    return true
  }
  // No fresh usage from the provider: a key that hit its limit stays out until it works again.
  return info.markers?.LIMIT === undefined
}
/**
 * Which key should be in use before the next request?
 * @param keys - ordered `{ ref, value, usable }`.
 * @returns the key to switch to, or undefined to leave things alone.
 */
function pickKey(keys, activeValue, ret) {
  const first = keys.find((k) => k.usable)
  if (first === undefined) return undefined
  const cur = keys.find((k) => k.value === activeValue)
  if (cur === undefined) return undefined
  if (!ret && cur.usable) return undefined
  return first.value === activeValue ? undefined : first
}
/** `<ref>_RESET` = `e-` + epoch minutes in base 36 (5 chars) + 8 zeros + `0000`: when a used-up key is usable again. */
function encodeReset(ms) {
  const minutes = Math.max(0, Math.floor(ms / 60000))
  return `e-${minutes.toString(36).padStart(5, '0')}${'0'.repeat(8)}0000`
}
function decodeReset(value) {
  const m = typeof value === 'string' ? value.match(/^e-([0-9a-z]{5})/) : null
  return m ? parseInt(m[1], 36) * 60000 : undefined
}

function apply(ctx, rawConfig = {}) {
  const config = resolveConfig(rawConfig)
  const log = (msg) => console.log(`[llm-key-loop] ${msg}`)
  /** Providers listed in config are prepared at startup; any other provider is picked up on its first failure. */
  const ids = Object.keys(config.providers)
  const providerConf = (id) => config.providers[id] ?? { activeRef: envRefOf(id) }
  const disabled = new Set(
    Object.entries(rawConfig?.providers ?? {}).filter(([, p]) => p?.enabled === false).map(([id]) => id),
  )

  /** provider -> { turnKey, failed:Set, lastEvent } */
  const state = new Map()
  /** `provider|ref` -> { at, windows } : the provider's latest answer about each key's usage. */
  const usageMem = new Map()
  /** Agent identity for turn scoping. */
  const agentIds = new WeakMap()
  let agentSeq = 0
  const agentId = (agent) => {
    if (agent === null || typeof agent !== 'object') return 'none'
    let id = agentIds.get(agent)
    if (id === undefined) { agentSeq += 1; id = agentSeq; agentIds.set(agent, id) }
    return id
  }

  const resolveValue = async (ref) => {
    try {
      const r = await ctx.credentials.resolve(ref)
      return r !== undefined && r !== null && typeof r.value === 'string' && r.value.length > 0 ? r.value : undefined
    } catch {
      return undefined
    }
  }

  /** Ordered usable key list, duplicates removed. */
  const loadKeys = async (activeRef) => {
    const keys = []
    const seen = new Set()
    for (const ref of listRefsOf(activeRef)) {
      const value = await resolveValue(ref)
      if (value === undefined || seen.has(value)) continue
      seen.add(value)
      keys.push({ ref, value })
    }
    return keys
  }

  const writeStatus = async () => {
    const out = { updatedAt: new Date().toISOString(), providers: {} }
    for (const id of ids) {
      const { activeRef } = providerConf(id)
      const keys = await loadKeys(activeRef)
      const active = await resolveValue(activeRef)
      const st = state.get(id)
      out.providers[id] = {
        activeSlot: activeRef,
        activeKey: keys.find((k) => k.value === active)?.ref ?? (active ? 'unlisted key' : 'none'),
        order: keys.map((k) => ({ ref: k.ref, tail: k.value.slice(-4), failedThisTurn: st?.failed.has(k.ref) ?? false })),
        lastEvent: st?.lastEvent ?? null,
      }
    }
    await writeFile(STATUS_FILE, `${JSON.stringify(out, null, 2)}\n`, { mode: 0o600 }).catch(() => {})
  }

  /** Save the provider's current key as its DEFAULT when DEFAULT is empty, so it is never lost. */
  const ensureDefault = async (activeRef) => {
    const defRef = `${activeRef}_DEFAULT`
    if ((await resolveValue(defRef)) !== undefined) return
    const current = await resolveValue(activeRef)
    if (current === undefined) return
    await ctx.credentials.set(defRef, current)
    log(`saved current ${activeRef} as ${defRef}`)
  }

  const ready = (async () => {
    for (const id of ids) {
      const { activeRef } = providerConf(id)
      await ensureDefault(activeRef)
      const keys = await loadKeys(activeRef)
      log(`${id}: ${keys.length} key(s) in loop: ${keys.map((k) => k.ref.replace(`${activeRef}_`, '')).join(' -> ') || '(none)'}`)
    }
    await writeStatus()
  })().catch((e) => log(`startup failed: ${e instanceof Error ? e.message : String(e)}`))

  /** Status markers next to a key ref; the panel shows them as red badges. Values hold only a timestamp. */
  const MARKERS = { QUOTA: 'LIMIT', AUTH: 'REJECTED', RATE_LIMIT: 'RATELIMITED' }
  const markFailed = async (ref, reason) => {
    const suffix = MARKERS[reason] ?? 'LIMIT'
    await ctx.credentials.set(`${ref}_${suffix}`, `at-${new Date().toISOString()}`).catch(() => {})
    if ((await resolveValue(`${ref}_OK`)) !== undefined) await ctx.credentials.unset(`${ref}_OK`).catch(() => {})
  }
  const clearMarkers = async (ref) => {
    for (const suffix of [...Object.values(MARKERS), 'ERROR']) {
      if ((await resolveValue(`${ref}_${suffix}`)) !== undefined) await ctx.credentials.unset(`${ref}_${suffix}`).catch(() => {})
    }
  }

  /** On a successful model call, the key in use is healthy again: clear its red badge. */
  const markOk = async (provider) => {
    const { activeRef } = providerConf(provider)
    const active = await resolveValue(activeRef)
    if (active === undefined) return
    for (const ref of listRefsOf(activeRef)) {
      if ((await resolveValue(ref)) === active) { await clearMarkers(ref); return }
    }
  }

  // ── Desktop notifications (optional, per provider) ────────────────────────────
  const keyLabel = (ref) => (/_DEFAULT$/.test(ref) ? 'Main key' : `Key ${ref.match(/CHAIN_(\d+)$/)?.[1] ?? '?'}`)
  const notified = new Map()
  const wantsNotify = async (provider) => parsePref(await resolveValue(`${providerConf(provider).activeRef}_PREF`)).notify
  const notify = async (provider, event, text) => {
    if (!(await wantsNotify(provider))) return
    const k = `${provider}|${event}`
    if (Date.now() - (notified.get(k) ?? 0) < 30 * 60_000) return
    notified.set(k, Date.now())
    const title = `Key Loop · ${provider}`
    if (process.platform === 'darwin') execFile('osascript', ['-e', `display notification ${JSON.stringify(text)} with title ${JSON.stringify(title)}`], () => {})
    else if (process.platform === 'linux') execFile('notify-send', [title, text], () => {})
  }

  // ── Before each request: switch early, go back after a reset, honour daily limits ──
  // Settings come from the page as `<ACTIVE>_PREF`, `_RPD` (requests/day) and `_TPD` (thousand tokens/day).
  // With nothing set this does nothing, so behaviour is unchanged until the user opts in.
  const rulesOf = async (activeRef) => {
    const pref = parsePref(await resolveValue(`${activeRef}_PREF`))
    const rpd = Number(String((await resolveValue(`${activeRef}_RPD`)) ?? '').match(/^r-(\d{5})/)?.[1] ?? 0)
    const tpdK = Number(String((await resolveValue(`${activeRef}_TPD`)) ?? '').match(/^t-(\d{5})/)?.[1] ?? 0)
    return { pref, rules: { early: pref.early, rpd, tpdK } }
  }
  const infoOf = async (provider, ref, value, day, all) => {
    const markers = {}
    for (const m of ['LIMIT', 'REJECTED', 'RATELIMITED']) {
      const v = await resolveValue(`${ref}_${m}`)
      if (v !== undefined) markers[m] = v
    }
    const mem = usageMem.get(`${provider}|${ref}`)
    const windows = mem !== undefined && Date.now() - mem.at < 5 * 60_000 ? mem.windows : undefined
    const c = all[provider]?.[keyId(value)]
    return { markers, windows, requests: c?.day === day ? c.requests : 0, tokens: c?.day === day ? c.tokens : 0 }
  }
  const preAt = new Map()
  const preflight = async (provider) => {
    if (Date.now() - (preAt.get(provider) ?? 0) < 2000) return
    preAt.set(provider, Date.now())
    await ready
    const pc = providerConf(provider)
    if ((await resolveValue(`${pc.activeRef}_PIN`)) !== undefined) return
    const { pref, rules } = await rulesOf(pc.activeRef)
    if (rules.early === 0 && !pref.ret && rules.rpd === 0 && rules.tpdK === 0) return
    const keys = await loadKeys(pc.activeRef)
    if (keys.length < 2) return
    const day = dayIn(await zoneOf(provider))
    const all = await loadCounts()
    for (const k of keys) k.usable = keyUsable(await infoOf(provider, k.ref, k.value, day, all), rules)
    const active = await resolveValue(pc.activeRef)
    const choice = pickKey(keys, active, pref.ret)
    if (choice === undefined) {
      if (keys.every((k) => !k.usable)) notify(provider, 'exhausted', `All ${keys.length} keys are used up or unavailable.`).catch(() => {})
      return
    }
    const fromKey = keys.find((k) => k.value === active)
    await ctx.credentials.set(pc.activeRef, choice.value)
    let st = state.get(provider)
    if (st === undefined) { st = { turnKey: '', failed: new Set(), lastEvent: null }; state.set(provider, st) }
    st.lastEvent = { at: new Date().toISOString(), type: 'switched-before-request', from: fromKey?.ref ?? 'unlisted key', to: choice.ref }
    log(`${provider}: ${fromKey?.ref ?? 'key'} -> ${choice.ref} before the request (${fromKey?.usable === false ? 'key at its limit' : 'back to the first usable key'})`)
    await writeStatus()
    scheduleUsage(provider)
    if (fromKey?.usable === false) notify(provider, `switch|${choice.ref}`, `${keyLabel(fromKey.ref)} is used up. Now using ${keyLabel(choice.ref)}.`).catch(() => {})
  }
  const withTimeout = (promise, ms) => new Promise((resolve) => {
    const t = setTimeout(resolve, ms)
    promise.then(() => { clearTimeout(t); resolve() }, () => { clearTimeout(t); resolve() })
  })

  ctx.on('llm/stream', (options, next) => {
    const provider = options?.provider
    if (typeof provider !== 'string' || disabled.has(provider)) return next()
    return (async function* () {
      await withTimeout(preflight(provider), 2500)
      const source = next()
      let finish
      let tokens = 0
      for await (const chunk of source) {
        if (chunk !== null && typeof chunk === 'object') {
          if (chunk.type === 'finish') finish = chunk
          else if (chunk.type === 'usage' && chunk.usage) tokens = Number(chunk.usage.totalTokens ?? (Number(chunk.usage.inputTokens) || 0) + (Number(chunk.usage.outputTokens) || 0)) || tokens
        }
        yield chunk
      }
      if (finish !== undefined && finish.reason?.kind !== 'error') {
        markOk(provider).catch(() => {})
        countLocal(provider, tokens).catch(() => {})
      }
      scheduleUsage(provider)
    })()
  })

  // ── Key test (the panel's plug button) ─────────────────────────────────────
  // The panel cannot read key values, so it asks by writing `<ref>_TESTREQ`.
  // We send a 1-token request with that key and answer with markers:
  //   `<ref>_OK` on success, or `<ref>_LIMIT|REJECTED|RATELIMITED|ERROR` on failure.
  /** Every profile's patch file (desktop, web, tui, …); the first that declares the provider wins. */
  const profilePatches = async () => {
    const dir = join(DSH_HOME, 'profiles')
    const names = await readdir(dir).catch(() => [])
    names.sort((a, b) => (a === 'desktop' ? -1 : b === 'desktop' ? 1 : a.localeCompare(b)))
    return names.map((n) => join(dir, n, 'cordis.patch.yml'))
  }
  const RESULT_SUFFIXES = ['OK', 'ERROR', ...Object.values(MARKERS)]

  /** Find a provider's baseURL, api style, and first model id in the profile patch. */
  const endpointOf = async (provider) => {
    for (const file of await profilePatches()) {
      const found = parseEndpoint(await readFile(file, 'utf8').catch(() => ''), provider)
      if (found !== undefined) return found
    }
    return undefined
  }
  const parseEndpoint = (text, provider) => {
    const lines = text.split('\n')
    const head = lines.findIndex((l) => new RegExp(`^(\\s+)${provider.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:\\s*$`).test(l))
    if (head < 0) return undefined
    const indent = lines[head].match(/^(\s*)/)[1].length
    const out = {}
    for (let i = head + 1; i < lines.length; i += 1) {
      const line = lines[i]
      if (line.trim() === '') continue
      if (line.match(/^(\s*)/)[1].length <= indent) break
      const base = line.match(/^\s+baseURL:\s*['"]?([^'"\s]+)/)
      if (base && out.baseURL === undefined) out.baseURL = base[1].replace(/\/+$/, '')
      const api = line.match(/^\s+api:\s*['"]?([^'"\s]+)/)
      if (api && out.api === undefined) out.api = api[1]
      const model = line.match(/^\s+-\s+id:\s*['"]?([^'"\s]+)/)
      if (model && out.model === undefined) out.model = model[1]
    }
    return out.baseURL === undefined ? undefined : out
  }

  /** Which provider a key ref belongs to: the active-slot prefix before `_API_KEY`. */
  const providerOfRef = (ref) => {
    const m = ref.match(/^(.*)_API_KEY(?:_DEFAULT|_CHAIN_\d+)?$/)
    if (!m) return undefined
    return m[1].toLowerCase().replace(/_/g, '-')
  }

  const testing = new Set()
  const runTest = async (ref) => {
    if (testing.has(ref)) return
    testing.add(ref)
    try {
      const provider = providerOfRef(ref)
      const key = await resolveValue(ref)
      const ep = provider === undefined ? undefined : await endpointOf(provider)
      let suffix
      if (key === undefined || ep === undefined) {
        suffix = 'ERROR'
        log(`test ${ref}: ${key === undefined ? 'no key stored' : `no endpoint found for ${provider}`}`)
      } else {
        const chat = ep.api === undefined || /openai|completions/i.test(ep.api)
        const url = chat && ep.model ? `${ep.baseURL}/chat/completions` : `${ep.baseURL}/models`
        const init = chat && ep.model
          ? { method: 'POST', body: JSON.stringify({ model: ep.model, messages: [{ role: 'user', content: 'hi' }], max_tokens: 1 }) }
          : { method: 'GET' }
        try {
          const res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(30_000) })
          const body = res.ok ? '' : (await res.text().catch(() => '')).slice(0, 400)
          if (res.ok) suffix = 'OK'
          else suffix = MARKERS[classify({ code: '', status: res.status, message: body })] ?? 'ERROR'
          // A 1-token chat can fail on the provider's side (e.g. 500 "empty response") although the key is fine: confirm with the model list.
          if (suffix === 'ERROR' && res.status >= 500 && init.method === 'POST') {
            const alt = await fetch(`${ep.baseURL}/models`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(20_000) }).catch(() => undefined)
            if (alt?.ok) suffix = 'OK'
          }
          log(`test ${ref}: HTTP ${res.status} -> ${suffix}`)
        } catch (e) {
          suffix = 'ERROR'
          log(`test ${ref}: request failed (${e instanceof Error ? e.message : String(e)})`)
        }
      }
      for (const s of RESULT_SUFFIXES) if (s !== suffix && (await resolveValue(`${ref}_${s}`)) !== undefined) await ctx.credentials.unset(`${ref}_${s}`).catch(() => {})
      await ctx.credentials.set(`${ref}_${suffix}`, `at-${new Date().toISOString()}`).catch(() => {})
    } finally {
      await ctx.credentials.unset(`${ref}_TESTREQ`).catch(() => {})
      testing.delete(ref)
    }
  }

  // ── Manual key choice (model menu → Key) ─────────────────────────────────────
  // The menu writes `<ACTIVE>_PIN` = `p-D0000…` (main key), `p-C000N…` (Key N chain
  // slot) or `p-A0000…` (keep the key in use). While a pin exists the loop does not
  // switch that provider; removing the pin ("Default") turns automatic switching back on.
  const pinTarget = (activeRef, value) => {
    const m = typeof value === 'string' ? value.match(/^p-([DCA])(\d{4})/) : null
    if (!m) return undefined
    if (m[1] === 'D') return `${activeRef}_DEFAULT`
    if (m[1] === 'C') return `${activeRef}_CHAIN_${Number(m[2])}`
    return activeRef
  }
  const applyPin = async (activeRef) => {
    const ref = pinTarget(activeRef, await resolveValue(`${activeRef}_PIN`))
    if (ref === undefined || ref === activeRef) return
    const key = await resolveValue(ref)
    if (key === undefined) return
    if ((await resolveValue(activeRef)) === key) return
    await ctx.credentials.set(activeRef, key)
    const provider = activeRef.replace(/_API_KEY$/, '').toLowerCase().replace(/_/g, '-')
    log(`${provider}: switched by hand to ${ref} (pinned; automatic switching paused)`)
    scheduleUsage(provider)
  }

  ctx.on('credentials/reference-updated', (ref) => {
    const name = String(ref)
    if (name.endsWith('_API_KEY_PIN')) applyPin(name.slice(0, -'_PIN'.length)).catch(() => {})
    if (name.endsWith('_TESTREQ')) resolveValue(name).then((v) => { if (v !== undefined) runTest(name.slice(0, -'_TESTREQ'.length)) })
  })
  // Fallback: pick up requests even if the update event is not delivered to this plugin.
  const sweep = setInterval(async () => {
    const text = await readFile(CREDENTIALS_FILE, 'utf8').catch(() => '')
    for (const m of text.matchAll(/^\s+([A-Z0-9_]+)_TESTREQ:/gm)) runTest(m[1])
    for (const m of text.matchAll(/^\s+([A-Z0-9_]+_API_KEY)_PIN:/gm)) applyPin(m[1]).catch(() => {})
  }, 3000)
  ctx.effect(() => () => clearInterval(sweep), 'llm-key-loop: test sweep')

  // ── Allowance usage ─────────────────────────────────────────────────────────
  // Each source reads a provider's own, key-authenticated usage API and returns
  // limit windows: { kind, pct, spent, resetAt }. Published per key as
  //   `<ref>_USAGE`, `<ref>_USAGE2`, `<ref>_USAGE3` = `u-PPPFW` + 8 zeros + `MMDD`
  // so the credential store's masked preview (identifier + first 5 + last 4)
  // carries it to the panel. PPP = percent used, F = n normal | x spent,
  // W = window: w weekly | m monthly | h 5-hour | p plan period, MMDD = local reset date.
  // `_USAGE` is the window closest to its limit. No key value is ever exposed.
  const pctOf = (used, total) => (Number(total) > 0 ? (Number(used) / Number(total)) * 100 : 0)
  const USAGE_SOURCES = [
    {
      // Token Harbor: weekly Pass allowance (docs: /docs/api/allowance)
      match: /(^|\.)tokenharbor\.ai$/i,
      url: () => 'https://tokenharbor.ai/api/cli/free-tier',
      parse: (d) => {
        const onPlan = d.on_plan === true
        return [{ kind: 'w', pct: Number(onPlan ? d.plan_used_pct : d.used_pct) || 0, spent: onPlan ? d.plan_exhausted === true : d.exhausted === true, resetAt: d.reset_at }]
      },
    },
    {
      // Xiaomi MiMo Token Plan: credits for the plan period (docs: api/asset/credits-get)
      match: /(^|\.)xiaomimimo\.com$/i,
      url: (ep) => `${ep.baseURL}/platform/token_plan`,
      parse: (d) => {
        const q = d.quota ?? {}
        const end = typeof d.period?.end_at === 'string' ? `${d.period.end_at.replace(' ', 'T')}Z` : undefined
        return [{ kind: 'p', pct: pctOf(q.used_credits, q.total_credits), spent: Number(q.remaining_credits) <= 0 && Number(q.total_credits) > 0, resetAt: end }]
      },
    },
    {
      // ClinePass: 5-hour, weekly and monthly windows (Cline dashboard endpoint)
      match: /(^|\.)cline\.bot$/i,
      url: () => 'https://api.cline.bot/api/v1/users/me/plan/usage-limits',
      parse: (d) => {
        const kinds = { five_hour: 'h', weekly: 'w', monthly: 'm' }
        return (d.data?.limits ?? []).filter((l) => kinds[l.type]).map((l) => ({ kind: kinds[l.type], pct: Number(l.percentUsed) || 0, spent: Number(l.percentUsed) >= 100, resetAt: l.resetsAt }))
      },
    },
  ]
  const usageCache = new Map() // `${url}|${key}` -> { at, data }
  const USAGE_TTL_MS = 30_000

  const usageSourceOf = async (provider) => {
    const ep = await endpointOf(provider)
    if (ep === undefined) return undefined
    let host
    try { host = new URL(ep.baseURL).hostname } catch { return undefined }
    const source = USAGE_SOURCES.find((s) => s.match.test(host))
    return source === undefined ? undefined : { ...source, endpoint: ep }
  }

  const fetchUsage = async (source, key) => {
    const url = source.url(source.endpoint)
    const id = `${url}|${key}`
    const hit = usageCache.get(id)
    if (hit !== undefined && Date.now() - hit.at < USAGE_TTL_MS) return hit.data
    const res = await fetch(url, { headers: { Authorization: `Bearer ${key}`, 'api-key': key }, signal: AbortSignal.timeout(15_000) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = source.parse(await res.json())
    usageCache.set(id, { at: Date.now(), data })
    return data
  }

  const encodeWindow = (w) => {
    const pct = Math.max(0, Math.min(100, Math.round(w.pct)))
    let mmdd = '0000'
    if (typeof w.resetAt === 'string') {
      const t = new Date(w.resetAt)
      if (!Number.isNaN(t.getTime())) mmdd = `${String(t.getMonth() + 1).padStart(2, '0')}${String(t.getDate()).padStart(2, '0')}`
    }
    return `u-${String(pct).padStart(3, '0')}${w.spent ? 'x' : 'n'}${w.kind}${'0'.repeat(8)}${mmdd}`
  }

  /** Providers that have a usage source and stored keys, from the credential file. */
  const usageProviders = async () => {
    const text = await readFile(CREDENTIALS_FILE, 'utf8').catch(() => '')
    const found = new Set()
    for (const m of text.matchAll(/^\s+([A-Z0-9_]+)_API_KEY:/gm)) found.add(m[1].toLowerCase().replace(/_/g, '-'))
    const out = []
    for (const id of found) {
      if (disabled.has(id)) continue
      const source = await usageSourceOf(id)
      if (source !== undefined) out.push({ id, source })
    }
    return out
  }

  const refreshUsage = async (only) => {
    await Promise.all((await usageProviders()).map(async ({ id, source }) => {
      if (only !== undefined && only !== id) return
      const { activeRef } = providerConf(id)
      for (const ref of [activeRef, ...listRefsOf(activeRef)]) {
        const key = await resolveValue(ref)
        if (key === undefined) continue
        let windows
        try { windows = await fetchUsage(source, key) } catch { continue }
        if (!Array.isArray(windows) || windows.length === 0) continue
        usageMem.set(`${id}|${ref}`, { at: Date.now(), windows })
        const ordered = [...windows].sort((a, b) => (b.spent - a.spent) || (b.pct - a.pct))
        const spent = ordered.some((w) => w.spent)
        const names = ['USAGE', 'USAGE2', 'USAGE3']
        for (let i = 0; i < names.length; i += 1) {
          const want = ordered[i] === undefined ? undefined : encodeWindow(ordered[i])
          const have = await resolveValue(`${ref}_${names[i]}`)
          if (want === undefined && have !== undefined) await ctx.credentials.unset(`${ref}_${names[i]}`).catch(() => {})
          else if (want !== undefined && want !== have) await ctx.credentials.set(`${ref}_${names[i]}`, want).catch(() => {})
        }
        const resets = ordered.filter((w) => w.spent && typeof w.resetAt === 'string').map((w) => Date.parse(w.resetAt)).filter((t) => !Number.isNaN(t))
        const wantReset = spent && resets.length > 0 ? encodeReset(Math.max(...resets)) : undefined
        const haveReset = await resolveValue(`${ref}_RESET`)
        if (wantReset === undefined && haveReset !== undefined) await ctx.credentials.unset(`${ref}_RESET`).catch(() => {})
        else if (wantReset !== undefined && wantReset !== haveReset) await ctx.credentials.set(`${ref}_RESET`, wantReset).catch(() => {})
        const enc = { spent }
        if (ref === activeRef) continue
        // Keep the red badge in step with the provider's own answer.
        const limited = (await resolveValue(`${ref}_LIMIT`)) !== undefined
        if (enc.spent && !limited) await ctx.credentials.set(`${ref}_LIMIT`, `at-${new Date().toISOString()}`).catch(() => {})
        if (!enc.spent && limited) await ctx.credentials.unset(`${ref}_LIMIT`).catch(() => {})
      }
    }))
  }

  let usageTimer
  /** Debounced refresh after a switch or a finished reply. */
  const scheduleUsage = (provider) => {
    clearTimeout(usageTimer)
    usageTimer = setTimeout(() => { refreshUsage(provider).catch(() => {}) }, 3000)
  }
  setTimeout(() => { refreshUsage().catch(() => {}) }, 2000)
  const usagePoll = setInterval(() => { refreshUsage().catch(() => {}) }, 60_000)
  ctx.effect(() => () => { clearInterval(usagePoll); clearTimeout(usageTimer) }, 'llm-key-loop: usage poll')

  // ── Local usage count (for providers whose API keys cannot read their own usage) ──
  // Every successful reply is counted per key in COUNTS_FILE (numbers only; keys are
  // identified by a short hash). The day resets at local midnight.
  // Published as `<ref>_LOCAL` = `l-RRRRZ` + 8 zeros + `TTTT`, so the masked preview
  // carries it: RRRR requests today (capped 9999), Z = l (local-midnight reset),
  // TTTT = tokens today (4 digits, or compact like 142K / 1.8M / 12M_).
  // An optional daily request limit `<ACTIVE>_RPD` = `r-NNNNN…` (written by the panel)
  // turns the count into a "Daily" percentage for providers with no usage API.
  const keyId = (key) => createHash('sha256').update(key).digest('hex').slice(0, 12)
  const zoneOf = async () => 'l'
  const dayIn = (_zone, at = new Date()) => new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)
  const compact = (n) => {
    if (n < 10000) return String(n).padStart(4, '0')
    const fmt = (v, u) => { const t = v >= 100 ? String(Math.round(v)) : v >= 10 ? String(Math.round(v)) : v.toFixed(1); return `${t}${u}`.slice(0, 4).padEnd(4, '_') }
    if (n < 1e6) return fmt(n / 1e3, 'K')
    if (n < 1e9) return fmt(n / 1e6, 'M')
    return fmt(n / 1e9, 'B')
  }
  let counts
  const loadCounts = async () => {
    if (counts === undefined) counts = JSON.parse(await readFile(COUNTS_FILE, 'utf8').catch(() => '{}') || '{}')
    return counts
  }
  let countsWrite = Promise.resolve()
  const saveCounts = () => { countsWrite = countsWrite.then(() => writeFile(COUNTS_FILE, `${JSON.stringify(counts)}\n`, { mode: 0o600 })).catch(() => {}); return countsWrite }

  /** Replies finishing together must not overwrite each other's count: one at a time. */
  let countChain = Promise.resolve()
  const countLocal = (provider, tokens) => {
    const run = countChain.then(() => countLocalNow(provider, tokens))
    countChain = run.catch(() => {})
    return run
  }
  const countLocalNow = async (provider, tokens) => {
    const { activeRef } = providerConf(provider)
    const key = await resolveValue(activeRef)
    if (key === undefined) return
    const zone = await zoneOf(provider)
    const day = dayIn(zone)
    const all = await loadCounts()
    const p = (all[provider] ??= {})
    const id = keyId(key)
    const c = p[id]?.day === day ? p[id] : { day, requests: 0, tokens: 0 }
    c.requests += 1
    c.tokens += Math.max(0, Math.round(tokens) || 0)
    p[id] = c
    await saveCounts()
    await publishLocal(provider)
  }

  const publishLocal = async (provider) => {
    const { activeRef } = providerConf(provider)
    const zone = await zoneOf(provider)
    const day = dayIn(zone)
    const all = await loadCounts()
    const p = all[provider] ?? {}
    const active = await resolveValue(activeRef)
    const rpd = String((await resolveValue(`${activeRef}_RPD`)) ?? '').match(/^r-(\d{5})/)
    const limit = rpd ? Number(rpd[1]) : 0
    const tpd = String((await resolveValue(`${activeRef}_TPD`)) ?? '').match(/^t-(\d{5})/)
    const tpdK = tpd ? Number(tpd[1]) : 0
    const hasSource = (await usageSourceOf(provider)) !== undefined
    for (const ref of [activeRef, ...listRefsOf(activeRef)]) {
      const key = await resolveValue(ref)
      if (key === undefined) continue
      const c = p[keyId(key)]
      const requests = c?.day === day ? c.requests : 0
      const tokens = c?.day === day ? c.tokens : 0
      const want = `l-${String(Math.min(requests, 9999)).padStart(4, '0')}${zone}${'0'.repeat(8)}${compact(tokens)}`
      if ((await resolveValue(`${ref}_LOCAL`)) !== want) await ctx.credentials.set(`${ref}_LOCAL`, want).catch(() => {})
      if (!hasSource && (ref !== activeRef || key === active)) {
        // No provider usage API: turn the local count into a "Daily" window when a limit is set.
        const capped = (limit > 0 && requests >= limit) || (tpdK > 0 && tokens >= tpdK * 1000)
        const pct = Math.max(limit > 0 ? (requests / limit) * 100 : 0, tpdK > 0 ? (tokens / (tpdK * 1000)) * 100 : 0)
        const usage = limit > 0 || tpdK > 0 ? encodeWindow({ kind: 'd', pct, spent: capped, resetAt: undefined }) : undefined
        const midnight = new Date(); midnight.setHours(24, 0, 0, 0)
        const wantReset = capped ? encodeReset(midnight.getTime()) : undefined
        const haveReset = await resolveValue(`${ref}_RESET`)
        if (wantReset === undefined && haveReset !== undefined) await ctx.credentials.unset(`${ref}_RESET`).catch(() => {})
        else if (wantReset !== undefined && wantReset !== haveReset) await ctx.credentials.set(`${ref}_RESET`, wantReset).catch(() => {})
        const have = await resolveValue(`${ref}_USAGE`)
        if (usage === undefined && have !== undefined && /^u-\d{3}[nx]d/.test(have)) await ctx.credentials.unset(`${ref}_USAGE`).catch(() => {})
        else if (usage !== undefined && usage !== have) await ctx.credentials.set(`${ref}_USAGE`, usage).catch(() => {})
      }
    }
  }

  /** Re-publish every counted provider (new day, limit change, key switch). */
  const publishAllLocal = async () => {
    const all = await loadCounts()
    const text = await readFile(CREDENTIALS_FILE, 'utf8').catch(() => '')
    const ids = new Set(Object.keys(all))
    for (const m of text.matchAll(/^\s+([A-Z0-9_]+)_API_KEY_(?:RPD|TPD):/gm)) ids.add(m[1].toLowerCase().replace(/_/g, '-'))
    for (const id of ids) await publishLocal(id).catch(() => {})
  }
  setTimeout(() => { publishAllLocal().catch(() => {}) }, 2500)
  const localPoll = setInterval(() => { publishAllLocal().catch(() => {}) }, 60_000)
  ctx.effect(() => () => clearInterval(localPoll), 'llm-key-loop: local count poll')
  ctx.on('credentials/reference-updated', (ref) => {
    const name = String(ref)
    if (name.endsWith('_API_KEY_RPD') || name.endsWith('_API_KEY_TPD')) publishLocal(name.slice(0, -'_API_KEY_RPD'.length).toLowerCase().replace(/_/g, '-')).catch(() => {})
  })

  /** Serialize rotations per provider so concurrent failures don't skip keys. */
  const queues = new Map()

  const handle = async (payload, next) => {
    const { provider, failure, agent, turn, signal } = payload
    if (typeof provider !== 'string' || provider === '' || disabled.has(provider)) return next()
    const reason = classify(failure)
    if (reason === undefined) return next()
    await ready
    const pc = providerConf(provider)
    if ((await resolveValue(`${pc.activeRef}_PIN`)) !== undefined) {
      log(`${provider}: ${reason} on a key chosen by hand; not switching (pick Default in the model menu to resume)`)
      if (/^p-/.test(String(await resolveValue(`${pc.activeRef}_PIN`)))) {
        const active = await resolveValue(pc.activeRef)
        for (const ref of listRefsOf(pc.activeRef)) if ((await resolveValue(ref)) === active) { await markFailed(ref, reason); break }
      }
      return next()
    }
    // Only providers with at least one backup key take part; adding keys in the panel opts a provider in.
    const hasBackup = await (async () => {
      for (const ref of listRefsOf(pc.activeRef).slice(1)) if ((await resolveValue(ref)) !== undefined) return true
      return false
    })()
    if (!hasBackup) return next()
    await ensureDefault(pc.activeRef)
    if (!ids.includes(provider)) ids.push(provider)

    const turnKey = `${agentId(agent)}:${typeof turn === 'number' ? turn : 0}`
    let st = state.get(provider)
    if (st === undefined || st.turnKey !== turnKey) {
      st = { turnKey, failed: new Set(), lastEvent: st?.lastEvent ?? null }
      state.set(provider, st)
    }

    const keys = await loadKeys(pc.activeRef)
    if (keys.length < 2) {
      log(`${provider}: ${reason} but only ${keys.length} key(s) stored; nothing to switch to`)
      return next()
    }
    const active = await resolveValue(pc.activeRef)
    const { current, next: choice } = step(keys, active, st.failed)
    const from = current >= 0 ? keys[current].ref : 'unlisted key'
    if (current >= 0) await markFailed(from, reason)
    if (current >= 0 && reason === 'AUTH') notify(provider, `rejected|${from}`, `${keyLabel(from)} was rejected by the provider. Check or replace it.`).catch(() => {})

    if (choice === undefined) {
      notify(provider, 'exhausted', `All ${keys.length} keys failed. Nothing left to switch to.`).catch(() => {})
      st.lastEvent = { at: new Date().toISOString(), type: 'stopped', reason, from, message: `all ${keys.length} keys failed this turn` }
      log(`${provider}: all ${keys.length} keys failed this turn (${reason}); stopping, not switching provider`)
      await writeStatus()
      return next()
    }
    if (signal?.aborted === true) return undefined

    await ctx.credentials.set(pc.activeRef, choice.value)
    st.lastEvent = { at: new Date().toISOString(), type: 'rotated', reason, from, to: choice.ref }
    log(`${provider}: ${from} failed (${reason}) -> switched to ${choice.ref} [${st.failed.size}/${keys.length} failed this turn]`)
    await writeStatus()
    scheduleUsage(provider)
    if (reason !== 'AUTH') notify(provider, `switch|${choice.ref}`, `${keyLabel(from)} is used up. Now using ${keyLabel(choice.ref)}.`).catch(() => {})
    return { kind: 'retry' }
  }

  ctx.on('agent/request-error', (payload, next) => {
    const id = payload?.provider
    const prev = queues.get(id) ?? Promise.resolve()
    const result = prev.then(() => handle(payload, next)).catch((e) => {
      log(`handler error, passing failure on: ${e instanceof Error ? e.message : String(e)}`)
      return next()
    })
    queues.set(id, result.then(() => undefined, () => undefined))
    return result
  })

  ctx.effect(() => () => { state.clear(); queues.clear() }, 'llm-key-loop: clear state')
}

export { apply, classify, decodeReset, encodeReset, envRefOf, inject, keyUsable, listRefsOf, name, parsePref, pickKey, resolveConfig, step }
