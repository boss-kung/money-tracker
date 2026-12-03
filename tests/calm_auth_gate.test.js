const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

// Calm auth gate (spec §4.11): sign in, connecting, can't connect, session expired.
// Same data-mt-auth-action hooks as the legacy gate; the flag decides which one draws.
const root = path.join(__dirname, '..')
const source = fs.readFileSync(path.join(root, 'auth_sync.js'), 'utf8')
const icons = require('../icons_v2.js')

function harness({ calm = true, saved = {}, supabase = true } = {}) {
  const storage = new Map([['mt_auth_sync_state', JSON.stringify(saved)]])
  const classes = new Set(calm ? ['ui-v2'] : [])
  let gate = null
  const toasts = []
  const makeEl = () => {
    const el = { id: '', className: '', innerHTML: '', remove() { gate = null } }
    el.querySelector = sel => {
      const action = /data-mt-auth-action="([^"]+)"/.exec(sel)?.[1]
      if (!action || !el.innerHTML.includes(`data-mt-auth-action="${action}"`)) return null
      return { set disabled (v) { el.loginDisabled = v }, set textContent (v) { el.loginText = v } }
    }
    return el
  }
  const document = {
    title: 'Money Tracker', visibilityState: 'visible',
    documentElement: { classList: { add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c) } },
    getElementById: id => (id === 'mt-auth-gate' ? gate : null),
    createElement: () => makeEl(),
    body: { appendChild: el => { gate = el } },
    addEventListener() {},
  }
  const localStorage = { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) }
  const context = vm.createContext({
    document, localStorage, sessionStorage: localStorage, Date, TextEncoder, AbortController, URL, URLSearchParams,
    setTimeout: () => 0, clearTimeout() {},
    fetch: async () => { throw new Error('offline') },
    console: { warn() {}, debug() {}, log() {}, error() {} },
    location: { href: 'https://money.example/index.html', search: '', hash: '', reload() {} },
    history: { replaceState() {} },
    MT_SUPABASE_URL: supabase ? 'https://auth.example' : '', MT_SUPABASE_ANON_KEY: supabase ? 'anon' : '',
    MTIcons: { glyph: name => `<svg data-g="${name}"></svg>`, tile: name => `<i data-t="${name}"></i>` },
    toast: (message, type) => toasts.push({ message, type }),
    addEventListener() {},
  })
  context.window = context
  vm.runInContext(source, context)
  const api = context.MTAuthSync
  return {
    api, toasts, classes,
    render (st = {}) {
      Object.assign(api.state, { session: null, restoring: false, restoreError: null }, st)
      api.renderGate()
      return gate
    },
  }
}

const EMAIL = 'boss.kung@gmail.com'
const actions = html => [...html.matchAll(/data-mt-auth-action="([^"]+)"/g)].map(m => m[1])

test('sign in: one Google button, demo as a text link, encryption note', () => {
  const gate = harness().render()
  assert.equal(gate.className, 'cm-auth')
  assert.match(gate.innerHTML, /<h1 class="cm-auth-title" id="mt-auth-gate-title">เข้าสู่ระบบเพื่อดูข้อมูล<\/h1>/)
  assert.match(gate.innerHTML, /ข้อมูลการเงินถูกซ่อนไว้จนกว่าจะเข้าสู่ระบบด้วยบัญชี Google/)
  assert.deepEqual(actions(gate.innerHTML), ['login', 'try-demo'])
  assert.match(gate.innerHTML, /class="cm-btn outline cm-auth-google" type="button" data-mt-auth-action="login">/)
  assert.match(gate.innerHTML, /class="cm-btn text" type="button" data-mt-auth-action="try-demo">ลองดูด้วยข้อมูลตัวอย่าง</)
  assert.match(gate.innerHTML, /ข้อมูลเข้ารหัสในเครื่องก่อนส่งขึ้น cloud/)
  assert.match(gate.innerHTML, /role="dialog" aria-modal="true" aria-labelledby="mt-auth-gate-title"/)
  assert.equal((gate.innerHTML.match(/id="mt-auth-gate-title"/g) || []).length, 1)
})

test('connecting: status role, masked email, spinner, no buttons', () => {
  const gate = harness({ saved: { email: EMAIL, userId: 'u', refreshToken: 'r' } }).render({ restoring: true })
  assert.match(gate.innerHTML, /role="status"/)
  assert.match(gate.innerHTML, />กำลังเชื่อมต่อบัญชี</)
  assert.match(gate.innerHTML, /b•••@gmail\.com/)
  assert.ok(!gate.innerHTML.includes(EMAIL), 'the full address is not shown before sign-in')
  assert.match(gate.innerHTML, /class="cm-auth-spin"/)
  assert.deepEqual(actions(gate.innerHTML), [])
})

test("can't connect: wifi-off mark, retry first, sign in again as text", () => {
  const gate = harness({ saved: { email: EMAIL, userId: 'u', refreshToken: 'r' } }).render({ restoreError: 'Failed to fetch' })
  assert.match(gate.innerHTML, /class="cm-auth-mark soft" aria-hidden="true"><svg data-g="wifiOff">/)
  assert.match(gate.innerHTML, />เชื่อมต่อไม่ได้</)
  assert.match(gate.innerHTML, /ตรวจอินเทอร์เน็ตแล้วลองใหม่/)
  assert.match(gate.innerHTML, /<button class="cm-btn" type="button" data-mt-auth-action="retry-restore">ลองใหม่<\/button><button class="cm-btn text" type="button" data-mt-auth-action="login">เข้าสู่ระบบใหม่<\/button>/)
})

test('session expired: the gate says so (rejected token keeps the account, clears the refresh token)', () => {
  const gate = harness({ saved: { email: EMAIL, userId: 'u', refreshToken: '' } }).render()
  assert.match(gate.innerHTML, />เข้าสู่ระบบอีกครั้ง</)
  assert.match(gate.innerHTML, /เซสชันหมดอายุเพื่อความปลอดภัย/)
  assert.deepEqual(actions(gate.innerHTML), ['login'])
  // after sign-out the account is forgotten, so the plain sign-in screen shows
  assert.match(harness({ saved: { email: '', userId: '', refreshToken: '' } }).render().innerHTML, />เข้าสู่ระบบเพื่อดูข้อมูล</)
  assert.match(source, /if \(!isCalmGate\(\)\) toastSafe\(`เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่`, 'warn'\)/, 'legacy keeps the toast')
})

test('without Supabase config the Google button is disabled, as before', () => {
  const gate = harness({ supabase: false }).render()
  assert.equal(gate.loginDisabled, true)
  assert.equal(gate.loginText, 'ยังไม่พร้อมเข้าสู่ระบบ')
})

test('flag off keeps the legacy gate', () => {
  const gate = harness({ calm: false }).render()
  assert.equal(gate.className, '')
  assert.match(gate.innerHTML, /class="mt-auth-gate-panel"/)
  assert.match(gate.innerHTML, /Sign in with Google/)
})

test('no emoji; glyphs exist', () => {
  const calm = source.slice(source.indexOf('// ── Calm Minimal auth gate (spec §4.11)'), source.indexOf('  function renderAuthGate() {'))
  assert.ok(calm.length > 200)
  assert.doesNotMatch(calm, /\p{Extended_Pictographic}/u)
  for (const g of ['wallet', 'wifiOff']) assert.ok(icons.names.glyphs.includes(g), g)
})

test('auth gate CSS uses tokens only', () => {
  const css = fs.readFileSync(path.join(root, 'ui_v2.css'), 'utf8')
  const start = css.indexOf('Calm Minimal — Auth gate (spec §4.11)')
  assert.ok(start > 0)
  const next = css.indexOf('Calm Minimal —', start + 10)
  const block = css.slice(start, next > 0 ? next : undefined)
  assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}(?![\w-])/)
  for (const line of block.split('\n').filter(l => /^[^\s@}].*\{/.test(l))) assert.match(line, /^\.ui-v2 /, line)
  assert.match(block, /\.ui-v2 #mt-auth-gate\.cm-auth \{ display: block; place-items: normal; padding: 0; background: var\(--bg\);/)
  assert.match(block, /\.ui-v2 \.cm-auth-mark \{[^}]*background: var\(--ink\); color: var\(--on-ink\);/)
})
