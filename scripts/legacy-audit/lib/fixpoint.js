// Dead code after the legacy branches go: start from the legacy ranges, then repeatedly add every
// function whose references all sit in dead ranges (conservative: a name used anywhere live stays).
const fs = require('fs')
const acorn = require('acorn')
const walk = require('acorn-walk')
const { repo, OUT } = require('./paths')
const o = require(OUT + 'legacy_ast.json')
const files = Object.keys(o.files).filter(f => o.files[f].checks)
const html = ['index.html', 'demo/index.html'].map(f => fs.readFileSync(repo + f, 'utf8')).join('\n')
const src = Object.fromEntries(Object.keys(o.files).map(f => [f, fs.readFileSync(repo + f, 'utf8')]))
const dead = Object.fromEntries(Object.keys(o.files).map(f => [f, o.ranges.filter(r => r.f === f).map(r => [r.a, r.b])]))
const isDead = (f, off) => dead[f].some(([a, b]) => off >= a && off < b)
// definitions with their full statement range
const defs = []
for (const f of files) {
  const ast = acorn.parse(src[f], { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true, allowHashBang: true })
  walk.ancestor(ast, {
    FunctionDeclaration(n) { if (n.id) defs.push({ f, name: n.id.name, a: n.start, b: n.end, app: false }) },
    VariableDeclaration(n) {
      if (n.declarations.length !== 1) return
      const d = n.declarations[0]
      if (d.id.type === 'Identifier' && d.init && /Function/.test(d.init.type)) defs.push({ f, name: d.id.name, a: n.start, b: n.end, app: false })
    },
    ExpressionStatement(n) {
      const e = n.expression
      if (e.type === 'AssignmentExpression' && e.left.type === 'MemberExpression' && !e.left.computed && /Function/.test(e.right.type)) {
        const obj = src[f].slice(e.left.object.start, e.left.object.end)
        if (/^(App|window\.App|root\.App)$/.test(obj)) defs.push({ f, name: e.left.property.name, a: n.start, b: n.end, app: true })
      }
    },
  })
}
// names defined more than once in the same file (overrides) need manual review; keep them out
const count = {}
for (const d of defs) count[d.f + ':' + d.name] = (count[d.f + ':' + d.name] || 0) + 1
const refsOf = d => {
  const re = new RegExp(`(?<![\\w$])${d.name.replace(/\$/g, '\\$')}(?![\\w$])`, 'g')
  let live = 0, all = 0
  for (const f of d.app ? Object.keys(src) : [d.f]) {
    let m
    while ((m = re.exec(src[f]))) {
      if (f === d.f && m.index >= d.a && m.index < d.b) continue // its own definition
      all++
      if (!isDead(f, m.index)) live++
    }
  }
  if (d.app && new RegExp(`App\\.${d.name}\\b`).test(html)) { all++; live++ }
  return { live, all }
}
const newlyDead = []
for (let pass = 1; pass < 8; pass++) {
  let added = 0
  for (const d of defs) {
    if (d.dead || isDead(d.f, d.a) || d.name.length < 3) continue
    const { live, all } = refsOf(d)
    if (all > 0 && live === 0) { d.dead = pass; dead[d.f].push([d.a, d.b]); newlyDead.push(d); added++ }
  }
  console.log('pass', pass, 'new dead functions', added)
  if (!added) break
}
const lineOf = (f, off) => src[f].slice(0, off).split('\n').length
let totalLines = 0
const per = {}
for (const f of Object.keys(dead)) {
  const rs = dead[f].slice().sort((a, b) => a[0] - b[0])
  const merged = []
  for (const r of rs) { const l = merged[merged.length - 1]; if (l && r[0] <= l[1]) l[1] = Math.max(l[1], r[1]); else merged.push([...r]) }
  const lines = merged.reduce((s, [a, b]) => s + lineOf(f, b) - lineOf(f, a) + 1, 0)
  if (lines) per[f] = { lines, of: src[f].split('\n').length, fns: newlyDead.filter(d => d.f === f).length }
  totalLines += lines
  dead[f] = merged
}
console.table(per)
console.log('total dead lines', totalLines)
fs.writeFileSync(OUT + 'fixpoint.json', JSON.stringify({ dead, newlyDead: newlyDead.map(d => ({ a: d.a, b: d.b, f: d.f, name: (d.app ? 'App.' : '') + d.name, line: lineOf(d.f, d.a), lines: lineOf(d.f, d.b) - lineOf(d.f, d.a) + 1, pass: d.dead, dup: count[d.f + ':' + d.name] > 1 })) }, null, 1))
