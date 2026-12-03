const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// Calm standalone pages (plan G2): privacy.html + rescue.html load no app
// CSS, so each copies the Calm tokens into an inline :root and uses var() only.
const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const ui = read('ui_v2.css')

function tokenBlock (src, selector) {
  const start = src.indexOf(`${selector} {`)
  assert.ok(start >= 0, selector)
  return src.slice(start, src.indexOf('\n}', start))
}
function tokens (block) {
  return Object.fromEntries([...block.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]))
}
const calmLight = tokens(tokenBlock(ui, 'html.ui-v2'))
const calmDark = tokens(tokenBlock(ui, 'html.ui-v2.dark'))

for (const file of ['privacy.html', 'rescue.html']) {
  test(`${file}: Calm tokens match ui_v2.css in light and dark`, () => {
    const src = read(file)
    const style = src.slice(src.indexOf('<style>'), src.indexOf('</style>'))
    const darkAt = style.indexOf('@media (prefers-color-scheme: dark)')
    assert.ok(darkAt > 0, 'has a dark scheme')
    const light = tokens(style.slice(style.indexOf(':root {'), darkAt))
    const dark = tokens(style.slice(darkAt))
    assert.ok(Object.keys(light).length >= 8)
    assert.deepEqual(Object.keys(dark).sort(), Object.keys(light).sort(), 'every light token is set in dark too')
    for (const [name, value] of Object.entries(light)) assert.equal(value, calmLight[name], `light ${name}`)
    for (const [name, value] of Object.entries(dark)) assert.equal(value, calmDark[name], `dark ${name}`)
    // Outside the token blocks, colours come only through var().
    const rules = style.replace(/:root \{[\s\S]*?\n {4}\}/g, '').replace(/:root \{[\s\S]*?\n {6}\}/g, '')
    assert.doesNotMatch(rules, /#[0-9a-fA-F]{3,8}\b/)
    for (const [, name] of rules.matchAll(/var\((--[a-z0-9-]+)/g)) assert.ok(name in light, `token ${name} is defined`)
    assert.doesNotMatch(src, /\p{Extended_Pictographic}|←/u)
    assert.doesNotMatch(src, /style="/, 'no inline style attributes')
    assert.match(style, /url\("\.\/assets\/fonts\/LINESeedSansTH_Rg\.ttf"\)/)
  })
}

test('privacy.html keeps its strict CSP (no scripts, local fonts only) and the back link', () => {
  const src = read('privacy.html')
  assert.match(src, /content="default-src 'none'; style-src 'unsafe-inline'; font-src 'self';"/)
  assert.doesNotMatch(src, /<script/)
  assert.match(src, /<a class="back" href="\.\/index\.html"><svg [^>]*aria-hidden="true">[\s\S]*?<\/svg>กลับแอป<\/a>/)
  for (const t of ['ส่งออกข้อมูล (Data Portability)', 'ลบข้อมูล (Right to Erasure)', 'เข้าถึงข้อมูล (Right of Access)']) assert.ok(src.includes(`<h3>${t}</h3>`), t)
  assert.equal((src.match(/<div class="table-wrap"><table>/g) || []).length, 2)
})

test('rescue.html: no native dialogs; restore asks in-page and snapshots before overwriting', () => {
  const src = read('rescue.html')
  const script = src.slice(src.indexOf('<script>'), src.lastIndexOf('</script>'))
  assert.doesNotMatch(script, /\b(alert|confirm|prompt)\(/)
  assert.match(script, /button\.addEventListener\('click', \(\) => askRestore\(candidate, actions\)\)/)
  assert.match(script, /ok\.addEventListener\('click', \(\) => restore\(candidate\.id\)\)/)
  const restore = script.slice(script.indexOf('function restore('), script.indexOf('function askRestore('))
  assert.ok(restore.indexOf('mt_rescue_overwritten_') < restore.indexOf("localStorage.setItem('mt_rescue_restored_at'"), 'snapshot first')
  assert.match(restore, /location\.href = 'index\.html'/)
  assert.match(script, /document\.getElementById\('status-facts'\)\.replaceChildren\(/)
  assert.doesNotThrow(() => new Function(script.replace('<script>', '')))
})
