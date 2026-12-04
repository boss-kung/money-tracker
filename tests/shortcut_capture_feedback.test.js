const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')

const modulePath = path.join(__dirname, '..', 'shortcut_capture.js')

function load() {
  const values = new Map()
  global.localStorage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)), removeItem: key => values.delete(key) }
  global.navigator = { onLine: false }
  global.MTAuthSync = { state: { user: { id: 'user-1' }, session: { access_token: 'access-1' } } }
  global.MTShortcutCaptureCore = require('../shortcut_capture_core.js')
  global.MTScreenHooks = { register: () => {} }
  global.MTIcons = require('../icons_v2.js')
  global.addEventListener = () => {}
  global.document = { addEventListener: () => {}, visibilityState: 'hidden' }
  delete require.cache[require.resolve(modulePath)]
  return require(modulePath).__test
}

test('token screen shows when the Shortcut last delivered and what happened, escaped', () => {
  const { renderTokenMarkup } = load()
  const html = renderTokenMarkup({ tokens: [
    { id: 't1', label: '<b>iPhone</b>', secret_prefix: 'mtst_ab', last_used_at: '2026-12-03T03:00:00Z', last_outcome: 'ignored_otp', last_outcome_at: '2026-12-03T03:00:00Z', last_queued_at: '2026-12-02T03:00:00Z' },
    { id: 't2', label: 'iPad', secret_prefix: 'mtst_cd' },
    { id: 't3', label: 'Old', secret_prefix: 'mtst_ef', revoked_at: '2026-12-01T00:00:00Z', last_outcome: 'queued', last_outcome_at: '2026-11-30T00:00:00Z' },
  ] })
  assert.match(html, /&lt;b&gt;iPhone&lt;\/b&gt;/)
  assert.doesNotMatch(html, /<b>iPhone/)
  assert.match(html, /ได้รับล่าสุด [^<]+<\/span><span class="cm-row-badges"><span class="cm-badge">ข้าม: รหัส OTP/)
  assert.match(html, /เข้า Inbox ล่าสุด /)
  assert.match(html, /ยังไม่เคยได้รับข้อมูลจาก Shortcut นี้/)
  assert.equal((html.match(/shortcut-token-activity/g) || []).length, 3, 'revoked tokens show no activity line')
})

test('unrecognized notifications are titled, explained and never show a guessed amount in the list', () => {
  const { renderInboxMarkup } = load()
  const html = renderInboxMarkup({ loaded: true, summaries: [{ capture_id: 'c1', parse_status: 'needs_review', source: 'unrecognized', reason: 'unrecognized_format', captured_at: '2026-12-03T03:00:00Z' }] }, 'pending', '')
  assert.match(html, /แจ้งเตือนที่ยังอ่านไม่ได้/)
  assert.match(html, /ยังไม่รู้จักรูปแบบแจ้งเตือนนี้/)
  assert.doesNotMatch(html, /cm-row-value/, 'no amount column for a capture the parser could not read')
  assert.doesNotMatch(html, /unrecognized ·|>unrecognized</)
})

test('needs-review screen offers teaching a new pattern for unrecognized text and escapes it', () => {
  const { renderNeedsReviewMarkup } = load()
  const html = renderNeedsReviewMarkup({ source: 'unrecognized', reason: 'unrecognized_format', raw_text: 'เงินออก <img src=x> 500.00 บาท' }, 'c1')
  assert.match(html, /สอนรูปแบบนี้/)
  assert.match(html, /&lt;img src=x&gt;/)
  assert.doesNotMatch(html, /<img/)
  const profile = renderNeedsReviewMarkup({ source: 'custom_profile', profile_name: 'UChoose', reason: 'no_variant_match', raw_text: 'x' }, 'c2')
  assert.match(profile, /ปรับรูปแบบ/)
  assert.match(profile, /UChoose/)
})

test('manual review starts from the server hints when present', () => {
  const { manualReviewSeed } = load()
  assert.deepEqual(manualReviewSeed({ amount_hint: '500.00', direction_hint: 'debit' }, 'income'), { amount: '500.00', type: 'expense' })
  assert.deepEqual(manualReviewSeed({ amount_hint: '1250', direction_hint: 'credit' }, 'expense'), { amount: '1250.00', type: 'income' })
  assert.deepEqual(manualReviewSeed({ amount_hint: null, direction_hint: null }, 'income'), { amount: '0.00', type: 'income' })
  assert.deepEqual(manualReviewSeed({ amount_hint: 'abc' }, undefined), { amount: '0.00', type: 'expense' })
})

test('a notification and a slip of the same transfer are flagged as possible duplicates, both ways', () => {
  const { findPossibleDuplicates } = require('../shortcut_capture_core.js')
  const items = [
    { capture_id: 'n1', amount: '1250.00', direction: 'debit', capture_method: 'line_notification', captured_at: '2026-12-03T07:05:00Z' },
    { capture_id: 's1', amount: '1250', direction: 'debit', capture_method: 'slip_image', transaction_datetime: '2026-12-03T14:09:00+07:00' },
    { capture_id: 'far', amount: '1250.00', direction: 'debit', capture_method: 'slip_image', transaction_datetime: '2026-12-03T14:30:00+07:00' },
    { capture_id: 'credit', amount: '1250.00', direction: 'credit', capture_method: 'slip_image', transaction_datetime: '2026-12-03T14:06:00+07:00' },
    { capture_id: 'review', amount: '1250.00', direction: 'debit', capture_method: 'slip_image', parse_status: 'needs_review', captured_at: '2026-12-03T07:05:00Z' },
  ]
  const flags = findPossibleDuplicates(items)
  assert.deepEqual(flags.get('n1'), { kind: 'inbox', otherId: 's1', otherMethod: 'slip_image' })
  assert.deepEqual(flags.get('s1'), { kind: 'inbox', otherId: 'n1', otherMethod: 'line_notification' })
  assert.equal(flags.has('far'), false, 'more than 10 minutes apart')
  assert.equal(flags.has('credit'), false, 'different direction')
  assert.equal(flags.has('review'), false, 'unreadable items are never flagged')
})

test('two captures from the same channel are not flagged; they are real repeat transfers or exact duplicates the server already merges', () => {
  const { findPossibleDuplicates } = require('../shortcut_capture_core.js')
  const flags = findPossibleDuplicates([
    { capture_id: 'a', amount: '40.00', direction: 'debit', capture_method: 'slip_image', captured_at: '2026-12-03T07:00:00Z' },
    { capture_id: 'b', amount: '40.00', direction: 'debit', capture_method: 'slip_image', captured_at: '2026-12-03T07:02:00Z' },
    { capture_id: 'c', amount: '40.00', direction: 'debit', captured_at: '2026-12-03T07:01:00Z' },
  ])
  assert.equal(flags.size, 0)
})

test('a capture matching a transaction already saved from the Shortcut is flagged, but not its own saved copy', () => {
  const { findPossibleDuplicates } = require('../shortcut_capture_core.js')
  const transactions = [
    { id: 'tx1', type: 'expense', amount: 89, date: '2026-12-03', externalCapture: { provider: 'ios_shortcut', captureId: 'n9' } },
    { id: 'tx2', type: 'expense', amount: 500, date: '2026-12-03', externalCapture: { provider: 'ios_shortcut', captureId: 'self' } },
    { id: 'tx3', type: 'expense', amount: 70, date: '2026-12-03' },
  ]
  const flags = findPossibleDuplicates([
    { capture_id: 's9', amount: '89.00', direction: 'debit', capture_method: 'slip_image', transaction_datetime: '2026-12-03T21:15:00+07:00' },
    { capture_id: 'self', amount: '500.00', direction: 'debit', capture_method: 'slip_image', transaction_date: '2026-12-03' },
    { capture_id: 'manual', amount: '70.00', direction: 'debit', capture_method: 'slip_image', transaction_date: '2026-12-03' },
    { capture_id: 'other-day', amount: '89.00', direction: 'debit', capture_method: 'slip_image', transaction_date: '2026-12-02' },
  ], transactions)
  assert.deepEqual(flags.get('s9'), { kind: 'saved', otherId: 'tx1', otherMethod: '' })
  assert.equal(flags.has('self'), false)
  assert.equal(flags.has('manual'), false, 'only Shortcut transactions are compared')
  assert.equal(flags.has('other-day'), false)
})

test('Inbox marks possible duplicates with an amber pill and names the channel; the dismissed view does not', () => {
  const { renderInboxMarkup, duplicateHint } = load()
  const summaries = [
    { capture_id: 'n1', parse_status: 'parsed', source: 'scb_connect', bank: 'SCB', amount: '1250.00', direction: 'debit', capture_method: 'line_notification', captured_at: '2026-12-03T07:05:00Z' },
    { capture_id: 's1', parse_status: 'parsed', source: 'scb_easy_slip', bank: 'SCB', amount: '1250.00', direction: 'debit', capture_method: 'slip_image', transaction_datetime: '2026-12-03T14:09:00+07:00' },
  ]
  const html = renderInboxMarkup({ loaded: true, summaries }, 'pending', '')
  assert.equal((html.match(/class="cm-badge amber">อาจซ้ำ</g) || []).length, 2)
  assert.match(html, /แจ้งเตือน [^<]+ · SCB<\/span><div class="cm-row-badges"><span class="cm-badge amber">อาจซ้ำ<\/span><span class="cm-caption">กับรายการจากสลิป/)
  assert.match(html, /สลิป [^<]+ · SCB<\/span><div class="cm-row-badges"><span class="cm-badge amber">อาจซ้ำ<\/span><span class="cm-caption">กับรายการจากแจ้งเตือน/)
  const dismissed = renderInboxMarkup({ loaded: true, summaries }, 'dismissed', '')
  assert.doesNotMatch(dismissed, /อาจซ้ำ/)
  assert.equal(duplicateHint({ kind: 'saved' }), 'อาจซ้ำกับรายการที่บันทึกแล้ว')
  assert.equal(duplicateHint(null), '')
})
