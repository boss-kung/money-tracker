// Declarations inside legacy ranges (functions are hoisted; var too) that live code still names.
const fs = require('fs')
const acorn = require('acorn')
const walk = require('acorn-walk')
const { repo, OUT } = require('./paths')
const o = require(OUT + 'legacy_ast.json')
for (const [f, x] of Object.entries(o.files)) {
  if (!x.raw?.length) continue
  const s = fs.readFileSync(repo + f, 'utf8')
  const ranges = o.ranges.filter(r => r.f === f)
  const inR = off => ranges.find(r => off >= r.a && off < r.b)
  const ast = acorn.parse(s, { ecmaVersion: 'latest', allowReturnOutsideFunction: true, locations: true })
  const decls = []
  walk.full(ast, n => {
    if (n.type === 'FunctionDeclaration' && inR(n.start)) decls.push({ name: n.id.name, kind: 'function', off: n.start, line: n.loc.start.line })
    if (n.type === 'VariableDeclaration' && n.kind === 'var' && inR(n.start)) for (const d of n.declarations) if (d.id.type === 'Identifier') decls.push({ name: d.id.name, kind: 'var', off: n.start, line: n.loc.start.line })
  })
  for (const d of decls) {
    const r = inR(d.off)
    const re = new RegExp(`(?<![\\w$.])${d.name}(?![\\w$])`, 'g')
    const outside = [...s.matchAll(re)].filter(m => !(m.index >= r.a && m.index < r.b))
    if (outside.length) console.log(`${f}:${d.line} ${d.kind} ${d.name} declared in a legacy range, named ${outside.length}x outside (first at line ${s.slice(0, outside[0].index).split('\n').length})`)
  }
}
console.log('done')
