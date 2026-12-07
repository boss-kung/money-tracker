const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const src = fs.readFileSync(path.join(root, 'statement_import.js'), 'utf8')
const css = fs.readFileSync(path.join(root, 'ui_v2.css'), 'utf8')
const files = src.slice(src.indexOf('App._stmtFiles = async function'), src.indexOf('App._stmtPause = function'))
const dups = src.slice(src.indexOf('// ── อาจซ้ำ: rows held back'))

test('the player has four steps and a live progressbar', () => {
  assert.match(src, /const STEPS = \['อ่านไฟล์', 'จับคู่กระเป๋า', 'ตรวจซ้ำ', 'พร้อมตรวจ'\]/)
  assert.match(src, /class="stmt-steps" role="progressbar" aria-label="ขั้นตอนการนำเข้า"/)
  assert.match(src, /class="stmt-player-detail" role="status" aria-live="polite"/)
  assert.doesNotMatch(src, /กำลังอ่าน \$\{busy\.done \+ 1\}/, 'the old n/total line is gone')
})

test('reading reports pages, can pause between pages and cancel back to the state before', () => {
  assert.match(src, /async function readStatement\(lib, file, onPage\)[\s\S]{0,260}await onPage\?\.\(p, doc\.numPages\)/)
  assert.match(files, /while \(pl\.paused && !pl\.cancel\) await sleep\(120\)/)
  assert.match(files, /if \(pl\.cancel \|\| imp !== run\) throw CANCELLED/)
  assert.match(files, /Object\.assign\(imp, \{ files: before\.files, mapping: before\.mapping, reading: null, player: null \}\)/)
  assert.match(src, /if \(imp\?\.reading\) \{ App\._stmtCancel\(\); return \}/, 'back cancels a running read')
})

test('matching and the duplicate check run as their own steps; nothing saves before review', () => {
  assert.match(files, /step: 1, p: 0, detail: 'จับคู่บัญชีในไฟล์กับกระเป๋าของคุณ'/)
  assert.match(files, /C\.suggestWallet\(acc, walletsFor\(kind\), remembered\)/)
  assert.match(files, /step: 2, p: 0, detail: 'เทียบกับรายการที่มีอยู่'[\s\S]*rebuild\(\)/)
  assert.match(files, /ยังไม่ได้บันทึก จะให้ตรวจก่อน/)
  assert.doesNotMatch(files, /commitMutation|persist\(/)
  assert.match(src, /App\._stmtContinue = function[\s\S]{0,260}'accounts' : 'review'/)
})

test('held-back duplicates are offered after the save with a ตรวจ toast', () => {
  assert.match(src, /const dupLeft = \(imp\.items \|\| \[\]\)\.filter\(it => it\.flags\.includes\('duplicate'\) && !it\.selected && C\.isSelectable\(it\)\)/)
  assert.match(src, /if \(dupLeft\.length\) offerDuplicates\(dupLeft, keep, ids\)/)
  assert.match(dups, /window\.MTToast\?\.show\(`ข้าม \$\{items\.length\} รายการที่อาจซ้ำ`/)
  assert.match(dups, /action: \{ label: 'ตรวจ', run: \(\) => App\.openStmtDuplicates\(\) \}/)
  assert.match(src, /if \(dupReview\?\.ids === ids\) \{ dupReview\.toast\?\.dismiss\?\.\(\); dupReview = null/, 'undoing the import drops the check')
})

test('each duplicate card can be skipped or imported through commitMutation, and undone', () => {
  assert.match(dups, />ซ้ำจริง · ข้าม</)
  assert.match(dups, />ไม่ซ้ำ · นำเข้า</)
  assert.match(dups, />เลิกทำ</)
  const add = dups.slice(dups.indexOf('App._stmtDupAdd = function'), dups.indexOf('App._stmtDupUndo = function'))
  const undo = dups.slice(dups.indexOf('App._stmtDupUndo = function'))
  for (const block of [add, undo]) assert.match(block, /commitMutation\(\{/)
  assert.match(add, /C\.keepAdjustments\(\{ wallets: S\.wallets, deltas: C\.walletDeltas\(\[tx\]\) \}\)/)
  assert.match(undo, /C\.revertKeep\(S\.wallets, r\.keepChanges \|\| \[\]\)/)
})

test('player and card CSS: 44px buttons, reduced motion calms the ring and fills', () => {
  assert.match(css, /\.ui-v2 \.stmt-dup-actions > \.cm-btn \{ min-height: 44px;/)
  assert.match(css, /\.ui-v2 \.stmt-dup-done > \.cm-btn \{ min-height: 44px;/)
  const reduced = css.match(/@media \(prefers-reduced-motion: reduce\) \{[^@]*stmt-step-dot[^@]*\}/)?.[0] || ''
  assert.match(reduced, /\.stmt-step-dot\[data-state="now"\] \{ animation: none; \}/)
  assert.match(reduced, /\.stmt-step-bar > i \{ transition: none; \}/)
})
