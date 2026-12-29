const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

// UX/UI audit r257, Wave 6: consistency and polish (P2-1..20, P2-22, P3-1..8).
const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const app = read('app_v2.js')
const ui = read('ui_v2.css')
const style = read('style_v2.css')
const between = (src, start, end) => {
  const a = src.indexOf(start)
  assert.ok(a >= 0, `${start} exists`)
  const b = src.indexOf(end, a + start.length)
  assert.ok(b > a, `${end} follows ${start}`)
  return src.slice(a, b)
}

test('P2-1 rows grow at 130% text instead of clipping Thai marks', () => {
  assert.match(ui, /\.ui-v2 \.home-need-row \{ flex-wrap: nowrap; min-height: 70px;/)
  assert.doesNotMatch(ui, /\.home-need-row \{[^}]*(?<![-\w])height: 70px/)
  assert.match(ui, /\.ui-v2 \.cm-badge \{[^}]*min-height: 24px;/)
  assert.match(style, /\.sub-scroll \{\n  line-height: 1\.45 !important;/)
  for (const sel of ['.inst-list .inst-row .cm-row-title', '.loan-list .cm-row-title', '.sb-list .cm-row-title']) {
    assert.ok(ui.includes(`.ui-v2 ${sel} { overflow-wrap: anywhere; }`), sel)
  }
})

test('P2-2 horizontal strips fade only on the side with more to scroll', () => {
  const block = between(app, 'Scroll-edge fades + number inputs', '// The initial frame renders')
  assert.match(block, /const STRIPS = '\.cm-seg\.scroll, \.wallet-detail-range, \.ask-quick-chips, \.ccbr-tpl-chips, \.cat-strip-calm'/)
  assert.match(block, /const fade = `\$\{start \? 's' : ''\}\$\{end \? 'e' : ''\}`/)
  assert.match(block, /else if \(el\.dataset\.hfade\) delete el\.dataset\.hfade/, 'a strip that fits has no fade')
  for (const k of ['e', 's', 'se']) assert.ok(ui.includes(`.ui-v2 [data-hfade="${k}"]`), k)
})

test('P2-3 native controls follow the theme; number fields keep their value under the wheel', () => {
  assert.match(style, /html\.ui-v2 \{ color-scheme: light; \}\nhtml\.ui-v2\.dark \{ color-scheme: dark; \}/)
  assert.match(ui, /\.ui-v2 input\[type="number"\]::-webkit-inner-spin-button/)
  assert.match(app, /if \(el\?\.matches\?\.\('input\[type="number"\]'\) && e\.target === el\) el\.blur\(\)/)
  const bare = (app.match(/<input[^>]*type="number"(?![^>]*inputmode)[^>]*>/g) || []).filter(tag => !/wf-(?:cc-)?balance/.test(tag))
  assert.deepEqual(bare, [], 'every number field names its keyboard (balances may be negative)')
})

test('P2-4 no backdrop blur on dialogs, sheets or the update banner (Spec §0)', () => {
  assert.doesNotMatch(ui, /\.cm-dialog \{[^}]*backdrop-filter: blur/)
  assert.doesNotMatch(between(ui, '.ui-v2 .overlay-backdrop {', '}'), /blur\(/)
  assert.doesNotMatch(between(style, '#mt-update-banner {', '}'), /backdrop-filter/)
  assert.doesNotMatch(ui + style, /--dur-base/)
})

test('P2-5 home: the bills tile opens bills, "ดูทั้งหมด" keeps the month', () => {
  assert.match(app, /stat\('home-bills',[^\n]*role="button" tabindex="0" onclick="App\.openUpcomingBillsScreen\(\\'pending\\'\)"/)
  assert.match(app, /S\.txMonth=S\.dashMonth\|\|getTHISMONTH\(\);App\.showPage\('transactions'\)/)
  assert.match(read('shortcut_capture.js'), /<div class="cm-row-sub">\$\{review \? `<span class="cm-badge amber">ต้องตรวจเอง \$\{review\}<\/span> ` : ''\}รอตรวจ/)
})

test('P2-6 digit roll reads U+2212; no page forces the FAB visible; cache reset asks first', () => {
  const motion = read('motion_v2.js')
  const line = motion.match(/const digitsOf = .*$/m)[0]
  const digitsOf = vm.runInNewContext(`${line}; digitsOf`)
  assert.equal(digitsOf('−1,250'), -1250)
  assert.equal(digitsOf('฿900'), 900)
  assert.doesNotMatch(app, /fab\.classList\.remove\('hidden'\)/)
  assert.match(app, /if \(count >= 5\) \{[\s\S]{0,140}App\.resetAppCache\?\.\(\)/)
})

test('P2-7 transactions: card wrapper, no repeated category or share, one sign for card payments', () => {
  assert.match(app, /<div class="cm-card tx-group-card">\$\{rows\.map\(t => App\._txRow\(t\)\)\.join\(''\)\}<\/div>/)
  assert.match(app, /else if \(cat\?\.label && title !== cat\.label\) meta\.push\(cat\.label\)/)
  assert.match(app, /if \(type === 'expense' \|\| type === 'cc_payment' \|\| type === 'bnpl_payment'\) return '-' \+ Calc\.fmt\(n\)/)
})

test('P2-8 wallets header: + and a labelled ⋯; drag listeners are all removed', () => {
  assert.match(app, /App\.openWalletsMenu = function\(\)/)
  const end = between(app, 'App._walletDragEnd = function() {', 'd.ghost?.remove()')
  for (const ev of ['touchend', 'touchcancel', 'mouseup']) assert.ok(end.includes(`document.removeEventListener('${ev}', App._walletDragEnd)`), ev)
  assert.match(style, /\.wallet-drag-over \{ outline: 2\.5px solid var\(--primary\) !important;/)
  assert.match(app, /empty\('ยังไม่มีบัตรเครดิต', 'เพิ่มบัตรเครดิต',/)
})

test('P2-9 wallet detail: reconcile returns to the wallet; ranges do not leak; transfers are signed', () => {
  assert.match(app, /reconReturnWalletId = focusWalletId \? String\(focusWalletId\) : ''/)
  assert.match(app, /if \(S\.walletDetailId !== id\) \{ S\.walletTxRange = 'all'/)
  assert.match(app, /if \(tx\.toWalletId === opts\.inWalletId\) \{ amount = `\+\$\{amount\}`; inTone = 'cm-in' \}/)
})

test('P2-10 card cycles: swipe follows the buttons and stops at the oldest cycle; sub kept', () => {
  assert.match(app, /dx > 0 \? offset \+ 1 : Math\.max\(0, offset - 1\), dx > 0 \? 'older' : 'newer'/)
  assert.match(app, /const next = Math\.min\(App\._ccOldestCycleOffset\(cardId\), Math\.max\(0, Number\(offset \|\| 0\)\)\)/)
  assert.match(app, /actions: actions\.map\(\(\{ label, icon, sub, run \}\) => \(\{ label, icon, sub, run \}\)\)/)
})

test('P2-11 report chart: a finger scrubs only sideways; picks stay; no forecast for past months', () => {
  const scrub = between(app, "if (!App._rptScrubBound) {", '// Shared with the extension views')
  assert.match(scrub, /if \(e\.pointerType === 'touch'\) \{ pending = /)
  assert.match(scrub, /if \(dx > dy\) grab\(el, e\)/)
  assert.match(scrub, /el\.classList\.toggle\('is-pinned', String\(i\) !== String\(el\.dataset\.home\)\)/)
  assert.match(ui, /\.ui-v2 \.rpt-scrub\.is-pinned \.rpt-cum-rule/)
  assert.match(app, /if \(d\.isCurrentMonth\) html \+= rptSection\('คาดการณ์รายจ่ายตามหมวด'/)
})

test('P2-14/P2-17/P2-18 More: account row, Thai import wording, recovery notice', () => {
  assert.match(app, /label: 'บัญชีและการกู้ข้อมูล'[^\n]*onclick: 'MTAuthSync\.showAccountScreen\(\)'/)
  assert.match(read('auth_sync.js'), /\n    showAccountScreen,\n/)
  assert.match(app, /confirmLabel: replace \? 'แทนที่ทั้งหมด' : 'รวมกับข้อมูลเดิม'/)
  assert.doesNotMatch(app, /'Replace ข้อมูล|'Merge ข้อมูล|ข้าม conflict/)
  assert.match(app, /accept="application\/json,\.json"/)
  assert.match(app, /margin:calc\(var\(--safe-t, 0px\) \+ 12px\) 16px 12px/)
  assert.match(app, /S\.moreTab = 'settings'; App\.showPage\?\.\('more'\)/)
})

test('P2-19 notification rules: overdue hides days-before; numbers and weekdays are checked', () => {
  const notif = read('notifications_v2.js')
  assert.match(notif, /if\(g\)g\.hidden=this\.value==='overdue'/)
  assert.match(notif, /เลือกวันในสัปดาห์อย่างน้อย 1 วัน/)
  assert.match(notif, /ต้องเป็นเลข \$\{min\}–\$\{max\}/)
  assert.match(notif, /notify\('บันทึกกฎแจ้งเตือนแล้ว', 'success'\)\n\s*App\.openCustomNotificationRulesScreen\(false\)/)
})

test('P2-20 delete account: timeouts, tap-outside / Escape, and the resend wait survives Back', () => {
  const auth = read('auth_sync.js')
  assert.match(auth, /await requestJson\(`\$\{cfg\.supabaseUrl\}\/functions\/v1\/delete-account`/)
  assert.match(auth, /await requestJson\(`\$\{cfg\.supabaseUrl\}\/functions\/v1\/send-delete-otp`/)
  assert.match(auth, /el\.querySelector\?\.\('\.cm-rk-backdrop'\)\?\.addEventListener\?\.\('click', cancel\)/)
  assert.match(auth, /if \(Date\.now\(\) < deleteResendAt\) return showDeleteOtpCalm\(\)/)
})

test('P2-15/P2-22 forms drop the unused colour picker; privacy page explains OTP deletion', () => {
  assert.doesNotMatch(app, /สีในกราฟ/)
  const privacy = read('privacy.html')
  assert.match(privacy, /viewport-fit=cover/)
  assert.match(privacy, /ลบบัญชีถาวร/)
  assert.match(ui, /\.upcoming-dot\.soon \{ background: transparent; box-shadow: inset 0 0 0 1\.5px var\(--amber\); \}/, 'dot kinds differ by shape too')
})

test('P3-1 the header + steps aside while the empty state offers the same add', () => {
  for (const fn of ['openGoalForm', 'openRecurringForm', 'openMerchantForm', 'openLoanForm', 'openSplitBillForm', 'openCryptoHoldingForm']) {
    assert.ok(ui.includes(`.ui-v2 #sub-screen:has(.cm-empty .cm-btn[onclick^="App.${fn}("]) .cm-subhead .btn-icon[onclick^="App.${fn}("]`), fn)
  }
})

test('P3-2/P3-3 close buttons are glyphs; only 400 and 700 weights in ui_v2.css', () => {
  for (const file of ['index.html', 'demo/index.html']) assert.doesNotMatch(read(file), /aria-label="ปิด">✕</, file)
  assert.doesNotMatch(app, /aria-label="ปิด">✕<\/button>/)
  assert.doesNotMatch(app, /onclick="App\.closeAddTx\(\)">✕/)
  assert.doesNotMatch(ui, /font-weight: ?(?:500|600|800|900)\b/)
  assert.doesNotMatch(ui, /box-shadow: var\(--shadow-md\)/)
})

test('P3-4..P3-8 minus signs, whole baht, iOS first sound, Thai initials, Thai copy', () => {
  const calc = read('calculations.js')
  assert.match(calc, /if \(type === 'expense'\)    return '\\u2212' \+ Calc\.fmt\(n\)/)
  assert.match(app, /minimumFractionDigits: Number\.isInteger\(v\) \? 0 : 2/)
  assert.match(read('sounds_v2.js'), /resumed\.then\(\(\) => schedule\(c, notes, k\), \(\) => \{\}\)/)
  const loans = read('loans_v2.js')
  const fnSrc = loans.slice(loans.indexOf('function initialCalm(name) {'), loans.indexOf('\n  }', loans.indexOf('function initialCalm(name) {')) + 4)
  const initialCalm = vm.runInNewContext(`const esc = s => s; ${fnSrc}; initialCalm`)
  assert.equal(initialCalm('แก้ว'), 'ก')
  assert.equal(initialCalm('เอก'), 'อ')
  assert.equal(initialCalm('somchai'), 'S')
  const insights = read('ai_insights.js')
  assert.doesNotMatch(insights, /negotiate|flexibility|Recurring เพื่อ/)
  assert.doesNotMatch(app, /=== null \? 'N\/A'/)
  for (const file of ['index.html', 'demo/index.html']) assert.match(read(file), /<div id="toast-container"><\/div>/, `${file}: one live region per toast`)
  assert.match(ui, /\.ui-v2 #sub-screen \{ background: var\(--bg\); padding-left: var\(--safe-l, 0px\); padding-right: var\(--safe-r, 0px\); \}/)
})
