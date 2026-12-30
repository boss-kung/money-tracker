// Parses on-device OCR text of a Thai transfer / payment slip (SCB EASY, TrueMoney
// and a generic bank-slip fallback). Only text reaches the server: the image never
// leaves the phone.
//
// OCR line order is not reliable (labels and values may land on separate lines, or
// columns may be read in either order), so every field looks at the label's own
// line first and then the next lines.

import { normalizeCaptureText } from './shortcut_capture.ts'
import { gregorianYear } from './shortcut_date.ts'
import { looksFailed } from './shortcut_notification_gate.ts'

export type SlipSource = 'scb_easy_slip' | 'truemoney_slip' | 'bank_slip'

export type ParsedSlip = {
  source: SlipSource
  bank: string | null
  amount: string | null
  direction: 'debit'
  merchant: string | null
  accountLast4: string | null
  transactionReference: string | null
  transactionDate: string | null
  transactionDateTime: string | null
  complete: boolean
}

const SUCCESS = /(?<!ไม่)สำเร็จ|(?<!un)successful|(?<!un)success|completed/iu
const AMOUNT_LABEL = /จำนวนเงิน|จำนวน|ยอดเงิน|ยอดชำระ|ยอดโอน|amount|total/iu
const FEE_LABEL = /ค่าธรรมเนียม|fee/iu
const REFERENCE_LABEL = /รหัสอ้างอิง|เลขที่อ้างอิง|หมายเลขอ้างอิง|เลขที่รายการ|รหัสรายการ|หมายเลขรายการ|ref(?:erence)?\.?\s*(?:no\.?|number|id|code)?|transaction\s*(?:id|no\.?|number)/iu
const PAYEE_LABEL = /^(?:ไปยัง|ไปที่|ผู้รับ(?:เงิน)?|ถึง|ร้านค้า|to|payee|merchant|recipient)\s*[:：]?\s*(.*)$/iu
const PAYER_LABEL = /^(?:จาก|ผู้โอน|from|payer|sender)\s*[:：]?\s*(.*)$/iu
const NUMBER = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}`

const THAI_MONTHS: Array<[RegExp, number]> = [
  [/^(?:ม\.?ค\.?|มกราคม)$/u, 1], [/^(?:ก\.?พ\.?|กุมภาพันธ์)$/u, 2], [/^(?:มี\.?ค\.?|มีนาคม)$/u, 3],
  [/^(?:เม\.?ย\.?|เมษายน)$/u, 4], [/^(?:พ\.?ค\.?|พฤษภาคม)$/u, 5], [/^(?:มิ\.?ย\.?|มิถุนายน)$/u, 6],
  [/^(?:ก\.?ค\.?|กรกฎาคม)$/u, 7], [/^(?:ส\.?ค\.?|สิงหาคม)$/u, 8], [/^(?:ก\.?ย\.?|กันยายน)$/u, 9],
  [/^(?:ต\.?ค\.?|ตุลาคม)$/u, 10], [/^(?:พ\.?ย\.?|พฤศจิกายน)$/u, 11], [/^(?:ธ\.?ค\.?|ธันวาคม)$/u, 12],
]
const ENGLISH_MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

function lines(text: string): string[] {
  // NFKC splits Thai SARA AM; recompose so labels like จำนวนเงิน still match.
  return normalizeCaptureText(text).replace(/ํา/gu, 'ำ').split('\n').map(line => line.trim()).filter(Boolean)
}

function money(value: string | undefined): string | null {
  if (!value) return null
  const parsed = Number(value.replaceAll(',', ''))
  return Number.isFinite(parsed) && parsed > 0 && parsed < 1e10 ? parsed.toFixed(2) : null
}

function firstAmount(line: string): string | null {
  for (const match of line.matchAll(new RegExp(`(?<![\\d,.])(${NUMBER})(?![\\d])`, 'gu'))) {
    const value = money(match[1])
    if (value) return value
  }
  return null
}

function findAmount(all: string[]): string | null {
  for (let index = 0; index < all.length; index += 1) {
    if (!AMOUNT_LABEL.test(all[index]) || FEE_LABEL.test(all[index])) continue
    for (const candidate of all.slice(index, index + 3)) {
      if (candidate !== all[index] && (FEE_LABEL.test(candidate) || REFERENCE_LABEL.test(candidate))) break
      const value = firstAmount(candidate)
      if (value) return value
    }
  }
  // Currency-marked amount anywhere (฿ 500.00 / 500.00 บาท / THB 500.00), skipping fee lines.
  for (const line of all) {
    if (FEE_LABEL.test(line)) continue
    const marked = new RegExp(`(?:฿|THB|บาท)\\s*(${NUMBER})|(${NUMBER})\\s*(?:฿|THB|บาท)`, 'iu').exec(line)
    const value = money(marked?.[1] ?? marked?.[2])
    if (value) return value
  }
  return null
}

function findReference(all: string[]): string | null {
  for (let index = 0; index < all.length; index += 1) {
    const label = REFERENCE_LABEL.exec(all[index])
    if (!label) continue
    const rest = all[index].slice(label.index + label[0].length)
    for (const candidate of [rest, all[index + 1] ?? '']) {
      const token = /([A-Za-z0-9][A-Za-z0-9-]{5,39})/u.exec(candidate.replace(/^[\s:：#.]+/u, ''))?.[1]
      if (token && /\d/.test(token) && !/^\d{1,2}:\d{2}/.test(token)) return token.replace(/-+$/u, '')
    }
  }
  return null
}

function thaiOrEnglishMonth(value: string): number | null {
  const cleaned = value.replace(/\s+/gu, '')
  for (const [pattern, month] of THAI_MONTHS) if (pattern.test(cleaned)) return month
  const english = ENGLISH_MONTHS.indexOf(cleaned.slice(0, 3).toLowerCase())
  return english >= 0 ? english + 1 : null
}

function validDate(year: number, month: number, day: number): boolean {
  const probe = new Date(Date.UTC(year, month - 1, day))
  return year >= 2000 && year <= 2200 && probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day
}

function findDate(all: string[]): { date: string | null; dateTime: string | null } {
  const text = all.join('\n')
  const namedPattern = /(\d{1,2})\s*([ก-๙.]{2,12}|[A-Za-z]{3,9})\.?\s*(\d{4}|\d{2})(?![\d])(?:\s*[-,]?\s*(?:เวลา\s*)?(\d{1,2})[:.](\d{2})(?::\d{2})?)?/gu
  const numericPattern = /(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})(?![\d])(?:\s*[-,]?\s*(?:เวลา\s*)?(\d{1,2})[:.](\d{2})(?::\d{2})?)?/gu
  let parts: { day: number; month: number; year: number; hour?: string; minute?: string } | null = null
  for (const named of text.matchAll(namedPattern)) {
    const month = thaiOrEnglishMonth(named[2])
    const year = gregorianYear(named[3])
    if (month && year && validDate(year, month, Number(named[1]))) { parts = { day: Number(named[1]), month, year, hour: named[4], minute: named[5] }; break }
  }
  if (!parts) {
    for (const numeric of text.matchAll(numericPattern)) {
      const year = gregorianYear(numeric[3])
      if (year && validDate(year, Number(numeric[2]), Number(numeric[1]))) { parts = { day: Number(numeric[1]), month: Number(numeric[2]), year, hour: numeric[4], minute: numeric[5] }; break }
    }
  }
  if (!parts || !validDate(parts.year, parts.month, parts.day)) return { date: null, dateTime: null }
  const date = `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`
  if (parts.hour === undefined) {
    // Time on its own line (some slips print "14:05 น." separately).
    const time = /(?:^|\s)(\d{1,2}):(\d{2})(?::\d{2})?\s*(?:น\.)?(?:\s|$)/mu.exec(text)
    if (time) parts = { ...parts, hour: time[1], minute: time[2] }
  }
  if (parts.hour === undefined || parts.minute === undefined) return { date, dateTime: null }
  const hour = Number(parts.hour)
  const minute = Number(parts.minute)
  if (hour > 23 || minute > 59) return { date, dateTime: null }
  return { date, dateTime: `${date}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+07:00` }
}

function isAccountLike(value: string): boolean {
  return /^[xX*•\d\s-]{4,}$/u.test(value) || /^(?:x+|\*+)[\dxX*-]+$/iu.test(value)
}

function cleanName(value: string | undefined): string | null {
  const cleaned = value?.replace(/\s+/gu, ' ').trim()
  if (!cleaned || cleaned.length < 2 || isAccountLike(cleaned) || AMOUNT_LABEL.test(cleaned) || /\d{1,3}(?:,\d{3})*\.\d{2}/u.test(cleaned)) return null
  return cleaned.slice(0, 120)
}

function findAfterLabel(all: string[], label: RegExp): { name: string | null; account: string | null } {
  for (let index = 0; index < all.length; index += 1) {
    const match = label.exec(all[index])
    if (!match) continue
    const following = [match[1], all[index + 1], all[index + 2], all[index + 3]].filter((value): value is string => Boolean(value?.trim()))
    let name: string | null = null
    let account: string | null = null
    for (const candidate of following) {
      if (PAYEE_LABEL.test(candidate) || PAYER_LABEL.test(candidate) || AMOUNT_LABEL.test(candidate) || REFERENCE_LABEL.test(candidate)) break
      if (!account && isAccountLike(candidate.replace(/\s/gu, ''))) {
        const digits = candidate.replace(/\D/gu, '')
        if (digits.length >= 4) account = digits.slice(-4)
        continue
      }
      if (!name) name = cleanName(candidate)
    }
    return { name, account }
  }
  return { name: null, account: null }
}

// The slip names two banks: the one that paid and the one that received. Only
// what comes before "ไปยัง" can say which app the slip is from, plus a brand
// line that stands alone (some apps print theirs at the bottom).
const BRAND_LINE = /^(?:scb(?:\s*easy)?|truemoney(?:\s*wallet)?|true\s*money(?:\s*wallet)?)$/iu
function slipSource(all: string[]): { source: SlipSource; bank: string | null } {
  const payee = all.findIndex(line => PAYEE_LABEL.test(line))
  const amount = all.findIndex((line, index) => index > payee && AMOUNT_LABEL.test(line))
  const text = payee < 0 ? all.join('\n') : [
    ...all.slice(0, payee),
    // Below the payee block, i.e. after the amount: a footer, not the receiver.
    ...(amount < 0 ? [] : all.slice(amount).filter(line => BRAND_LINE.test(line.trim()))),
  ].join('\n')
  if (/truemoney|true\s*money|ทรูมันนี่|ทรูมันนี/iu.test(text)) return { source: 'truemoney_slip', bank: 'TrueMoney' }
  if (/\bSCB\b|scb\s*easy|ไทยพาณิชย์/iu.test(text)) return { source: 'scb_easy_slip', bank: 'SCB' }
  return { source: 'bank_slip', bank: null }
}

// Returns null when the text does not look like a completed slip at all.
export function parseSlipText(rawText: string): ParsedSlip | null {
  const all = lines(rawText)
  const text = all.join('\n')
  // A failed or declined transfer screen is not a slip; the gate then drops it.
  if (!SUCCESS.test(text) || looksFailed(text)) return null
  const amount = findAmount(all)
  if (!amount) return null
  const { source, bank } = slipSource(all)
  const reference = findReference(all)
  const { date, dateTime } = findDate(all)
  const payee = findAfterLabel(all, PAYEE_LABEL)
  const payer = findAfterLabel(all, PAYER_LABEL)
  return {
    source,
    bank,
    amount,
    direction: 'debit',
    merchant: payee.name,
    accountLast4: payer.account,
    transactionReference: reference,
    transactionDate: date,
    transactionDateTime: dateTime,
    // A reference or an exact time keeps the dedupe identity strong, so a slip sent
    // again (automation + manual run) collapses into the same Inbox row.
    complete: Boolean(reference || dateTime),
  }
}
