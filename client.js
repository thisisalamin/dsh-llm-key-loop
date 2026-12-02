window.__ModuleLoader__.load({
  id: 'dsh-llm-key-loop',
  factory: (require) => {
    const module = { exports: {} }
    const React = require('react')
    const h = React.createElement

    const MAX_CHAIN = 9
    /** Status markers the server half writes next to a key when it fails; cleared when the key works again. */
    const MARKERS = [
      { suffix: 'LIMIT', label: 'Limit' },
      { suffix: 'REJECTED', label: 'Rejected' },
      { suffix: 'RATELIMITED', label: 'Throttled' },
      { suffix: 'ERROR', label: 'Error' },
    ]
    /** Every per-key status ref the panel reads: failures, test OK, and a pending test request. */
    const STATUS = [...MARKERS.map((m) => m.suffix), 'OK', 'TESTREQ', 'USAGE', 'USAGE2', 'USAGE3', 'LOCAL', 'NAME', 'RESET']
    const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    const WINDOWS = { w: ['Weekly', 'weekly'], m: ['Monthly', 'monthly'], h: ['5-hour', '5-hour'], p: ['Plan', 'plan'], f: ['Free', 'free'], d: ['Daily', 'daily'] }
    /** Decode the server's local count `<ref>_LOCAL`: l-RRRRZ••••••••TTTT. */
    const decodeLocal = (masked) => {
      const m = typeof masked === 'string' ? masked.match(/^l-(\d{4})([pl])•+(.{4})$/) : null
      if (!m) return undefined
      const t = m[3]
      const tokens = /^\d{4}$/.test(t) ? String(Number(t)) : t.replace(/_+$/, '')
      return { requests: Number(m[1]), zone: m[2], tokens }
    }
    /** Next local midnight, as clock text. */
    const nextResetText = () => {
      const now = new Date()
      const at = new Date(now); at.setHours(24, 0, 0, 0)
      return `tomorrow ${at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
    }
    /** Decode the server's `<ref>_USAGE*` masked preview: u-PPPFW••••••••MMDD. */
    const decodeUsage = (masked) => {
      const m = typeof masked === 'string' ? masked.match(/^u-(\d{3})([nxfF])(\w)•+(\d{2})(\d{2})$/) : null
      if (!m) return undefined
      const month = Number(m[4]); const day = Number(m[5])
      const kind = WINDOWS[m[3]] ? m[3] : m[2] === 'f' || m[2] === 'F' ? 'f' : 'w'
      return { pct: Number(m[1]), spent: m[2] === 'x' || m[2] === 'F', kind, name: WINDOWS[kind][0], reset: month >= 1 && month <= 12 ? `${MONTHS[month - 1]} ${day}` : null }
    }
    const resetText = (u) => (u.reset ? `${u.kind === 'p' ? 'ends' : 'resets'} ${u.reset}` : '')
    const usageColor = (u) => (u.spent || u.pct >= 90 ? '#e05252' : u.pct >= 70 ? '#e0a13a' : '#2fbf6b')
    const usageTitle = (u) => `${u.pct}% of the ${WINDOWS[u.kind][1]} allowance used${u.spent ? ' (spent)' : ''}${u.reset ? ` · ${resetText(u)}` : ''}`
    /** Key name `<ref>_NAME` = `n-` + first 5 chars + 8 zeros + last 4 chars (9 max, padded with ~): the masked preview carries it. */
    const decodeName = (masked) => { const m = typeof masked === 'string' ? masked.match(/^n-(.{5})•+(.{4})$/) : null; return m ? (m[1] + m[2]).replace(/~+$/, '') : '' }
    const encodeName = (name) => { const p = name.replace(/[•\u0000-\u001f]/g, '').slice(0, 9).padEnd(9, '~'); return `n-${p.slice(0, 5)}${'0'.repeat(8)}${p.slice(5)}` }
    /** Switching settings `<ACTIVE>_PREF` = `f-EEERN…` (early %, return to first usable key, notifications). */
    const decodePref = (masked) => { const m = typeof masked === 'string' ? masked.match(/^f-(\d{3})([01])([01])/) : null; return m ? { early: Number(m[1]), ret: m[2] === '1', notify: m[3] === '1' } : { early: 0, ret: false, notify: false } }
    const encodePref = (p) => `f-${String(p.early).padStart(3, '0')}${p.ret ? 1 : 0}${p.notify ? 1 : 0}${'0'.repeat(8)}0000`
    const decodeCap = (masked, tag) => { const m = typeof masked === 'string' ? masked.match(new RegExp(`^${tag}-(\\d{5})`)) : null; return m ? Number(m[1]) : 0 }
    const encodeCap = (tag, n) => `${tag}-${String(Math.min(n, 99999)).padStart(5, '0')}${'0'.repeat(8)}0000`
    /** `<ref>_RESET`: when a used-up key is usable again (epoch minutes, base 36). */
    const decodeResetAt = (masked) => { const m = typeof masked === 'string' ? masked.match(/^e-([0-9a-z]{5})/) : null; return m ? parseInt(m[1], 36) * 60000 : undefined }
    const inText = (ms) => {
      const mins = Math.max(1, Math.round((ms - Date.now()) / 60000))
      if (mins >= 2880) return `${Math.floor(mins / 1440)} d ${Math.round((mins % 1440) / 60)} h`
      if (mins >= 60) return `${Math.floor(mins / 60)} h ${String(mins % 60).padStart(2, '0')} m`
      return `${mins} m`
    }
    /** Ordered, de-duplicated key rows for a provider, as the panel numbers them. */
    const keyRowsOf = (provider, info) => {
      const active = envRefOf(provider)
      const refs = listRefsOf(active)
      const seen = new Set()
      const rows = refs.filter((r) => info[r]?.configured).filter((r) => {
        const m = info[r]?.masked
        if (m === undefined) return true
        if (seen.has(m)) return false
        seen.add(m); return true
      })
      const pending = !info[refs[0]]?.configured && info[active]?.configured === true
      if (pending) rows.unshift(active)
      const baseLabel = (i) => (i === 0 && (rows[0] === active || rows[0] === refs[0]) ? 'Main key' : `Key ${i + (rows[0] === active || rows[0] === refs[0] ? 0 : 1)}`)
      const label = (i) => { const n = decodeName(info[`${rows[i]}_NAME`]?.masked); return n ? `${baseLabel(i)} · ${n}` : baseLabel(i) }
      const activeMasked = info[active]?.masked
      const inUse = rows.findIndex((r) => activeMasked !== undefined && info[r]?.masked === activeMasked)
      return { active, refs, rows, label, inUse }
    }
    const PLUG = 'M7 2v4M13 2v4M5 6h10v3a5 5 0 0 1-10 0V6zM10 14v4'


    const REF_ALIASES = { 'deepseek-official': 'DEEPSEEK_API_KEY' }
    const envRefOf = (p) => REF_ALIASES[p] ?? `${p.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_API_KEY`
    const listRefsOf = (a) => [`${a}_DEFAULT`, ...Array.from({ length: MAX_CHAIN }, (_, i) => `${a}_CHAIN_${i + 1}`)]
    const labelOf = (a, ref) => (ref === `${a}_DEFAULT` ? 'Default' : `Key ${ref.slice(a.length + 7)}`)

    const S = {
      wrap: { marginTop: 24, padding: 16, borderRadius: 12, border: '1px solid var(--dsw-alias-border-l2)', background: 'var(--dsw-alias-bg-layer-3)', display: 'flex', flexDirection: 'column', gap: 16 },
      title: { margin: 0, fontSize: 16, fontWeight: 600, color: 'var(--dsw-alias-label-primary)' },
      sub: { margin: 0, fontSize: 13, lineHeight: 1.5, color: 'var(--dsw-alias-label-secondary)' },
      prov: { border: '1px solid var(--dsw-alias-border-l2)', borderRadius: 8, padding: 12, display: 'flex', flexDirection: 'column', gap: 8 },
      provName: { fontWeight: 600, fontSize: 14, color: 'var(--dsw-alias-label-primary)' },
      row: { display: 'flex', alignItems: 'center', gap: 10, fontSize: 13, color: 'var(--dsw-alias-label-primary)' },
      num: { width: 22, color: 'var(--dsw-alias-label-secondary)' },
      lbl: { width: 112 },
      mono: { fontFamily: 'monospace', fontSize: 12, color: 'var(--dsw-alias-label-secondary)', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
      failed: { fontSize: 10, fontWeight: 600, lineHeight: '14px', padding: '1px 7px', borderRadius: 999, background: '#d64545', color: '#ffffff', whiteSpace: 'nowrap' },
      active: { fontSize: 10, fontWeight: 600, lineHeight: '14px', padding: '1px 7px', borderRadius: 999, background: '#1f9d55', color: '#ffffff', whiteSpace: 'nowrap' },
      hint: { margin: 0, fontSize: 12, lineHeight: 1.5, color: 'var(--dsw-alias-label-secondary)' },
      ok: { fontSize: 10, fontWeight: 600, lineHeight: '12px', padding: '1px 6px', borderRadius: 999, border: '1px solid #1f9d55', color: '#2fbf6b', whiteSpace: 'nowrap' },
      icon: { width: 30, height: 28, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 6, border: '1px solid var(--dsw-alias-border-l2)', background: 'transparent', color: 'var(--dsw-alias-label-primary)', cursor: 'pointer' },
      btn: { fontSize: 12, padding: '4px 10px', borderRadius: 6, border: '1px solid var(--dsw-alias-border-l2)', background: 'transparent', color: 'var(--dsw-alias-label-primary)', cursor: 'pointer' },
      input: { flex: 1, minWidth: 0, fontSize: 12, padding: '6px 8px', borderRadius: 6, border: '1px solid var(--dsw-alias-border-l2)', background: 'var(--dsw-alias-bg-layer-2)', color: 'var(--dsw-alias-label-primary)' },
      err: { fontSize: 12, color: 'var(--dsw-alias-danger, #d33)' },
    }

    function ProviderBlock({ remote, provider, info, reload, onRemove }) {
      const active = envRefOf(provider.id)
      const refs = listRefsOf(active)
      const [draft, setDraft] = React.useState('')
      const [error, setError] = React.useState(null)
      const activeMasked = info[active]?.masked
      const stored = refs.filter((r) => info[r]?.configured)
      const seen = new Set()
      const rows = stored.filter((r) => {
        const m = info[r]?.masked
        if (m === undefined) return true
        if (seen.has(m)) return false
        seen.add(m)
        return true
      })
      // A provider not yet in the loop: its current key becomes Default on the first switch.
      const pendingDefault = !info[refs[0]]?.configured && info[active]?.configured === true
      if (pendingDefault) rows.unshift(active)
      const freeSlot = (pendingDefault ? refs.slice(1) : refs).find((r) => !info[r]?.configured)
      const mismatch = provider.apiKeyEnv !== undefined && provider.apiKeyEnv !== active
      const run = async (fn) => {
        setError(null)
        try {
          const r = await fn()
          if (r && r.ok === false) setError(r.error?.message ?? r.error?.code ?? 'The app rejected this change.')
          reload()
        } catch (e) { setError(e?.message ?? String(e)) }
      }
      return h('div', { style: S.prov },
        h('div', { style: S.row },
          h('span', { style: { ...S.provName, flex: 1 } }, `${provider.name}  ·  ${rows.length} key(s)`),
          h('button', { style: S.btn, title: 'Stop looping keys for this provider', onClick: onRemove }, '✕')),
        h('p', { style: S.hint }, 'Main key = the key you entered in Models (a copy is kept here). Keys are used in order when the key in use fails. Red = that key failed the last time it was used; it clears when the key works again. The key field in Models always shows the key in use.'),
        mismatch ? h('div', { style: S.err }, `This provider reads its key from ${provider.apiKeyEnv}, but the loop writes ${active}. Rename its API-key variable to ${active} for the loop to work.`) : null,
        rows.length === 0 ? h('div', { style: S.sub }, 'No keys stored yet.') : null,
        ...rows.map((ref, i) => h('div', { key: ref, style: S.row },
          h('span', { style: S.num }, `${i + 1}.`),
          h('span', { style: S.lbl }, i === 0 && (ref === active || ref === refs[0]) ? 'Main key' : `Key ${i - (rows[0] === active || rows[0] === refs[0] ? 0 : -1)}`),
          h('span', { style: S.mono }, info[ref]?.masked ?? 'stored'),
          (() => { const u = decodeUsage(info[`${ref}_USAGE`]?.masked); return u ? h('span', { title: usageTitle(u), style: { fontSize: 11, fontWeight: 600, color: usageColor(u), minWidth: 34, textAlign: 'right' } }, `${u.pct}%`) : null })(),
          ...MARKERS.filter((m) => info[`${ref}_${m.suffix}`]?.configured || (ref === active && info[`${refs[0]}_${m.suffix}`]?.configured)).map((m) => h('span', { key: m.suffix, style: S.failed }, m.label)),
          activeMasked !== undefined && info[ref]?.masked === activeMasked ? h('span', { style: S.active }, 'Active') : null,
          h('button', {
            style: { ...S.icon, opacity: info[`${ref}_TESTREQ`]?.configured ? 0.5 : 1, ...(info[`${ref}_OK`]?.configured ? { color: '#2fbf6b', borderColor: '#1f9d55' } : {}) },
            title: info[`${ref}_TESTREQ`]?.configured ? 'Testing…' : info[`${ref}_OK`]?.configured ? 'Key works — click to test again' : 'Test this key',
            disabled: info[`${ref}_TESTREQ`]?.configured === true,
            onClick: () => run(() => remote.credentials.set(`${ref}_TESTREQ`, `at-${Date.now()}`)),
          }, info[`${ref}_TESTREQ`]?.configured
            ? h('span', { style: { fontSize: 12 } }, '…')
            : h('svg', { width: 16, height: 16, viewBox: '0 0 20 20', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' }, h('path', { d: PLUG }))),
          ref === active ? null : h('button', { style: S.btn, onClick: () => run(async () => { for (const x of STATUS) if (info[`${ref}_${x}`]?.configured) await remote.credentials.unset(`${ref}_${x}`); return remote.credentials.unset(ref) }) }, 'Remove'),
        )),
        freeSlot === undefined ? null : h('div', { style: S.row },
          h('input', { style: S.input, type: 'password', placeholder: freeSlot === refs[0] ? 'Paste your main key…' : `Paste a key to add as Key ${rows.filter((r) => r !== active && r !== refs[0]).length + 1}…`, value: draft, onChange: (e) => setDraft(e.target.value) }),
          h('button', { style: S.btn, disabled: draft.trim() === '', onClick: () => run(async () => { const r = await remote.credentials.set(freeSlot, draft.trim()); if (!r || r.ok !== false) setDraft(''); return r }) }, 'Add key'),
        ),
        error ? h('div', { style: S.err }, error) : null,
      )
    }

    /** Unwrap the remote `{ ok, value }` envelope. */
    const unwrap = (r) => (r && r.ok === true ? r.value : r && r.ok === undefined ? r : undefined)
    /** Describe any number of refs: the app accepts at most 64 names per call, so ask in batches. */
    const describeAll = async (remote, refs) => {
      const unique = [...new Set(refs)]
      const parts = []
      for (let i = 0; i < unique.length; i += 60) parts.push(unique.slice(i, i + 60))
      const answers = await Promise.all(parts.map((c) => remote.credentials.describe(c).then(unwrap).catch(() => undefined)))
      return Object.assign({}, ...answers.filter(Boolean))
    }

    /** Provider catalog: the ones set up in Models plus the "Add model provider" list. */
    function useProviders(remote) {
      const [all, setAll] = React.useState([])
      const [listError, setListError] = React.useState(null)
      React.useEffect(() => {
        let live = true
        Promise.allSettled([remote.llm.listProviders(), remote.llm.listConfigurableProviders()]).then(([reg, dec]) => {
          if (!live) return
          const errs = []
          const regRows = reg.status === 'fulfilled' ? unwrap(reg.value) : undefined
          const decRows = dec.status === 'fulfilled' ? unwrap(dec.value) : undefined
          if (regRows === undefined) errs.push(`providers: ${reg.reason?.message ?? reg.value?.error?.message ?? 'unavailable'}`)
          if (decRows === undefined) errs.push(`catalog: ${dec.reason?.message ?? dec.value?.error?.message ?? 'unavailable'}`)
          const usable = new Set((regRows ?? []).map((e) => e.id))
          const byId = new Map()
          for (const e of regRows ?? []) byId.set(e.id, { id: e.id, name: e.name ?? e.id, usable: true })
          for (const d of decRows ?? []) {
            if (d.provider === 'deepseek-account') continue
            const prev = byId.get(d.provider)
            byId.set(d.provider, { id: d.provider, name: d.displayName ?? prev?.name ?? d.provider, apiKeyEnv: d.apiKeyEnv, usable: usable.has(d.provider) })
          }
          setAll([...byId.values()].sort((a, b) => a.name.localeCompare(b.name)))
          setListError(errs.length ? errs.join(' · ') : null)
        })
        return () => { live = false }
      }, [])
      return { all, listError }
    }

    const PAGE_CSS = `
.lkp{display:flex;width:100%;height:100%;min-height:0;color:var(--dsw-alias-label-primary);font-size:13px}
.lkp-side{box-sizing:border-box;flex:none;width:248px;border-right:.5px solid var(--dsw-alias-border-l2);padding:16px 10px;overflow:auto;display:flex;flex-direction:column;gap:2px}
.lkp-sideTitle{margin:0 8px 10px;font-size:15px;font-weight:600}
.lkp-item{box-sizing:border-box;width:100%;display:flex;flex-direction:column;gap:3px;text-align:left;background:0 0;border:none;border-radius:var(--dsw-radius-md);padding:8px 10px;color:inherit;font:inherit;cursor:pointer}
.lkp-item:hover{background:var(--dsw-alias-interactive-bg-hover)}
.lkp-item[aria-current=true]{background:var(--dsw-alias-interactive-bg-hover)}
.lkp-itemTop{display:flex;align-items:center;gap:8px;min-width:0}
.lkp-dot{flex:none;width:8px;height:8px;border-radius:50%;background:var(--dsw-alias-border-l2)}
.lkp-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500}
.lkp-meta{padding-left:16px;font-size:11px;color:var(--dsw-alias-label-tertiary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lkp-hint{margin:12px 8px 0;font-size:11px;line-height:1.5;color:var(--dsw-alias-label-tertiary)}
.lkp-main{box-sizing:border-box;flex:1;min-width:0;overflow:auto;padding:24px 32px 40px}
.lkp-body{max-width:760px;display:flex;flex-direction:column;gap:20px}
.lkp-head h2{margin:0;font-size:20px;font-weight:600}
.lkp-head p{margin:4px 0 0;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary)}
.lkp-sec{display:flex;flex-direction:column;gap:10px}
.lkp-secTitle{margin:0;font-size:11px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--dsw-alias-label-tertiary)}
.lkp-card{border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-bg-layer-3);padding:12px 14px;display:flex;flex-direction:column;gap:10px}
.lkp-cardHead{display:flex;align-items:center;gap:8px}
.lkp-cardName{font-weight:500}
.lkp-cardMask{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:monospace;font-size:11px;color:var(--dsw-alias-label-tertiary)}
.lkp-win{display:grid;grid-template-columns:76px minmax(0,1fr) 44px auto;align-items:center;gap:12px;font-variant-numeric:tabular-nums}
.lkp-win .lkp-wlabel{color:var(--dsw-alias-label-secondary)}
.lkp-track{height:6px;border-radius:3px;background:var(--dsw-alias-border-l2);overflow:hidden}
.lkp-track>i{display:block;height:100%;border-radius:3px}
.lkp-pct{text-align:right;font-weight:600}
.lkp-reset{font-size:11px;color:var(--dsw-alias-label-tertiary);white-space:nowrap}
.lkp-kv{display:grid;grid-template-columns:96px minmax(0,1fr);gap:6px 12px;margin:0;align-items:center}
.lkp-kv dt{color:var(--dsw-alias-label-secondary)}
.lkp-kv dd{margin:0;font-variant-numeric:tabular-nums}
.lkp-note{margin:0;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-tertiary)}
.lkp-key{padding:8px 14px;gap:8px}
.lkp-keyTop{display:flex;align-items:center;gap:10px;cursor:pointer;min-height:32px}
.lkp-chev{flex:none;width:12px;color:var(--dsw-alias-label-tertiary);transition:transform .16s}
.lkp-keyBar{flex:1;min-width:40px;display:flex}
.lkp-keyBar .lkp-track{width:100%}
.lkp-keyTop .lkp-pct{min-width:48px}
.lkp-keyMore{display:flex;flex-direction:column;gap:10px;padding:4px 0 6px 22px}
.lkp-add{display:flex;gap:10px;align-items:center}
.lkp-set{display:flex;align-items:center;gap:12px;min-height:36px}
.lkp-setText{flex:1;min-width:0}
.lkp-setHint{margin-top:2px;font-size:11px;line-height:1.4;color:var(--dsw-alias-label-tertiary)}
.lkp-banner{border:.5px solid #d64545;background:rgba(214,69,69,.10);border-radius:var(--dsw-radius-lg);padding:10px 14px;line-height:1.5}
.lkp-banner b{font-weight:600}
.lkp-nameRow{display:flex;align-items:center;gap:10px}
.lkp-empty{margin:auto;color:var(--dsw-alias-label-tertiary)}
`
    const PanelIcon = ({ size = 18 }) => h('svg', { width: size, height: size, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.25, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
      h('circle', { cx: 5.25, cy: 10.75, r: 2.75 }),
      h('path', { d: 'M7.2 8.8 13 3M11 5l1.6 1.6M12.6 3.4 14 4.8' }))

    const USAGE_KEYS = ['USAGE', 'USAGE2', 'USAGE3']
    const windowsFor = (info, ref, active, isCurrent) => {
      const own = USAGE_KEYS.map((x) => decodeUsage(info[`${ref}_${x}`]?.masked)).filter(Boolean)
      const list = own.length > 0 || !isCurrent ? own : USAGE_KEYS.map((x) => decodeUsage(info[`${active}_${x}`]?.masked)).filter(Boolean)
      return list.sort((a, b) => 'hwmpf'.indexOf(a.kind) - 'hwmpf'.indexOf(b.kind))
    }
    const localFor = (info, ref, active, isCurrent) => decodeLocal(info[`${ref}_LOCAL`]?.masked) ?? (isCurrent ? decodeLocal(info[`${active}_LOCAL`]?.masked) : undefined)
    const rpdOf = (info, active) => { const m = (info[`${active}_RPD`]?.masked ?? '').match(/^r-(\d+)/); return m ? Number(m[1]) : undefined }

    /** One merged row per key: usage bar, badges, test, remove; click to expand the details. */
    function KeyRow({ remote, ctxInfo, ref_, i, rows, label, inUse, active, refs, run, rpd }) {
      const info = ctxInfo
      const [open, setOpen] = React.useState(false)
      const isCur = i === inUse
      const windows = windowsFor(info, ref_, active, isCur)
      const local = localFor(info, ref_, active, isCur)
      const failed = MARKERS.filter((m) => info[`${ref_}_${m.suffix}`]?.configured || (isCur && info[`${active}_${m.suffix}`]?.configured)).map((m) => m.label)
      const testing = info[`${ref_}_TESTREQ`]?.configured === true
      const works = info[`${ref_}_OK`]?.configured === true
      const top = windows[0]
      const stop = (e) => e.stopPropagation()
      return h('div', { className: 'lkp-card lkp-key', 'data-open': open },
        h('div', { className: 'lkp-keyTop', onClick: () => setOpen(!open), role: 'button', tabIndex: 0, 'aria-expanded': open, onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(!open) } } },
          h('span', { className: 'lkp-chev', style: { transform: open ? 'rotate(90deg)' : 'none' } }, '›'),
          h('span', { className: 'lkp-cardName' }, label(i)),
          isCur ? h('span', { style: S.active }, 'Active') : null,
          failed.map((f) => h('span', { key: f, style: S.failed }, f)),
          h('span', { className: 'lkp-keyBar' },
            top ? h('span', { className: 'lkp-track' }, h('i', { style: { width: `${Math.max(2, Math.min(100, top.pct))}%`, background: usageColor(top) } })) : null),
          h('span', { className: 'lkp-pct', style: top ? (top.spent || top.pct >= 90 ? { color: usageColor(top) } : null) : { fontWeight: 400, color: 'var(--dsw-alias-label-secondary)' } },
            top ? `${top.pct}%` : local ? `${local.requests} req` : '—'),
          h('button', { style: { ...S.icon, opacity: testing ? 0.5 : 1, ...(works ? { color: '#2fbf6b', borderColor: '#1f9d55' } : {}) }, title: testing ? 'Testing…' : works ? 'Key works — click to test again' : 'Test this key', disabled: testing,
            onClick: (e) => { stop(e); run(() => remote.credentials.set(`${ref_}_TESTREQ`, `at-${Date.now()}`)) } },
            testing ? h('span', { style: { fontSize: 12 } }, '…') : h('svg', { width: 16, height: 16, viewBox: '0 0 20 20', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' }, h('path', { d: PLUG }))),
          ref_ === active ? null : h('button', { style: S.btn, onClick: (e) => { stop(e); run(async () => { for (const x of STATUS) if (info[`${ref_}_${x}`]?.configured) await remote.credentials.unset(`${ref_}_${x}`); return remote.credentials.unset(ref_) }) } }, 'Remove')),
        open ? h('div', { className: 'lkp-keyMore' },
          h('div', { className: 'lkp-cardMask', style: { flex: 'none' } }, info[ref_]?.masked ?? 'stored'),
          h('div', { className: 'lkp-nameRow' },
            h('span', { className: 'lkp-wlabel', style: { color: 'var(--dsw-alias-label-secondary)' } }, 'Name'),
            h('input', { style: { ...S.input, flex: 'none', width: 150 }, maxLength: 9, placeholder: 'e.g. work (9 max)', defaultValue: decodeName(info[`${ref_}_NAME`]?.masked), key: `n-${decodeName(info[`${ref_}_NAME`]?.masked)}`,
              onKeyDown: (e) => { if (e.key === 'Enter') e.currentTarget.blur() },
              onBlur: (e) => {
                const v = e.currentTarget.value.replace(/[•\u0000-\u001f]/g, '').trim()
                const have = decodeName(info[`${ref_}_NAME`]?.masked)
                if (v === have) return
                if (v === '') run(() => remote.credentials.unset(`${ref_}_NAME`))
                else run(() => remote.credentials.set(`${ref_}_NAME`, encodeName(v)))
              } })),
          (() => { const at = decodeResetAt(info[`${ref_}_RESET`]?.masked) ?? (isCur ? decodeResetAt(info[`${active}_RESET`]?.masked) : undefined); return at !== undefined && at > Date.now() && failed.length + (windows.some((u) => u.spent) ? 1 : 0) > 0 ? h('div', { className: 'lkp-reset' }, `Usable again in ${inText(at)}`) : null })(),
          windows.map((u) => h('div', { key: u.kind, className: 'lkp-win', title: usageTitle(u) },
            h('span', { className: 'lkp-wlabel' }, u.name),
            h('span', { className: 'lkp-track' }, h('i', { style: { width: `${Math.max(2, Math.min(100, u.pct))}%`, background: usageColor(u) } })),
            h('span', { className: 'lkp-pct', style: u.spent || u.pct >= 90 ? { color: usageColor(u) } : null }, `${u.pct}%`),
            h('span', { className: 'lkp-reset' }, [u.spent ? 'spent' : '', resetText(u)].filter(Boolean).join(' · ')))),
          windows.length === 0 ? h('dl', { className: 'lkp-kv' },
            h('dt', null, 'Requests today'), h('dd', null, local ? (rpd ? `${local.requests} of ${rpd}` : String(local.requests)) : '0'),
            h('dt', null, 'Tokens today'), h('dd', null, local ? local.tokens : '0'),
            h('dt', null, 'Resets'), h('dd', null, nextResetText())) : null) : null)
    }

    function ProviderDetail({ remote, provider, info, reload, onRemove }) {
      const { rows, label, inUse, active, refs } = keyRowsOf(provider.id, info)
      const windowsOfRow = (ref, i) => windowsFor(info, ref, active, i === inUse)
      const reported = rows.some((ref, i) => windowsOfRow(ref, i).some((u) => u.kind !== 'd'))
      const rpd = rpdOf(info, active)
      const tpdK = decodeCap(info[`${active}_TPD`]?.masked, 't')
      const pref = decodePref(info[`${active}_PREF`]?.masked)
      const [draft, setDraft] = React.useState('')
      const [error, setError] = React.useState(null)
      const pendingDefault = !info[refs[0]]?.configured && info[active]?.configured === true
      const freeSlot = (pendingDefault ? refs.slice(1) : refs).find((r) => !info[r]?.configured)
      const mismatch = provider.apiKeyEnv !== undefined && provider.apiKeyEnv !== active
      const run = async (fn) => {
        setError(null)
        try {
          const r = await fn()
          if (r && r.ok === false) setError(r.error?.message ?? r.error?.code ?? 'The app rejected this change.')
          reload()
        } catch (e) { setError(e?.message ?? String(e)) }
      }
      const failedMarks = (ref, i) => MARKERS.filter((m) => info[`${ref}_${m.suffix}`]?.configured || (i === inUse && info[`${active}_${m.suffix}`]?.configured))
      const isDown = (ref, i) => failedMarks(ref, i).length > 0 || windowsOfRow(ref, i).some((u) => u.spent)
      const allDown = rows.length > 0 && rows.every((ref, i) => isDown(ref, i))
      const resets = rows.map((ref, i) => ({ i, at: failedMarks(ref, i).some((m) => m.suffix === 'REJECTED') ? undefined : decodeResetAt(info[`${ref}_RESET`]?.masked) ?? (i === inUse ? decodeResetAt(info[`${active}_RESET`]?.masked) : undefined) })).filter((r) => r.at !== undefined && r.at > Date.now()).sort((a, b) => a.at - b.at)
      const savePref = (next) => run(async () => {
        const off = next.early === 0 && !next.ret && !next.notify
        if (off) return info[`${active}_PREF`]?.configured ? remote.credentials.unset(`${active}_PREF`) : undefined
        return remote.credentials.set(`${active}_PREF`, encodePref(next))
      })
      const saveCap = (tag, ref, n) => run(async () => {
        const have = info[ref]?.configured === true
        if (Number.isFinite(n) && n > 0) return remote.credentials.set(ref, encodeCap(tag, n))
        return have ? remote.credentials.unset(ref) : undefined
      })
      const capInput = (ref, tag, value, placeholder) => h('input', { type: 'number', min: 1, key: `${ref}-${value || 'none'}`, placeholder, defaultValue: value || '', style: { ...S.input, flex: 'none', width: 130 },
        onKeyDown: (e) => { if (e.key === 'Enter') e.currentTarget.blur() },
        onBlur: (e) => { const n = Math.floor(Number(e.currentTarget.value)); if ((e.currentTarget.value === '' ? 0 : n) !== value) saveCap(tag, ref, e.currentTarget.value === '' ? 0 : n) } })
      const setRow = (title, hint, control) => h('div', { className: 'lkp-set' }, h('div', { className: 'lkp-setText' }, h('div', null, title), hint ? h('div', { className: 'lkp-setHint' }, hint) : null), control)
      return h('div', { className: 'lkp-body' },
        h('div', { className: 'lkp-head' },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 12 } },
            h('h2', { style: { flex: 1 } }, provider.name),
            rows.length > 1 ? h('button', { style: S.btn, title: 'Stop looping keys for this provider', onClick: onRemove }, 'Stop looping') : null),
          h('p', null, `${rows.length} key${rows.length === 1 ? '' : 's'}. ${rows.length > 1 ? 'Used in order; when the key in use fails the next one takes over — never another provider. Click a key for details.' : 'Add a backup key below to switch automatically when this one runs out.'}`)),
        allDown ? h('div', { className: 'lkp-banner' },
          h('b', null, rows.length === 1 ? 'This key is used up.' : `All ${rows.length} keys are used up.`),
          resets.length > 0 ? ` ${label(resets[0].i)} is usable again in ${inText(resets[0].at)}.` : ' No reset time is known; check the keys below.') : null,
        mismatch ? h('div', { style: S.err }, `This provider reads its key from ${provider.apiKeyEnv}, but the loop writes ${active}. Rename its API-key variable to ${active} for the loop to work.`) : null,
        h('div', { className: 'lkp-sec' },
          h('h3', { className: 'lkp-secTitle' }, 'Keys'),
          rows.length === 0 ? h('p', { className: 'lkp-note' }, 'No keys stored yet. Paste one below.') : null,
          ...rows.map((ref, i) => h(KeyRow, { key: ref, remote, ctxInfo: info, ref_: ref, i, rows, label, inUse, active, refs, run, rpd })),
          freeSlot === undefined ? null : h('div', { className: 'lkp-add' },
            h('input', { style: S.input, type: 'password', placeholder: freeSlot === refs[0] ? 'Paste your main key…' : `Paste a key to add as Key ${rows.filter((r) => r !== active && r !== refs[0]).length + 1}…`, value: draft, onChange: (e) => setDraft(e.target.value) }),
            h('button', { style: S.btn, disabled: draft.trim() === '', onClick: () => run(async () => { const r = await remote.credentials.set(freeSlot, draft.trim()); if (!r || r.ok !== false) setDraft(''); return r }) }, 'Add key')),
          error ? h('div', { style: S.err }, error) : null),
        rows.length > 0 ? h('div', { className: 'lkp-sec' },
          h('h3', { className: 'lkp-secTitle' }, 'Switching'),
          h('div', { className: 'lkp-card' },
            setRow('Switch early at', reported ? 'Moves to the next key when any limit reaches this level, before a request fails.' : `${provider.name} does not report usage, so use the daily limits below instead.`,
              h('select', { style: { ...S.input, flex: 'none', width: 130 }, disabled: !reported, value: reported ? String(pref.early) : '0', onChange: (e) => savePref({ ...pref, early: Number(e.target.value) }) },
                h('option', { value: '0' }, 'Off'), h('option', { value: '80' }, '80%'), h('option', { value: '90' }, '90%'), h('option', { value: '95' }, '95%'))),
            setRow('Go back to the first key after a reset', 'Uses the Main key again once its limit resets. Needs usage from the provider or daily limits.',
              h('input', { type: 'checkbox', checked: pref.ret, onChange: (e) => savePref({ ...pref, ret: e.target.checked }) })),
            setRow('Desktop notifications', 'When a key runs out, is rejected, or every key is used up (macOS and Linux).',
              h('input', { type: 'checkbox', checked: pref.notify, onChange: (e) => savePref({ ...pref, notify: e.target.checked }) })),
            h('div', { style: { borderTop: '.5px solid var(--dsw-alias-border-l2)', margin: '2px 0' } }),
            setRow('Requests per day, per key', `Counted by this app (resets at midnight). A key at its limit is skipped.`, capInput(`${active}_RPD`, 'r', rpd ?? 0, 'no limit')),
            setRow('Tokens per day, per key (thousands)', 'For example 500 = 500K tokens. Leave empty for no limit.', capInput(`${active}_TPD`, 't', tpdK, 'no limit')))) : null)
    }

    /** Left-menu page: providers on the left, the selected provider's keys and usage on the right. */
    function KeyLoopPage({ remote }) {
      const { all, listError } = useProviders(remote)
      const [info, setInfo] = React.useState({})
      const [tick, setTick] = React.useState(0)
      const reload = React.useCallback(() => setTick((t) => t + 1), [])
      const [sel, setSel] = React.useState(() => { try { return window.localStorage.getItem('llm-key-loop:page') } catch { return null } })
      const visible = all.filter((p) => p.usable && !/^deepseek-account/.test(p.id) && p.name !== 'DeepSeek Account')
      const current = visible.find((p) => p.id === sel) ?? visible[0]

      React.useEffect(() => {
        let live = true
        const refs = []
        for (const p of visible) {
          const a = envRefOf(p.id)
          const chain = listRefsOf(a)
          refs.push(a, ...chain, ...USAGE_KEYS.map((x) => `${a}_${x}`), `${a}_LOCAL`)
          if (p.id === current?.id) refs.push(`${a}_RPD`, `${a}_TPD`, `${a}_PREF`, `${a}_PIN`, ...STATUS.map((x) => `${a}_${x}`), ...chain.flatMap((r) => STATUS.map((x) => `${r}_${x}`)))
        }
        describeAll(remote, refs).then((v) => { if (live) setInfo(v) }).catch(() => {})
        return () => { live = false }
      }, [tick, all, current?.id])
      React.useEffect(() => {
        const off = remote.$on?.('credentials/reference-updated', reload)
        const timer = setInterval(reload, 2500)
        return () => { clearInterval(timer); if (typeof off === 'function') off() }
      }, [])

      const removeProvider = async (p) => {
        if (!window.confirm(`Stop key looping for ${p.name}? This deletes its Default and backup key copies from the loop. The key the provider is using now is kept.`)) return
        for (const ref of listRefsOf(envRefOf(p.id))) if (info[ref]?.configured) await remote.credentials.unset(ref).catch(() => {})
        reload()
      }

      const summary = (p) => {
        const { rows, inUse, active } = keyRowsOf(p.id, info)
        const w = windowsFor(info, rows[inUse] ?? active, active, true)
        const top = w[0]
        const local = localFor(info, rows[inUse] ?? active, active, true)
        const bad = (r) => MARKERS.some((m) => info[`${r}_${m.suffix}`]?.configured)
        const curBad = MARKERS.some((m) => info[`${active}_${m.suffix}`]?.configured) || (rows[inUse] !== undefined && bad(rows[inUse]))
        const hot = rows.length > 0 && (curBad || rows.every(bad))
        const some = rows.some(bad)
        return { count: rows.length, top, local, hot, some }
      }

      return h('div', { className: 'lkp' },
        h('nav', { className: 'lkp-side', 'aria-label': 'Providers' },
          h('h1', { className: 'lkp-sideTitle' }, 'Key Loop'),
          visible.length === 0 ? h('p', { className: 'lkp-hint' }, listError ? `Could not load providers (${listError}).` : 'Loading providers…') : null,
          ...visible.map((p) => {
            const s = summary(p)
            const color = s.hot ? '#d64545' : s.some && !(s.top && (s.top.spent || s.top.pct >= 90)) ? '#e0a13a' : s.top ? usageColor(s.top) : s.count > 0 ? '#2fbf6b' : undefined
            const meta = s.count === 0 ? 'No key' : [`${s.count} key${s.count === 1 ? '' : 's'}`, s.top ? `${s.top.name} ${s.top.pct}%` : s.local ? `${s.local.requests} req today` : null].filter(Boolean).join(' · ')
            return h('button', { key: p.id, type: 'button', className: 'lkp-item', 'aria-current': p.id === current?.id, onClick: () => { setSel(p.id); try { window.localStorage.setItem('llm-key-loop:page', p.id) } catch {} } },
              h('span', { className: 'lkp-itemTop' }, h('span', { className: 'lkp-dot', style: color ? { background: color } : null }), h('span', { className: 'lkp-name' }, p.name)),
              h('span', { className: 'lkp-meta' }, meta))
          }),
          h('p', { className: 'lkp-hint' }, 'Providers appear here once they are set up in Settings → Models.')),
        h('main', { className: 'lkp-main' },
          current
            ? h(ProviderDetail, { key: current.id, remote, provider: current, info, reload, onRemove: () => removeProvider(current) })
            : h('p', { className: 'lkp-empty' }, 'Set up a provider in Settings → Models to manage its keys here.')))
    }

    /** What stays in Settings → Models: a pointer to the page. */
    function SettingsNote() {
      return h('section', { style: S.wrap }, h('h3', { style: S.title }, 'Key Loop'), h('p', { style: S.sub }, 'Backup keys, usage and key tests now live on their own page: click the key icon in the left menu.'))
    }

    // ── Status-line entry under the composer (matches the native stats items) ──
    const DOCK_CSS = `
.lkl-anchor{min-width:0;font-size:calc(var(--dsh-content-font-size-secondary,13px) - 1px);line-height:calc(20px + var(--dsh-content-font-delta-secondary,0px));display:inline-flex}
.lkl-pill{box-sizing:border-box;border-radius:var(--dsw-radius-sm);max-width:100%;color:var(--dsw-alias-label-tertiary);font:inherit;font-variant-numeric:tabular-nums;line-height:inherit;white-space:nowrap;background:0 0;border:none;align-items:center;gap:6px;padding:1px 8px;display:inline-flex;cursor:pointer}
.lkl-pill svg{flex:none;width:14px;height:14px}
.lkl-pill[aria-expanded=true]{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary)}
@media (hover:hover){.lkl-pill:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary)}}
.lkl-sep{color:var(--dsw-alias-separator-primary);margin:0 6px}
.lkl-panel{z-index:1100;box-sizing:border-box;border-radius:var(--dsw-radius-lg);background:var(--dsw-specific-menu);width:max-content;min-width:min(300px,100vw - 24px);max-width:min(440px,100vw - 24px);backdrop-filter:var(--dsw-menu-backdrop-filter);--dsw-elevation-stroke-color:var(--dsw-alias-border-l1);box-shadow:var(--dsw-elevation-prominent);color:var(--dsw-alias-label-secondary);cursor:default;position:fixed;padding:16px;font-size:12px;line-height:18px;max-height:calc(100dvh - 24px);overflow:hidden auto}
.lkl-title{color:var(--dsw-alias-label-primary);justify-content:space-between;gap:16px;margin-bottom:8px;font-weight:500;display:flex}
.lkl-titleLabel{align-items:center;gap:6px;min-width:0;display:inline-flex}
.lkl-titleLabel svg{flex:none;width:14px;height:14px}
.lkl-titleValue{font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-secondary);font-weight:400}
.lkl-rule{border-top:.5px solid var(--dsw-alias-border-l2);margin-bottom:10px}
.lkl-details{color:var(--dsw-alias-label-tertiary);grid-template-columns:minmax(76px,auto) minmax(0,1fr);gap:8px 16px;margin:0;display:grid;align-items:center}
.lkl-details dt,.lkl-details dd{min-width:0;margin:0}
.lkl-details dt.lkl-cur{color:var(--dsw-alias-label-primary)}
.lkl-details dd{color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;display:flex;align-items:center;justify-content:flex-end;gap:8px;white-space:nowrap}
.lkl-bar{width:56px;height:4px;border-radius:2px;background:var(--dsw-alias-border-l2);overflow:hidden;flex:none}
.lkl-bar>i{display:block;height:100%;border-radius:2px}
.lkl-note{margin-top:10px;color:var(--dsw-alias-label-tertiary)}
.lkl-cell{box-sizing:border-box;border-radius:var(--dsw-radius-md);width:auto;min-width:100%;height:34px;color:var(--dsw-alias-label-primary);cursor:pointer;text-align:left;background:0 0;border:none;outline:none;align-items:center;gap:6px;padding:0 8px;font-size:13px;line-height:20px;display:flex}
.lkl-cell:hover,.lkl-cell:focus-visible,.lkl-opt:hover,.lkl-opt:focus-visible{background:var(--dsw-alias-interactive-bg-hover)}
.lkl-cell:disabled,.lkl-opt:disabled{color:var(--dsw-alias-label-dimmed);cursor:default;background:0 0}
.lkl-cellLabel{white-space:nowrap;flex:none}
.lkl-cellValue{text-overflow:ellipsis;white-space:nowrap;text-align:right;min-width:0;color:var(--dsw-alias-label-tertiary);flex:auto;overflow:hidden}
.lkl-chev{width:12px;height:12px;color:var(--dsw-alias-menu-icon);flex:none;transition:transform .16s}
.lkl-chevOpen{transform:rotate(90deg)}
.lkl-opts{display:flex;flex-direction:column;padding:2px 0 4px}
.lkl-opt{box-sizing:border-box;border-radius:var(--dsw-radius-md);width:100%;min-height:34px;color:var(--dsw-alias-label-primary);text-align:left;cursor:pointer;background:0 0;border:none;outline:none;align-items:center;gap:6px;padding:5px 8px 5px 10px;font-size:13px;line-height:18px;display:flex}
.lkl-check{color:var(--dsw-alias-label-primary);flex:0 0 14px;place-items:center;display:grid}
.lkl-optText{display:flex;flex-direction:column;min-width:0;flex:auto}
.lkl-optSub{font-size:11px;line-height:15px;color:var(--dsw-alias-label-tertiary)}
.lkl-optMeta{flex:none;font-size:12px;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-tertiary)}
`
    const KeyIcon = () => h('svg', { viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.25, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
      h('circle', { cx: 5.25, cy: 10.75, r: 2.75 }),
      h('path', { d: 'M7.2 8.8 13 3M11 5l1.6 1.6M12.6 3.4 14 4.8' }))

    let ReactDOM
    try { ReactDOM = require('react-dom') } catch { ReactDOM = undefined }

    /** Status-line item: "Key 1 · 74%". Click for every key's usage. */
    function KeyDock({ remote, directory }) {
      const snap = React.useSyncExternalStore((cb) => directory.subscribe(cb), () => directory.getSnapshot())
      const provider = snap?.pending?.provider ?? snap?.current?.provider
      const providerName = (snap?.groups ?? []).find((g) => g?.id === provider)?.name
      const [info, setInfo] = React.useState({})
      const [tick, setTick] = React.useState(0)
      const [open, setOpen] = React.useState(false)
      const [pos, setPos] = React.useState(null)
      const btnRef = React.useRef(null)
      const panelRef = React.useRef(null)

      React.useEffect(() => {
        const off = remote.$on?.('credentials/reference-updated', () => setTick((t) => t + 1))
        const timer = setInterval(() => setTick((t) => t + 1), 10000)
        return () => { clearInterval(timer); if (typeof off === 'function') off() }
      }, [])
      React.useEffect(() => {
        if (typeof provider !== 'string') return undefined
        let live = true
        const active = envRefOf(provider)
        const U = ['USAGE', 'USAGE2', 'USAGE3']
        const refs = [active, `${active}_PIN`, `${active}_RPD`, `${active}_LOCAL`, ...U.map((x) => `${active}_${x}`), ...listRefsOf(active).flatMap((r) => [r, `${r}_LOCAL`, ...U.map((x) => `${r}_${x}`), `${r}_LIMIT`, `${r}_REJECTED`, `${r}_RATELIMITED`, `${r}_NAME`, `${r}_RESET`])]
        describeAll(remote, refs).then((v) => { if (live) setInfo(v) }).catch(() => {})
        return () => { live = false }
      }, [provider, tick])
      React.useEffect(() => {
        if (!open) return undefined
        const place = () => {
          const r = btnRef.current?.getBoundingClientRect()
          if (r) setPos({ left: Math.max(12, Math.min(r.left, window.innerWidth - 460)), bottom: window.innerHeight - r.top + 8 })
        }
        place()
        const onDown = (e) => { if (!panelRef.current?.contains(e.target) && !btnRef.current?.contains(e.target)) setOpen(false) }
        const onKey = (e) => { if (e.key === 'Escape') setOpen(false) }
        window.addEventListener('pointerdown', onDown, true)
        window.addEventListener('keydown', onKey)
        window.addEventListener('resize', place)
        return () => { window.removeEventListener('pointerdown', onDown, true); window.removeEventListener('keydown', onKey); window.removeEventListener('resize', place) }
      }, [open])

      if (typeof provider !== 'string') return null
      const { rows, label, inUse, active } = keyRowsOf(provider, info)
      if (rows.length === 0 || inUse < 0) return null
      const single = rows.length === 1
      /** All limit windows reported for a key (the first is the one closest to its limit). */
      const windowsOf = (ref) => {
        const own = ['USAGE', 'USAGE2', 'USAGE3'].map((x) => decodeUsage(info[`${ref}_${x}`]?.masked)).filter(Boolean)
        if (own.length > 0 || ref !== rows[inUse]) return own
        return ['USAGE', 'USAGE2', 'USAGE3'].map((x) => decodeUsage(info[`${active}_${x}`]?.masked)).filter(Boolean)
      }
      const usageOf = (ref) => windowsOf(ref)[0]
      const cur = usageOf(rows[inUse])
      const warn = cur && (cur.spent || cur.pct >= 90)
      const name = providerName ?? provider
      const localOf = (ref) => decodeLocal(info[`${ref}_LOCAL`]?.masked) ?? (ref === rows[inUse] ? decodeLocal(info[`${active}_LOCAL`]?.masked) : undefined)
      const curLocal = localOf(rows[inUse])
      const reported = cur !== undefined && cur.kind !== 'd'
      const limitSet = /^r-\d/.test(info[`${active}_RPD`]?.masked ?? '')
      let text = single
        ? (cur ? `${cur.name} · ${cur.pct}%` : curLocal ? `Today · ${curLocal.requests} req` : name)
        : (cur ? `${label(inUse)} · ${cur.pct}%` : curLocal ? `${label(inUse)} · ${curLocal.requests} req` : label(inUse))
      const failedOf = (ref) => (info[`${ref}_LIMIT`]?.configured ? 'limit' : info[`${ref}_REJECTED`]?.configured ? 'rejected' : info[`${ref}_RATELIMITED`]?.configured ? 'throttled' : null)
      const muted = { color: 'var(--dsw-alias-label-tertiary)' }
      const downOf = (ref) => failedOf(ref) !== null || windowsOf(ref).some((u) => u.spent)
      const allDown = rows.every(downOf)
      if (allDown) {
        const soon = rows.map((r, i) => (failedOf(r) === 'rejected' ? undefined : decodeResetAt(info[`${r}_RESET`]?.masked) ?? (i === inUse ? decodeResetAt(info[`${active}_RESET`]?.masked) : undefined))).filter((t) => t !== undefined && t > Date.now()).sort((a, b) => a - b)[0]
        text = soon ? `${single ? 'Key' : 'All keys'} used · ${inText(soon)}` : `${single ? 'Key' : 'All keys'} used up`
      }

      /** One label/value row: bar, percent, reset text. */
      const usageRow = (key, title, u, extra, current) => {
        const color = u ? usageColor(u) : 'var(--dsw-alias-label-tertiary)'
        const parts = []
        if (u) parts.push(h('span', { key: 'b', className: 'lkl-bar' }, h('i', { style: { width: `${Math.max(2, u.pct)}%`, background: color } })))
        parts.push(h('span', { key: 'p', style: u && (u.spent || u.pct >= 90) ? { color } : null }, u ? `${u.pct}%` : (extra ?? '—')))
        if (u && (u.reset || u.spent)) parts.push(h('span', { key: 'r', style: muted }, [u.spent ? 'spent' : '', resetText(u)].filter(Boolean).join(' · ')))
        else if (u && extra) parts.push(h('span', { key: 'f', style: muted }, extra))
        return [h('dt', { key: `t${key}`, className: current ? 'lkl-cur' : undefined }, title), h('dd', { key: `d${key}` }, ...parts)]
      }

      const curWindows = windowsOf(rows[inUse])
      const sections = []
      if (!single) {
        sections.push(h('dl', { key: 'keys', className: 'lkl-details' },
          ...rows.flatMap((ref, i) => usageRow(ref, i === inUse ? `${label(i)} · in use` : label(i), usageOf(ref), failedOf(ref), i === inUse))))
      }
      if (single ? curWindows.length > 0 : curWindows.length > 1) {
        if (!single) sections.push(h('div', { key: 'r2', className: 'lkl-rule', style: { margin: '12px 0 10px' }, 'aria-hidden': true }))
        sections.push(h('dl', { key: 'win', className: 'lkl-details' },
          ...(!single ? [h('dt', { key: 'wh', style: { gridColumn: '1 / -1', color: 'var(--dsw-alias-label-secondary)' } }, `${label(inUse)} limits`)] : []),
          ...[...curWindows].sort((a, b) => 'hwmpf'.indexOf(a.kind) - 'hwmpf'.indexOf(b.kind)).flatMap((u) => usageRow(`w${u.kind}`, u.name, u, null, false))))
      }
      const pinned = info[`${active}_PIN`]?.configured === true
      if (!reported) {
        const loc = curLocal ?? { requests: 0, tokens: '0', zone: 'l' }
        sections.push(h('div', { key: 'r3', className: 'lkl-rule', style: { margin: sections.length ? '12px 0 10px' : '0 0 10px', borderTop: sections.length ? undefined : 'none' }, 'aria-hidden': true }))
        sections.push(h('dl', { key: 'loc', className: 'lkl-details' },
          h('dt', { key: 'lh', style: { gridColumn: '1 / -1', color: 'var(--dsw-alias-label-secondary)' } }, single ? 'Today (counted in this app)' : `${label(inUse)} · today (counted in this app)`),
          h('dt', { key: 'lr' }, 'Requests'), h('dd', { key: 'lrv' }, limitSet ? `${loc.requests} of ${Number(info[`${active}_RPD`].masked.match(/^r-(\d+)/)[1])}` : String(loc.requests)),
          h('dt', { key: 'lt' }, 'Tokens'), h('dd', { key: 'ltv' }, loc.tokens),
          h('dt', { key: 'lz' }, 'Resets'), h('dd', { key: 'lzv' }, nextResetText()),
          h('dt', { key: 'll' }, 'Daily limit'),
          h('dd', { key: 'llv' },
            h('input', { type: 'number', min: 1, placeholder: 'requests/day', defaultValue: limitSet ? Number(info[`${active}_RPD`].masked.match(/^r-(\d+)/)[1]) : '', style: { width: 96, fontSize: 12, padding: '2px 6px', borderRadius: 6, border: '1px solid var(--dsw-alias-border-l2)', background: 'transparent', color: 'var(--dsw-alias-label-primary)', textAlign: 'right' },
              onKeyDown: (e) => { if (e.key === 'Enter') e.currentTarget.blur() },
              onBlur: (e) => {
                const n = Math.floor(Number(e.currentTarget.value))
                if (Number.isFinite(n) && n > 0) remote.credentials.set(`${active}_RPD`, `r-${String(Math.min(n, 99999)).padStart(5, '0')}${'0'.repeat(8)}0000`).then(() => setTick((t) => t + 1)).catch(() => {})
                else if (e.currentTarget.value === '' && limitSet) remote.credentials.unset(`${active}_RPD`).then(() => setTick((t) => t + 1)).catch(() => {})
              } }))))
      }
      const note = pinned ? `${label(inUse)} was chosen by hand, so automatic switching is paused. Pick Key → Default in the model menu to resume.` : reported
        ? (single ? `Usage reported by ${name}. Add backup keys in Settings → Models → Key Loop to switch automatically.` : 'Switches to the next key when the one in use runs out.')
        : `${name} does not report usage to API keys, so this app counts its own requests.${single ? '' : ' Switches to the next key when the one in use fails.'}`

      const panel = h('div', { ref: panelRef, className: 'lkl-panel', role: 'dialog', 'aria-label': 'API keys', style: pos ? { left: pos.left, bottom: pos.bottom } : { visibility: 'hidden' } },
        h('div', { className: 'lkl-title' },
          h('span', { className: 'lkl-titleLabel' }, h(KeyIcon), single ? `Usage · ${name}` : `API keys · ${name}`),
          h('span', { className: 'lkl-titleValue' }, single ? (cur ? `${cur.pct}% used` : '1 key') : `${label(inUse)} in use${pinned ? ' · manual' : ''}`)),
        h('div', { className: 'lkl-rule', 'aria-hidden': true }),
        ...sections,
        h('div', { className: 'lkl-note' }, note))

      return h('span', { className: 'lkl-anchor', 'data-composer-stat': 'key-loop' },
        h('button', { ref: btnRef, type: 'button', className: 'lkl-pill', 'aria-haspopup': 'dialog', 'aria-expanded': open, title: open ? undefined : `${text} — click for all keys`, onClick: () => setOpen(!open) },
          h(KeyIcon),
          h('span', { style: allDown ? { color: '#e05252' } : warn ? { color: usageColor(cur) } : null }, text)),
        open ? (ReactDOM?.createPortal ? ReactDOM.createPortal(panel, document.body) : panel) : null)
    }

    /** Pin code for a key slot: D0000 main key, C000N chain slot N, A0000 the key in use. */
    const pinCodeOf = (active, ref) => {
      if (ref === `${active}_DEFAULT`) return 'D0000'
      const m = ref.match(/_CHAIN_(\d+)$/)
      if (m) return `C${m[1].padStart(4, '0')}`
      return 'A0000'
    }
    const pinRefOf = (active, masked) => {
      const m = typeof masked === 'string' ? masked.match(/^p-([DCA])(\d{4})/) : null
      if (!m) return undefined
      return m[1] === 'D' ? `${active}_DEFAULT` : m[1] === 'C' ? `${active}_CHAIN_${Number(m[2])}` : active
    }
    const Check = () => h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, h('path', { d: 'M3.5 8.5 6.5 11.5 12.5 4.5' }))
    const Chevron = ({ open }) => h('svg', { className: `lkl-chev${open ? ' lkl-chevOpen' : ''}`, viewBox: '0 0 12 12', fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, h('path', { d: 'M4.5 2.5 8 6l-3.5 3.5' }))

    /** Model menu row: "Key  Default · Key 1 ›" — expands to Default (automatic) and each key. */
    function KeyMenuRow({ remote, directory, locked, dismiss, reportFailure }) {
      const snap = React.useSyncExternalStore((cb) => directory.subscribe(cb), () => directory.getSnapshot())
      const provider = snap?.pending?.provider ?? snap?.current?.provider
      const [info, setInfo] = React.useState({})
      const [open, setOpen] = React.useState(false)
      const [busy, setBusy] = React.useState(false)
      const [tick, setTick] = React.useState(0)
      React.useEffect(() => {
        if (typeof provider !== 'string') return undefined
        let live = true
        const active = envRefOf(provider)
        const U = ['USAGE', 'USAGE2', 'USAGE3']
        const refs = [active, `${active}_PIN`, ...U.map((x) => `${active}_${x}`), ...listRefsOf(active).flatMap((r) => [r, ...U.map((x) => `${r}_${x}`), `${r}_LIMIT`, `${r}_REJECTED`, `${r}_RATELIMITED`])]
        describeAll(remote, refs).then((v) => { if (live) setInfo(v) }).catch(() => {})
        return () => { live = false }
      }, [provider, tick])
      if (typeof provider !== 'string') return null
      const { rows, label, inUse, active } = keyRowsOf(provider, info)
      if (rows.length < 2) return null
      const pinnedRef = pinRefOf(active, info[`${active}_PIN`]?.masked)
      const pinnedIdx = pinnedRef === undefined ? -1 : rows.findIndex((r) => r === pinnedRef || (pinnedRef === active && r === rows[inUse]))
      const value = pinnedIdx >= 0 ? label(pinnedIdx) : inUse >= 0 ? `Default · ${label(inUse)}` : 'Default'
      const statusOf = (ref) => {
        const u = ['USAGE', 'USAGE2', 'USAGE3'].map((x) => decodeUsage(info[`${ref}_${x}`]?.masked)).find(Boolean)
        if (info[`${ref}_LIMIT`]?.configured || u?.spent) return { text: u ? `${u.pct}% · limit` : 'limit', warn: true }
        if (info[`${ref}_REJECTED`]?.configured) return { text: 'rejected', warn: true }
        if (info[`${ref}_RATELIMITED`]?.configured) return { text: 'throttled', warn: true }
        return u ? { text: `${u.pct}%`, warn: u.pct >= 90 } : null
      }
      const choose = async (ref) => {
        setBusy(true)
        try {
          const r = ref === undefined
            ? (info[`${active}_PIN`]?.configured ? await remote.credentials.unset(`${active}_PIN`) : { ok: true })
            : await remote.credentials.set(`${active}_PIN`, `p-${pinCodeOf(active, ref)}${'0'.repeat(8)}0000`)
          if (r && r.ok === false) reportFailure?.(r.error?.message ?? 'Could not change the key.')
          else { setTick((t) => t + 1); dismiss?.() }
        } catch (e) { reportFailure?.(e?.message ?? String(e)) } finally { setBusy(false) }
      }
      const disabled = locked === true || busy
      const opt = (key, selected, title, sub, meta, onClick) => h('button', { key, type: 'button', role: 'menuitemradio', 'aria-checked': selected, className: 'lkl-opt', disabled, onClick },
        h('span', { className: 'lkl-check' }, selected ? h(Check) : null),
        h('span', { className: 'lkl-optText' }, h('span', null, title), sub ? h('span', { className: 'lkl-optSub' }, sub) : null),
        meta ? h('span', { className: 'lkl-optMeta', style: meta.warn ? { color: '#e05252' } : null }, meta.text) : null)
      return h(React.Fragment, null,
        h('button', { type: 'button', role: 'menuitem', 'aria-expanded': open, className: 'lkl-cell', disabled: locked === true, onClick: () => setOpen(!open) },
          h('span', { className: 'lkl-cellLabel' }, 'Key'),
          h('span', { className: 'lkl-cellValue' }, value),
          h(Chevron, { open })),
        open ? h('div', { className: 'lkl-opts', role: 'group', 'aria-label': 'API key' },
          opt('auto', pinnedIdx < 0, 'Default', 'Automatic — switches when a key runs out', null, () => choose(undefined)),
          ...rows.map((ref, i) => opt(ref, pinnedIdx === i, label(i), i === inUse ? 'in use' : null, statusOf(ref), () => choose(ref)))) : null)
    }

    module.exports.inject = ['slots', 'remote', 'remote.credentials', 'remote.llm']
    module.exports.apply = function apply(ctx) {
      ctx.effect(() => {
        const tag = document.createElement('style')
        tag.dataset.pluginCss = 'dsh-llm-key-loop/dock'
        tag.textContent = DOCK_CSS + PAGE_CSS
        document.head.appendChild(tag)
        return () => tag.remove()
      }, 'llm-key-loop: dock styles')
      ctx.inject(['slots', 'modelDirectories'], (scope) => {
        const models = scope.modelDirectories
        scope.slots.inject('conversation.input.model.options', () => scope.slots.register({
          name: 'conversation.input.model.options',
          id: 'key-loop',
          order: -10,
          label: 'Key',
          inject: (sessionId) => ({ directory: models.directoryFor(sessionId).store }),
        }, (props) => h(KeyMenuRow, { remote: ctx.remote, directory: props.directory, locked: props.locked, dismiss: props.dismiss, reportFailure: props.reportFailure })))
        scope.slots.inject('conversation.composer.dock', () => scope.slots.register({
          name: 'conversation.composer.dock',
          id: 'key-loop',
          order: 3,
          inject: (sessionId) => ({ directory: models.directoryFor(sessionId).store }),
        }, (props) => h(KeyDock, { remote: ctx.remote, directory: props.directory })))
      })
      const Page = () => h(KeyLoopPage, { remote: ctx.remote })
      ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: 'key-loop' }, Page)), 'llm-key-loop: page')
      ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: 'key-loop', order: 20, label: 'Key Loop' }, PanelIcon)), 'llm-key-loop: left menu')
      ctx.effect(() => ctx.slots.inject('settings.models.footer', () => ctx.slots.register(
        { name: 'settings.models.footer', id: 'llm-key-loop', order: 100 },
        SettingsNote,
      )), 'llm-key-loop: models footer note')
    }
    return module.exports
  },
})
