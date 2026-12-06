const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const M = require('../motion_v2.js')

test('toneFor follows the meter rule: normal, near the limit, over', () => {
  assert.equal(M.toneFor(41), 'primary')
  assert.equal(M.toneFor(80), 'amber')
  assert.equal(M.toneFor(100), 'amber')
  assert.equal(M.toneFor(112), 'expense')
  assert.equal(M.toneFor(100, { done: true }), 'income')
  assert.equal(M.toneFor(65, { base: 'muted' }), 'muted')
})

test('rollHtml spins only the digits that changed, lines up from the right and keeps a label', () => {
  const same = M.rollHtml('1,204')
  assert.equal((same.match(/cm-roll-ch/g) || []).length, 5)
  assert.match(same, /aria-label="1,204"/)
  assert.doesNotMatch(same, /cm-roll-col/, 'without `from` nothing spins')
  const up = M.rollHtml('1,214', { from: '1,204' })
  assert.equal((up.match(/cm-roll-col/g) || []).length, 1, 'only the tens digit spins')
  assert.match(up, /--a:0;--b:1/)
  const wrapUp = M.rollHtml('฿1,210', { from: '฿1,209' })
  assert.match(wrapUp, /--a:9;--b:10/, 'rising past 9 keeps spinning down the column')
  const down = M.rollHtml('฿1,199', { from: '฿1,200' })
  assert.match(down, /--a:2;--b:1/, 'falling 2→1 moves back up the column')
  assert.match(down, /--a:10;--b:9/, 'falling past 0 wraps the same way')
  const grow = M.rollHtml('฿10,000', { from: '฿9,999' })
  assert.match(grow, /cm-roll-in/, 'a new leading digit grows in')
  assert.doesNotMatch(M.rollHtml('<img onerror=x>'), /<img/)
  assert.doesNotMatch(M.rollHtml('<img>', { from: '<b>' }), /<img|<b>/)
})

test('roll sets plain text when there is nothing to spin', () => {
  const el = { textContent: '', innerHTML: '', isConnected: true }
  M.roll(el, '฿100')
  assert.equal(el.textContent, '฿100')
  M.roll(el, '฿100', { from: '฿100' })
  assert.equal(el.textContent, '฿100')
  M.roll(el, '฿***', { from: '฿100' })
  assert.equal(el.textContent, '฿***')
})

test('scrambleFrame keeps length and separators and settles left to right', () => {
  const t = '1,284,560.25'
  let n = 0
  const rand = () => ((n++ * 7) % 10) / 10
  const f0 = M.scrambleFrame(t, 0, rand)
  assert.equal(f0.length, t.length)
  for (const i of [1, 5, 9]) assert.equal(f0[i], t[i], 'separators never scramble')
  assert.equal(M.scrambleFrame(t, 1, rand), t)
  assert.equal(M.scrambleFrame(t, 0.5, rand).slice(0, 6), t.slice(0, 6))
  assert.equal(M.scrambleFrame('K7Q2-9XMA', 1), 'K7Q2-9XMA')
})

test('ringHtml draws the right arc, clamps, picks a tone and escapes its label', () => {
  const html = M.ringHtml(25, { size: 44, stroke: 4 })
  const c = Number(html.match(/stroke-dasharray:([\d.]+)/)[1])
  const off = Number(html.match(/stroke-dashoffset:([\d.]+)/)[1])
  assert.ok(Math.abs(off - c * 0.75) < 0.02)
  assert.match(M.ringHtml(130), /tone-expense/)
  assert.match(M.ringHtml(130), /stroke-dashoffset:0\.00/, 'over 100% draws a full ring')
  assert.match(M.ringHtml(90), /tone-amber/)
  assert.match(M.ringHtml(50, { tone: 'income', label: '7/10' }), /tone-income[\s\S]*cm-ring-label">7\/10</)
  assert.doesNotMatch(M.ringHtml(10, { label: '<b>x</b>' }), /<b>/)
  assert.match(M.ringHtml(10, { animate: false }), /cm-ring still/)
})

test('flow and highlighter markup escape their text', () => {
  const flow = M.flowHtml({ tile: '<span class="cm-tile"></span>', label: 'KBank <x>' }, { tile: '', label: 'KTC' }, '฿8,420')
  assert.match(flow, /class="cm-flow"/)
  assert.match(flow, /pathLength="460"/)
  assert.doesNotMatch(flow, /<x>/)
  assert.match(M.highlightHtml('฿8,420'), /class="cm-hl"[\s\S]*฿8,420/)
  assert.doesNotMatch(M.highlightHtml('<script>'), /<script/)
  assert.match(M.pblurHtml('top'), /cm-pblur top/)
  assert.match(M.pblurHtml(), /cm-pblur bottom/)
})

test('typing splits Thai by grapheme so marks never show alone', () => {
  const parts = M.graphemes('ที่ดี่')
  assert.ok(parts.length <= 3, parts.join('|'))
  for (const p of parts) assert.doesNotMatch(p, /^[ัิ-ฺ็-๎]/, 'no grapheme starts with a Thai combining mark')
})

test('DOM helpers are safe without an element', () => {
  assert.doesNotThrow(() => { M.roll(null); M.countUp(null, 0, 1); M.scramble(null, 'x'); M.blurFade(null) })
  return Promise.all([M.leave(null), M.enter(null), M.playFlow(null)])
})

test('motion CSS: tokens only, scoped to .ui-v2, every effect has a reduced-motion fallback', () => {
  const css = read('ui_v2.css')
  const start = css.indexOf('Calm Minimal — Motion components')
  const block = css.slice(start, css.indexOf('Calm Minimal — More (docs/UI_DESIGN_SPEC.md §4.8)'))
  assert.ok(start > 0)
  assert.doesNotMatch(block.replace(/\/\*[\s\S]*?\*\//g, ''), /#[0-9a-f]{3,8}\b/i)
  const reducedBlock = block.slice(block.indexOf('@media (prefers-reduced-motion: reduce)'))
  for (const cls of ['cm-roll-col', 'cm-roll-in', 'cm-ring-fill', 'cm-flow', 'cm-hl', 'cm-wr-word', 'cm-bf', 'cm-shiny', 'cm-ripple', 'cm-beam-border', 'cm-typing', 'cm-confetti', 'cm-phone-notif', 'cm-avatar']) {
    assert.match(reducedBlock, new RegExp('\\.' + cls), `${cls} needs a reduced-motion rule`)
  }
  const src = read('motion_v2.js')
  assert.doesNotMatch(src.replace(/\/\*[\s\S]*?\*\//g, ''), /#[0-9a-f]{6}\b/i, 'colours come from CSS tokens')
  assert.match(src, /Magic UI[\s\S]*MIT/, 'credits the source of the ideas')
})
