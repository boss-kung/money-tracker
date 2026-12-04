// Unwraps bare `{ ... }` block statements that the Calm fold leaves behind (an `if (calm) { ... }` whose
// condition went away). A block is unwrapped only when none of its own declarations collides with a name
// already declared in the surrounding scope. Lines inside template literals keep their indentation.
// usage: NODE_PATH=... node lib/unwrap_blocks.js app_v2.js[,other.js] [--dry]
const fs = require('fs')
const path = require('path')
const acorn = require('acorn')
const walk = require('acorn-walk')
const root = path.join(__dirname, '..', '..', '..')
const files = (process.argv[2] || '').split(',').filter(Boolean)
const dry = process.argv.includes('--dry')
const declNames = (stmts) => {
  const names = []
  for (const s of stmts) {
    if (s.type === 'VariableDeclaration') for (const d of s.declarations) collect(d.id, names)
    else if ((s.type === 'FunctionDeclaration' || s.type === 'ClassDeclaration') && s.id) names.push(s.id.name)
  }
  return names
}
function collect (p, out) {
  if (p.type === 'Identifier') out.push(p.name)
  else if (p.type === 'ObjectPattern') p.properties.forEach(x => collect(x.value || x.argument, out))
  else if (p.type === 'ArrayPattern') p.elements.forEach(x => x && collect(x, out))
  else if (p.type === 'AssignmentPattern') collect(p.left, out)
  else if (p.type === 'RestElement') collect(p.argument, out)
}
for (const f of files) {
  let src = fs.readFileSync(path.join(root, f), 'utf8')
  let total = 0
  for (let round = 0; round < 20; round++) {
    const ast = acorn.parse(src, { ecmaVersion: 'latest', allowHashBang: true, locations: true })
    const tpl = []
    walk.full(ast, n => { if (n.type === 'TemplateLiteral') tpl.push([n.start, n.end]) })
    const insideTpl = off => tpl.some(([a, b]) => off > a && off < b)
    const edits = []
    walk.ancestor(ast, {
      BlockStatement (n, _s, anc) {
        const p = anc[anc.length - 2]
        if (!p || !/^(BlockStatement|Program)$/.test(p.type) && !(p.type === 'SwitchCase')) return
        const list = p.body || p.consequent
        if (!list.includes(n)) return
        const own = declNames(n.body)
        const sib = declNames(list.filter(x => x !== n))
        // names visible from the enclosing function (params and enclosing block declarations)
        const outer = []
        for (let i = anc.length - 2; i >= 0; i--) {
          const a = anc[i]
          if (/Function/.test(a.type)) { a.params.forEach(x => collect(x, outer)); break }
          if (a.type === 'BlockStatement' || a.type === 'Program') outer.push(...declNames(a.body.filter(x => x !== n && !anc.includes(x))))
        }
        if (own.some(nm => sib.includes(nm) || outer.includes(nm))) return
        // two sibling blocks declaring the same name stay wrapped, so check the other blocks too
        const otherBlocks = list.filter(x => x !== n && x.type === 'BlockStatement').flatMap(x => declNames(x.body))
        if (own.some(nm => otherBlocks.includes(nm))) { /* fine: they are scoped, unwrapping n alone would leak into the parent, and the other block shadows */ }
        if (own.some(nm => otherBlocks.includes(nm))) return
        edits.push(n)
      },
    })
    if (!edits.length) break
    // innermost-last so offsets stay valid: apply one non-overlapping layer per round, from the end
    edits.sort((a, b) => b.start - a.start)
    const done = []
    for (const n of edits) {
      if (done.some(d => n.start >= d.start && n.end <= d.end)) continue
      const lineStart = src.lastIndexOf('\n', n.start - 1) + 1
      if (src.slice(lineStart, n.start).trim() !== '') continue // `{` must open its own line
      const open = src.indexOf('\n', n.start)
      const closeLineStart = src.lastIndexOf('\n', n.end - 1) + 1
      if (src.slice(closeLineStart, n.end).trim() !== '}') continue
      const bodyStart = open + 1, bodyEnd = closeLineStart
      const lines = src.slice(bodyStart, bodyEnd).split('\n')
      let off = bodyStart
      const out = lines.map((l, i) => {
        const at = off; off += l.length + 1
        if (i === lines.length - 1 && l === '') return l
        return !insideTpl(at) && l.startsWith('  ') ? l.slice(2) : l
      })
      src = src.slice(0, lineStart) + out.join('\n') + src.slice(n.end + (src[n.end] === '\n' ? 1 : 0))
      done.push(n); total++
    }
    if (!done.length) break
  }
  console.log(`${f}: unwrapped ${total} blocks`)
  if (!dry) fs.writeFileSync(path.join(root, f), src)
}
