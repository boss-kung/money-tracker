// Dead CSS by literal absence: a class selector whose class name appears nowhere in the app sources
// (root *.js/*.html, demo/, privacy/rescue pages; tests, docs and the preview gallery excluded) and
// whose name does not start with a string fragment that code builds names from ('wallet-' + type).
// usage: NODE_PATH=... node lib/css_dead.js [--apply] [--files style_v2.css,ui_v2.css] [--json OUT] [--dead a,b]
// --dead names classes to treat as dead even though the word appears in code (e.g. `btn`, also a variable name);
// check by hand that no markup emits them first.
// Removes only the dead alternatives of a selector list (or the whole rule when all are dead) and
// leaves empty at-rules out. Selectors with no class are never touched.
const fs = require('fs')
const path = require('path')
const postcss = require('postcss')
const sp = require('postcss-selector-parser')
const root = path.resolve(__dirname, '..', '..', '..')
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true) }
const apply = !!arg('apply', false)
const cssFiles = String(arg('files', 'style_v2.css,ui_v2.css')).split(',')
const SKIP_HTML = new Set(['ui_v2_preview.html'])
const srcFiles = [
  ...fs.readdirSync(root).filter(f => /\.(js|html)$/.test(f) && !SKIP_HTML.has(f)),
  ...fs.readdirSync(path.join(root, 'demo')).filter(f => /\.(js|html)$/.test(f)).map(f => 'demo/' + f),
]
const text = srcFiles.map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('\n')
const tokens = new Set(text.match(/[A-Za-z0-9_-]+/g))
// fragments: strings ending in - or _ that code appends something to
const frags = new Set()
// every identifier chunk glued to a template hole or a string concatenation is a name fragment:
// 'wallet-' + type, `l${level}`, "x-" + y
for (const m of text.matchAll(/(?<![A-Za-z0-9_-])([A-Za-z][A-Za-z0-9_-]*)\$\{/g)) frags.add(m[1])
for (const m of text.matchAll(/['"`]([A-Za-z0-9_ -]*?)([A-Za-z][A-Za-z0-9_-]*)['"`]\s*\+/g)) frags.add(m[2])
const fragLive = c => [...frags].some(p => c.startsWith(p) && (p.length >= 3 || c.length <= p.length + 3))
const forcedDead = new Set(String(arg('dead', '')).split(',').filter(Boolean))
const isLive = c => !forcedDead.has(c) && (tokens.has(c) || fragLive(c))
const report = {}
for (const file of cssFiles) {
  const p = path.join(root, file)
  const css = fs.readFileSync(p, 'utf8')
  const ast = postcss.parse(css)
  let removedRules = 0, trimmedRules = 0, removedBytes = 0
  const sample = []
  ast.walkRules(rule => {
    if (rule.parent?.type === 'atrule' && /keyframes/i.test(rule.parent.name)) return
    let parsed
    const keep = [], drop = []
    try {
      sp(sels => {
        sels.each(sel => {
          let dead = false
          sel.walkClasses(c => { if (!isLive(c.value)) dead = true })
          ;(dead ? drop : keep).push(sel.toString().trim())
        })
      }).processSync(rule.selector)
    } catch (_) { return }
    if (!drop.length) return
    const bytes = rule.toString().length
    if (!keep.length) {
      removedRules++; removedBytes += bytes
      if (sample.length < 12) sample.push(rule.selector.replace(/\s+/g, ' ').slice(0, 90))
      rule.remove()
    } else {
      trimmedRules++
      removedBytes += rule.selector.length - keep.join(', ').length
      rule.selector = keep.join(',\n' + (rule.raws.before || '').replace(/^\n+/, ''))
    }
  })
  // drop empty at-rules left behind
  let again = true
  while (again) { again = false; ast.walkAtRules(a => { if (a.nodes && !a.nodes.length && !/^(font-face|charset|import)$/i.test(a.name)) { a.remove(); again = true } }) }
  const out = ast.toString()
  report[file] = { rulesBefore: (css.match(/\{/g) || []).length, removedRules, trimmedRules, bytesBefore: css.length, bytesAfter: out.length, sample }
  if (apply) fs.writeFileSync(p, out)
}
console.log(JSON.stringify(report, null, 1))
