// Emoji left in live code once dead ranges go: per file (new ratchet numbers) and the top live spots in app_v2.js.
const fs = require('fs')
const acorn = require('acorn')
const walk = require('acorn-walk')
const { repo, OUT } = require('./paths')
const fx = require(OUT + 'fixpoint.json')
const EMOJI = /\p{Extended_Pictographic}/gu
const ratchet = fs.readFileSync(repo + 'tests/emoji_ratchet.test.js', 'utf8')
const files = [...ratchet.matchAll(/['"]([\w/.-]+\.js)['"]\s*:\s*(\d+)/g)].map(m => [m[1], +m[2]])
for (const [f, budget] of files) {
  const s = fs.readFileSync(repo + f, 'utf8')
  const dead = fx.dead[f] || []
  let liveN = 0, deadN = 0
  for (const m of s.matchAll(EMOJI)) (dead.some(([a, b]) => m.index >= a && m.index < b) ? deadN++ : liveN++)
  console.log(f.padEnd(28), 'budget', String(budget).padStart(4), '| now', String(liveN + deadN).padStart(4), '| after removal', String(liveN).padStart(4))
}
// top live spots in app_v2.js by enclosing function
const s = fs.readFileSync(repo + 'app_v2.js', 'utf8')
const dead = fx.dead['app_v2.js']
const ast = acorn.parse(s, { ecmaVersion: 'latest', allowReturnOutsideFunction: true, locations: true })
const fns = []
walk.ancestor(ast, {
  ExpressionStatement(n) { const e = n.expression; if (e.type === 'AssignmentExpression' && /Function/.test(e.right.type)) fns.push({ name: s.slice(e.left.start, e.left.end), a: n.start, b: n.end, line: n.loc.start.line }) },
  FunctionDeclaration(n) { fns.push({ name: n.id.name, a: n.start, b: n.end, line: n.loc.start.line }) },
  VariableDeclarator(n) { if (n.init && (/Function/.test(n.init.type) || n.init.type === 'ObjectExpression' || n.init.type === 'ArrayExpression')) fns.push({ name: n.id.name || '?', a: n.start, b: n.end, line: n.loc.start.line }) },
})
const by = {}
for (const m of s.matchAll(EMOJI)) {
  if (dead.some(([a, b]) => m.index >= a && m.index < b)) continue
  const inner = fns.filter(f => m.index >= f.a && m.index < f.b).sort((x, y) => (x.b - x.a) - (y.b - y.a))[0]
  const k = inner ? `${inner.name}@${inner.line}` : '(top)'
  by[k] = (by[k] || 0) + 1
}
console.log('\nlive emoji in app_v2.js by smallest enclosing function/table:')
Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 30).forEach(([k, v]) => console.log(String(v).padStart(4), k))
