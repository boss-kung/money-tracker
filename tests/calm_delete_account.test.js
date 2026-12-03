const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

// Calm delete account (spec §4.11): what goes + export, then a 3+3 one-time code
// with a resend countdown. Wrong codes stay on the sheet; nothing deletes early.
const root = path.join(__dirname, '..')
const source = fs.readFileSync(path.join(root, 'auth_sync.js'), 'utf8')
const icons = require('../icons_v2.js')

function harness({ calm = true, sendOk = true, deleteStatus = 400, notice = false } = {}) {
  const storage = new Map()
  const session = new Map(notice ? [['mt_account_deleted_notice', '1']] : [])
  const elements = new Map()
  const listeners = new Map()
  const calls = []
  let reloads = 0
  const classes = new Set(calm ? ['ui-v2'] : [])
  const document = {
    title: 'Money Tracker', visibilityState: 'visible',
    documentElement: { classList: { add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c) } },
    getElementById: id => elements.get(id) || null,
    querySelector: () => null,
    createElement: () => {
      const el = { id: '', className: '', innerHTML: '', dataset: {}, style: {}, querySelector: () => null, querySelectorAll: () => [], remove: () => elements.delete(el.id) }
      return el
    },
    body: { appendChild: el => elements.set(el.id, el) },
    addEventListener: (name, fn) => listeners.set(name, [...(listeners.get(name) || []), fn]),
  }
  const store = map => ({ getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: k => map.delete(k), clear: () => map.clear() })
  const fetch = async (url) => {
    calls.push(url)
    if (url.includes('send-delete-otp')) return { ok: sendOk, status: sendOk ? 200 : 500, json: async () => (sendOk ? {} : { error: 'mail down' }) }
    if (url.includes('functions/v1/delete-account')) return { ok: deleteStatus === 200, status: deleteStatus, json: async () => (deleteStatus === 200 ? {} : { error: 'Invalid OTP token' }) }
    return { ok: true, status: 200, json: async () => [] }
  }
  const context = vm.createContext({
    document, localStorage: store(storage), sessionStorage: store(session), Date, TextEncoder, AbortController, URL, URLSearchParams,
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 1, clearInterval() {}, fetch,
    console: { warn() {}, debug() {}, log() {}, error() {} },
    location: { href: 'https://money.example/index.html', search: '', hash: '', reload: () => { reloads++ } },
    history: { replaceState() {} },
    MT_SUPABASE_URL: 'https://auth.example', MT_SUPABASE_ANON_KEY: 'anon',
    MTIcons: { glyph: n => `<svg data-g="${n}"></svg>`, tile: n => `<i data-t="${n}"></i>` },
    App: {}, MTStorage: { reset() {} },
    toast() {},
    addEventListener() {},
  })
  context.window = context
  vm.runInContext(source, context)
  const api = context.MTAuthSync
  const click = action => { for (const fn of listeners.get('click') || []) fn({ target: { closest: () => ({ dataset: { mtAuthAction: action } }) } }) }
  const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve() }
  return { api, elements, click, flush, calls, session, reloads: () => reloads, sheet: () => elements.get('mt-delete-account-sheet') }
}

async function signedIn(opts) {
  const h = harness(opts)
  // bind the click handler without a real sign-in
  await h.api.initAuthSync().catch(() => {})
  Object.assign(h.api.state, { session: { access_token: 'a' }, user: { id: 'u', email: 'boss.kung@gmail.com' }, restoring: false })
  return h
}

const actions = html => [...html.matchAll(/data-mt-auth-action="([^"]+)"/g)].map(m => m[1])

test('step 1 lists what goes, offers an export, and sends the code only when asked', async () => {
  const h = await signedIn()
  h.click('delete-account')
  const html = h.sheet().innerHTML
  assert.equal(h.sheet().className, 'cm-rk-layer is-sheet cm-del')
  for (const t of ['ข้อมูลบน cloud', 'บัญชีนี้', 'ข้อมูลในเครื่องนี้']) assert.ok(html.includes(t), t)
  assert.match(html, /onclick="App\.exportData\(\)">[^<]*<svg data-g="download"><\/svg>ส่งออกข้อมูลเก็บไว้ก่อน/)
  assert.match(html, /จะส่งรหัสยืนยัน 6 หลักไปที่ b•••@gmail\.com/)
  assert.deepEqual(actions(html), ['delete-account-cancel', 'delete-account-step2'])
  assert.ok(!h.calls.some(u => u.includes('send-delete-otp')), 'nothing is sent by opening the sheet')
})

test('step 2: one one-time-code input drawn as 3 + 3, confirm off, resend counts down', async () => {
  const h = await signedIn()
  h.click('delete-account')
  h.click('delete-account-step2')
  await h.flush()
  assert.equal(h.calls.filter(u => u.includes('send-delete-otp')).length, 1)
  const html = h.sheet().innerHTML
  assert.match(html, /<input id="mt-delete-otp-input" type="text" inputmode="numeric" pattern="\[0-9\]\*" maxlength="6" autocomplete="one-time-code"/)
  assert.equal((html.match(/<span><\/span>/g) || []).length, 6)
  assert.match(html, /(<span><\/span>){3}<i class="cm-otp-gap"><\/i>(<span><\/span>){3}/)
  assert.match(html, /id="mt-delete-otp-confirm" class="cm-btn cm-del-danger" type="button" data-mt-auth-action="delete-account-confirm-otp" disabled>ลบบัญชีถาวร/)
  assert.match(html, /ส่งรหัสใหม่ได้ใน 1:00/)
  assert.ok(actions(html).includes('delete-account-back'))
  h.click('delete-account-resend-otp')
  await h.flush()
  assert.equal(h.calls.filter(u => u.includes('send-delete-otp')).length, 1, 'no resend before the countdown ends')
})

test('a failed send keeps step 1 open', async () => {
  const h = await signedIn({ sendOk: false })
  h.click('delete-account')
  h.click('delete-account-step2')
  await h.flush()
  assert.match(h.sheet().innerHTML, /data-mt-auth-action="delete-account-step2"/)
})

test('a wrong code stays on the sheet with the digits and an error; nothing is cleared', async () => {
  const h = await signedIn()
  h.click('delete-account')
  h.click('delete-account-step2')
  await h.flush()
  h.elements.set('mt-delete-otp-input', { value: '482916' })
  h.click('delete-account-confirm-otp')
  await h.flush()
  const html = h.sheet().innerHTML
  assert.match(html, /class="cm-otp is-error"/)
  assert.match(html, /value="482916"/)
  assert.match(html, /รหัสไม่ถูกต้องหรือหมดอายุ/)
  assert.equal(h.reloads(), 0)
})

test('a deleted account leaves a one-shot notice for the gate after reload', async () => {
  const h = await signedIn({ deleteStatus: 200 })
  h.click('delete-account')
  h.click('delete-account-step2')
  await h.flush()
  h.elements.set('mt-delete-otp-input', { value: '482916' })
  h.click('delete-account-confirm-otp')
  await h.flush()
  assert.equal(h.reloads(), 1)
  assert.equal(h.session.get('mt_account_deleted_notice'), '1')
  const after = harness({ notice: true })
  Object.assign(after.api.state, { session: null, restoring: false, restoreError: null })
  after.api.renderGate()
  assert.match(after.elements.get('mt-auth-gate').innerHTML, /class="cm-auth-done" role="status">[\s\S]*ลบบัญชีและข้อมูลทั้งหมดแล้ว/)
  assert.equal(after.session.get('mt_account_deleted_notice'), undefined, 'shown once')
})

test('flag off keeps the legacy sheets', async () => {
  const h = await signedIn({ calm: false })
  h.click('delete-account')
  assert.match(h.sheet().innerHTML, /ดำเนินการต่อ — ส่ง OTP/)
})

test('no emoji; glyphs exist; CSS uses tokens only', () => {
  const calm = source.slice(source.indexOf('// ── Calm Minimal delete account (spec §4.11)'), source.indexOf('  function showDeleteAccountSheet() {'))
  assert.ok(calm.length > 500)
  assert.doesNotMatch(calm, /\p{Extended_Pictographic}/u)
  for (const g of ['x', 'download', 'mail', 'chevL', 'check']) assert.ok(icons.names.glyphs.includes(g), g)
  const css = fs.readFileSync(path.join(root, 'ui_v2.css'), 'utf8')
  const start = css.indexOf('Calm Minimal — Delete account + OTP (spec §4.11)')
  assert.ok(start > 0)
  const next = css.indexOf('Calm Minimal —', start + 10)
  const block = css.slice(start, next > 0 ? next : undefined)
  assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}(?![\w-])/)
  for (const line of block.split('\n').filter(l => /^[^\s@}/].*\{/.test(l))) assert.match(line, /^\.ui-v2 /, line)
})
