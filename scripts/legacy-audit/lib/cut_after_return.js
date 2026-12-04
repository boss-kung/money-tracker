// Finds functions with statements after a top-level `return` (unreachable once a Calm fold left a
// bare return behind; function declarations survive because they hoist). With --apply it deletes
// those trailing statements, and a now-redundant bare trailing `return`.
//   node cut_after_return.js file.js [--apply]
const fs = require('fs')
const acorn = require('acorn')
const walk = require('acorn-walk')
const file = process.argv[2]
const apply = process.argv.includes('--apply')
let src = fs.readFileSync(file, 'utf8')
const ast = acorn.parse(src, { ecmaVersion: 'latest', allowHashBang: true })
const cuts = []
walk.full(ast, n => {
  if (!/Function/.test(n.type) || n.body.type !== 'BlockStatement') return
  const st = n.body.body
  const i = st.findIndex(s => s.type === 'ReturnStatement')
  if (i < 0 || i === st.length - 1) return
  const last = st[st.length - 1]
  const rest = st.slice(i + 1)
  // Only cut when the return is bare (a leftover from folding), not a normal early return mid-function.
  if (st[i].argument) return
  const line = src.slice(0, st[i].start).split('\n').length
  cuts.push({ from: st[i].start, to: last.end, line, count: rest.length, name: n.id?.name || '' })
})
cuts.sort((a, b) => b.from - a.from)
for (const c of cuts) console.log(`${file}:${c.line} ${c.count} unreachable statements ${c.name}`)
if (apply) {
  for (const c of cuts) {
    // drop the bare return too: it is redundant at the end of the function
    let from = c.from
    while (from > 0 && src[from - 1] === ' ') from--
    if (src[from - 1] === '\n') from--
    src = src.slice(0, from) + src.slice(c.to)
  }
  fs.writeFileSync(file, src)
  console.log('cut', cuts.length)
}
