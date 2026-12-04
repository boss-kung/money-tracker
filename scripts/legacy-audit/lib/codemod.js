// Fold the Calm checks to "true" and delete the retired look they guard.
//
//   NODE_PATH=... node scripts/legacy-audit/lib/codemod.js --files app_v2.js[,other.js] [--area NAME] [--apply]
//
// Every Calm check (isCalm*() helpers, classList.contains('ui-v2'), variables that hold one) is replaced by a
// marker, then the tree is simplified until nothing changes: `calm && x` -> x, `!calm` -> false, an `if` with a
// known test -> the branch that runs, a ternary -> its branch, an early `if (calm) return ...` -> the rest of
// the block is deleted. Unused `const calm = ...` variables and `isCalm*` helpers are removed. Only the
// MTIcons presence guard that sits next to a Calm check is folded; other guards (typeof ...) stay.
//
// Without --apply nothing is written; the report shows what would change. --area limits the rewrite to
// functions whose name belongs to one clean-up area (same buckets as by_fn.js).
const fs = require('fs')
const acorn = require('acorn')
const walk = require('acorn-walk')
const { repo } = require('./paths')

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true) }
const APPLY = !!arg('apply', false)
const AREA = arg('area', '')
const FILES = String(arg('files', '')).split(',').filter(Boolean)
if (!FILES.length) { console.error('usage: codemod.js --files a.js[,b.js] [--area NAME] [--apply]'); process.exit(2) }

const HELPER_RE = /^(isCalm\w*|_ccbrIsCalm|homeDialogCalm)$/
const M = '__CALM__'
const NM = '__NCALM__'
const AREAS = require('./areas')

const PRIMARY = new Set(['Identifier', 'Literal', 'CallExpression', 'MemberExpression', 'TemplateLiteral', 'ArrayExpression', 'ObjectExpression', 'NewExpression', 'ChainExpression', 'ThisExpression', 'ParenthesizedExpression'])
// parents that accept any assignment-level expression without parentheses
const LOOSE_PARENTS = new Set(['VariableDeclarator', 'ReturnStatement', 'ExpressionStatement', 'Property', 'ArrayExpression', 'TemplateLiteral', 'ThrowStatement', 'AwaitExpression-no'])

function calleeName (c) {
  if (c.type === 'ChainExpression') c = c.expression
  if (c.type !== 'CallExpression') return null
  const f = c.callee
  if (f.type === 'Identifier') return f.name
  if (f.type === 'MemberExpression' && !f.computed) return f.property.name
  return null
}
const isContainsCalm = n => { n = n.type === 'ChainExpression' ? n.expression : n; return n.type === 'CallExpression' && calleeName(n) === 'contains' && n.arguments[0]?.value === 'ui-v2' }
const isHelperCall = n => { n = n.type === 'ChainExpression' ? n.expression : n; return n.type === 'CallExpression' && n.callee.type === 'Identifier' && HELPER_RE.test(n.callee.name) }
const isMarker = n => n.type === 'Identifier' && n.name === M
const isNMarker = n => n.type === 'Identifier' && n.name === NM
const isLit = (n, v) => n.type === 'Literal' && n.value === v
const known = n => (isMarker(n) || isLit(n, true)) ? 't' : (isNMarker(n) || isLit(n, false)) ? 'f' : null

function parse (src) { return acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true, allowHashBang: true, locations: true }) }

function returns (st) {
  if (!st) return false
  if (['ReturnStatement', 'ThrowStatement', 'BreakStatement', 'ContinueStatement'].includes(st.type)) return true
  if (st.type === 'BlockStatement') return st.body.length > 0 && returns(st.body[st.body.length - 1])
  if (st.type === 'IfStatement') return returns(st.consequent) && returns(st.alternate)
  return false
}
const hasLexical = block => block.body.some(s => s.type === 'ClassDeclaration' || s.type === 'FunctionDeclaration' || (s.type === 'VariableDeclaration' && s.kind !== 'var'))

function dedent (text) {
  const lines = text.split('\n')
  if (lines.length < 2) return text
  const rest = lines.slice(1).filter(l => l.trim())
  if (rest.length && rest.every(l => /^ {2}/.test(l))) return [lines[0], ...lines.slice(1).map(l => l.replace(/^ {2}/, ''))].join('\n')
  return text
}

function run (file) {
  let src = fs.readFileSync(repo + file, 'utf8')
  const original = src
  const stats = {}
  const bump = k => { stats[k] = (stats[k] || 0) + 1 }
  const skipped = []
  for (let pass = 1; pass < 60; pass++) {
    const ast = parse(src)
    const edits = []
    const text = n => src.slice(n.start, n.end)

    // --- calm variables: `const calm = <pure calm expression>`, resolved by scope
    const decls = new Map() // name -> [{a, b, calm}]
    const addDecl = (name, a, b, calm) => { if (!/calm/i.test(name)) return; if (!decls.has(name)) decls.set(name, []); decls.get(name).push({ a, b, calm }) }
    const pureCalm = n => {
      if (!n) return false
      if (n.type === 'ChainExpression') return pureCalm(n.expression)
      if (isHelperCall(n) || isContainsCalm(n)) return true
      if (isMarker(n)) return true
      if (n.type === 'UnaryExpression' && n.operator === '!') return pureCalm(n.argument)
      if (n.type === 'CallExpression' && n.callee.type === 'Identifier' && n.callee.name === 'Boolean' && n.arguments.length === 1) return pureCalm(n.arguments[0])
      if (n.type === 'LogicalExpression' && n.operator === '&&') return pureCalm(n.left) && (pureCalm(n.right) || isGuard(n.right))
      return false
    }
    function isGuard (n) { return /^(?:!!\s*|Boolean\()?\(?(?:window\.|root\.|globalThis\.)?MTIcons\)?\)?$/.test(text(n).replace(/\s+/g, ' ').trim()) }
    walk.ancestor(ast, {
      VariableDeclarator (n, _s, anc) {
        if (n.id.type !== 'Identifier') return
        const decl = anc[anc.length - 2]
        let scope
        for (let i = anc.length - 3; i >= 0; i--) {
          const a = anc[i]
          if (decl.kind === 'var' ? /Function|Program/.test(a.type) : /^(BlockStatement|Program|StaticBlock|SwitchCase|ForStatement|ForInStatement|ForOfStatement|Function.*|ArrowFunctionExpression)$/.test(a.type)) { scope = a; break }
        }
        scope = scope || ast
        addDecl(n.id.name, scope.start, scope.end, !!n.init && pureCalm(n.init))
      },
      Function (n) { for (const p of n.params) if (p.type === 'Identifier') addDecl(p.name, n.start, n.end, false); if (n.id) addDecl(n.id.name, n.start, n.end, false) },
      CatchClause (n) { if (n.param?.type === 'Identifier') addDecl(n.param.name, n.start, n.end, false) },
    })
    const isCalmVar = n => {
      const list = decls.get(n.name)
      if (!list) return false
      const inScope = list.filter(d => n.start >= d.a && n.end <= d.b).sort((x, y) => (x.b - x.a) - (y.b - y.a))
      return inScope.length > 0 && inScope[0].calm
    }

    // --- area of a node: outermost App.* (or last) enclosing named function
    const areaOf = anc => {
      const named = []
      for (let i = 0; i < anc.length; i++) {
        const a = anc[i]
        if (!/Function/.test(a.type)) continue
        const p = anc[i - 1]
        let name = a.id?.name
        if (!name && p?.type === 'AssignmentExpression') name = src.slice(p.left.start, p.left.end)
        if (!name && p?.type === 'VariableDeclarator') name = p.id.name
        if (!name && p?.type === 'Property') name = p.key.name || p.key.value
        if (name) named.push(name)
      }
      const t = named.find(x => /^App\./.test(x)) || named[0] || '(top)'
      return AREAS.areaOf(file, t)
    }

    const boolCtx = (n, anc) => {
      // is the value of `n` only used for its truthiness?
      for (let i = anc.length - 2; i >= 0; i--) {
        const p = anc[i], c = anc[i + 1]
        if (p.type === 'ChainExpression') continue
        if (p.type === 'LogicalExpression') continue
        if ((p.type === 'IfStatement' || p.type === 'ConditionalExpression' || p.type === 'WhileStatement' || p.type === 'DoWhileStatement' || p.type === 'ForStatement') && p.test === c) return true
        if (p.type === 'UnaryExpression' && p.operator === '!') return true
        if (p.type === 'CallExpression' && p.callee.type === 'Identifier' && p.callee.name === 'Boolean') return true
        return false
      }
      return false
    }
    const wrap = (repl, p, role) => {
      // parenthesise a replacement expression when the parent could regroup it
      if (!p) return text(repl)
      if (PRIMARY.has(repl.type)) return text(repl)
      if (LOOSE_PARENTS.has(p.type)) return text(repl)
      if (p.type === 'CallExpression' && role === 'arg') return text(repl)
      if (p.type === 'AssignmentExpression' && role === 'right') return text(repl)
      return `(${text(repl)})`
    }
    const roleOf = (n, p) => !p ? '' : (p.type === 'CallExpression' && p.arguments.includes(n)) ? 'arg' : (p.type === 'AssignmentExpression' && p.right === n) ? 'right' : ''

    const candidates = [] // {node, repl, area, kind}
    const add = (node, repl, area, kind) => candidates.push({ node, repl, area, kind })
    walk.ancestor(ast, {
      CallExpression (n, _s, anc) {
        const parent = anc[anc.length - 2]
        if (parent?.type === 'ChainExpression') return
        if (isHelperCall(n) || isContainsCalm(n)) return add(n, M, areaOf(anc), 'atom')
        if (n.callee.type === 'Identifier' && n.callee.name === 'Boolean' && n.arguments.length === 1 && known(n.arguments[0])) {
          const k = known(n.arguments[0])
          return add(n, isMarker(n.arguments[0]) ? M : isNMarker(n.arguments[0]) ? NM : k === 't' ? 'true' : 'false', areaOf(anc), 'bool')
        }
      },
      ChainExpression (n, _s, anc) { if (isHelperCall(n) || isContainsCalm(n)) add(n, M, areaOf(anc), 'atom') },
      Identifier (n, _s, anc) {
        const p = anc[anc.length - 2]
        if (n.name === M || n.name === NM) return
        if (!/calm/i.test(n.name) || !isCalmVar(n)) return
        if (p?.type === 'VariableDeclarator' && p.id === n) return
        if (p?.type === 'Property' && p.key === n && !p.shorthand) return
        if (p?.type === 'MemberExpression' && p.property === n && !p.computed) return
        if (p?.type === 'Property' && p.shorthand) { if (p.value === n) add(p, `${n.name}: true`, areaOf(anc), 'shorthand'); return }
        if (p?.type === 'AssignmentExpression' && p.left === n) return
        add(n, M, areaOf(anc), 'var')
      },
      UnaryExpression (n, _s, anc) {
        if (n.operator !== '!') return
        const k = known(n.argument)
        if (!k) return
        const m = isMarker(n.argument), nm = isNMarker(n.argument)
        add(n, k === 't' ? (m ? NM : 'false') : (nm ? M : 'true'), areaOf(anc), 'not')
      },
      LogicalExpression (n, _s, anc) {
        const p = anc[anc.length - 2]
        const L = n.left, R = n.right
        const kl = known(L), kr = known(R)
        const leftOfSame = p && p.type === 'LogicalExpression' && p.operator === n.operator && p.left === n
        const bctx = boolCtx(n, anc) || leftOfSame
        const area = areaOf(anc)
        const role = roleOf(n, p)
        const sub = (x) => wrap(x, p, role)
        if (n.operator === '&&') {
          if (kl === 't') {
            if (isMarker(L) && isGuard(R)) return add(n, M, area, 'guard')
            return add(n, sub(R), area, 'and-true-left')
          }
          if (kl === 'f') return add(n, isNMarker(L) ? NM : 'false', area, 'and-false-left')
          if (isMarker(R) && isGuard(L)) return add(n, M, area, 'guard')
          if (kr === 't' && bctx) return add(n, sub(L), area, 'and-true-right')
          if (kr === 'f' && /^(Identifier|MemberExpression|UnaryExpression)$/.test(L.type) && bctx) return add(n, 'false', area, 'and-false-right')
        } else if (n.operator === '||') {
          if (kl === 't') return add(n, isMarker(L) ? M : 'true', area, 'or-true-left')
          if (kl === 'f') {
            if (isNMarker(L) && R.type === 'UnaryExpression' && R.operator === '!' && isGuard(R.argument)) return add(n, NM, area, 'guard')
            return add(n, sub(R), area, 'or-false-left')
          }
          if (kr === 't' && bctx) return add(n, isMarker(R) ? M : 'true', area, 'or-true-right')
          if (kr === 'f' && bctx) return add(n, sub(L), area, 'or-false-right')
        }
      },
      ConditionalExpression (n, _s, anc) {
        const k = known(n.test)
        if (!k) return
        const p = anc[anc.length - 2]
        add(n, wrap(k === 't' ? n.consequent : n.alternate, p, roleOf(n, p)), areaOf(anc), 'ternary')
      },
      IfStatement (n, _s, anc) {
        const k = known(n.test)
        if (!k) return
        const p = anc[anc.length - 2]
        const area = areaOf(anc)
        const inList = p && (Array.isArray(p.body) && p.body.includes(n) || (p.type === 'SwitchCase' && p.consequent.includes(n)))
        const list = inList ? (Array.isArray(p.body) ? p.body : p.consequent) : null
        const branch = k === 't' ? n.consequent : n.alternate
        const render = br => {
          if (br.type === 'BlockStatement' && inList && !hasLexical(br)) {
            const inner = src.slice(br.start + 1, br.end - 1).replace(/^[ \t]*\n/, '').replace(/\n[ \t]*$/, '')
            return dedent(inner).replace(/^\s+/, '')
          }
          return text(br)
        }
        if (!branch) {
          // nothing runs: remove the statement (or the `else` clause that holds it)
          if (p?.type === 'IfStatement' && p.alternate === n) return add({ start: p.consequent.end, end: n.end, isRemoveElse: true }, '', area, 'if-remove-else')
          if (inList) return add(n, '', area, 'if-remove')
          return add(n, '{}', area, 'if-empty')
        }
        let repl = render(branch)
        let end = n.end
        if (k === 't' && returns(branch) && inList) {
          // the rest of the block can never run: drop it, but keep hoisted function declarations
          const i = list.indexOf(n)
          const tail = list.slice(i + 1)
          const keep = tail.filter(s => s.type === 'FunctionDeclaration')
          if (tail.length) {
            end = tail[tail.length - 1].end
            const keepText = keep.map(s => '\n' + text(s)).join('')
            repl += keepText
            bump('tail-pruned-statements')
            stats['tail-pruned-statements'] += tail.length - 1
          }
        }
        // a bare `return` that ends a function body is redundant once the rest of the body is gone
        const body = anc[anc.length - 3]
        if (inList && end === list[list.length - 1].end && body && /Function/.test(body.type) && body.body === p) repl = repl.replace(/(^|\n)[ \t]*return;?[ \t]*$/, '')
        add({ start: n.start, end }, repl, area, k === 't' ? 'if-true' : 'if-false')
      },
      ExpressionStatement (n, _s, anc) {
        const e = n.expression
        if (known(e)) add(n, '', areaOf(anc), 'dead-expression')
      },
    })

    // keep only the innermost candidates; overlapping ones wait for the next pass
    const eligible = candidates.filter(c => !AREA || c.area === AREA)
    const withRange = eligible.map(c => ({ ...c, a: c.node.start, b: c.node.end }))
    const innermost = withRange.filter(c => !withRange.some(o => o !== c && o.a >= c.a && o.b <= c.b && (o.a > c.a || o.b < c.b)))
    innermost.sort((x, y) => x.a - y.a || y.b - x.b)
    const chosen = []
    let lastEnd = -1
    for (const c of innermost) { if (c.a < lastEnd) continue; chosen.push(c); lastEnd = c.b }
    if (!chosen.length) break
    // apply from the end so offsets stay valid
    chosen.sort((x, y) => y.a - x.a)
    for (const c of chosen) {
      let a = c.a, b = c.b
      const lineStart = src.lastIndexOf('\n', a - 1) + 1
      const isStatementEdit = c.kind.startsWith('if-') || c.kind === 'dead-expression'
      let repl = c.repl
      if (isStatementEdit && repl.trim() === '' && !c.node.isRemoveElse) { repl = ''
        // whole-line removal
        if (/^[ \t]*$/.test(src.slice(lineStart, a))) { a = lineStart; const nl = src.indexOf('\n', b); if (nl >= 0 && /^[ \t]*$/.test(src.slice(b, nl))) b = nl + 1 }
      }
      src = src.slice(0, a) + repl + src.slice(b)
      bump(c.kind)
    }
    try { parse(src) } catch (e) { throw new Error(`${file}: syntax error after pass ${pass}: ${e.message}`) }
  }

  // --- leftover markers in value positions become real booleans
  src = src.replace(new RegExp(`\\b${NM}\\b`, 'g'), 'false').replace(new RegExp(`\\b${M}\\b`, 'g'), 'true')

  // --- remove unused calm variables and helpers (repeat: removing one can free another)
  for (let round = 0; round < 6; round++) {
    const ast = parse(src)
    const refs = new Map()
    walk.full(ast, n => { if (n.type === 'Identifier') refs.set(n.name, (refs.get(n.name) || 0) + 1) })
    const dels = []
    walk.ancestor(ast, {
      VariableDeclaration (n, _s, anc) {
        if (n.declarations.length !== 1) return
        const d = n.declarations[0]
        if (d.id.type !== 'Identifier') return
        const name = d.id.name
        const isHelper = HELPER_RE.test(name) && d.init && /Function/.test(d.init.type)
        const isVar = /calm/i.test(name) && d.init && (isLit(d.init, true) || isLit(d.init, false))
        if ((isHelper || isVar) && refs.get(name) === 1 && AREA === '') dels.push(n)
      },
      FunctionDeclaration (n) { if (HELPER_RE.test(n.id.name) && refs.get(n.id.name) === 1 && AREA === '') dels.push(n) },
    })
    if (!dels.length) break
    dels.sort((x, y) => y.start - x.start)
    for (const n of dels) {
      let a = n.start, b = n.end
      const ls = src.lastIndexOf('\n', a - 1) + 1
      if (/^[ \t]*$/.test(src.slice(ls, a))) { a = ls; const nl = src.indexOf('\n', b); if (nl >= 0 && /^[ \t]*$/.test(src.slice(b, nl))) b = nl + 1 }
      src = src.slice(0, a) + src.slice(b); bump('removed-declaration')
    }
  }
  parse(src)
  // --- what is left
  const left = []
  const ast = parse(src)
  walk.full(ast, n => {
    if ((n.type === 'CallExpression' && (isHelperCall(n) || isContainsCalm(n)))) left.push(`${file}:${n.loc.start.line} ${text0(src, n)}`)
  })
  for (const m of src.matchAll(/(?<![=!]==\s)\btrue &&|&& true\b(?!\w)|(?<![=!]==\s)\bfalse \|\||\|\| false\b(?!\w)|\? true : false/g)) left.push(`${file}:${src.slice(0, m.index).split('\n').length} leftover constant: ${src.slice(Math.max(0, m.index - 30), m.index + 40).replace(/\s+/g, ' ')}`)
  function text0 (s, n) { return s.slice(n.start, n.end).replace(/\s+/g, ' ').slice(0, 90) }
  return { file, src, original, stats, left }
}

let total = 0
for (const f of FILES) {
  const r = run(f)
  const before = r.original.split('\n').length, after = r.src.split('\n').length
  total += before - after
  console.log(`${f}: ${before} -> ${after} lines (${before - after} fewer)${AREA ? ' [area ' + AREA + ']' : ''}`)
  console.log('  ', JSON.stringify(r.stats))
  if (r.left.length) { console.log(`  ${r.left.length} Calm checks left:`); r.left.slice(0, 40).forEach(l => console.log('    ' + l)) }
  if (APPLY) fs.writeFileSync(repo + f, r.src)
}
console.log(APPLY ? 'applied' : 'dry run (add --apply to write)', 'total lines removed', total)
