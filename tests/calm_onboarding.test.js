const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// Calm onboarding (G1): the 3-step card on the home screen and the no-wallet start card.
const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const icons = require('../icons_v2.js')
const ob = read('onboarding.js')
const app = read('app_v2.js')
const css = read('ui_v2.css')

function slice (text, startMarker, endMarker) {
  const start = text.indexOf(startMarker)
  assert.ok(start >= 0, `${startMarker} exists`)
  const end = text.indexOf(endMarker, start + startMarker.length)
  assert.ok(end > start, `${endMarker} follows ${startMarker}`)
  return text.slice(start, end)
}

const calm = slice(ob, '    if (calmIcons) {', '    function stepRow(')
const setup = slice(app, "  MTScreenHooks.register('dashboard', 'onboarding.phase2-setup', function () {", '  }, { priority: 10 })')
const cssStart = css.indexOf('Calm Minimal — Onboarding')
const cssBlock = css.slice(css.lastIndexOf('/*', cssStart), css.indexOf('/* ═', cssStart + 10) > 0 ? css.indexOf('/* ═', cssStart + 10) : undefined)

test('checklist: Calm card under the flag with a meter and one action per step', () => {
  assert.match(calm, /card\.className = 'cm-card ob-checklist ob-calm'/)
  assert.match(calm, /class="cm-meter ink" role="progressbar"[^`]*aria-valuenow="\$\{pct\}"/)
  assert.match(calm, /\$\{doneCount\}\/3 เสร็จแล้ว/)
  for (const [tile, label, action] of [['wallet', 'เพิ่มกระเป๋าเงิน', 'wallets'], ['review', 'บันทึกรายการแรก', 'first-tx'], ['summary', 'ดูรายงานเดือนนี้', 'reports']]) {
    assert.match(calm, new RegExp(`step\\([a-zA-Z]+, '${tile}', '${label}', [^\\n]*'${action}'`), label)
    assert.ok(icons.has(tile), tile)
  }
  const row = slice(calm, 'const step = ', 'const card = ')
  assert.equal((row.match(/<button/g) || []).length, 1, 'one button per step')
  assert.match(row, /data-ob-action=/)
  assert.match(row, /disabled \? ' disabled'/)
  assert.match(row, /glyph\('check', 16\)/)
  // Same actions as the legacy card.
  for (const call of ["App.showPage?.('wallets')", 'App.openAddTx?.()', "App.showPage?.('reports')"]) assert.ok(calm.includes(call), call)
  // The legacy card is still there for the flag off.
  assert.match(ob, /function stepRow\(done, emoji, label, actionKey, disabled\)/)
})

test('no-wallet start card and first-save toast have no emoji under the flag', () => {
  assert.match(setup, /banner\.className = 'cm-card cm-empty p2-setup-banner p2-setup-calm'/)
  assert.match(setup, /window\.MTIcons\.tile\('wallet', \{ size: 'xl' \}\)/)
  assert.match(setup, /if \(visibleWalletCount > 0 && !calmSetup\)/)
  assert.match(ob, /toast\(calm \? 'บันทึกรายการแรกแล้ว ดูสรุปได้ที่หน้ารายงาน' : /)
  assert.doesNotMatch(calm, /\p{Extended_Pictographic}/u)
  assert.doesNotMatch(slice(setup, 'if (netCard && calmSetup) {', '} else if (netCard) {'), /\p{Extended_Pictographic}/u)
})

test('onboarding CSS: tokens only, every selector under .ui-v2', () => {
  assert.ok(cssBlock.length > 200)
  assert.doesNotMatch(cssBlock, /#[0-9a-fA-F]{3,8}\b/)
  const tokens = new Set([...(read('style_v2.css') + css).matchAll(/(--[a-z0-9-]+):/g)].map(m => m[1]))
  for (const [, name] of cssBlock.matchAll(/var\((--[a-z0-9-]+)/g)) assert.ok(tokens.has(name), `token ${name} is defined`)
  const selectors = cssBlock.replace(/\/\*[\s\S]*?\*\//g, '').match(/(^|})\s*([^{}@]+)\{/g) || []
  for (const sel of selectors) {
    const clean = sel.replace(/^}?\s*/, '').replace(/\{$/, '')
    for (const part of clean.split(',')) assert.match(part.trim(), /^\.ui-v2 /, part.trim())
  }
})
