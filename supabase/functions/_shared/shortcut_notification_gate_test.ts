import { classifyNotificationText } from './shortcut_notification_gate.ts'

function equal(actual: unknown, expected: unknown, message = '') {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${message} ${JSON.stringify(actual)} !== ${JSON.stringify(expected)}`)
}

// Synthetic samples shaped like Thai bank / wallet notifications. No real data.
Deno.test('bank and wallet movements are financial with amount and direction hints', () => {
  const cases: Array<[string, string, 'debit' | 'credit' | null]> = [
    ['บัญชี x-1234 เงินออก 500.00 บาท คงเหลือ 1,234.56 บาท', '500.00', 'debit'],
    ['เงินเข้า 1,000.00 บาท เข้าบัญชี x5678 จาก นาย ทดสอบ', '1000.00', 'credit'],
    ['ชำระเงินสำเร็จ ฿89.00 ให้ ร้านทดสอบ', '89.00', 'debit'],
    ['Transfer received\nAmount: 2,500.00\nfrom TEST USER', '2500.00', 'credit'],
    ['รับเงินคืน 50.00 บาท จาก ร้านค้าออนไลน์', '50.00', 'credit'],
    ['Card x9999 purchase approved THB 1,250 at TEST MART', '1250.00', 'debit'],
    ['ชำระเงินสำเร็จ 120.00 บาท รับเงินคืน 5%', '120.00', null],
    ['รายการใช้บัตร 2,000 บ. ที่ TEST SHOP', '2000.00', 'debit'],
  ]
  for (const [text, amount, direction] of cases) {
    equal(classifyNotificationText(text), { kind: 'financial', amountHint: amount, directionHint: direction }, text)
  }
})

Deno.test('one-time passwords are ignored even when they carry an amount', () => {
  for (const text of [
    'OTP=123456 (Ref:ABCD) สำหรับชำระ 1,000.00 บาท ที่ ร้านทดสอบ',
    'รหัส OTP ของคุณคือ 445566 ห้ามบอกผู้อื่น',
    'Your one-time password is 778899 for a payment of THB 300.00',
    'Verification code 1234 for transfer 500.00 THB',
  ]) equal(classifyNotificationText(text), { kind: 'ignored', reason: 'otp' }, text)
})

Deno.test('promotions are ignored unless they report a completed movement', () => {
  for (const text of [
    'ช้อปครบ 1,000 บาท รับเงินคืน 10% เมื่อใช้บัตร',
    'โปรโมชั่นพิเศษ! เติมเงิน 100 บาท รับคูปองส่วนลด',
    'Spend THB 3,000 and get cashback up to 300 THB',
  ]) equal(classifyNotificationText(text), { kind: 'ignored', reason: 'promotion' }, text)
})

Deno.test('chat-like or amount-less text is not financial', () => {
  for (const text of [
    'ยืม 500 บาทหน่อย',
    'โอนให้แล้วนะ',
    'นัดกินข้าวพรุ่งนี้ 12.30',
    'Your package has shipped',
  ]) equal(classifyNotificationText(text), { kind: 'ignored', reason: 'not_financial' }, text)
  equal(classifyNotificationText('   \n  '), { kind: 'ignored', reason: 'empty' })
  equal(classifyNotificationText(null), { kind: 'ignored', reason: 'empty' })
})

Deno.test('amount hints ignore account numbers and dates', () => {
  equal(classifyNotificationText('03/12/26 14:05 บัญชี 123-4-56789-0 เงินออก 75.50 บาท'), { kind: 'financial', amountHint: '75.50', directionHint: 'debit' })
})

Deno.test('declined or failed movements are ignored even though they read like success words', () => {
  for (const text of [
    'โอนเงินไม่สำเร็จ จำนวน 500.00 บาท กรุณาลองใหม่',
    'รายการใช้บัตร x1234 ถูกปฏิเสธ 1,250.00 บาท ที่ TEST SHOP',
    'ชำระเงินไม่ผ่าน ยอดเงินในบัญชีไม่เพียงพอ 89.00 บาท',
    'Card x9999 purchase declined THB 300.00 at TEST MART',
    'Transfer unsuccessful. Amount 2,000.00 THB',
    'Payment failed: insufficient funds for THB 150.00',
  ]) equal(classifyNotificationText(text), { kind: 'ignored', reason: 'failed' }, text)
})

Deno.test('payment reminders and statement summaries are ignored', () => {
  for (const text of [
    'บัตร x1234 ครบกำหนดชำระ 15/12 ยอดชำระ 1,500.00 บาท',
    'กรุณาชำระค่าบริการ 599.00 บาท ภายในวันที่ 20',
    'ยอดชำระขั้นต่ำ 500.00 บาท ชำระได้ที่แอป',
    'Your payment of THB 2,300.00 is due on 15 Dec',
  ]) equal(classifyNotificationText(text), { kind: 'ignored', reason: 'reminder' }, text)
  for (const text of [
    'สรุปยอดใช้จ่ายบัตร รอบบัญชี พ.ย. 12,000.00 บาท',
    'ใบแจ้งยอดบัตรเครดิตของคุณพร้อมแล้ว ยอดใช้จ่าย 8,450.00 บาท',
    'Your e-Statement is ready. Total spent THB 5,000.00',
  ]) equal(classifyNotificationText(text), { kind: 'ignored', reason: 'statement' }, text)
})

Deno.test('a confirmed payment still counts when it mentions a due date or minimum payment', () => {
  equal(classifyNotificationText('ชำระยอดบัตรเครดิตสำเร็จ 5,000.00 บาท ยอดชำระขั้นต่ำรอบถัดไป 0.00'), { kind: 'financial', amountHint: '5000.00', directionHint: 'debit' })
  equal(classifyNotificationText('ได้รับชำระค่าบัตร 3,200.00 บาท ก่อนครบกำหนด ขอบคุณค่ะ'), { kind: 'financial', amountHint: '3200.00', directionHint: 'debit' })
  equal(classifyNotificationText('Payment successful THB 120.00 to TEST SHOP'), { kind: 'financial', amountHint: '120.00', directionHint: 'debit' })
})
