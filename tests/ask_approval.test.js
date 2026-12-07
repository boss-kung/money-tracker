const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// Ask My Money reply (spec §6.1 "Ask reply"): typing dots, an answer that
// opens downward, and approval cards that act without leaving the chat.
const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const app = read('app_v2.js')
const css = read('ui_v2.css')

function slice (src, startMarker, endMarker) {
  const start = src.indexOf(startMarker)
  assert.ok(start >= 0, `${startMarker} exists`)
  const end = src.indexOf(endMarker, start + startMarker.length)
  assert.ok(end > start, `${endMarker} follows ${startMarker}`)
  return src.slice(start, end)
}

const play = slice(app, '  function playAskAnswerCalm(msgEl) {', '  function submitAskCalm(q) {')
const cards = slice(app, '  function askApproveCalm(m, i, a) {', '  function askThreadCalm() {')
const decide = slice(app, '  App._askDecide = function(i, id, yes) {', '\n  }\n')
const apply = slice(app, '  App.applyFinanceAction = function(actionId, opts = {}) {', '  App.saveFinanceCoachProfile = function() {')
const build = slice(app, "    if (intent === 'actions') {", "    if (intent === 'health_score') {")

test('dots, then the answer opens; reduced motion shows it at once', () => {
  assert.match(play, /<span class="ask-dots" role="status" aria-label="กำลังคิด"><i><\/i><i><\/i><i><\/i><\/span>/)
  assert.match(play, /if \(!M \|\| M\.reduced\(\)\) \{ msgEl\.classList\.remove\('is-new'\); msgEl\.classList\.add\('is-open'\); highlight\(\); return \}/)
  assert.match(play, /void msgEl\.offsetHeight[^\n]*\n\s*msgEl\.classList\.add\('is-open'\)/, 'reflow so the open animates from 0fr')
  assert.match(play, /App\._highlightFigureHtml/)
  assert.doesNotMatch(play, /typeText|cm-shiny/, 'no typing or shimmer left')
  assert.match(css, /\.ask-msg\.is-new:not\(\.is-open\) \.ask-a-wrap \{ grid-template-rows: 0fr; \}/)
  assert.match(css, /\.ask-a-wrap \{ display: grid; grid-template-rows: 1fr; transition: grid-template-rows 400ms var\(--ease-spring\); \}/)
  assert.match(css, /@keyframes ask-dot /)
  assert.match(css, /@keyframes ask-in /)
  const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'))
  assert.match(reduced, /\.ui-v2 \.ask-calm \.ask-msg\.is-new, \.ui-v2 \.ask-calm \.ask-dots > i \{ animation: none; \}/)
})

test('actions answer carries its proposals; cards approve or skip in place', () => {
  assert.match(build, /actions: actions\.map\(a => \(\{ id: a\.id, type: a\.type, title: a\.title, preview: a\.preview \}\)\)/)
  assert.doesNotMatch(build, /\p{Extended_Pictographic}/u)
  for (const text of ['ไม่ใช่ตอนนี้', 'สร้างเป้าหมาย', 'ตั้งเป็นประจำ', 'ดูเหตุผล', 'ข้ามไปแล้ว']) assert.ok(cards.includes(text), text)
  assert.match(cards, /App\.openFinanceActionPreview\(\$\{jsArgF\(a\.id\)\}\)/)
  assert.match(cards, /App\._askDecide\(\$\{i\}, \$\{jsArgF\(a\.id\)\}, true\)/)
  assert.match(decide, /if \(!m \|\| m\.decisions\?\.\[id\]\) return/, 'one decision per card')
  assert.match(decide, /outcome = App\.applyFinanceAction\(id, \{ stay: true \}\)/)
  assert.match(decide, /if \(outcome === 'form'\) return/, 'an unmatched recurring row still opens the form')
  assert.match(css, /\.ask-approve-actions > \.cm-btn \{ min-height: 44px;/)
})

test('applyFinanceAction: stay skips navigation and reports the outcome', () => {
  assert.equal((apply.match(/persist\('finance-action'\)/g) || []).length, 2)
  assert.match(apply, /if \(opts\.stay\) return 'goal'\n\s*toast\('สร้างเป้าหมายเงินสำรองแล้ว', 'success'\)\n\s*App\.openGoalsScreen\?\.\(\)/)
  assert.match(apply, /if \(opts\.stay\) return 'recurring'\n\s*toast\('เพิ่มรายการประจำแล้ว', 'success'\)\n\s*App\.openRecurringScreen\?\.\(\)/)
  assert.match(apply, /return 'form'/)
  assert.match(apply, /if \(!action\) return false/)
})
