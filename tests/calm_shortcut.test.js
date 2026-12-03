const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// Calm iOS Shortcut + Inbox (spec §4.13): Inbox, ต้องตรวจเอง, หน้าตรวจ, Token,
// คู่มือในแอป, โปรไฟล์ธนาคาร, and the ต้องจัดการ entry on the home screen.
const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const icons = require('../icons_v2.js')
globalThis.MTIcons = icons
const capture = require('../shortcut_capture.js')
const t = capture.__test
const src = read('shortcut_capture.js')
const profiles = read('shortcut_profiles.js')
const app = read('app_v2.js')
const css = read('ui_v2.css')

function slice (text, startMarker, endMarker) {
  const start = text.indexOf(startMarker)
  assert.ok(start >= 0, `${startMarker} exists`)
  const end = text.indexOf(endMarker, start + startMarker.length)
  assert.ok(end > start, `${endMarker} follows ${startMarker}`)
  return text.slice(start, end)
}

const calm = slice(src, '  // ── Calm Minimal (spec §4.13', '  const publicApi = {')
const cssStart = css.indexOf('Calm Minimal — iOS Shortcut + Inbox')
const cssBlock = css.slice(css.lastIndexOf('/*', cssStart))
const ITEMS = [
  { capture_id: 'r1', parse_status: 'complete', amount: 320, currency: 'THB', direction: 'debit', merchant: 'Starbucks', bank: 'KTC', card_last4: '1234', capture_method: 'line_notification', captured_at: '2026-12-03T05:58:00Z', transaction_datetime: '2026-12-03T05:58:00Z' },
  { capture_id: 'n1', parse_status: 'needs_review', source: 'unrecognized', reason: 'unrecognized_format', capture_method: 'line_notification', captured_at: '2026-12-03T05:40:00Z' },
  { capture_id: 'r2', parse_status: 'complete', amount: 25000, currency: 'THB', direction: 'credit', merchant: '<b>Payroll</b>', bank: 'KBank', account_last4: '0042', capture_method: 'slip_image', captured_at: '2026-12-01T01:00:00Z' },
]

test('screens dispatch to Calm under the flag only, keeping the legacy markup otherwise', () => {
  assert.match(calm, /const isCalmSc = \(\) => !!\(root\.document\?\.documentElement\?\.classList\?\.contains\('ui-v2'\) && root\.MTIcons\)/)
  for (const [fn, call] of [
    ['function renderNeedsReviewMarkup(payload, id) {', 'if (isCalmSc()) return renderNeedsReviewCalm(payload, id)'],
    ['function renderInboxMarkup(state = snapshot(), view = inboxView, error = inboxError) {', 'if (isCalmSc()) return renderInboxCalm(state, view, error)'],
    ['function renderTokenMarkup(result = {}, issue = null) {', 'if (isCalmSc()) return renderTokenCalm(result, issue)'],
    ['function injectReviewDisclosure() {', 'if (isCalmSc()) return injectReviewCalm()'],
  ]) {
    const at = src.indexOf(fn)
    assert.ok(at >= 0, fn)
    assert.ok(src.slice(at, at + fn.length + 70).includes(call), call)
  }
  // Without a document (flag off) the legacy renderers still run.
  assert.match(t.renderInboxMarkup({ summaries: ITEMS, loaded: true }, 'pending', ''), /shortcut-inbox-item/)
})

test('inbox: ต้องตรวจเอง first, then พร้อมบันทึก; each pending row is one tap target with the same hook', () => {
  const html = t.renderInboxCalm({ summaries: ITEMS, loaded: true }, 'pending', '')
  assert.match(html, /class="shortcut-inbox-screen sc-calm"/)
  assert.ok(html.indexOf('<span>ต้องตรวจเอง</span>') < html.indexOf('<span>พร้อมบันทึก</span>'), 'needs review first')
  assert.ok(html.indexOf('data-shortcut-inbox-id="n1"') < html.indexOf('data-shortcut-inbox-id="r1"'), 'needs-review row first')
  for (const id of ['r1', 'n1', 'r2']) assert.match(html, new RegExp(`<button type="button" class="cm-row sc-row[^"]*" data-shortcut-inbox-action="open" data-shortcut-inbox-id="${id}"`))
  for (const row of html.match(/<button type="button" class="cm-row sc-row[\s\S]*?<\/button>/g)) assert.doesNotMatch(row.slice(1), /<button/, 'no nested button')
  assert.match(html, /aria-pressed="true">รอตรวจ/)
  assert.match(html, /aria-pressed="false" data-shortcut-inbox-action="toggle-view">ที่ซ่อน/)
  assert.match(html, /data-shortcut-inbox-action="close"/)
  assert.match(html, /data-shortcut-inbox-action="refresh"/)
  // Sub-line: channel + time first, then bank and last digits.
  assert.match(html, /<span class="cm-row-sub">แจ้งเตือน [^<]*12:58 · KTC ••••1234<\/span>/)
  assert.match(html, /<span class="cm-row-sub">แจ้งเตือน[^<]* · ยังไม่รู้จักรูปแบบแจ้งเตือนนี้<\/span>/)
  assert.match(html, /cm-row-value cm-num">−320\.00</)
  assert.match(html, /cm-row-value cm-num cm-in">\+25,000\.00</)
  assert.match(html, /&lt;b&gt;Payroll&lt;\/b&gt;/, 'merchant is escaped')
  assert.doesNotMatch(html, /<b>Payroll/)
})

test('inbox: hidden view restores with one right-aligned button; empty, loading and error states', () => {
  const hidden = t.renderInboxCalm({ summaries: [ITEMS[0]], loaded: true }, 'dismissed', '')
  assert.match(hidden, /<span>ที่ซ่อนไว้<\/span>/)
  assert.match(hidden, /<div class="cm-row sc-row" data-shortcut-inbox-id="r1">[\s\S]*<button type="button" class="cm-btn sm ghost" data-shortcut-inbox-action="restore" data-shortcut-inbox-id="r1"/)
  assert.equal((hidden.match(/data-shortcut-inbox-action="restore"/g) || []).length, 1)
  assert.match(t.renderInboxCalm({ summaries: [], loaded: true }, 'pending', ''), /<b>ไม่มีรายการรอตรวจ<\/b>/)
  assert.match(t.renderInboxCalm({ summaries: [], loaded: false }, 'pending', ''), /กำลังโหลดรายการ…/)
  assert.match(t.renderInboxCalm({ summaries: [], loaded: true }, 'dismissed', ''), /<b>ไม่มีรายการที่ซ่อน<\/b>/)
  const error = t.renderInboxCalm({ summaries: [], loaded: true }, 'pending', { code: 'server_error', message: 'server_error' })
  assert.match(error, /class="cm-banner error sc-banner" role="alert"/)
  assert.match(error, /โหลด Inbox ไม่สำเร็จ · ลองใหม่อีกครั้ง/, 'raw codes are not shown')
  assert.match(t.renderInboxCalm({ summaries: [], loaded: true }, 'pending', { code: 'OFFLINE', message: 'offline' }), /ไม่มีอินเทอร์เน็ต/)
  assert.match(error, /data-shortcut-inbox-action="refresh">ลองอีกครั้ง/)
})

test('อาจซ้ำ: amber badge on both rows, label only (no merge, no auto-hide)', () => {
  const pair = [
    { capture_id: 'a', parse_status: 'complete', amount: 1500, currency: 'THB', direction: 'debit', capture_method: 'slip_image', captured_at: '2026-12-03T03:14:00Z', transaction_datetime: '2026-12-03T03:14:00Z' },
    { capture_id: 'b', parse_status: 'complete', amount: 1500, currency: 'THB', direction: 'debit', capture_method: 'line_notification', captured_at: '2026-12-03T03:16:00Z', transaction_datetime: '2026-12-03T03:16:00Z' },
  ]
  const html = t.renderInboxCalm({ summaries: pair, loaded: true }, 'pending', '')
  assert.equal((html.match(/<span class="cm-badge amber">อาจซ้ำ<\/span>/g) || []).length, 2)
  assert.match(html, /<span class="cm-caption">กับรายการจากแจ้งเตือน<\/span>/)
  assert.match(html, /<span class="cm-caption">กับรายการจากสลิป<\/span>/)
  assert.equal((html.match(/data-shortcut-inbox-action="open"/g) || []).length, 2, 'both rows stay')
})

test('ต้องตรวจเอง detail: tile, reason badge, raw text open when unrecognized, three actions with the same hooks', () => {
  const html = t.renderNeedsReviewCalm({ source: 'unrecognized', reason: 'unrecognized_format', raw_text: '<script>x</script> 89.00 บาท', amount_hint: 89, direction_hint: 'debit', capture_method: 'line_notification' }, 'n1')
  assert.match(html, /class="shortcut-needs-review sc-calm" data-shortcut-needs-review-id="n1"/)
  assert.match(html, /<span class="cm-badge amber" role="status">ยังไม่รู้จักรูปแบบแจ้งเตือนนี้<\/span>/)
  assert.match(html, /<details class="shortcut-inbox-raw sc-raw" open>/)
  assert.match(html, /&lt;script&gt;/)
  assert.match(html, /เดาจากข้อความ: รายจ่าย 89\.00 บาท/)
  assert.match(html, /<button type="button" class="cm-btn" data-needs-review-action="manual">สร้างรายการเอง<\/button>/)
  assert.match(html, /<button type="button" class="cm-btn ghost" data-needs-review-action="edit-profile">สอนรูปแบบนี้<\/button>/)
  assert.match(html, /<button type="button" class="cm-btn text danger" data-needs-review-action="dismiss">ทิ้งรายการ<\/button>/)
  assert.match(html, /data-needs-review-action="back"/)
  const profile = t.renderNeedsReviewCalm({ source: 'custom_profile', profile_name: 'UCHOOSE', reason: 'incomplete_fields', raw_text: 'x' }, 'n2')
  assert.match(profile, />ปรับรูปแบบโปรไฟล์</)
  assert.doesNotMatch(profile, /<details[^>]* open>/)
})

test('review sheet: source header, guess note for manual review, highlighted source text, hide is not a red button', () => {
  const review = slice(calm, '  function injectReviewCalm() {', '\n  }\n')
  assert.match(review, /#overlay-add-tx \.add-detail-scroll/)
  assert.match(review, /ยอดและประเภทเดาจากข้อความ ตรวจก่อนบันทึก/)
  assert.match(review, /duplicateHint\(duplicate\)/)
  assert.match(review, /title: 'ซ่อนรายการนี้\?'/)
  assert.doesNotMatch(review, /danger: true/)
  assert.match(review, /await dismiss\(id\); root\.App\?\.closeAddTx\?\.\(\)/)
  const marked = t.highlightRawCalm('โอนเงินสำเร็จ\nจำนวนเงิน 1,500.00 บาท\nไปยัง <นาย ก>', { amount: 1500, merchant: '<นาย ก>' })
  assert.match(marked, /<mark>1,500\.00<\/mark>/)
  assert.match(marked, /<mark>&lt;นาย ก&gt;<\/mark>/)
  assert.doesNotMatch(marked, /<นาย/)
  // Legacy review: the source text goes inside the sheet, not after the overlay.
  assert.match(src, /const host = doc\.querySelector\?\.\('#overlay-add-tx \.add-detail-scroll'\) \|\| /)
  assert.doesNotMatch(src, /'#overlay-add-tx \.add-detail-actions, #overlay-add-tx \.sub-scroll, #overlay-add-tx'/)
  // Reversible hide never uses the red confirm, discard (ทิ้ง) still does.
  assert.doesNotMatch(src, /title: 'ซ่อนรายการนี้\?', body: '[^']*', danger: true/)
  assert.match(src, /title: 'ทิ้งรายการนี้\?', body: '[^']*', danger: true/)
})

test('token screen: same form and revoke hooks, outcome badges, never-received banner, next steps', () => {
  const html = t.renderTokenCalm({ tokens: [
    { id: 'k1', label: 'iPhone', secret_prefix: 'mtsc_9f', last_used_at: '2026-12-03T05:58:00Z', last_outcome_at: '2026-12-03T05:58:00Z', last_outcome: 'queued', last_queued_at: '2026-12-03T05:58:00Z' },
    { id: 'k2', label: 'iPad', secret_prefix: 'mtsc_2b', last_outcome_at: '2026-12-03T04:00:00Z', last_outcome: 'server_error' },
    { id: 'k3', label: 'Old', secret_prefix: 'mtsc_x8', revoked_at: '2026-11-01T00:00:00Z' },
  ] })
  assert.match(html, /class="shortcut-token-screen sc-calm"/)
  assert.match(html, /data-shortcut-token-action="close"/)
  assert.match(html, /<form class="cm-card sc-token-form shortcut-token-form" data-shortcut-token-form>/)
  assert.match(html, /<input id="shortcut-token-label"/)
  assert.equal((html.match(/class="cm-btn sm danger-soft shortcut-token-revoke" data-shortcut-token-id="k[12]"/g) || []).length, 2, 'revoked tokens have no action')
  assert.match(html, /<span class="cm-badge income">เข้า Inbox แล้ว<\/span>/)
  assert.match(html, /<span class="cm-badge expense">ระบบขัดข้องชั่วคราว<\/span>/)
  assert.match(html, /เข้า Inbox ล่าสุด/)
  assert.match(html, /<span>อ่านผลล่าสุด<\/span>/)
  for (const call of ["App.openShortcutGuide('notify','token')", "App.openShortcutGuide('slip','token')", 'App.openShortcutProfileSettings()', "App.openShortcutGuide('trouble','token')", 'App.openShortcutInbox()']) assert.ok(html.includes(call), call)
  assert.doesNotMatch(html, /ยังไม่เคยได้รับข้อมูล ตั้ง Automation/)
  const never = t.renderTokenCalm({ tokens: [{ id: 'k1', label: 'iPhone', secret_prefix: 'mtsc_9f' }] })
  assert.match(never, /class="cm-banner info sc-banner" role="status">[\s\S]*ยังไม่เคยได้รับข้อมูล ตั้ง Automation/)
  assert.match(never, /ยังไม่เคยได้รับข้อมูลจาก Shortcut นี้/)
  assert.match(slice(calm, '  function renderTokenCalm(', '  // In-app guides'), /data-shortcut-token-copy="\$\{escapeHtml\(tokenResult\.token\)\}"/)
})

test('in-app guides: notify 4 steps, slip 4 steps, trouble 6-item checklist with fallbacks; back returns to its caller', () => {
  const g = t.GUIDES_CALM
  assert.equal(g.notify.steps.length, 4)
  assert.equal(g.slip.steps.length, 4)
  assert.equal(g.trouble.steps.length, 6)
  assert.match(g.notify.steps[0][1], /Notification/)
  assert.match(g.notify.steps[2][0], /Run Immediately/)
  assert.match(g.notify.steps[2][1], /ปิด Notify When Run/)
  assert.match(g.notify.steps[3][1], /Money Tracker - Notification Inbox/, 'the shortcut name the builder ships')
  assert.match(g.notify.note, /ไม่ต้องใส่ตัวกรอง/)
  assert.match(g.slip.steps[2][1], /Is Closed/)
  assert.match(g.slip.steps[3][1], /Back Tap/)
  assert.match(g.slip.note, /ตัวรูปไม่ถูกส่งออก/)
  assert.match(g.slip.note, /iOS 17/)
  assert.deepEqual(g.trouble.links.map(link => link[2]), ['notify', 'slip'])
  const html = t.renderGuideCalm('trouble', 'token')
  assert.match(html, /onclick="App\.openShortcutTokenSettings\(\)"/)
  assert.match(html, /<ol class="cm-card sc-steps">/)
  assert.equal((html.match(/<li class="sc-step">/g) || []).length, 6)
  assert.match(html, /App\.openShortcutGuide\('slip',&quot;token&quot;\)/)
  assert.match(t.renderGuideCalm('notify', ''), /onclick="App\.closeSubScreen\(\)"/)
  for (const tile of Object.values(g).map(guide => guide.tile).concat(Object.values(g).flatMap(guide => guide.links.map(link => link[0])))) assert.ok(icons.has(tile), tile)
  assert.match(src, /root\.App\.openShortcutGuide = \(key, back\) => openGuide\(key, back\)/)
  assert.match(src, /root\.App\.openShortcutInbox = view => openInbox\(view\)/)
})

test('entry: a row in ต้องจัดการ on the Calm home, the floating button hidden, and a row in More', () => {
  const row = slice(calm, '  function injectHomeInboxRow() {', '\n  }\n')
  assert.match(row, /#home-needs/)
  assert.match(row, /\.home-needs-list/)
  assert.match(row, /if \(pendingCount > 0\)/)
  assert.match(row, /cm-row home-need-row shortcut-home-row/)
  assert.match(row, /รายการจาก Shortcut/)
  assert.match(row, /needs\.hidden = !list\.querySelector\('\.home-need-row'\)/)
  assert.match(src, /root\.MTScreenHooks\?\.register\?\.\('dashboard', 'shortcut-capture\.home-needs', injectHomeInboxRow/)
  assert.match(src, /try \{ injectHomeInboxRow\(\) \} catch \(_\) \{\}/, 'count updates after refresh')
  assert.match(src, /if \(isCalmSc\(\)\) \{ doc\.getElementById\('fab-shortcut'\)\?\.remove\(\); updateInboxBadge\(\); return \}/)
  assert.match(app, /\{ icon: 'review', label: 'รายการจาก Shortcut'[^\n]*onclick: "App\.ensureFeatureAndCall\('capture','openShortcutInbox'\)" \}/)
})

test('bank profiles: Calm icons instead of emoji, same data-profile hooks', () => {
  assert.match(profiles, /const isCalm = \(\) => !!\(root\.document\?\.documentElement\?\.classList\?\.contains\('ui-v2'\) && root\.MTIcons\)/)
  // Every emoji left in the file sits on the legacy side of an isCalm() choice.
  for (const line of profiles.split('\n').filter(l => /[🏦🔒]|'✓'|'←'|'›'/u.test(l))) assert.match(line, /isCalm\(\)|const backIcon|const bankIcon/, line.trim().slice(0, 80))
  assert.equal((profiles.match(/class="sub-header shortcut-profile-header\$\{calmHead\(\)\}"/g) || []).length, 5)
  assert.ok(icons.has('bank') && icons.has('success'))
})

test('Calm slices: no emoji, icons exist, CSS tokens only under .ui-v2', () => {
  assert.doesNotMatch(calm, /\p{Extended_Pictographic}/u)
  for (const html of [
    t.renderInboxCalm({ summaries: ITEMS, loaded: true }, 'pending', ''),
    t.renderNeedsReviewCalm({ source: 'unrecognized', raw_text: 'x' }, 'n'),
    t.renderTokenCalm({ tokens: [] }),
    ...Object.keys(t.GUIDES_CALM).map(key => t.renderGuideCalm(key, 'token')),
  ]) assert.doesNotMatch(html.replace(/<svg[\s\S]*?<\/svg>/g, ''), /\p{Extended_Pictographic}/u)
  for (const [, name] of calm.matchAll(/I\.tile\('([a-z]+)'/g)) assert.ok(icons.has(name), name)
  for (const [, , name] of calm.matchAll(/(navRowCalm|CHANNEL_TILE_CALM)\(?'?([a-z]+)'/g)) assert.ok(icons.has(name), name)
  const empty = icons.glyph('no-such-glyph', 16).length
  for (const [, name] of calm.matchAll(/glyph\('([a-zA-Z]+)'/g)) assert.ok(icons.glyph(name, 16).length > empty, name)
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
