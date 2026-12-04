// Dry run 2: delete legacy ranges (by kind) and every dead function statement, in a copy.
const fs = require('fs')
const path = require('path')
const { repo, OUT, snapshot } = require('./paths')
const dst = OUT + 'removed2/'
snapshot(dst)
const o = require(OUT + 'legacy_ast.json')
const fx = require(OUT + 'fixpoint.json')
let n = 0
for (const f of Object.keys(o.files)) {
  const edits = []
  for (const r of (o.files[f].raw || [])) edits.push({ a: r.a, b: r.b, rep: r.kind === 'expr' ? 'undefined' : r.kind === 'stmts' ? '' : '{}' })
  for (const d of fx.newlyDead.filter(d => d.f === f)) edits.push({ a: d.a, b: d.b, rep: '' })
  if (!edits.length) continue
  // keep outermost only
  edits.sort((x, y) => x.a - y.a || y.b - x.b)
  const outer = []
  for (const e of edits) { const l = outer[outer.length - 1]; if (l && e.a >= l.a && e.b <= l.b) continue; if (l && e.a < l.b) { console.log('overlap', f, e.a); continue } outer.push(e) }
  let src = fs.readFileSync(repo + f, 'utf8')
  for (const e of outer.sort((x, y) => y.a - x.a)) { src = src.slice(0, e.a) + e.rep + src.slice(e.b); n++ }
  fs.writeFileSync(dst + f, src)
}
console.log('edits', n, 'in', dst)
