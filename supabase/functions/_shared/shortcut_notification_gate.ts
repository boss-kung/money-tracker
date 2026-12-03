// Classifies notification text that no built-in parser or profile could read.
//
// The ingest path uses this to decide between two outcomes:
//   - financial: queue an encrypted "needs review" item so nothing that looks like
//     money movement is silently lost;
//   - ignored:   store nothing (no text, no hash); only an outcome code is kept.
//
// The rules favour recall for real bank/app notifications while dropping OTPs,
// promotions and chat-like text. Both a transaction keyword and an amount are
// required, so a chat message such as "ยืม 500 บาท" is not queued. Movements that
// did not happen (declined/failed), payment reminders and statement summaries carry
// an amount too, but are not transactions, so they are dropped as well.

import { normalizeCaptureText } from './shortcut_capture.ts'

export type NotificationIgnoredReason = 'empty' | 'otp' | 'promotion' | 'not_financial' | 'failed' | 'reminder' | 'statement'

export type NotificationGateResult =
  | { kind: 'financial'; amountHint: string | null; directionHint: 'debit' | 'credit' | null }
  | { kind: 'ignored'; reason: NotificationIgnoredReason }

const OTP = /(?:^|[^a-z])otp(?:[^a-z]|$)|รหัส\s*(?:otp|ยืนยัน|ผ่านครั้งเดียว|ผ่านชั่วคราว)|one[-\s]?time\s*(?:password|passcode|pin|code)|verification\s*code|security\s*code|passcode/iu

const PROMOTION = /โปรโมชั่น|โปรฯ|ส่วนลด|คูปอง|แคมเปญ|ลุ้นรับ|รับสิทธิ์|สิทธิพิเศษ|แต้มสะสม|คะแนนสะสม|ช้อปเลย|เมื่อ(?:ใช้จ่าย|ใช้บัตร|ชำระ|โอน|เติมเงิน)|(?:ใช้จ่าย|ช้อป)ครบ|\d+(?:\.\d+)?\s*%|promotion|promo\s*code|discount|coupon|voucher|flash\s*sale|cashback|when\s+you\s+(?:spend|pay|shop)|\bspend\s+(?:THB|฿)?\s*\d/iu

// A movement that did not happen. Checked before anything else, because "ไม่สำเร็จ"
// and "unsuccessful" contain the success words.
const FAILED = /ไม่สำเร็จ|ไม่ผ่าน|ถูกปฏิเสธ|ปฏิเสธรายการ|ล้มเหลว|ทำรายการไม่ได้|ไม่สามารถ(?:ทำรายการ|ชำระ|โอน)|(?:ยอด)?เงิน(?:ใน(?:บัญชี|กระเป๋า))?ไม่(?:เพียงพอ|พอ)|declined|unsuccessful|failed|rejected|insufficient\s+(?:funds|balance)/iu

// Bills that are due and statement summaries: an amount, but no money moved.
const REMINDER = /ครบกำหนด|กำหนดชำระ|กรุณาชำระ|โปรดชำระ|แจ้งเตือน(?:การ)?ชำระ|เตือนชำระ|ยอดที่ต้องชำระ|(?:ยอด)?ชำระขั้นต่ำ|ค้างชำระ|เกินกำหนด|due\s+date|payment\s+(?:is\s+)?due|is\s+due|minimum\s+payment|please\s+pay|overdue/iu
const STATEMENT = /ใบแจ้งยอด|สรุปยอด|ยอดใช้จ่าย(?:ประจำ)?รอบ|รอบบัญชี|รอบบิล|e-?statement|\bstatement\b/iu
// Only an explicit success keeps a reminder or statement word from dropping the text,
// e.g. a card payment receipt that also mentions the next minimum payment.
const CONFIRMED = /(?<!ไม่)สำเร็จ|เรียบร้อย|ได้รับ(?:การ)?ชำระ|(?<!un)successful(?:ly)?|has been (?:paid|received|transferred|credited|debited)|you have (?:paid|received|transferred)/iu

// Signals that the text reports a completed movement or a resulting balance, which
// outweigh promotional wording ("ชำระสำเร็จ ... รับเงินคืน 5%").
const COMPLETED = /(?<!ไม่)สำเร็จ|เรียบร้อย|คงเหลือ|เงินเข้า|เงินออก|หักบัญชี|ตัดบัญชี|รายการ(?:เงิน)?(?:เข้า|ออก)|(?<!un)successful(?:ly)?|completed|has been|you have (?:spent|paid|received|transferred)|available\s+(?:balance|credit)|balance/iu

// Words that describe a completed money movement or a balance change.
const TRANSACTION = /เงินเข้า|เงินออก|รับเงิน|ได้รับเงิน|โอนเงิน|โอนให้|โอนจาก|ถอนเงิน|ฝากเงิน|ชำระเงิน|ชำระค่า|ชำระบิล|ชำระยอด|จ่ายเงิน|จ่ายบิล|ใช้จ่าย|ใช้บัตร|รูดบัตร|หักบัญชี|ตัดบัญชี|เติมเงิน|คืนเงิน|ยอดเงินคงเหลือ|คงเหลือ|รายการ(?:เงิน)?(?:เข้า|ออก)|รายการโอน|รายการใช้|พร้อมเพย์|สแกนจ่าย|ทำรายการ|spent|paid|payment|transfer(?:red)?|received|withdraw(?:al|n)?|deposit(?:ed)?|debited|credited|purchase|top[-\s]?up|refund|balance|transaction|approved|charged/iu

const CREDIT = /เงินเข้า|รับเงิน|ได้รับเงิน|ได้รับโอน|โอนจาก|ฝากเงิน|คืนเงิน|รายการ(?:เงิน)?เข้า|received|credited|deposit(?:ed)?|refund|incoming/iu
const DEBIT = /เงินออก|โอนเงิน(?:ไป|ให้)|โอนให้|ถอนเงิน|ชำระ|จ่าย|ใช้จ่าย|ใช้บัตร|รูดบัตร|หักบัญชี|ตัดบัญชี|เติมเงิน|รายการ(?:เงิน)?ออก|spent|paid|payment|debited|withdraw(?:al|n)?|purchase|charged|top[-\s]?up/iu

const NUMBER = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?`
const CURRENCY_BEFORE = new RegExp(String.raw`(?:฿|THB|บาท|baht)\s*(${NUMBER})(?![\d,])`, 'iu')
const CURRENCY_AFTER = new RegExp(String.raw`(?<![\d,.])(${NUMBER})\s*(?:฿|THB|บาท|baht|บ\.)`, 'iu')
// "จำนวน 1,250.00" / "Amount 1,250.00" without a currency word.
const LABELLED = new RegExp(String.raw`(?:จำนวน(?:เงิน)?|ยอด(?:เงิน)?|amount|total)\s*[:：]?\s*(${NUMBER})(?![\d,])`, 'iu')
// Two-decimal amount anywhere, used only when a transaction word is present.
const DECIMAL = /(?<![\d,.])((?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2})(?![\d])/u

function canonicalAmount(value: string | undefined): string | null {
  if (!value) return null
  const parsed = Number(value.replaceAll(',', ''))
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed >= 1e12) return null
  return parsed.toFixed(2)
}

function amountHint(text: string): string | null {
  for (const pattern of [CURRENCY_BEFORE, CURRENCY_AFTER, LABELLED, DECIMAL]) {
    const amount = canonicalAmount(pattern.exec(text)?.[1])
    if (amount) return amount
  }
  return null
}

function directionHint(text: string): 'debit' | 'credit' | null {
  const credit = CREDIT.test(text)
  const debit = DEBIT.test(text)
  if (credit && !debit) return 'credit'
  if (debit && !credit) return 'debit'
  return null
}

// True when the text reports a movement that did not go through.
export function looksFailed(text: string): boolean {
  return FAILED.test(text)
}

export function classifyNotificationText(value: unknown): NotificationGateResult {
  // NFKC (inside normalizeCaptureText) splits Thai SARA AM into NIKHAHIT + SARA AA,
  // so recompose it before matching words such as ชำระ or จำนวน.
  const text = normalizeCaptureText(value).replace(/\u0E4D\u0E32/gu, '\u0E33')
  if (!text) return { kind: 'ignored', reason: 'empty' }
  if (OTP.test(text)) return { kind: 'ignored', reason: 'otp' }
  if (FAILED.test(text)) return { kind: 'ignored', reason: 'failed' }
  if (!CONFIRMED.test(text)) {
    if (REMINDER.test(text)) return { kind: 'ignored', reason: 'reminder' }
    if (STATEMENT.test(text)) return { kind: 'ignored', reason: 'statement' }
  }
  const transaction = TRANSACTION.test(text)
  const amount = amountHint(text)
  if (PROMOTION.test(text) && !COMPLETED.test(text)) return { kind: 'ignored', reason: 'promotion' }
  if (!transaction || !amount) return { kind: 'ignored', reason: 'not_financial' }
  return { kind: 'financial', amountHint: amount, directionHint: directionHint(text) }
}
