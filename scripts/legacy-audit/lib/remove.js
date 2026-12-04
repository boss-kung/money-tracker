// Copy the repo and put a throw at the start of every outermost legacy range,
// so the test suite shows which tests still run flag-off code.
const fs = require('fs')
const path = require('path')
const { repo, OUT, snapshot } = require('./paths')
const dst = OUT + (process.argv[2] === 'remove' ? 'removed' : 'instr') + '/'
snapshot(dst)
const o = require(OUT + 'legacy_ast.json')
let n = 0
for (const [f, x] of Object.entries(o.files)) {
  if (!x.raw || !x.raw.length) continue
  let src = fs.readFileSync(repo + f, 'utf8')
  const raw = x.raw.slice().sort((a, b) => a.a - b.a || b.b - a.b)
  const outer = []
  for (const r of raw) { const last = outer[outer.length - 1]; if (last && r.a >= last.a && r.b <= last.b) continue; outer.push(r) }
  for (const r of outer.sort((a, b) => b.a - a.a)) {
    const tag = `LEGACY ${f}:${r.line} ${r.fn}`.replace(/'/g, '')
    const thr = `(()=>{throw new Error('${tag}')})()`
    const orig = src.slice(r.a, r.b)
    let rep
    if (process.argv[2] === 'remove') rep = r.kind === 'expr' ? 'undefined' : r.kind === 'stmts' ? '' : '{}'
    else if (r.kind === 'expr') rep = `(${thr}, ${orig})`
    else if (r.kind === 'block') rep = '{' + thr + ';' + orig.slice(1)
    else if (r.kind === 'stmt') rep = `{ ${thr}; ${orig} }`
    else rep = thr + ';\n' + orig
    src = src.slice(0, r.a) + rep + src.slice(r.b)
    n++
  }
  fs.writeFileSync(dst + f, src)
}
console.log('tripwires', n, 'in', dst)
