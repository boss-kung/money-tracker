// Functions nobody calls any more: a definition whose name appears nowhere else in the app sources
// (root *.js and *.html, tests and tools excluded), outside its own body.
// usage: NODE_PATH=... node lib/unref.js [--root DIR] [--files a.js,b.js] [--json OUT] [--remove] [--only name1,name2]
// --remove deletes the definition statements (repeating until nothing new turns up) and prints what went.
const fs = require('fs')
const path = require('path')
const acorn = require('acorn')
const walk = require('acorn-walk')
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true) }
const root = path.resolve(arg('root', path.join(__dirname, '..', '..', '..')))
const SKIP = new Set(['node_modules', 'tests', 'scripts', 'docs', '.git', 'mockups'])
const all = fs.readdirSync(root).filter(f => /\.(js|html)$/.test(f))
const demo = fs.existsSync(path.join(root, 'demo')) ? fs.readdirSync(path.join(root, 'demo')).filter(f => /\.(js|html)$/.test(f)).map(f => 'demo/' + f) : []
const corpusFiles = [...all, ...demo].filter(f => !SKIP.has(f.split('/')[0]))
const only = arg('only', null) && String(arg('only')).split(',')
const FILES = arg('files', null) ? String(arg('files')).split(',') : corpusFiles.filter(f => /\.js$/.test(f))
const isFn = n => n && /^(FunctionExpression|ArrowFunctionExpression)$/.test(n.type)

function scan () {
  const text = Object.fromEntries(corpusFiles.map(f => [f, fs.readFileSync(path.join(root, f), 'utf8')]))
  const corpus = Object.values(text).join('\n')
  const count = name => (corpus.match(new RegExp('(?<![\\w$.])' + name.replace(/\$/g, '\\$') + '(?![\\w$])|(?<=\\.)' + name.replace(/\$/g, '\\$') + '(?![\\w$])', 'g')) || []).length
  const found = []
  for (const f of FILES) {
    if (!text[f]) continue
    let ast
    try { ast = acorn.parse(text[f], { ecmaVersion: 'latest', allowHashBang: true, locations: true }) } catch (e) { console.error('parse', f, e.message); continue }
    const s = text[f]
    const add = (name, stmt) => {
      const body = s.slice(stmt.start, stmt.end)
      const own = (body.match(new RegExp('(?<![\\w$])' + name.replace(/\$/g, '\\$') + '(?![\\w$])|(?<=\\.)' + name.replace(/\$/g, '\\$') + '(?![\\w$])', 'g')) || []).length
      if (count(name) - own <= 0) found.push({ f, name, start: stmt.start, end: stmt.end, line: stmt.loc.start.line, lines: stmt.loc.end.line - stmt.loc.start.line + 1 })
    }
    walk.ancestor(ast, {
      FunctionDeclaration (n) { if (n.id) add(n.id.name, n) },
      VariableDeclaration (n) { if (n.declarations.length === 1 && n.declarations[0].id.type === 'Identifier' && isFn(n.declarations[0].init)) add(n.declarations[0].id.name, n) },
      ExpressionStatement (n) {
        const e = n.expression
        if (e.type === 'AssignmentExpression' && e.operator === '=' && e.left.type === 'MemberExpression' && !e.left.computed && isFn(e.right) && /^(App|window|Storage|BNPL|MTScreenHooks)$/.test(e.left.object.name || '')) add(e.left.property.name, n)
      },
    })
  }
  return found
}

let round = 0, removed = []
for (;;) {
  let found = scan()
  if (only) found = found.filter(x => only.includes(x.name))
  if (!process.argv.includes('--remove')) {
    for (const x of found) console.log(`${x.f}:${x.line}\t${x.lines}\t${x.name}`)
    if (arg('json', null)) fs.writeFileSync(arg('json'), JSON.stringify(found))
    console.error(`${found.length} unreferenced, ${found.reduce((a, x) => a + x.lines, 0)} lines`)
    break
  }
  if (!found.length) break
  round++
  const byFile = {}
  for (const x of found) (byFile[x.f] ||= []).push(x)
  for (const [f, list] of Object.entries(byFile)) {
    let s = fs.readFileSync(path.join(root, f), 'utf8')
    for (const x of list.sort((a, b) => b.start - a.start)) {
      // take the whole lines the statement sits on, plus the blank line after it
      let a = x.start, b = x.end
      while (a > 0 && s[a - 1] !== '\n') a--
      while (b < s.length && s[b] !== '\n') b++
      b++
      if (s[b] === '\n') b++
      s = s.slice(0, a) + s.slice(b)
      removed.push(`${f}\t${x.lines}\t${x.name}`)
    }
    fs.writeFileSync(path.join(root, f), s)
  }
}
if (process.argv.includes('--remove')) { console.log(removed.join('\n')); console.error(`removed ${removed.length} functions in ${round} rounds`) }
