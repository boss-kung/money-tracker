const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const app = read('app_v2.js')

function slice (src, startMarker, endMarker) {
  const start = src.indexOf(startMarker)
  assert.ok(start >= 0, `${startMarker} exists`)
  const end = src.indexOf(endMarker, start + startMarker.length)
  assert.ok(end > start, `${endMarker} follows ${startMarker}`)
  return src.slice(start, end)
}
const stripComments = src => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1')

test('no browser alert / confirm / prompt is left in app code (spec §3.9)', () => {
  const files = fs.readdirSync(root).filter(f => f.endsWith('.js')).concat(
    fs.readdirSync(path.join(root, 'demo')).filter(f => f.endsWith('.js')).map(f => `demo/${f}`))
  for (const file of files) {
    const src = stripComments(read(file))
    assert.doesNotMatch(src, /(^|[^.\w$])(alert|confirm|prompt)\(/m, `${file} calls a bare native dialog`)
    assert.doesNotMatch(src, /\b(window|root|self|globalThis)\.(alert|confirm|prompt)\b/, `${file} reaches a native dialog`)
  }
})

test('showConfirm is the one dialog: icon, cancel label and text input', () => {
  const dialog = slice(app, 'App.showConfirm = function({', 'App.askConfirm = function')
  assert.match(dialog, /cancelLabel = 'ยกเลิก'/)
  assert.match(dialog, /input = null, icon = ''/)
  assert.match(dialog, /cm-dialog/)
  assert.match(dialog, /MTIcons\.tile\(icon, \{ size: 'lg' \}\)/)
  assert.match(dialog, /onConfirm\?\.\(value\)/, 'a text prompt passes its value')
  assert.match(dialog, /e\.key === 'Enter'/)
  assert.match(dialog, /okBtn\.disabled = requireText \? field\.value !== requireText : !field\.value\.trim\(\)/)
  const helpers = slice(app, 'App.askConfirm = function', 'App.askText = function') + slice(app, 'App.askText = function', '\n  }\n')
  assert.match(helpers, /onConfirm: \(\) => resolve\(true\), onCancel: \(\) => resolve\(false\)/)
  assert.match(helpers, /onConfirm: v => resolve\(v \|\| null\), onCancel: \(\) => resolve\(null\)/)
})

test('former native dialogs now use the in-app dialog', () => {
  assert.match(app, /App\.customEmoji = function\(prefix\) \{\s*App\.askText\(/)
  const lock = read('app_lock.js')
  assert.match(lock, /ask\(\{ title: 'ปิด App Lock\?'[^}]*danger: true, icon: 'lock' \}\)\.then\(ok =>/)
  assert.match(lock, /if \(!ok \|\| !readConfig\(\)\?\.enabled\) return/, 'disabling re-reads the config after the dialog')
  const auth = read('auth_sync.js')
  assert.match(auth, /async function confirmSignOut\(\) \{\s*if \(isCalmAccount\(\) && typeof root\.App\?\.askAction === 'function'\) return confirmSignOutCalm\(\)\s*const ok = await askConfirm\(/, 'legacy dialog kept for flag-off')
  assert.match(auth, /icon: state\.dirty \? 'warn' : ''/, 'sign-out warns when changes are not uploaded yet')
  assert.match(auth, /const useRemote = await askConfirm\(\{[^}]*confirmLabel: 'ใช้ข้อมูลบน cloud',\s*cancelLabel: 'สำรองในเครื่องก่อน'/)
  assert.match(auth, /const recoveryKey = savedKey \|\| await askText\(/)
  const split = read('split_bill.js')
  assert.equal((split.match(/App\.showConfirm\(\{ title:'เก็บ/g) || []).length, 2)
})

test('toast and undo bar render the Calm Minimal toast behind the flag', () => {
  const toast = slice(app, "const el = document.createElement('div')\n  if (document.documentElement.classList.contains('ui-v2')", 'el.onclick = () => el.remove()')
  assert.match(toast, /el\.className = `toast \$\{type\} cm-toast\$\{tone\}`/, 'keeps .toast for the N4 hide animation')
  assert.match(toast, /querySelector\('\.cm-toast-body'\)\.textContent = text/, 'message text is never parsed as HTML')
  assert.match(toast, /el\.className = `toast \$\{type\}`\s*el\.textContent = text/, 'legacy toast unchanged')
  assert.match(app, /const undoLabel = document\.documentElement\.classList\.contains\('ui-v2'\) \? 'เลิกทำ' : 'ยกเลิก'/)
})

test('toast and dialog styles are tokens only and respect reduced motion', () => {
  const css = read('ui_v2.css')
  const block = css.slice(css.indexOf('Calm Minimal — Toast, undo toast and dialog'))
  assert.match(block, /\.ui-v2 #toast-container \{ top: auto !important; bottom: calc\(var\(--nav-h\)/, 'toast sits above the nav')
  assert.match(block, /\.ui-v2 \.cm-dialog \.v23-confirm-title::before \{ content: none/)
  assert.match(block, /border-radius: 26px/)
  assert.match(block, /prefers-reduced-motion: reduce/)
  assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b(?![\w-])(?=[^{]*;)/)
})
