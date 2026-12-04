// AST measurement of legacy (flag-off) code behind Calm checks.
// For every Calm check, find the code that only runs when Calm is off, and measure it.
const fs = require('fs')
const path = require('path')
const acorn = require('acorn')
const walk = require('acorn-walk')
const { repo, OUT } = require('./paths')
const files = fs.readdirSync(repo).filter(f => f.endsWith('.js')).concat(['demo/demo_overrides.js', 'demo/demo_bootstrap.js']).filter(f => fs.existsSync(repo + f))
const HELPERS = new Set(['isCalm', 'isCalmBills', 'isCalmAddTx', 'isCalmBudget', 'isCalmLists', 'isCalmHome', 'homeDialogCalm', 'isCalmReports', 'isCalmTx', 'isCalmRec', 'isCalmInstEdit', 'isCalmBenefits', '_ccbrIsCalm', 'isCalmRewards', 'isCalmCrypto', 'isCalmGoals', 'isCalmInst', 'isCalmPriv', 'isCalmFin', 'isCalmGate', 'isCalmLoans', 'isCalmNotif', 'isCalmSc', 'isCalmSb'])

function calleeName(c) {
  if (c.type === 'ChainExpression') c = c.expression
  if (c.type !== 'CallExpression') return null
  const f = c.callee
  if (f.type === 'Identifier') return f.name
  if (f.type === 'MemberExpression' && !f.computed) return f.property.name
  return null
}
function mentionsCalm(node, vars) {
  let hit = false
  walk.full(node, n => {
    if (hit) return
    if (n.type === 'Literal' && n.value === 'ui-v2') hit = true
    else if ((n.type === 'CallExpression') && HELPERS.has(calleeName(n))) hit = true
    else if (n.type === 'Identifier' && vars.has(n.name)) hit = true
    else if (n.type === 'MemberExpression' && !n.computed && n.property.name === 'uiV2') hit = true
  })
  return hit
}
// polarity of a test: +1 calm when truthy, -1 calm when falsy, 0 mixed/unknown
function polarity(t, vars) {
  if (t.type === 'UnaryExpression' && t.operator === '!') { const p = polarity(t.argument, vars); return -p }
  if (t.type === 'ChainExpression') return polarity(t.expression, vars)
  if (t.type === 'CallExpression') {
    if (HELPERS.has(calleeName(t))) return 1
    if (calleeName(t) === 'contains' && t.arguments[0]?.value === 'ui-v2') return 1
    return 0
  }
  if (t.type === 'Identifier' && vars.has(t.name)) return 1
  if (t.type === 'LogicalExpression') {
    // calm && <environment guard>  (MTIcons loaded, typeof fn, App.fn exists) is a pure Calm check
    const ops = []
    const flat = (x, op) => { if (x.type === 'LogicalExpression' && x.operator === op) { flat(x.left, op); flat(x.right, op) } else ops.push(x) }
    flat(t, t.operator)
    const pol = ops.map(o => polarity(o, vars))
    const guard = o => { const s = SRC.slice(o.start, o.end); return /MTIcons|^typeof |^!?typeof |^\(?typeof|^!?(?:window\.|root\.)?App\??\.\w+$|^!?(?:window\.|root\.)?App\??\.\w+\s*(?:===|!==)/.test(s.replace(/^!/, '')) || /^typeof/.test(s) }
    const rest = ops.filter((o, i) => !pol[i])
    if (t.operator === '&&' && pol.some(p => p === 1) && !pol.some(p => p === -1) && rest.every(guard)) return 1
    if (t.operator === '||' && pol.some(p => p === -1) && !pol.some(p => p === 1) && rest.every(o => guard(o.type === 'UnaryExpression' ? o.argument : o))) return -1
    return 0
  }
  return 0
}
function returns(stmt) {
  if (!stmt) return false
  if (stmt.type === 'ReturnStatement' || stmt.type === 'ThrowStatement') return true
  if (stmt.type === 'BlockStatement') return stmt.body.length > 0 && returns(stmt.body[stmt.body.length - 1])
  if (stmt.type === 'IfStatement') return returns(stmt.consequent) && returns(stmt.alternate)
  return false
}
let SRC = ''
const lines = (n) => n.loc.end.line - n.loc.start.line + 1
const out = { files: {}, ranges: [] }
for (const f of files) {
  const src = fs.readFileSync(repo + f, 'utf8')
  SRC = src
  let ast
  try { ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true, allowHashBang: true, locations: true }) } catch (e) { console.error(f, e.message); continue }
  // pass 1: calm flag variables
  const vars = new Set()
  walk.full(ast, n => {
    if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && n.init && /calm/i.test(n.id.name)) {
      let simple = false
      walk.full(n.init, m => { if ((m.type === 'Literal' && m.value === 'ui-v2') || (m.type === 'CallExpression' && HELPERS.has(calleeName(m)))) simple = true })
      if (simple) vars.add(n.id.name)
    }
  })
  const recs = []
  const fnName = (anc) => {
    for (let i = anc.length - 1; i >= 0; i--) {
      const a = anc[i]
      if (/Function/.test(a.type)) {
        const p = anc[i - 1]
        if (a.id) return a.id.name
        if (p?.type === 'AssignmentExpression') return src.slice(p.left.start, p.left.end)
        if (p?.type === 'VariableDeclarator') return p.id.name
        if (p?.type === 'Property' || p?.type === 'MethodDefinition') return (anc[i - 3]?.type === 'VariableDeclarator' ? anc[i - 3].id.name + '.' : '') + (p.key.name || p.key.value)
      }
    }
    return '(top)'
  }
  walk.ancestor(ast, {
    IfStatement(n, _s, anc) {
      if (!mentionsCalm(n.test, vars)) return
      const p = polarity(n.test, vars)
      const r = { f, kind: 'if', line: n.loc.start.line, fn: fnName(anc), test: src.slice(n.test.start, n.test.end).slice(0, 60) }
      if (p === 1) {
        if (n.alternate) { r.shape = 'if-else'; r.legacy = [n.alternate.start, n.alternate.end, lines(n.alternate), n.alternate.type === 'BlockStatement' ? 'block' : 'stmt'] }
        else if (returns(n.consequent)) {
          const parent = anc[anc.length - 2]
          const body = parent.body && Array.isArray(parent.body) ? parent.body : parent.consequent
          const idx = Array.isArray(body) ? body.indexOf(n) : -1
          if (idx >= 0 && idx < body.length - 1) {
            const s = body[idx + 1], e = body[body.length - 1]
            r.shape = 'early-return'; r.legacy = [s.start, e.end, e.loc.end.line - s.loc.start.line + 1, 'stmts']
          } else { r.shape = 'early-return-tail'; r.legacy = null }
        } else { r.shape = 'calm-only'; r.legacy = null }
      } else if (p === -1) {
        r.shape = n.alternate ? 'not-if-else' : 'legacy-only'
        r.legacy = [n.consequent.start, n.consequent.end, lines(n.consequent), n.consequent.type === 'BlockStatement' ? 'block' : 'stmt']
      } else { r.shape = 'mixed'; r.legacy = null }
      recs.push(r)
    },
    ConditionalExpression(n, _s, anc) {
      if (!mentionsCalm(n.test, vars)) return
      const p = polarity(n.test, vars)
      const leg = p === 1 ? n.alternate : p === -1 ? n.consequent : null
      recs.push({ f, kind: 'ternary', line: n.loc.start.line, fn: fnName(anc), test: src.slice(n.test.start, n.test.end).slice(0, 60), shape: p ? 'ternary' : 'mixed', legacy: leg ? [leg.start, leg.end, lines(leg), 'expr'] : null })
    },
    LogicalExpression(n, _s, anc) {
      if (n.operator !== '&&' && n.operator !== '||') return
      const p = polarity(n.left, vars)
      if (!p) return
      const legacy = (p === 1 && n.operator === '||') || (p === -1 && n.operator === '&&')
      recs.push({ f, kind: 'logical', line: n.loc.start.line, fn: fnName(anc), test: src.slice(n.start, n.end).slice(0, 60), shape: legacy ? 'logical-legacy' : 'logical-calm', legacy: legacy ? [n.right.start, n.right.end, lines(n.right), 'expr'] : null })
    },
  })
  // merge overlapping legacy ranges (nested branches) for an honest total
  const rs = recs.filter(r => r.legacy).map(r => r.legacy).sort((a, b) => a[0] - b[0])
  const merged = []
  for (const r of rs) { const last = merged[merged.length - 1]; if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]); else merged.push([r[0], r[1]]) }
  const lineOf = off => src.slice(0, off).split('\n').length
  const legacyLines = merged.reduce((s, [a, b]) => s + (lineOf(b) - lineOf(a) + 1), 0)
  const legacyChars = merged.reduce((s, [a, b]) => s + (b - a), 0)
  out.files[f] = { checks: recs.length, vars: [...vars], legacyLines, legacyChars, totalLines: src.split('\n').length, totalChars: src.length, shapes: recs.reduce((m, r) => (m[r.shape] = (m[r.shape] || 0) + 1, m), {}) }
  for (const [a, b] of merged) out.ranges.push({ f, a, b, la: lineOf(a), lb: lineOf(b) })
  out.files[f].raw = recs.filter(r => r.legacy).map(r => ({ line: r.line, fn: r.fn, a: r.legacy[0], b: r.legacy[1], kind: r.legacy[3] }))
  out.files[f].recs = recs.map(r => ({ ...r, legacy: r.legacy ? r.legacy[2] : 0 }))
}
fs.writeFileSync(OUT + 'legacy_ast.json', JSON.stringify(out, null, 1))
let T = 0, C = 0
for (const [f, x] of Object.entries(out.files)) {
  if (!x.checks) continue
  T += x.legacyLines; C += x.checks
  console.log(`${f.padEnd(28)} checks ${String(x.checks).padStart(4)}  legacy lines ${String(x.legacyLines).padStart(5)} / ${x.totalLines}  (${(100 * x.legacyChars / x.totalChars).toFixed(1)}% chars)  vars=${x.vars.join(',')}  ${JSON.stringify(x.shapes)}`)
}
console.log('TOTAL checks', C, 'legacy lines', T)
