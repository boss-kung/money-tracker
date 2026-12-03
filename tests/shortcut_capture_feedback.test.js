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
  assert.match(html, /ได้รับล่าสุด [^<]+ · ข้าม: รหัส OTP/)
  assert.match(html, /เข้า Inbox ล่าสุด /)
  assert.match(html, /ยังไม่เคยได้รับข้อมูลจาก Shortcut นี้/)
  assert.equal((html.match(/shortcut-token-activity/g) || []).length, 3, 'revoked tokens show no activity line')
})

test('unrecognized notifications are titled, explained and never show a guessed amount in the list', () => {
  const { renderInboxMarkup } = load()
  const html = renderInboxMarkup({ loaded: true, summaries: [{ capture_id: 'c1', parse_status: 'needs_review', source: 'unrecognized', reason: 'unrecognized_format', captured_at: '2026-12-03T03:00:00Z' }] }, 'pending', '')
  assert.match(html, /แจ้งเตือนที่ยังอ่านไม่ได้/)
  assert.match(html, /ยังไม่รู้จักรูปแบบแจ้งเตือนนี้/)
  assert.match(html, /shortcut-inbox-item-amount">—/)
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
