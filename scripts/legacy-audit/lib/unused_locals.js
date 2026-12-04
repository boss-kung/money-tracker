// Local `const`/`let` declarations that nothing reads any more (what is left after a legacy branch is
// cut out of the middle of a function), deleted when the initializer has no side effects. Only
// declarations that were not already unused in git HEAD are touched, so this never widens a diff.
// usage: NODE_PATH=... node lib/unused_locals.js app_v2.js[,other.js] [--dry]
const fs = require('fs')
const path = require('path')
const { execFileSync } = require('child_process')
const acorn = require('acorn')
const walk = require('acorn-walk')
const root = path.join(__dirname, '..', '..', '..')
const files = (process.argv[2] || '').split(',').filter(Boolean)
const dry = process.argv.includes('--dry')
const PURE_METHODS = new Set(['map', 'filter', 'slice', 'join', 'find', 'some', 'every', 'reduce', 'concat', 'flatMap', 'toFixed', 'toLocaleString', 'trim', 'toLowerCase', 'toUpperCase', 'includes', 'indexOf', 'startsWith', 'endsWith', 'replace', 'split', 'padStart', 'padEnd', 'has', 'get', 'keys', 'values', 'entries', 'from', 'isArray', 'max', 'min', 'round', 'floor', 'ceil', 'abs', 'String', 'Number', 'Boolean', 'jsArg', 'esc', 'escapeHtml', '_emptyState', 'money', 'fmt'])
function safe (n) {
  if (!n) return true
  switch (n.type) {
    case 'Literal': case 'Identifier': case 'ThisExpression': return true
    case 'TemplateLiteral': return n.expressions.every(safe)
    case 'MemberExpression': return safe(n.object) && (!n.computed || safe(n.property))
    case 'ChainExpression': return safe(n.expression)
    case 'TaggedTemplateExpression': return false
    case 'UnaryExpression': return n.operator !== 'delete' && safe(n.argument)
    case 'BinaryExpression': case 'LogicalExpression': return safe(n.left) && safe(n.right)
    case 'ConditionalExpression': return safe(n.test) && safe(n.consequent) && safe(n.alternate)
    case 'ArrowFunctionExpression': case 'FunctionExpression': return true
    case 'ArrayExpression': return n.elements.every(e => !e || (e.type === 'SpreadElement' ? safe(e.argument) : safe(e)))
    case 'ObjectExpression': return n.properties.every(p => p.type === 'SpreadElement' ? safe(p.argument) : (!p.computed || safe(p.key)) && safe(p.value))
    case 'CallExpression': {
      const c = n.callee
      const name = c.type === 'MemberExpression' && !c.computed ? c.property.name : c.type === 'Identifier' ? c.name : ''
      return PURE_METHODS.has(name) && safe(c.type === 'MemberExpression' ? c.object : null) && n.arguments.every(a => a.type === 'SpreadElement' ? safe(a.argument) : safe(a))
    }
    default: return false
  }
}
function find (src) {
  const ast = acorn.parse(src, { ecmaVersion: 'latest', allowHashBang: true, locations: true })
  const out = []
  walk.ancestor(ast, {
    VariableDeclaration (n, _s, anc) {
      if (n.declarations.length !== 1) return
      const d = n.declarations[0]
      if (d.id.type !== 'Identifier' || !d.init || !safe(d.init)) return
      const parent = anc[anc.length - 2]
      if (!parent || !/^(BlockStatement)$/.test(parent.type)) return
      const fn = [...anc].reverse().find(a => /Function/.test(a.type))
      if (!fn) return
      let uses = 0
      walk.full(fn, x => { if (x.type === 'Identifier' && x.name === d.id.name && x !== d.id) uses++ })
      if (uses === 0) out.push({ start: n.start, end: n.end, name: d.id.name, key: d.id.name + '|' + src.slice(n.start, n.start + 80).replace(/\s+/g, ' ') })
    },
  })
  return out
}
for (const f of files) {
  let src = fs.readFileSync(path.join(root, f), 'utf8')
  let base = new Set()
  try { base = new Set(find(execFileSync('git', ['show', 'HEAD:' + f], { cwd: root, maxBuffer: 1 << 28 }).toString()).map(x => x.key)) } catch (_) {}
  let total = 0
  for (let round = 0; round < 10; round++) {
    const hits = find(src).filter(x => !base.has(x.key))
    if (!hits.length) break
    for (const h of hits.sort((a, b) => b.start - a.start)) {
      let a = h.start, b = h.end
      while (a > 0 && src[a - 1] !== '\n') a--
      if (src.slice(a, h.start).trim() !== '') continue
      while (b < src.length && src[b] !== '\n') b++
      b++
      src = src.slice(0, a) + src.slice(b)
      total++
      console.log(`  - ${h.name}`)
    }
  }
  console.log(`${f}: removed ${total} unused locals`)
  if (!dry) fs.writeFileSync(path.join(root, f), src)
}
