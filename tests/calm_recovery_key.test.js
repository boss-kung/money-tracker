const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

// Calm recovery key (spec §4.11): keep-it-safe sheet on first login, masked view,
// six-cell entry for a locked cloud vault, real restore steps, and confirmed resets.
const root = path.join(__dirname, '..')
const source = fs.readFileSync(path.join(root, 'auth_sync.js'), 'utf8')
const icons = require('../icons_v2.js')
const KEY = 'K7QM-4XTR-9BNF-W2HD-P6CJ-R3VZ'

function harness({ calm = true, confirm = false } = {}) {
  const storage = new Map()
  const elements = new Map()
  const listeners = new Map()
  const confirms = []
  const steps = []
  const deletes = []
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
  const localStorage = { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) }
  const context = vm.createContext({
    document, localStorage, sessionStorage: localStorage, Date, TextEncoder, AbortController, URL, URLSearchParams,
    setTimeout: () => 0, clearTimeout() {},
    fetch: async (url, options = {}) => { if (options.method === 'DELETE') deletes.push(url); return { ok: true, status: 200, json: async () => [] } },
    console: { warn() {}, debug() {}, log() {}, error() {} },
    location: { href: 'https://money.example/index.html', search: '', hash: '', reload() {} },
    history: { replaceState() {} },
    MT_SUPABASE_URL: '', MT_SUPABASE_ANON_KEY: '',
    MTIcons: { glyph: n => `<svg data-g="${n}"></svg>`, tile: n => `<i data-t="${n}"></i>` },
    App: {
      askConfirm: opts => { confirms.push(opts); return Promise.resolve(confirm) },
      _cloudBuildPayload: () => ({}), _cloudApplyPayload() {}, _cloudState: () => ({}),
    },
    MTStorage: { buildExportPayload() {}, normalizeBackupPayload() {}, reset() {}, createLocalBackup() {} },
    MTCryptoVault: {
      deriveKey: async () => ({}), unwrapDataKey: async () => ({}),
      decryptVault: async () => ({ wallets: [{}, {}], transactions: [{}] }),
    },
    navigator: {},
    addEventListener() {},
  })
  context.window = context
  vm.runInContext(source, context)
  const api = context.MTAuthSync
  api.initAuthSync()
  const sheet = () => elements.get('mt-recovery-key-sheet')
  const click = action => { for (const fn of listeners.get('click') || []) fn({ target: { closest: () => ({ dataset: { mtAuthAction: action } }) } }) }
  return { api, sheet, click, confirms, steps, deletes, elements }
}

const actions = html => [...html.matchAll(/data-mt-auth-action="([^"]+)"/g)].map(m => m[1])

test('first login: key in six groups; Done stays off until the user confirms they kept it', () => {
  const h = harness()
  h.api.showRecoveryKeySheet(KEY)
  const html = h.sheet().innerHTML
  assert.equal(h.sheet().className, 'cm-rk-layer is-sheet')
  for (const g of KEY.split('-')) assert.ok(html.includes(`<span>${g}</span>`), g)
  assert.match(html, />เก็บรหัสนี้ไว้ในที่ปลอดภัย</)
  assert.match(html, /<input type="checkbox" id="mt-rk-ack" onchange="document\.getElementById\('mt-rk-done'\)\.disabled=!this\.checked">/)
  assert.match(html, /id="mt-rk-done" data-mt-auth-action="close-recovery-key" disabled>เสร็จสิ้น</)
  assert.deepEqual(actions(html), ['copy-recovery-key', 'close-recovery-key'], 'no backdrop or X dismissal')
  assert.doesNotMatch(html, /data-key=|K7QM-4XTR/, 'the whole key is not stored in the markup')
})

test('view: masked until revealed, then hide / copy; the backdrop closes it', () => {
  const h = harness()
  h.api.showRecoveryKeySheet(KEY, { mode: 'view' })
  let html = h.sheet().innerHTML
  for (const g of KEY.split('-')) assert.ok(!html.includes(g), `${g} hidden`)
  assert.deepEqual(actions(html), ['close-recovery-key', 'close-recovery-key', 'reveal-recovery-key'])
  assert.match(html, /ซ่อนไว้ก่อน กันคนข้าง ๆ เห็น/)
  h.click('reveal-recovery-key')
  html = h.sheet().innerHTML
  for (const g of KEY.split('-')) assert.ok(html.includes(g), `${g} shown`)
  assert.ok(actions(html).includes('hide-recovery-key') && actions(html).includes('copy-recovery-key'))
  h.click('close-recovery-key')
  assert.equal(h.sheet(), undefined)
  h.click('reveal-recovery-key')
  assert.equal(h.sheet(), undefined, 'a closed sheet cannot be reopened with the old key')
})

test('locked cloud vault: six cells, submit off until full, "no key" asks before deleting', async () => {
  const h = harness()
  h.api.showVaultLockedSheet()
  const html = h.sheet().innerHTML
  assert.equal(h.sheet().className, 'cm-rk-layer is-full')
  assert.equal((html.match(/class="cm-rk-cell"/g) || []).length, 6)
  assert.match(html, /data-mt-auth-action="enter-recovery-key-submit" disabled>ดึงข้อมูลกลับมา</)
  assert.match(html, /data-mt-auth-action="paste-recovery-key"/)
  assert.match(html, /data-mt-auth-action="recovery-no-key">ไม่มีรหัส</)
  h.click('recovery-no-key')
  await Promise.resolve(); await Promise.resolve()
  assert.equal(h.confirms[0].title, 'ลบข้อมูลบน cloud แล้วเริ่มใหม่?')
  assert.equal(h.confirms[0].danger, true)
  assert.ok(h.sheet(), 'declining keeps the entry screen')
  assert.equal(h.deletes.length, 0)
  assert.match(source, /\.then\(ok => \{ if \(ok\) resetVaultAndStartFresh\(\) \}\)/)
})

test('the account screen without a key on this device opens the same entry with a close button', () => {
  const h = harness()
  h.api.showSavedRecoveryKeySheet()
  assert.equal(h.sheet().dataset.mode, 'manual')
  assert.match(h.sheet().innerHTML, />กรอกรหัสกู้ข้อมูล</)
  assert.ok(!actions(h.sheet().innerHTML).includes('recovery-no-key'))
})

test('restore reports the real unlockVault steps in order', async () => {
  const h = harness()
  Object.assign(h.api.state, { user: { id: 'u' }, vaultMeta: { data_version: 2, salt: 's', kdf_params: {}, wrapped_key: 'w', wrapped_key_iv: 'wi' } })
  const steps = []
  await h.api.unlockVault(KEY, { silent: true, onStep: s => steps.push(s) })
  assert.deepEqual(steps, ['download', 'decrypt', 'backup', 'apply'])
  assert.match(source, /if \(isWrongRecoveryKey\(err\)\) return showRecoveryEntryCalm\(\{ mode, error: true, groups \}\)/)
  assert.match(source, /saveDeviceRecoveryKey\(key\)\s*showRecoveryDoneCalm\(payload\)/, 'the key is kept only after a successful restore')
})

test('demo data on the cloud: one dialog, reset only on confirm', async () => {
  const h = harness({ confirm: false })
  h.api.showDemoVaultWarning()
  await Promise.resolve()
  assert.equal(h.confirms[0].title, 'ข้อมูลบน cloud เป็นข้อมูลตัวอย่าง')
  assert.equal(h.confirms[0].confirmLabel, 'ล้างและเริ่มใหม่')
  assert.equal(h.confirms[0].cancelLabel, 'ใช้ต่อ')
  assert.equal(h.elements.get('mt-demo-vault-warning'), undefined, 'no legacy sheet under the flag')
})

test('flag off keeps the legacy sheets', () => {
  const h = harness({ calm: false })
  h.api.showRecoveryKeySheet(KEY)
  assert.match(h.sheet().innerHTML, /id="mt-recovery-key-code">K7QM-4XTR-9BNF-W2HD-P6CJ-R3VZ</)
  h.api.showVaultLockedSheet()
  assert.match(h.sheet().innerHTML, /id="mt-recovery-key-input"/)
})

test('no emoji; glyphs exist; CSS uses tokens only', () => {
  const calm = source.slice(source.indexOf('// ── Calm Minimal recovery key (spec §4.11)'), source.indexOf('  function showRecoveryKeySheet(recoveryKey, { mode'))
  assert.ok(calm.length > 500)
  assert.doesNotMatch(calm, /\p{Extended_Pictographic}/u)
  for (const g of ['copy', 'check', 'eye', 'eyeOff', 'lock', 'x']) assert.ok(icons.names.glyphs.includes(g), g)
  for (const t of ['cloud', 'success', 'warn']) assert.ok(icons.has(t), t)
  const css = fs.readFileSync(path.join(root, 'ui_v2.css'), 'utf8')
  const start = css.indexOf('Calm Minimal — Recovery key (spec §4.11)')
  assert.ok(start > 0)
  const next = css.indexOf('Calm Minimal —', start + 10)
  const block = css.slice(start, next > 0 ? next : undefined)
  assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}(?![\w-])/)
  for (const line of block.split('\n').filter(l => /^[^\s@}/].*\{/.test(l))) assert.match(line, /^\.ui-v2 /, line)
  assert.doesNotMatch(block, /\.ui-v2 \.cm-rk-cell \{[^}]*place-items/, 'place-items on an input pushes its placeholder left')
})
