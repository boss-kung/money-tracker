/* Statement import: pure parsing rules behind App.openStatementImport.
 *
 * Input is the text of a bank or card e-statement PDF, read on the device by
 * pdf.js and rebuilt into layout lines by itemsToLines (columns joined by two
 * or more spaces). Nothing here touches the network or the app state.
 *
 *   detect(lines)  -> which bank/card company printed it
 *   parse(lines)   -> { source, kind, accounts:[{ key, last4, rows, check }] }
 *
 * Deposit accounts (bank, e-wallet): SCB and KBank print money in and money
 * out in ONE column, so the direction of a row comes from its running balance
 * (previous balance ± amount = new balance). The same rule proves that no row
 * was skipped. Card statements: one section per card (UOB and AEON put several
 * cards in one file); credits are marked CR, a minus sign, or by wording
 * (CardX's minus is a soft hyphen that text extraction drops), and the section
 * is checked against the totals printed in the statement.
 *
 * Row sign convention, from the wallet's point of view:
 *   flow > 0  money in (deposit) / credit to a card (payment, refund, cashback)
 *   flow < 0  money out (withdrawal) / a charge on a card
 */
;(function (root, factory) {
  const api = factory()
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  if (root) root.MTStatementImport = api
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict'

  const round2 = n => Math.round((Number(n) || 0) * 100) / 100
  const pad = n => String(n).padStart(2, '0')
  const EPS = 0.005

  // ── 1. pdf.js text items → layout lines ─────────────────────────────────
  // items: [{ str, x, y, w, h, page }] in PDF user space (y grows upwards).
  function itemsToLines(items) {
    const rows = []
    const sorted = (items || [])
      .filter(it => it && typeof it.str === 'string' && it.str.trim())
      .slice()
      .sort((a, b) => (a.page - b.page) || (b.y - a.y) || (a.x - b.x))
    for (const it of sorted) {
      const tol = Math.max(2, Math.min(Number(it.h) || 8, 12) * 0.45)
      let row = rows.length ? rows[rows.length - 1] : null
      if (!row || row.page !== it.page || Math.abs(row.y - it.y) > tol) {
        row = { page: it.page, y: it.y, items: [] }
        rows.push(row)
      }
      row.items.push(it)
    }
    return rows.map(r => {
      let out = ''
      let end = null
      for (const it of r.items.slice().sort((a, b) => a.x - b.x)) {
        if (end !== null) {
          const gap = it.x - end
          const charW = it.w && it.str.length ? it.w / it.str.length : (Number(it.h) || 8) * 0.5
          out += gap > Math.max(3, charW * 1.2) ? '  ' : (gap > charW * 0.25 ? ' ' : '')
        }
        out += it.str
        end = it.x + (Number(it.w) || 0)
      }
      return out.replace(/[­​]/g, '').replace(/\s+$/, '')
    })
  }

  // ── 2. Dates and money ──────────────────────────────────────────────────
  const MONTHS = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 }
  const TH_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม']
  const TH_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.']
  const CURRENCIES = new Set(['USD', 'EUR', 'JPY', 'GBP', 'SGD', 'HKD', 'CNY', 'RMB', 'AUD', 'NZD', 'KRW', 'TWD', 'CHF', 'MYR', 'VND', 'IDR', 'PHP', 'INR', 'CAD', 'AED', 'LAK', 'MMK', 'KHR', 'SEK', 'NOK', 'DKK'])

  // Two-digit years: Gregorian 20yy below 60, Buddhist 25yy from 60 (Krungsri prints 69 for 2026).
  function fullYear(y) {
    const n = Number(y)
    if (!Number.isFinite(n)) return NaN
    if (n >= 2400) return n - 543
    if (n >= 1900) return n
    if (n >= 60) return 2500 + n - 543
    return 2000 + n
  }
  function isoDate(y, m, d) {
    const yy = fullYear(y)
    const mm = Number(m)
    const dd = Number(d)
    if (!(yy > 1990 && yy < 2200 && mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31)) return ''
    const dt = new Date(Date.UTC(yy, mm - 1, dd))
    if (dt.getUTCMonth() !== mm - 1) return ''
    return `${yy}-${pad(mm)}-${pad(dd)}`
  }

  // A date at the start of a string: dd/mm/yy(yy), dd-mm-yy(yy), dd/mm, dd MMM.
  const LEAD_DATE = /^\s*(\d{1,2})([/-])(\d{1,2})(?:\2(\d{2}|\d{4}))?(?=\s|$)|^\s*(\d{1,2})\s+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(?=\s|$)/i
  function readLeadDate(text) {
    const m = LEAD_DATE.exec(text)
    if (!m) return null
    if (m[5]) return { day: Number(m[5]), month: MONTHS[m[6].toUpperCase()], year: null, length: m[0].length }
    const day = Number(m[1])
    const month = Number(m[3])
    if (!(day >= 1 && day <= 31 && month >= 1 && month <= 12)) return null
    return { day, month, year: m[4] ? fullYear(m[4]) : null, length: m[0].length }
  }
  function resolveDate(d, ref) {
    if (!d) return ''
    let year = d.year
    if (!year) {
      const [ry, rm] = String(ref || '').split('-').map(Number)
      if (!ry) return ''
      year = d.month > rm + 1 ? ry - 1 : (rm === 12 && d.month === 1 ? ry + 1 : ry)
    }
    return isoDate(year, d.month, d.day)
  }

  // Every full date written anywhere in the text, in reading order.
  function fullDatesIn(text) {
    const out = []
    const s = String(text || '')
    let m
    const num = /(?<![\d/.-])(\d{1,2})\s?([/-])\s?(\d{1,2})\s?\2\s?(\d{4}|\d{2})(?![\d/])/g
    while ((m = num.exec(s))) { const v = isoDate(m[4], m[3], m[1]); if (v) out.push({ at: m.index, v }) }
    const en = /(?<!\d)(\d{1,2})\s+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*\s+(\d{4})/gi
    while ((m = en.exec(s))) { const v = isoDate(m[3], MONTHS[m[2].slice(0, 3).toUpperCase()], m[1]); if (v) out.push({ at: m.index, v }) }
    const th = new RegExp(`(?<!\\d)(\\d{1,2})\\s+(${TH_MONTHS.join('|')})\\s+(\\d{4})`, 'g')
    while ((m = th.exec(s))) { const v = isoDate(m[3], TH_MONTHS.indexOf(m[2]) + 1, m[1]); if (v) out.push({ at: m.index, v }) }
    const thShort = new RegExp(`(?<!\\d)(\\d{1,2})\\s*(${TH_SHORT.map(x => x.replace(/\./g, '\\.')).join('|')})\\s*(\\d{4}|\\d{2})(?!\\d)`, 'g')
    while ((m = thShort.exec(s))) { const v = isoDate(m[3], TH_SHORT.indexOf(m[2]) + 1, m[1]); if (v) out.push({ at: m.index, v }) }
    return out.sort((a, b) => a.at - b.at).map(x => x.v)
  }

  // Money tokens: 1,234.56 / 0.01 / -1,200.50 / - 3,400.00 (two decimals only,
  // so points, counts and percentages are not read as money).
  const MONEY = /(^|[\s(])(-|−|–)?\s?((?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2})(?=$|[\s)])/g
  function moneyTokens(text) {
    const out = []
    const s = String(text || '')
    MONEY.lastIndex = 0
    let m
    while ((m = MONEY.exec(s))) {
      const start = m.index + m[1].length
      out.push({ value: Number(m[3].replace(/,/g, '')), neg: !!m[2], start, end: start + m[0].length - m[1].length })
    }
    return out
  }
  const lastMoney = text => { const t = moneyTokens(text); return t.length ? (t[t.length - 1].neg ? -1 : 1) * t[t.length - 1].value : null }
  const cleanText = s => String(s || '').replace(/\s{2,}/g, '  ').replace(/^[\s·:,-]+|[\s·:,-]+$/g, '').trim()

  // ── 3. Sources ──────────────────────────────────────────────────────────
  // Checked against the first lines only: SCB's rows mention KTC and TrueMoney.
  const SOURCES = [
    { id: 'scb', label: 'SCB', kind: 'deposit', test: /SIAM COMMERCIAL BANK|ธนาคารไทยพาณิชย์/i },
    { id: 'kbank', label: 'กสิกรไทย (K PLUS)', kind: 'deposit', test: /K PLUS|KASIKORN|กสิกรไทย/i },
    { id: 'kkp', label: 'KKP / Dime!', kind: 'deposit', test: /Statement of Deposit Account|Dime!|เกียรตินาคิน|KIATNAKIN/i },
    { id: 'truemoney', label: 'TrueMoney', kind: 'deposit', test: /debit_[a-z]+|im_[a-z_]+|TrueMoney|ทรูมันนี่/i },
    { id: 'ktc', label: 'KTC', kind: 'card', test: /KRUNGTHAI CARD|บัตรกรุงไทย/i },
    { id: 'cardx', label: 'CardX', kind: 'card', test: /Card ?X Co|CardX/i },
    { id: 'uob', label: 'UOB', kind: 'card', test: /\bUOB\b|\bTMRW\b/ },
    { id: 'krungsri', label: 'กรุงศรี', kind: 'card', test: /AYCAP|กรุงศรี|KRUNGSRI/i },
    { id: 'aeon', label: 'AEON', kind: 'card', test: /\bAEON\b/i },
  ]
  const CARD_OPENING = /PREVIOUS BALANCE|OPENING BALANCE|ยอดเรียกเก็บ(?:ของ)?รอบ(?:บัญชี)?ที่แล้ว/i
  const CARD_CLOSING = /SUB ?TOTAL|TOTAL BALANCE|Total Payment Due For Credit Card/i
  const DEPOSIT_OPENING = /ยอดยกมา|BALANCE BROUGHT FORWARD|OPENING BALANCE|ยอดเงินคงเหลือยกมา/i

  function detect(lines) {
    const head = (lines || []).slice(0, 45).join('\n')
    const hit = SOURCES.find(s => s.test.test(head))
    if (hit) return { id: hit.id, label: hit.label, kind: hit.kind }
    const all = (lines || []).join('\n')
    return { id: 'unknown', label: 'ไม่รู้จักผู้ออก', kind: CARD_OPENING.test(all) ? 'card' : 'deposit' }
  }

  // ── 4. Identifiers ──────────────────────────────────────────────────────
  const CARD_NO = /(\d{4})[\s-]*(\d{2})[X*x•]{2}[\s-]*[X*x•]{4}[\s-]*(\d{4})/
  const ACCOUNT_NO = /(?:เลขที่บัญชี|Account No)[^0-9\n]{0,30}((?:\d[\s-]?){8,14}\d)/i
  function cardKey(text) {
    const m = CARD_NO.exec(String(text || ''))
    return m ? { last4: m[3], first4: m[1] } : null
  }
  function accountLast4(lines) {
    for (const line of (lines || []).slice(0, 40)) {
      const m = ACCOUNT_NO.exec(line)
      if (m) { const digits = m[1].replace(/\D/g, ''); if (digits.length >= 8) return digits.slice(-4) }
    }
    return ''
  }
  function periodOf(lines) {
    for (const line of (lines || []).slice(0, 40)) {
      const m = /(\d{1,2}[/-]\d{1,2}[/-]\d{2,4})\s*-\s*(\d{1,2}[/-]\d{1,2}[/-]\d{2,4})/.exec(line)
      if (m) {
        const a = fullDatesIn(m[1])[0]
        const b = fullDatesIn(m[2])[0]
        if (a && b) return { from: a, to: b }
      }
    }
    return null
  }
  // Card statement date: the date beside a closing/statement-date label, else
  // the earliest full date in the header (the due date always comes after it).
  function cardStatementDate(lines) {
    const head = (lines || []).slice(0, 40)
    for (let i = 0; i < head.length; i++) {
      if (/CLOSING DATE|STATEMENT DATE|วัน(?:ที่)?สรุปยอด|Statement Closing/i.test(head[i])) {
        for (const j of [i, i + 1, i + 2, i + 3, i - 1]) {
          const d = j >= 0 && j < head.length ? fullDatesIn(head[j])[0] : ''
          if (d) return d
        }
      }
    }
    // No label (AEON): the statement date is printed first, the due date after it.
    for (const line of head) {
      if (moneyTokens(line).length) continue
      const d = fullDatesIn(line)[0]
      if (d) return d
    }
    return ''
  }

  // Every money amount printed in the document, for total checks.
  function printedAmounts(lines) {
    const set = new Set()
    for (const line of lines || []) for (const t of moneyTokens(line)) set.add(Math.round(t.value * 100))
    return set
  }

  // ── 5. Deposit accounts ─────────────────────────────────────────────────
  const CONTINUATION_SKIP = /NOTE\s*:|Page\s*\d|หน้าที่|ยอดยก|END OF|รวม(?:ถอน|ฝาก)|Date\s+Time|วันที่\s+(?:เวลา|รายการ)|Balance|ยอดเงินคงเหลือ|หมายเหตุ|Remark/i

  function pickAmountBalance(tokens, prev) {
    // Known previous balance: amount i, balance j>i with prev ± amount = balance.
    if (prev !== null) {
      for (let j = 1; j < tokens.length; j++) {
        for (let i = j - 1; i >= 0; i--) {
          const amt = tokens[i].value
          const bal = (tokens[j].neg ? -1 : 1) * tokens[j].value
          if (Math.abs(prev + amt - bal) < EPS) return { i, j, flow: round2(amt), balance: bal }
          if (Math.abs(prev - amt - bal) < EPS) return { i, j, flow: round2(-amt), balance: bal }
        }
      }
    }
    // Statements that print the balance before and after each row (TrueMoney).
    for (let i = 0; i < tokens.length; i++) {
      for (let j = i + 1; j < tokens.length; j++) {
        for (let k = j + 1; k < tokens.length; k++) {
          const amt = tokens[i].value
          const before = tokens[j].value
          const after = tokens[k].value
          if (Math.abs(before + amt - after) < EPS) return { i, j: k, skip: j, flow: round2(amt), balance: after }
          if (Math.abs(before - amt - after) < EPS) return { i, j: k, skip: j, flow: round2(-amt), balance: after }
        }
      }
    }
    return null
  }

  function parseDeposit(lines, source) {
    const period = periodOf(lines)
    const ref = period?.to || fullDatesIn(lines.slice(0, 40).join('\n'))[0] || ''
    let opening = null
    let prev = null
    const rows = []
    let last = null
    let unmatched = 0
    for (const raw of lines) {
      const line = String(raw || '')
      const lead = readLeadDate(line)
      if (DEPOSIT_OPENING.test(line)) {
        const v = lastMoney(line)
        if (v !== null && opening === null && !rows.length) { opening = v; prev = v }
        last = null
        continue
      }
      if (!lead) {
        // A short description line under the row (KBank, KKP wrap long text).
        if (last && !moneyTokens(line).length && /[A-Za-zก-๙]/.test(line) && line.trim().length < 60 && !CONTINUATION_SKIP.test(line)) {
          last.desc = cleanText(`${last.desc} ${line.trim()}`)
        }
        if (/NOTE\s*:/.test(line)) continue
        last = null
        continue
      }
      const date = resolveDate(lead, ref)
      if (period && date && (date < period.from || date > period.to)) { last = null; continue }
      let rest = line.slice(lead.length)
      const time = /^\s*(\d{1,2}:\d{2}(?::\d{2})?)/.exec(rest)
      if (time) rest = rest.slice(time[0].length)
      const tokens = moneyTokens(rest)
      if (!date || !tokens.length || !/[A-Za-zก-๙]/.test(rest)) { last = null; continue }
      const pick = pickAmountBalance(tokens, prev)
      let desc = rest
      const cut = []
      // Amount, balance and any "balance before" column all leave the description.
      cut.push(...tokens)
      for (const t of cut.sort((a, b) => b.start - a.start)) desc = `${desc.slice(0, t.start)} ${desc.slice(t.end)}`
      desc = cleanText(desc.replace(/DESC\s*:/g, ' ').replace(/(^|\s)X\d(?=\s)/g, ' '))
      const row = {
        date,
        time: time ? time[1] : '',
        desc,
        amount: pick ? Math.abs(pick.flow) : tokens[0].value,
        flow: pick ? pick.flow : null,
        balance: pick ? pick.balance : null,
        unsure: !pick,
      }
      if (pick) {
        if (opening === null && rows.every(r => r.unsure)) opening = round2(pick.balance - pick.flow)
        prev = pick.balance
      } else {
        unmatched++
        // Re-sync running balance from the trailing printed balance so a single
        // fee/garbled row does not cascade-fail every subsequent row in the statement.
        if (tokens.length >= 2) prev = tokens[tokens.length - 1].value
      }
      rows.push(row)
      last = row
    }
    const closing = prev
    const computed = opening === null ? null : round2(rows.reduce((t, r) => t + (r.flow || 0), opening))
    return {
      period,
      accounts: [{
        key: `${source.id}:${accountLast4(lines) || 'main'}`,
        last4: accountLast4(lines),
        kind: 'deposit',
        label: source.label,
        opening,
        closing,
        rows,
        check: {
          ok: unmatched === 0 && opening !== null && computed !== null && Math.abs(computed - closing) < EPS,
          computed,
          unmatched,
        },
      }],
    }
  }

  // ── 6. Card statements ──────────────────────────────────────────────────
  const CREDIT_WORDS = /PAYMENT\s*(?:RECEIVED|THANK|BY|VIA|-|—)|AUTO\s*PAYMENT|DIRECT\s*DEBIT\s*PAYMENT|รับชำระ|ชำระค่าบัตร|ชำระเงินผ่าน|CASH ?BACK|เงินคืน|REFUND|คืนเงิน|REVERSAL|CREDIT ADJ|ยกเลิก/i

  // Split the end of a card row into its THB amount, an optional foreign
  // amount and a CR marker; what is left in front is the description.
  function cardAmount(rest) {
    const tokens = moneyTokens(rest)
    if (!tokens.length) return null
    let cut = rest.length
    let thb = null
    let fx = null          // { currency, amount }
    let credit = false
    let currencyLast = false // "12.34 USD": the number before the code is the foreign amount
    for (let guard = 0; guard < 6; guard++) {
      const head = rest.slice(0, cut).replace(/\s+$/, '')
      const word = (/(\S+)$/.exec(head) || [])[1] || ''
      if (!word) break
      const wordStart = head.length - word.length
      if (/^CR$/i.test(word)) { credit = true; cut = wordStart; continue }
      if (CURRENCIES.has(word.toUpperCase())) {
        if (thb === null && !fx) { fx = { currency: word.toUpperCase(), amount: null }; currencyLast = true; cut = wordStart; continue }
        if (fx && !fx.currency) { fx.currency = word.toUpperCase(); cut = wordStart; continue }
        break
      }
      const tok = tokens.find(t => t.end === head.length)
      if (!tok) break
      if (currencyLast && fx.amount === null) fx.amount = tok.value
      else if (thb === null) thb = tok
      else if (!fx) fx = { currency: '', amount: tok.value, start: tok.start }
      else break
      cut = tok.start
    }
    if (!thb) return null
    if (fx && (!fx.currency || fx.amount === null)) {
      // A bare number in front of the amount is part of the description.
      if (!fx.currency && fx.start !== undefined) cut = thb.start
      fx = null
    }
    if (fx) delete fx.start
    return { thb: thb.value, neg: thb.neg, credit, fx, descEnd: cut }
  }

  function parseCard(lines, source) {
    const ref = cardStatementDate(lines) || fullDatesIn(lines.slice(0, 40).join('\n'))[0] || ''
    const printed = printedAmounts(lines)
    const docCards = [...new Set(lines.map(l => cardKey(l)?.last4).filter(Boolean))]
    const sections = []
    let cur = null
    let closed = null
    let pendingCard = null
    lines.forEach((raw, idx) => {
      const line = String(raw || '')
      const card = cardKey(line)
      const named = /TOTAL BALANCE\s*-\s*(.+)$/i.exec(line)
      if (named && (cur || closed) && !(cur || closed).product) (cur || closed).product = cleanText(named[1].replace(MONEY, ' '))
      if (CARD_OPENING.test(line)) {
        cur = { opening: lastMoney(line) ?? 0, rows: [], card: null, bbf: null, startIdx: idx, cardBefore: pendingCard }
        closed = null
        sections.push(cur)
        pendingCard = null
        return
      }
      if (card && !cur) pendingCard = card
      if (!cur) return
      if (card && !cur.card && !CARD_CLOSING.test(line)) cur.card = card
      if (/BALANCE BROUGHT FORWARD/i.test(line)) { cur.bbf = lastMoney(line); return }
      if (CARD_CLOSING.test(line)) {
        if (card) cur.card = card
        cur.closingLine = lastMoney(line)
        closed = cur
        cur = null
        return
      }
      const d1 = readLeadDate(line)
      if (!d1) return
      let rest = line.slice(d1.length)
      const d2 = readLeadDate(rest)
      if (d2) rest = rest.slice(d2.length)
      const amt = cardAmount(rest)
      if (!amt) return
      const desc = cleanText(rest.slice(0, amt.descEnd))
      if (!/[A-Za-zก-๙]/.test(desc)) return
      const credit = amt.credit || amt.neg || CREDIT_WORDS.test(desc)
      const inst = /(?:^|\s)(\d{1,3})\/(\d{1,3})(?=\s|$)/.exec(desc)
      const installment = inst && Number(inst[1]) >= 1 && Number(inst[1]) <= Number(inst[2]) && Number(inst[2]) <= 120
        ? { n: Number(inst[1]), of: Number(inst[2]) } : null
      cur.rows.push({
        // Banks disagree on column order (UOB: post, trans; KTC/AEON: trans,
        // post). Posting never comes before the purchase, so take the earlier.
        date: [resolveDate(d1, ref), d2 ? resolveDate(d2, ref) : ''].filter(Boolean).sort()[0] || '',
        postDate: [resolveDate(d1, ref), d2 ? resolveDate(d2, ref) : ''].filter(Boolean).sort().pop() || '',
        desc,
        amount: amt.thb,
        flow: credit ? round2(amt.thb) : round2(-amt.thb),
        credit,
        fx: amt.fx,
        installment,
        unsure: false,
      })
    })

    const accounts = sections
      .filter(s => s.rows.length || Math.abs(s.opening) > EPS)
      .map((s, i) => {
        const card = s.card || s.cardBefore || (docCards.length === 1 ? { last4: docCards[0] } : null)
        // Cards are written as debt: opening/closing are amounts owed.
        const owedAfter = round2(s.opening - s.rows.reduce((t, r) => t + r.flow, 0))
        const charges = round2(s.rows.filter(r => !r.credit).reduce((t, r) => t + r.amount, 0))
        const owedBeforeCharges = round2(s.opening - s.rows.filter(r => r.credit).reduce((t, r) => t + r.amount, 0))
        const has = v => printed.has(Math.round(Math.abs(v) * 100)) || (Math.abs(v) < EPS)
        // Statements print either the new balance, or new charges plus a
        // brought-forward balance (AEON, Krungsri).
        const ok = has(owedAfter) || (has(charges) && (s.bbf === null || Math.abs(s.bbf - owedBeforeCharges) < EPS))
        return {
          key: `${source.id}:${card?.last4 || `card${i + 1}`}`,
          last4: card?.last4 || '',
          kind: 'card',
          label: source.label,
          product: s.product || '',
          opening: s.opening,
          closing: owedAfter,
          rows: s.rows,
          check: { ok, computed: owedAfter, unmatched: 0 },
        }
      })
    return { statementDate: ref, accounts }
  }

  // Card names printed somewhere in the document, for wallet suggestions.
  const PRODUCT_HINTS = {
    krungsri: [[/เฟิร์สช้อยส์|เฟิร์สช้อย|FIRST ?CHOICE/i, 'Krungsri First Choice'], [/กรุงศรี\s*นาว|KRUNGSRI\s*NOW/i, 'Krungsri NOW']],
    kkp: [[/Dime!/i, 'Dime! Save']],
  }

  // ── 7. Entry point ──────────────────────────────────────────────────────
  function parse(lines) {
    const list = (lines || []).map(l => String(l ?? ''))
    const source = detect(list)
    const body = source.kind === 'card' ? parseCard(list, source) : parseDeposit(list, source)
    // AEON names each card on its payment slip: "Ref. No.1) 1234 - 56** - **** - 7890" then "รายละเอียด AEON ...".
    for (const acc of body.accounts) {
      for (const r of acc.rows) r.key = acc.key
      if (!acc.product && PRODUCT_HINTS[source.id]) {
        const text = list.join('\n')
        const hit = PRODUCT_HINTS[source.id].find(([re]) => re.test(text))
        if (hit) acc.product = hit[1]
      }
      if (!acc.last4 || acc.product) continue
      for (let i = 0; i < list.length; i++) {
        if (cardKey(list[i])?.last4 !== acc.last4) continue
        const name = /รายละเอียด\s*(.+)$/.exec(list[i + 1] || '')
        if (name) { acc.product = cleanText(name[1]); break }
      }
    }
    const dates = body.accounts.flatMap(a => a.rows.map(r => r.date)).filter(Boolean).sort()
    return {
      source: source.id,
      sourceLabel: source.label,
      kind: source.kind,
      period: body.period || (dates.length ? { from: dates[0], to: body.statementDate && body.statementDate > dates[dates.length - 1] ? body.statementDate : dates[dates.length - 1] } : null),
      statementDate: body.statementDate || body.period?.to || '',
      accounts: body.accounts,
    }
  }

  // ── 8. Planning: statement rows → app transactions ──────────────────────
  // Account holder first names, to spot transfers to the user's own accounts
  // at banks that were not imported ("รับโอนจาก BBL x1111 MR <name>").
  const TITLE = /(?:นางสาว|นาย|นาง|น\.ส\.|คุณ|MRS?\.?|MS\.?|MISS)\s*([ก-๙]{3,}|[A-Z][A-Za-z]{2,})/g
  function holderNames(lines) {
    const out = new Set()
    for (const line of (lines || []).slice(0, 30)) {
      if (moneyTokens(line).length > 1) continue
      TITLE.lastIndex = 0
      let m
      while ((m = TITLE.exec(line))) out.add(m[1].toUpperCase())
    }
    return [...out]
  }

  const SOURCE_WORDS = {
    scb: ['scb', 'ไทยพาณิชย์'], kbank: ['kbank', 'kplus', 'k plus', 'กสิกร'], kkp: ['kkp', 'dime', 'เกียรตินาคิน'],
    truemoney: ['truemoney', 'true money', 'ทรูมันนี่', 'true'], ktc: ['ktc', 'กรุงไทย'], cardx: ['cardx', 'card x'],
    uob: ['uob', 'tmrw'], krungsri: ['krungsri', 'กรุงศรี', 'first choice', 'firstchoice', 'เฟิร์สช้อยส์'], aeon: ['aeon', 'อิออน'],
  }
  const CASH_WALLET_TYPES = new Set(['bank', 'cash', 'ewallet', 'saving'])
  const PRODUCT_STOP = new Set(['card', 'credit', 'platinum', 'visa', 'the', 'save', 'บัตร', 'บัตรเครดิต'])

  // Best wallet for a statement account; '' when nothing fits clearly.
  function suggestWallet(account, wallets, saved = {}) {
    const list = (wallets || []).filter(w => w && !w.archived)
    const want = account.kind === 'card' ? w => w.type === 'credit' : w => CASH_WALLET_TYPES.has(w.type)
    if (saved[account.key] !== undefined && (saved[account.key] === '' || list.some(w => w.id === saved[account.key] && want(w)))) return saved[account.key]
    const source = String(account.key).split(':')[0]
    const words = (SOURCE_WORDS[source] || []).slice()
    const productWords = String(account.product || '').toLowerCase().split(/[^a-z0-9ก-๙]+/).filter(x => x.length > 2 && !PRODUCT_STOP.has(x))
    const scored = list.filter(want).map(w => {
      const hay = `${w.name || ''} ${w.issuer || ''} ${w.bank || ''} ${w.accountNumber || ''}`.toLowerCase()
      let score = 0
      if (account.last4 && hay.includes(account.last4)) score += 5
      if (words.some(x => hay.includes(x))) score += 3
      score += productWords.filter(x => hay.includes(x)).length * 2
      return { w, score }
    }).filter(x => x.score > 0).sort((a, b) => b.score - a.score)
    if (!scored.length) return ''
    if (scored[1] && scored[1].score === scored[0].score) return ''
    return scored[0].w.id
  }

  // "WWW.2C2P.COM*2C2P BOLT BANGKOK" → "BOLT"; "LINEPAY*LP_MCDONALD BANGKOK" → "MCDONALD".
  // Channel codes banks print before the description (SCB "ENET", "ECOM"...).
  const CHANNEL_CODES = /^(?:ENET|ECOM|ATM|ATS|CDM|BCMS|SIPI|SIPS|TELL|ORFT|IORSDT|X\d)\s+/i
  // "ENET รับโอนจาก BBL x1111 MR <name>" -> "รับโอนจาก BBL x1111": the bank and
  // account say who it is; the holder's name only makes the list long.
  function merchantFrom(desc) {
    let s = String(desc || '').replace(/\s{2,}/g, ' ').trim()
    while (CHANNEL_CODES.test(s)) s = s.replace(CHANNEL_CODES, '')
    s = s.replace(/^โอนเงิน\s+K PLUS\s+/i, '')
    const ref = /^(.*?(?:โอน|PromptPay|พร้อมเพย์).*?[xX*]\d{4})\b/.exec(s)
    if (ref) return ref[1].trim().slice(0, 60)
    s = s.replace(/^(?:จ่ายบิล|ชำระค่าสินค้า(?:และบริการ)?|ชำระเงิน)\s+/, '')
    s = s.replace(/\s*\((?:THAILAND|ประเทศไทย)\)/gi, '').replace(/^(?:บจก\.|บริษัท)\s*/, '')
    s = s.replace(/\s*(?:CO\.?,?\s*LTD\.?|COMPANY LIMITED|PUBLIC COMPANY LI\w*|PCL\.?|จำกัด(?:\s*\(มหาชน\))?)\s*$/i, '').trim()
    // "LINEPAY*SIZZLER": the part before * is usually the payment service, so
    // the shop is what follows. A reference code or a bare service word
    // ("Grab*A9UH3GWD", "GRAB*FOOD") keeps the brand in front.
    const star = /^((?:WWW\.)?[\w.]*?)\s?\*\s*(.*)$/i.exec(s)
    if (star && star[1]) {
      const brand = star[1].replace(/^WWW\./i, '').replace(/\.(?:COM|CO\.TH)$/i, '')
      const rest = star[2].replace(/^(?:2C2P|LP_|SHOPEE ?\*|SHOPEEP\*|SHOPEEPAY\*|OMISE\*|BEAM\*)\s*/i, '').replace(/^LP_/i, '')
        .replace(/\s+(?:BANGKOK|BKK|TH|THA|THAILAND)$/i, '').trim()
      // A code switches between letters and digits again and again ("A9UH3GWD9X").
      const switches = (rest.replace(/-/g, '').match(/\d+|[A-Z]+/gi) || []).length - 1
      if (!rest || (/^[A-Z0-9-]{8,}$/i.test(rest) && switches >= 4)) s = brand
      else if (/^(?:FOOD|RIDE|MART|EXPRESS|BIKE|TAXI|CAR|PAY|SHOP)$/i.test(rest)) s = `${brand} ${rest}`
      else s = rest
    }
    s = s.replace(/\s+(?:\d{3}\/\d{3})$/, '')
    s = s.replace(/\s+(?:BANGKOK|Bangkok|BKK|TH|THA|THAILAND|NONTHABURI|SAMUTPRAKAN|PATHUMTHANI)(?:\s+(?:TH|THA))?$/g, '').trim()
    s = s.replace(/^WWW\./i, '').replace(/\.(?:COM|CO\.TH)$/i, '')
    return s.slice(0, 60)
  }

  // Top-ups from a bank into an e-wallet, and plain transfer wording.
  const OWN_HINTS = /debit_[a-z]+|top ?up|เติมเงิน/i
  const TRANSFER_WORDS = /โอน|transfer|PROMPTPAY|พร้อมเพย์/i
  const normKey = s => String(s || '').toLowerCase().replace(/[^a-z0-9ก-๙]+/g, ' ').trim()
  // Paying a shop: never one leg of a move between the user's own accounts.
  const PURCHASE_WORDS = /ชำระค่าสินค้า|ค่าสินค้า|ซื้อสินค้า|ชำระบิล|จ่ายบิล|bill payment|purchase|\bPOS\b|\bEDC\b/i
  const PAYMENT_WORDS = /PAYMENT|ชำระ|ชำาระ|Payment received/i
  const daysBetween = (a, b) => Math.abs((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000)

  /**
   * Turn parsed statements into proposed transactions.
   * @param {object} p
   * @param {Array} p.statements   parse() results
   * @param {Object<string,string>} p.mapping  account key → wallet id ('' = skip)
   * @param {Array} p.wallets
   * @param {Array} p.transactions existing app transactions
   * @param {(text:string, type:string)=>string} [p.inferCategory]
   * @param {Array<string>} [p.ownerNames]  account holder first names
   * @param {Array<string>} [p.notTransfers]  import keys of outflows the user said are not transfers
   */
  // Flags that keep a row unticked until the user decides.
  const BLOCKING = ['imported', 'duplicate', 'own_account', 'unsure', 'no_wallet', 'payment_source', 'installment_plan']
  const FLAG_LABELS = {
    imported: 'นำเข้าแล้ว',
    duplicate: 'อาจซ้ำกับที่บันทึกไว้',
    own_account: 'อาจเป็นบัญชีของคุณเอง',
    maybe_transfer: 'อาจเป็นการโอน',
    unsure: 'อ่านไม่ชัด',
    no_wallet: 'ยังไม่ได้เลือกกระเป๋า',
    payment_source: 'เลือกบัญชีที่ใช้จ่าย',
    card_credit: 'ลดหนี้บัตร ไม่นับเป็นรายรับ',
    installment_plan: 'มีแผนผ่อนในแอปแล้ว',
  }

  // "โอนไป ABC x1234" -> '1234': the other account a transfer row names.
  function accountRef(desc) {
    const text = String(desc || '')
    if (!TRANSFER_WORDS.test(text)) return ''
    const m = text.match(/[xX*](\d{4})\b/)
    return m ? m[1] : ''
  }

  function buildPlan({ statements = [], mapping = {}, wallets = [], transactions = [], inferCategory = null, ownerNames = [], accountHints = {}, notTransfers = [] } = {}) {
    const walletById = new Map((wallets || []).map(w => [w.id, w]))
    const rows = []
    for (const st of statements) {
      for (const acc of st.accounts || []) {
        const walletId = mapping[acc.key] || ''
        acc.rows.forEach((r, i) => rows.push({ ...r, idx: i, accountKey: acc.key, accountKind: acc.kind, source: String(acc.key).split(':')[0], last4: acc.last4 || '', walletId }))
      }
    }
    // Stable import keys: the same row imported twice is recognised.
    const seen = new Map()
    for (const r of rows) {
      const base = `${r.accountKey}|${r.date}|${round2(r.flow ?? r.amount)}|${normKey(r.desc).slice(0, 40)}`
      const n = (seen.get(base) || 0) + 1
      seen.set(base, n)
      r.importKey = `${base}|${n}`
    }
    const live = rows.filter(r => r.walletId && walletById.has(r.walletId) && !r.unsure && r.date)
    const used = new Set()
    const items = []

    const ownerRe = ownerNames.length ? new RegExp(ownerNames.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'i') : null
    // Does the text itself say both rows are one move between the user's accounts?
    const names = (row, other) => {
      const ref = accountRef(row.desc)
      return !!ref && (ref === other.last4 || accountHints[ref] === other.walletId)
    }
    const provenPair = (o, i) => names(o, i) || names(i, o) ||
      [o, i].some(r => (ownerRe && ownerRe.test(r.desc)) || OWN_HINTS.test(r.desc)) ||
      (o.date === i.date && TRANSFER_WORDS.test(o.desc))
    const split = new Set(notTransfers)

    // 8a. One outflow <-> one inflow on another wallet: same amount, within 3 days.
    // Two deposit accounts with the same amount can be a coincidence: a shop
    // payment is never paired, and a pair the text does not prove is flagged.
    const outs = live.filter(r => r.flow < 0 && r.accountKind === 'deposit').sort((a, b) => a.date.localeCompare(b.date))
    const ins = live.filter(r => r.flow > 0 && (r.accountKind === 'deposit' || PAYMENT_WORDS.test(r.desc)))
    for (const o of outs) {
      const match = ins
        .filter(i => !used.has(i) && i.walletId !== o.walletId && !(i.accountKind === 'deposit' && (split.has(o.importKey) || PURCHASE_WORDS.test(o.desc))) && Math.abs(i.amount - o.amount) < EPS && daysBetween(i.date, o.date) <= 3)
        .sort((a, b) => provenPair(o, b) - provenPair(o, a) || daysBetween(a.date, o.date) - daysBetween(b.date, o.date) || (b.accountKind === 'card') - (a.accountKind === 'card'))[0]
      if (!match) continue
      used.add(o); used.add(match)
      const toCard = walletById.get(match.walletId)?.type === 'credit'
      items.push({ type: toCard ? 'cc_payment' : 'transfer', rows: [o, match], walletId: o.walletId, toWalletId: match.walletId, amount: match.amount, date: o.date, desc: o.desc, flags: match.accountKind === 'deposit' && !provenPair(o, match) ? ['maybe_transfer'] : [] })
    }
    // 8b. One bank payment covering several cards of one issuer (AEON).
    const cardCredits = live.filter(r => !used.has(r) && r.accountKind === 'card' && r.flow > 0 && PAYMENT_WORDS.test(r.desc))
    for (const o of outs.filter(r => !used.has(r))) {
      const near = cardCredits.filter(c => !used.has(c) && daysBetween(c.date, o.date) <= 3)
      const bySource = new Map()
      near.forEach(c => bySource.set(c.source, [...(bySource.get(c.source) || []), c]))
      let hit = null
      for (const group of bySource.values()) {
        const g = group.slice(0, 8)
        for (let mask = 3; mask < (1 << g.length) && !hit; mask++) {
          if ((mask & (mask - 1)) === 0) continue
          const pick = g.filter((_, k) => mask & (1 << k))
          if (Math.abs(pick.reduce((t, c) => t + c.amount, 0) - o.amount) < EPS) hit = pick
        }
        if (hit) break
      }
      if (!hit) continue
      used.add(o)
      hit.forEach(c => {
        used.add(c)
        items.push({ type: 'cc_payment', rows: [o, c], walletId: o.walletId, toWalletId: c.walletId, amount: c.amount, date: o.date, desc: o.desc, splitOf: o.amount })
      })
    }
    // 8c. Everything else stands on its own.
    const ownLast4 = new Set(statements.flatMap(s => (s.accounts || []).map(a => a.last4)).filter(Boolean))
    for (const r of rows) {
      if (used.has(r)) continue
      const flags = []
      let type
      if (r.accountKind === 'card') {
        if (r.flow < 0) type = 'expense'
        else if (PAYMENT_WORDS.test(r.desc)) { type = 'cc_payment'; flags.push('payment_source') }
        else { type = 'income'; flags.push('card_credit') }
      } else {
        // An account the user already linked to a wallet: a transfer.
        const ref = accountRef(r.desc)
        const linked = ref && accountHints[ref] && accountHints[ref] !== r.walletId && walletById.has(accountHints[ref]) ? accountHints[ref] : ''
        if (linked && r.walletId) {
          const out = r.flow < 0
          const toCard = out && walletById.get(linked)?.type === 'credit'
          items.push({ type: toCard ? 'cc_payment' : 'transfer', rows: [r], walletId: out ? r.walletId : linked, toWalletId: out ? linked : r.walletId, amount: r.amount, date: r.date, desc: r.desc, flags: [], linkedRef: ref })
          continue
        }
        type = r.flow < 0 ? 'expense' : 'income'
        const mentionsOwn = (ownerRe && ownerRe.test(r.desc)) || OWN_HINTS.test(r.desc) ||
          (TRANSFER_WORDS.test(r.desc) && [...ownLast4].some(l4 => new RegExp(`[xX]${l4}\\b`).test(r.desc)))
        if (mentionsOwn) flags.push('own_account')
      }
      if (r.unsure) flags.push('unsure')
      if (!r.walletId) flags.push('no_wallet')
      const item = { type, rows: [r], walletId: r.walletId, amount: r.amount, date: r.date, desc: r.desc, flags }
      if (type === 'cc_payment') { item.toWalletId = r.walletId; item.walletId = '' }
      items.push(item)
    }

    // 8d. Merchant, category, duplicates, default selection.
    const existing = (transactions || []).filter(t => t && t.date)
    const importedKeys = new Set(existing.flatMap(t => [t.importKey, ...(Array.isArray(t.importKeys) ? t.importKeys : [])]).filter(Boolean))
    const planWallets = new Set(existing.filter(t => t.isInstallment || t.installmentGroupId).map(t => t.walletId))
    const history = new Map()
    existing.slice().sort((a, b) => String(a.date).localeCompare(String(b.date))).forEach(t => {
      if (t.categoryId && t.merchant && (t.type === 'expense' || t.type === 'income')) history.set(`${t.type}|${normKey(t.merchant)}`, t.categoryId)
    })
    let n = 0
    for (const it of items) {
      it.id = `imp${++n}`
      it.flags = it.flags || []
      it.importKey = it.rows[it.rows.length === 2 && it.type === 'cc_payment' ? 1 : 0].importKey
      it.sourceKeys = it.rows.map(r => r.importKey)
      it.fx = it.rows.find(r => r.fx)?.fx || null
      it.installment = it.rows.find(r => r.installment)?.installment || null
      if (it.type === 'expense' || it.type === 'income') {
        it.merchant = merchantFrom(it.desc)
        it.categoryId = history.get(`${it.type}|${normKey(it.merchant)}`) || (typeof inferCategory === 'function' ? inferCategory(`${it.merchant} ${it.desc}`, it.type) : '') || (it.type === 'income' ? 'other_income' : 'other_expense')
      }
      // A monthly instalment row duplicates a plan the app already posts.
      if (it.installment && it.type === 'expense' && planWallets.has(it.walletId)) it.flags.push('installment_plan')
      if (it.sourceKeys.some(k => importedKeys.has(k))) it.flags.push('imported')
      else {
        const dup = existing.find(t => {
          if (Math.abs(Number(t.amount || 0) - it.amount) >= EPS || daysBetween(String(t.date).slice(0, 10), it.date) > 2) return false
          if (it.type === 'transfer' || it.type === 'cc_payment') return (t.type === 'transfer' || t.type === 'cc_payment') && t.toWalletId === it.toWalletId && (!it.walletId || t.walletId === it.walletId)
          return t.type === it.type && t.walletId === it.walletId
        })
        if (dup) { it.flags.push('duplicate'); it.duplicateOf = dup.id }
      }
      it.selected = isSelectable(it) && !it.flags.some(f => BLOCKING.includes(f))
    }
    items.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id, 'en', { numeric: true }))
    return { items, rows }
  }

  // A row can be saved once both ends of it are real wallets.
  function isSelectable(it) {
    if (!it || !(it.amount > 0) || !it.date) return false
    if (it.type === 'transfer' || it.type === 'cc_payment') return !!(it.walletId && it.toWalletId && it.walletId !== it.toWalletId)
    return !!it.walletId
  }

  // Cash each saved transaction moves, per wallet and date (signed: + raises
  // the wallet's balance, a card's balance is negative while it is owed).
  function walletDeltas(txs) {
    const out = []
    for (const t of txs || []) {
      const amt = round2(t.amount)
      if (!(amt > 0) || !t.date) continue
      if (t.type === 'expense') out.push({ walletId: t.walletId, date: t.date, amount: -amt })
      else if (t.type === 'income') out.push({ walletId: t.walletId, date: t.date, amount: amt })
      else if (t.type === 'transfer' || t.type === 'cc_payment') {
        out.push({ walletId: t.walletId, date: t.date, amount: -amt })
        out.push({ walletId: t.toWalletId, date: t.date, amount: amt })
      }
    }
    return out.filter(d => d.walletId)
  }

  function adjustmentRows(wallet) {
    const rows = wallet?.type === 'credit' ? wallet.ccBilling?.balanceAdjustments : wallet?.balanceAdjustments
    return Array.isArray(rows) ? rows : []
  }

  /**
   * A balance adjustment says "on this date the wallet really held X". Rows
   * imported on or before such a date would move X, so each later adjustment
   * absorbs what was added since the one before it and today's balance stays.
   * @returns {Array<{walletId, kind, rowId, before, after}>}
   */
  function keepAdjustments({ wallets = [], deltas = [], skipRowIds = [] } = {}) {
    const skip = new Set(skipRowIds)
    const byWallet = new Map()
    for (const d of deltas) byWallet.set(d.walletId, [...(byWallet.get(d.walletId) || []), d])
    const changes = []
    for (const w of wallets) {
      const ds = byWallet.get(w.id)
      if (!ds || !ds.length) continue
      const first = ds.reduce((m, d) => (d.date < m ? d.date : m), ds[0].date)
      const rows = adjustmentRows(w)
        .filter(r => r && r.id && !skip.has(r.id) && /^\d{4}-\d{2}-\d{2}$/.test(r.date) && r.date >= first)
        .map((r, i) => ({ r, i }))
        .sort((a, b) => a.r.date.localeCompare(b.r.date) || a.i - b.i)
      let prev = ''
      for (const { r } of rows) {
        const moved = round2(ds.filter(d => d.date > prev && d.date <= r.date).reduce((t, d) => t + d.amount, 0))
        if (prev !== r.date) prev = r.date
        if (!moved) continue
        changes.push({ walletId: w.id, kind: w.type === 'credit' ? 'credit' : 'cash', rowId: r.id, before: round2(r.amount), after: round2(Number(r.amount || 0) - moved) })
      }
    }
    return changes
  }

  function setAdjustmentAmounts(wallets, changes, field) {
    const byId = new Map((wallets || []).map(w => [w.id, w]))
    for (const c of changes || []) {
      const row = adjustmentRows(byId.get(c.walletId)).find(r => r?.id === c.rowId)
      if (row) row.amount = c[field]
    }
  }
  const applyKeep = (wallets, changes) => setAdjustmentAmounts(wallets, changes, 'after')
  // Undo by subtracting the exact delta each change applied so out-of-order undos
  // on the duplicate-review screen never clobber another row's adjustment.
  const revertKeep = (wallets, changes) => {
    const byId = new Map((wallets || []).map(w => [w.id, w]))
    for (const c of (changes || []).slice().reverse()) {
      const row = adjustmentRows(byId.get(c.walletId)).find(r => r?.id === c.rowId)
      if (!row) continue
      const delta = round2(Number(c.after || 0) - Number(c.before || 0))
      row.amount = round2(Number(row.amount || 0) - delta)
    }
  }

  /**
   * What each mapped wallet held when its statement closed, for the closing
   * check. Only statements whose own totals add up are trusted; a wallet fed
   * by several accounts is used only when they all close on the same day.
   * Card values are the amount owed (positive), like the reconcile screen.
   */
  function closingTargets(statements, mapping = {}) {
    const byWallet = new Map()
    for (const st of statements || []) {
      for (const acc of st.accounts || []) {
        const walletId = mapping[acc.key]
        const date = acc.kind === 'card' ? (st.statementDate || st.period?.to) : (st.period?.to || st.statementDate)
        if (!walletId) continue
        const entry = byWallet.get(walletId) || { walletId, kind: acc.kind, dates: new Set(), value: 0, ok: true, keys: [] }
        entry.dates.add(date || '')
        entry.value = round2(entry.value + Number(acc.closing || 0))
        entry.ok = entry.ok && !!acc.check?.ok && Number.isFinite(Number(acc.closing)) && acc.closing !== null && acc.closing !== undefined
        entry.keys.push(acc.key)
        byWallet.set(walletId, entry)
      }
    }
    return [...byWallet.values()]
      .filter(e => e.ok && e.dates.size === 1 && /^\d{4}-\d{2}-\d{2}$/.test([...e.dates][0]))
      .map(e => ({ walletId: e.walletId, kind: e.kind, date: [...e.dates][0], value: e.value, keys: e.keys }))
  }

  // The fields App.saveTx writes for a new row, minus the add-sheet-only ones.
  // Money back on the card (cashback, refund) lowers the debt; it is not income.
  const isCardCredit = it => it?.type === 'income' && (it.flags || []).includes('card_credit')

  function toTransaction(it, { id, createdAt, createdSequence, today }) {
    const base = {
      id,
      type: it.type,
      amount: round2(it.amount),
      walletId: it.walletId,
      date: it.date,
      createdAt,
      createdSequence,
      scheduled: it.date > today,
      importSource: 'statement',
      importKey: it.importKey,
      importKeys: (it.sourceKeys || [it.importKey]).filter(Boolean),
    }
    if (it.type === 'transfer' || it.type === 'cc_payment') {
      return { ...base, toWalletId: it.toWalletId, note: it.note || cleanText(it.desc).slice(0, 80) }
    }
    const fxNote = it.fx ? `${it.fx.currency} ${it.fx.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}` : ''
    const inst = it.installment ? `ผ่อนงวด ${it.installment.n}/${it.installment.of}` : ''
    return {
      ...base,
      categoryId: it.categoryId || undefined,
      ...(isCardCredit(it) ? { incomeTreatment: 'card_credit' } : {}),
      merchant: it.merchant || '',
      channel: '',
      note: [cleanText(it.desc).slice(0, 80), fxNote, inst].filter(Boolean).join(' · '),
      isRecurring: false,
      isInstallment: false,
      rewardRuleIds: [],
      rewardIncludePoints: true,
      rewardIncludeCashback: true,
      sharedExpense: null,
    }
  }

  return {
    itemsToLines, detect, parse, moneyTokens, readLeadDate, resolveDate, fullDatesIn, fullYear, cardAmount,
    holderNames, suggestWallet, merchantFrom, accountRef, buildPlan, isSelectable, isCardCredit, toTransaction,
    walletDeltas, keepAdjustments, applyKeep, revertKeep, closingTargets, BLOCKING, FLAG_LABELS, SOURCES,
  }
})
