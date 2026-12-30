/* ================================================================
   loans_v2.js — ระบบให้ยืมเงิน (Loan Ledger)
   เงินที่ให้ยืมไม่นับเป็นรายจ่าย แต่กระทบยอดกระเป๋า
   ================================================================ */
;(function () {
  'use strict'

  // ── helpers ──────────────────────────────────────────────────
  function genId() {
    return 'loan_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36)
  }
  function genRepId() {
    return 'rep_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36)
  }
  function today() {
    return (typeof getTODAY === 'function' ? getTODAY() : new Date().toISOString().slice(0, 10))
  }
  const Ledger = globalThis.MTLedger || (typeof require === 'function' ? require('./ledger.js') : null)
  const SafeRender = globalThis.MTSafeRender || (typeof require === 'function' ? require('./safe_render.js') : null)
  const esc = SafeRender.escapeHtml
  const jsArg = SafeRender.jsArg
  function fmt(n) {
    if (typeof moneyFmt === 'function') return moneyFmt(n)
    if (typeof Calc !== 'undefined' && Calc.fmt) return Calc.fmt(n)
    return '฿' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  }
  function fmtDate(d) {
    if (!d) return ''
    try {
      const [y, m, day] = d.split('-').map(Number)
      const months = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.']
      return `${day} ${months[m - 1]} ${y + 543}`
    } catch (_) { return d }
  }
  function isOverdue(loan) {
    if (!loan.dueDate || LoanStore.isSettled(loan)) return false
    return today() > loan.dueDate
  }
  function isDueSoon(loan) {
    if (!loan.dueDate || LoanStore.isSettled(loan)) return false
    const diff = (new Date(loan.dueDate) - new Date(today())) / 86400000
    return diff >= 0 && diff <= 7
  }

  // ── LoanStore — data layer ────────────────────────────────────
  const LoanStore = {
    getAll() { return (typeof S !== 'undefined' ? S.loans : null) || [] },

    getById(id) { return LoanStore.getAll().find(l => l.id === id) || null },

    remaining(loan) {
      return Ledger.getLoanContractRemaining(loan, today())
    },

    isSettled(loan) {
      return Ledger.isDatedActivityPosted(loan, today()) && Number(loan?.amount || 0) > 0 && LoanStore.remaining(loan) <= 0
    },

    totalOutstanding() {
      return LoanStore.getAll()
        .filter(l => Ledger.isDatedActivityPosted(l, today()) && !LoanStore.isSettled(l))
        .reduce((s, l) => s + LoanStore.remaining(l), 0)
    },

    outstanding() {
      return LoanStore.getAll().filter(l => !LoanStore.isSettled(l))
    },

    settled() {
      return LoanStore.getAll().filter(l => LoanStore.isSettled(l))
    },

    _commit() {
      // persist owns reconciliation and snapshots through State Commit.
      if (typeof persist === 'function') return persist('loan')
      if (typeof App !== 'undefined' && typeof App.recalculateWalletBalances === 'function') {
        App.recalculateWalletBalances({ save:false, recordSnapshot:true })
      }
    },

    create(data) {
      const date = data.date || today()
      const amount = Number(data.amount)
      if (!Number.isFinite(amount) || !(amount > 0)) return { error:'INVALID_AMOUNT' }
      if (date > today()) return { error:'FUTURE_DATE' }
      if (data.dueDate && data.dueDate < date) return { error:'DUE_BEFORE_LOAN' }
      const loan = {
        id: genId(),
        borrowerName: String(data.borrowerName || '').trim(),
        borrowerContact: String(data.borrowerContact || '').trim(),
        amount,
        walletId: data.walletId || '',
        date,
        dueDate: data.dueDate || '',
        note: String(data.note || '').trim(),
        status: 'outstanding',
        repayments: [],
        createdAt: new Date().toISOString(),
      }
      if (typeof S !== 'undefined') {
        S.loans = [loan, ...(S.loans || [])]
        LoanStore._commit()
      }
      return loan
    },

    update(id, data) {
      if (typeof S === 'undefined') return { error:'NO_STATE' }
      const idx = (S.loans || []).findIndex(l => l.id === id)
      if (idx < 0) return { error:'NOT_FOUND' }
      const old = S.loans[idx]
      const nextDate = data.date || old.date || today()
      const nextDueDate = data.dueDate !== undefined ? data.dueDate : (old.dueDate || '')
      const nextAmount = data.amount !== undefined ? Number(data.amount) : Number(old.amount)
      if (!Number.isFinite(nextAmount) || !(nextAmount > 0)) return { error:'INVALID_AMOUNT' }
      if (nextDate > today()) return { error:'FUTURE_DATE' }
      if (nextDueDate && nextDueDate < nextDate) return { error:'DUE_BEFORE_LOAN' }
      if ((old.repayments || []).some(repayment => String(repayment.date || '') < nextDate)) return { error:'LOAN_DATE_AFTER_REPAYMENT' }
      const paid = (old.repayments || []).reduce((sum, repayment) => sum + Math.max(0, Number(repayment.amount || 0)), 0)
      if (nextAmount + 0.005 < paid) return { error:'AMOUNT_BELOW_REPAID', paid }
      const next = {
        ...old,
        ...data,
        amount: nextAmount,
        borrowerName: data.borrowerName !== undefined ? String(data.borrowerName || '').trim() : old.borrowerName,
        borrowerContact: data.borrowerContact !== undefined ? String(data.borrowerContact || '').trim() : old.borrowerContact,
        note: data.note !== undefined ? String(data.note || '').trim() : old.note,
        date: nextDate,
        dueDate: nextDueDate,
        id,
        repayments: old.repayments,
      }
      next.status = LoanStore.isSettled(next) ? 'settled' : 'outstanding'
      S.loans[idx] = next
      LoanStore._commit()
      return { loan:next }
    },

    delete(id) {
      if (typeof S === 'undefined') return
      const loan = LoanStore.getById(id)
      if (!loan) return
      S.loans = (S.loans || []).filter(l => l.id !== id)
      LoanStore._commit()
    },

    addRepayment(loanId, data) {
      if (typeof S === 'undefined') return null
      const loan = LoanStore.getById(loanId)
      if (!loan) return null
      const rep = {
        id: genRepId(),
        date: data.date || today(),
        amount: Number(data.amount) || 0,
        walletId: data.walletId || loan.walletId || '',
        note: String(data.note || '').trim(),
      }
      const validation = Ledger.validateLoanRepayment(loan, rep, today())
      if (!validation.ok) return { error:validation.code, remaining:validation.remaining }
      loan.repayments = [...(loan.repayments || []), rep]
      if (LoanStore.remaining(loan) <= 0) loan.status = 'settled'
      else loan.status = 'outstanding'
      LoanStore._commit()
      return rep
    },

    deleteRepayment(loanId, repId) {
      if (typeof S === 'undefined') return
      const loan = LoanStore.getById(loanId)
      if (!loan) return
      const rep = (loan.repayments || []).find(r => r.id === repId)
      if (!rep) return
      loan.repayments = loan.repayments.filter(r => r.id !== repId)
      loan.status = LoanStore.isSettled(loan) ? 'settled' : 'outstanding'
      LoanStore._commit()
    },
  }

  window.LoanStore = LoanStore

  // Loan principal and repayments are part of the Ledger input. The Ledger Module
  // reads S.loans directly, so this file no longer changes balance behaviour by
  // monkey-patching App methods or depending on script load order.

  // ── UI ────────────────────────────────────────────────────────

  // draft state for the loan form
  let _draft = null
  let _repDraft = null
  let _editLoanId = null

  // ── Calm Minimal loans (atlas "ให้ยืมเงิน" / "รายละเอียดการให้ยืม" /
  // "บันทึกการให้ยืม" / "รับคืน") ───────────────────────────────────
  // Rows are initial · name · ยืม/นัดคืน · meter · ค้าง; the row opens the
  // detail. Forms are sheets on the same ids and drafts, so _loanSave and
  // _repaySave are unchanged apart from closing the sheet on success.

  function fmtShortCalm(d) {
    const full = fmtDate(d)
    const year = String(Number(String(today()).slice(0, 4)) + 543)
    return full.endsWith(' ' + year) ? full.slice(0, -year.length - 1) : full
  }
  function walletNameCalm(id) {
    const w = ((typeof S !== 'undefined' ? S.wallets : null) || []).find(x => x.id === id)
    return w ? w.name : '—'
  }
  function walletOptionsCalm(selectedId) {
    const wallets = (typeof S !== 'undefined' ? S.wallets : []) || []
    const spendable = new Set(['bank', 'cash', 'ewallet', 'saving'])
    return wallets
      .filter(w => w && !w.hiddenFromWalletList && (!w.archived || w.id === selectedId) && spendable.has(String(w.type || '').toLowerCase()))
      .map(w => `<option value="${esc(w.id)}"${w.id === selectedId ? ' selected' : ''}>${esc(w.name)}</option>`)
      .join('')
  }
  // Thai leading vowels (เ แ โ ใ ไ) are written before the consonant they
  // follow: "แก้ว" starts with ก, not แ (P3-7).
  function initialCalm(name) {
    const chars = Array.from(String(name || '').trim())
    const first = chars.find(ch => !/[\u0E40-\u0E44]/.test(ch)) || chars[0]
    return esc((first || '?').toUpperCase())
  }
  function loanBadgeCalm(loan) {
    if (LoanStore.isSettled(loan)) return '<span class="cm-badge income">ครบ</span>'
    if (isOverdue(loan)) return '<span class="cm-badge expense">เกินกำหนด</span>'
    if (isDueSoon(loan)) return '<span class="cm-badge amber">ใกล้นัดคืน</span>'
    return ''
  }

  function loanRowCalm(l) {
    const rem = LoanStore.remaining(l)
    const settled = LoanStore.isSettled(l)
    const paidPct = l.amount > 0 ? Math.min(100, Math.max(0, Math.round(((l.amount - rem) / l.amount) * 100))) : 100
    const sub = settled
      ? `${fmt(l.amount)} · คืน ${fmtShortCalm((l.repayments || []).map(r => r.date).sort().pop() || l.date)}`
      : `ยืม ${fmt(l.amount)} · ${l.dueDate ? `นัดคืน ${fmtShortCalm(l.dueDate)}` : fmtShortCalm(l.date)}`
    const badge = loanBadgeCalm(l)
    return `<div class="cm-row loan-row${settled ? ' is-done' : ''}" role="button" tabindex="0" data-loan-id="${esc(l.id)}" onclick="App.openLoanDetail(${jsArg(l.id)})">
      <span class="loan-initial" aria-hidden="true">${initialCalm(l.borrowerName)}</span>
      <div class="cm-row-main">
        <span class="cm-row-title">${esc(l.borrowerName)}</span>
        <span class="cm-row-sub">${esc(sub)}</span>
        ${badge && !settled ? `<span class="cm-row-badges">${badge}</span>` : ''}
        ${!settled && (l.repayments || []).length ? `<div class="cm-meter ok" role="progressbar" aria-label="คืนแล้ว" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${paidPct}"><i style="--v:${paidPct}%"></i></div>` : ''}
        ${settled ? `<span class="cm-row-badges">${badge}</span>` : ''}
      </div>
      ${settled ? '' : `<div class="cm-row-value loan-value"><b class="cm-num">${fmt(rem)}</b><span class="cm-caption">ค้าง</span></div>`}
      ${settled
        ? window.MTIcons.glyph('chevR', 18)
        // P1-18: one action on the row, like the home rows; the row itself opens the detail.
        : `<button type="button" class="cm-btn sm loan-row-repay" aria-label="รับคืนจาก${esc(l.borrowerName)}" onclick="event.stopPropagation();App.openRepaymentForm(${jsArg(l.id)}, { from: 'list' })">รับคืน</button>`}
    </div>`
  }

  function renderLoanListCalm() {
    const I = window.MTIcons
    const outstanding = LoanStore.outstanding().sort((a, b) => String(a.dueDate || '9999').localeCompare(String(b.dueDate || '9999')) || b.date.localeCompare(a.date))
    const settled = LoanStore.settled().sort((a, b) => b.date.localeCompare(a.date))
    const total = LoanStore.totalOutstanding()
    const people = new Set(outstanding.map(l => String(l.borrowerName || '').trim().toLowerCase())).size
    const head = `<div class="sub-header cm-subhead">
        <button type="button" class="btn-icon" aria-label="กลับ" onclick="App.closeSubScreen()">${I.glyph('chevL', 22)}</button>
        <h2>ให้ยืมเงิน</h2>
        <button type="button" class="btn-icon" aria-label="บันทึกการให้ยืม" onclick="App.openLoanForm()">${I.glyph('plus', 22)}</button>
      </div>`
    if (!outstanding.length && !settled.length) {
      return `${head}<div class="sub-scroll loan-calm"><div class="cm-empty">${I.tile('cash', { size: 'xl' })}<b>ยังไม่มีเงินที่ให้ยืมค้างอยู่</b><p>บันทึกตอนให้ใครยืม แอปจะหักจากกระเป๋าและเตือนเมื่อถึงวันนัดคืน</p><button type="button" class="cm-btn sm" onclick="App.openLoanForm()">${I.glyph('plus', 18)}บันทึกการให้ยืม</button></div></div>`
    }
    return `${head}<div class="sub-scroll loan-calm">
      <section class="loan-hero" aria-label="ยังค้างรับ">
        <span class="cm-caption">ยังค้างรับ</span>
        <div class="cm-hero">${fmt(total)}</div>
        <span class="cm-caption">${outstanding.length ? `${people} คน` : 'คืนครบทุกคนแล้ว'}</span>
      </section>
      ${outstanding.length ? `<div class="cm-card loan-list">${outstanding.map(loanRowCalm).join('')}</div>` : ''}
      ${settled.length ? `<div class="cm-label"><span>คืนครบแล้ว</span><span>${settled.length} รายการ</span></div><div class="cm-card loan-list">${settled.map(loanRowCalm).join('')}</div>` : ''}
    </div>`
  }

  function renderLoanDetailCalm(loan) {
    const I = window.MTIcons
    const rem = LoanStore.remaining(loan)
    const settled = LoanStore.isSettled(loan)
    const pct = loan.amount > 0 ? Math.min(100, Math.max(0, Math.round(((loan.amount - rem) / loan.amount) * 100))) : 100
    const reps = (loan.repayments || []).slice().sort((a, b) => b.date.localeCompare(a.date))
    const fact = (label, value) => value ? `<div class="loan-fact"><span>${label}</span><b>${esc(value)}</b></div>` : ''
    const repRows = reps.map(r => `<div class="cm-row loan-rep-row" role="button" tabindex="0" onclick="App._loanRepActionsCalm(${jsArg(loan.id)}, ${jsArg(r.id)})">
        <span class="loan-rep-ico" aria-hidden="true">${I.glyph('down', 18)}</span>
        <div class="cm-row-main"><span class="cm-row-title">รับคืน</span><span class="cm-row-sub">${esc([fmtShortCalm(r.date), r.walletId ? `เข้า ${walletNameCalm(r.walletId)}` : '', r.note].filter(Boolean).join(' · '))}</span></div>
        <b class="cm-num cm-in">+${fmt(r.amount)}</b>
      </div>`).join('')
    const badge = loanBadgeCalm(loan)
    return `<div class="sub-header cm-subhead">
        <button type="button" class="btn-icon" aria-label="กลับ" onclick="App.openLoansScreen()">${I.glyph('chevL', 22)}</button>
        <h2>${esc(loan.borrowerName)}</h2>
        <button type="button" class="btn-icon" aria-label="แก้ไข" onclick="App.openLoanForm(${jsArg(loan.id)})">${I.glyph('edit', 20)}</button>
      </div>
      <div class="sub-scroll loan-calm loan-detail-calm">
        <section class="loan-hero" aria-label="${settled ? 'คืนครบแล้ว' : 'ค้างรับ'}">
          <span class="cm-caption">${settled ? 'คืนครบแล้ว' : 'ค้างรับ'}${badge && !settled ? ` ${badge}` : ''}</span>
          <div class="cm-hero">${fmt(settled ? loan.amount : rem)}</div>
          <span class="cm-caption">${settled ? `ให้ยืม ${fmt(loan.amount)} · คืนครบแล้ว` : `จาก ${fmt(loan.amount)} · คืนแล้ว ${pct}%`}</span>
          ${typeof App !== 'undefined' && App._cmRing && window.MTMotion
            ? `<div class="loan-hero-ring">${App._cmRing(settled ? 100 : pct, { size: 64, stroke: 6, label: `${settled ? 100 : pct}%`, aria: `คืนแล้ว ${settled ? 100 : pct}%`, tone: settled ? 'income' : 'primary', key: `loan:${loan.id}:${pct}` })}</div>`
            : `<div class="cm-meter ok" role="progressbar" aria-label="คืนแล้ว" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><i style="--v:${pct}%"></i></div>`}
        </section>
        <div class="loan-facts">
          ${fact('ให้ยืมเมื่อ', fmtDate(loan.date))}
          ${fact('จากกระเป๋า', walletNameCalm(loan.walletId))}
          ${fact('นัดคืน', loan.dueDate ? fmtDate(loan.dueDate) : '')}
          ${fact('ติดต่อ', loan.borrowerContact)}
          ${fact('หมายเหตุ', loan.note)}
        </div>
        <div class="cm-label"><span>ประวัติการคืน</span>${reps.length ? `<span>${reps.length} ครั้ง</span>` : ''}</div>
        ${reps.length ? `<div class="cm-card loan-list">${repRows}</div>` : '<p class="cm-caption loan-rep-empty">ยังไม่มีรายการรับคืน</p>'}
        ${settled ? '' : `<div class="loan-detail-foot"><button type="button" class="cm-btn" onclick="App.openRepaymentForm(${jsArg(loan.id)})">บันทึกการรับคืน</button></div>`}
      </div>`
  }

  App._loanRepActionsCalm = function (loanId, repId) {
    const loan = LoanStore.getById(loanId)
    const rep = (loan?.repayments || []).find(r => r.id === repId)
    if (!rep) return
    App.openActionSheet({
      title: `รับคืน ${fmt(rep.amount)}`,
      sub: [fmtDate(rep.date), rep.walletId ? `เข้า ${walletNameCalm(rep.walletId)}` : ''].filter(Boolean).join(' · '),
      actions: [{ label: 'ลบรายการรับคืน', icon: 'trash', tone: 'text danger', run: () => App._loanDeleteRepayment(loanId, repId) }].filter(Boolean),
    })
  }

  function openLoanFormCalm() {
    const isEdit = !!_editLoanId
    const d = _draft
    const body = `<div class="loan-form-calm">
      <div class="form-group"><label class="form-label" for="loan-borrower-name">ผู้ยืม</label><input class="form-input" id="loan-borrower-name" type="text" placeholder="เช่น สมชาย, น้องบิ๊ก" value="${esc(d.borrowerName)}" maxlength="100" oninput="window._loanDraft('borrowerName',this.value)"></div>
      <div class="form-group"><label class="form-label" for="loan-borrower-contact">ช่องทางติดต่อ</label><input class="form-input" id="loan-borrower-contact" type="text" placeholder="เบอร์โทร / LINE ID (ไม่บังคับ)" value="${esc(d.borrowerContact)}" maxlength="100" oninput="window._loanDraft('borrowerContact',this.value)"></div>
      <div class="form-group"><label class="form-label" for="loan-amount">จำนวนเงิน</label><div class="loan-suffix"><input class="form-input" id="loan-amount" type="number" min="0" step="any" inputmode="decimal" placeholder="0.00" value="${esc(d.amount)}" oninput="window._loanDraft('amount',this.value)"><span>บาท</span></div></div>
      <div class="loan-pair">
        <div class="form-group"><label class="form-label" for="loan-wallet">จ่ายจาก</label><select class="form-input" id="loan-wallet" onchange="window._loanDraft('walletId',this.value)"><option value="">เลือกกระเป๋า</option>${walletOptionsCalm(d.walletId)}</select></div>
        <div class="form-group"><label class="form-label" for="loan-date">วันที่</label><input class="form-input" id="loan-date" type="date" max="${today()}" value="${esc(d.date)}" oninput="window._loanDraft('date',this.value)"></div>
      </div>
      <div class="form-group"><label class="form-label" for="loan-due-date">นัดคืน</label><input class="form-input" id="loan-due-date" type="date" value="${esc(d.dueDate)}" oninput="window._loanDraft('dueDate',this.value)"><span class="cm-hint">ไม่บังคับ แอปจะเตือนเมื่อใกล้ถึงวัน</span></div>
      <div class="form-group"><label class="form-label" for="loan-note">หมายเหตุ</label><input class="form-input" id="loan-note" type="text" placeholder="เช่น ค่าเช่า, ฉุกเฉิน" value="${esc(d.note)}" maxlength="200" oninput="window._loanDraft('note',this.value)"></div>
      ${isEdit ? `<button type="button" class="cm-btn text danger loan-form-delete" onclick="App.closeDynamicSheet('loan-form-sheet'); App._loanDeleteConfirm(${jsArg(_editLoanId)})">ลบรายการให้ยืม</button>` : ''}
    </div>`
    App.openDynamicSheet('loan-form-sheet', isEdit ? 'แก้ไขการให้ยืม' : 'บันทึกการให้ยืม', body, '<button type="button" class="cm-btn sm" onclick="App._loanSave()">บันทึก</button>')
    if (!isEdit) setTimeout(() => document.getElementById('loan-borrower-name')?.focus({ preventScroll: true }), 350)
  }

  App._repSetCalm = function (btn, amount) {
    const input = document.getElementById('rep-amount')
    if (input) input.value = String(amount)
    window._repDraft('amount', String(amount))
    btn?.parentElement?.querySelectorAll('.cm-chip').forEach(b => b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'))
  }

  function openRepaymentFormCalm(loan) {
    const d = _repDraft
    const rem = LoanStore.remaining(loan)
    const half = Math.round(rem / 2 * 100) / 100
    const chips = rem > 0 ? `<div class="cm-chips loan-rep-chips" role="group" aria-label="จำนวนที่รับคืน">
        <button type="button" class="cm-chip" aria-pressed="true" onclick="App._repSetCalm(this, ${rem})">ทั้งหมด ${fmt(rem)}</button>
        ${half > 0 && half < rem ? `<button type="button" class="cm-chip" aria-pressed="false" onclick="App._repSetCalm(this, ${half})">ครึ่งหนึ่ง ${fmt(half)}</button>` : ''}
      </div>` : ''
    const body = `<div class="loan-rep-calm">
      <p class="cm-caption loan-rep-sub">ค้าง ${fmt(rem)}</p>
      <label class="loan-rep-amount" for="rep-amount"><span class="cm-in" aria-hidden="true">+฿</span><input class="cm-in" id="rep-amount" type="number" min="0" step="any" inputmode="decimal" aria-label="จำนวนเงินที่รับคืน" value="${esc(d.amount)}" oninput="window._repDraft('amount',this.value); this.closest('.loan-rep-calm')?.querySelectorAll('.cm-chip').forEach(b => b.setAttribute('aria-pressed','false'))"></label>
      ${chips}
      <div class="loan-pair">
        <div class="form-group"><label class="form-label" for="rep-wallet">เข้ากระเป๋า</label><select class="form-input" id="rep-wallet" onchange="window._repDraft('walletId',this.value)"><option value="">เลือกกระเป๋า</option>${walletOptionsCalm(d.walletId)}</select></div>
        <div class="form-group"><label class="form-label" for="rep-date">วันที่</label><input class="form-input" id="rep-date" type="date" min="${esc(loan.date || '')}" max="${today()}" value="${esc(d.date)}" oninput="window._repDraft('date',this.value)"></div>
      </div>
      <div class="form-group"><label class="form-label" for="rep-note">หมายเหตุ</label><input class="form-input" id="rep-note" type="text" placeholder="ไม่บังคับ" value="${esc(d.note)}" maxlength="200" oninput="window._repDraft('note',this.value)"></div>
      <button type="button" class="cm-btn" onclick="App._repaySave()">บันทึกการรับคืน</button>
    </div>`
    App.openDynamicSheet('loan-repay-sheet', `รับคืนจาก${loan.borrowerName}`, body)
  }

  // ── List Screen ───────────────────────────────────────────────
  App.openLoansScreen = function () {
    App.openSubScreen(renderLoanListCalm())
  }

  // ── Detail Screen ─────────────────────────────────────────────
  App.openLoanDetail = function (id) {
    const loan = LoanStore.getById(id)
    if (!loan) return
    App.openSubScreen(renderLoanDetailCalm(loan))
  }

  // ── Loan Form ─────────────────────────────────────────────────
  App.openLoanForm = function (editId) {
    _editLoanId = editId || null
    const existing = editId ? LoanStore.getById(editId) : null
    _draft = existing ? {
      borrowerName: existing.borrowerName,
      borrowerContact: existing.borrowerContact || '',
      amount: String(existing.amount),
      walletId: existing.walletId,
      date: existing.date,
      dueDate: existing.dueDate || '',
      note: existing.note || '',
    } : {
      borrowerName: '',
      borrowerContact: '',
      amount: '',
      walletId: (typeof S !== 'undefined' && (S.wallets || []).find(w => !w.hiddenFromWalletList && !w.archived && ['bank','cash','ewallet','saving'].includes(String(w.type||'').toLowerCase())))?.id || '',
      date: today(),
      dueDate: '',
      note: '',
    }
    return openLoanFormCalm()
  }

  window._loanDraft = function (key, val) {
    if (_draft) _draft[key] = val
  }

  App._loanSave = function () {
    if (!_draft) return
    const name = (_draft.borrowerName || '').trim()
    const amount = parseFloat(_draft.amount)
    // Errors sit under the field (App._showFieldError) so they show inside the sheet.
    const fieldError = (id, msg) => App._showFieldError ? App._showFieldError(id, msg) : (typeof toast === 'function' && toast(msg, 'error'))
    if (!name) { fieldError('loan-borrower-name', 'กรุณากรอกชื่อคนยืม'); return }
    if (!amount || amount <= 0) { fieldError('loan-amount', 'กรุณากรอกจำนวนเงิน'); return }
    if (!_draft.walletId) { fieldError('loan-wallet', 'กรุณาเลือกกระเป๋า'); return }
    if ((_draft.date || today()) > today()) { if (typeof toast === 'function') toast('วันที่ให้ยืมต้องไม่เป็นวันในอนาคต', 'error'); return }
    if (_draft.dueDate && _draft.dueDate < (_draft.date || today())) { if (typeof toast === 'function') toast('วันนัดคืนต้องไม่ก่อนวันที่ให้ยืม', 'error'); return }
    if (_editLoanId) {
      const result = LoanStore.update(_editLoanId, { ..._draft, amount })
      if (result?.error === 'AMOUNT_BELOW_REPAID') { if (typeof toast === 'function') toast(`ยอดให้ยืมต้องไม่น้อยกว่ายอดที่รับคืนแล้ว ${fmt(result.paid)}`, 'error'); return }
      if (result?.error === 'LOAN_DATE_AFTER_REPAYMENT') { if (typeof toast === 'function') toast('วันที่ให้ยืมต้องไม่อยู่หลังรายการรับคืน', 'error'); return }
      if (result?.error) { if (typeof toast === 'function') toast('ข้อมูลวันที่ไม่ถูกต้อง', 'error'); return }
      if (typeof toast === 'function') toast('บันทึกแล้ว', 'success')
      App.closeDynamicSheet?.('loan-form-sheet')
      App.openLoanDetail(_editLoanId)
    } else {
      const loan = LoanStore.create({ ..._draft, amount })
      if (loan?.error) { if (typeof toast === 'function') toast('ข้อมูลวันที่ไม่ถูกต้อง', 'error'); return }
      if (typeof toast === 'function') toast('บันทึกการให้ยืมแล้ว', 'success')
      App.closeDynamicSheet?.('loan-form-sheet')
      App.openLoanDetail(loan.id)
    }
    _draft = null
    _editLoanId = null
    if (typeof S !== 'undefined' && S.page === 'plan') App.renderPlan?.()
  }

  App._loanDeleteConfirm = function (id) {
    const loan = LoanStore.getById(id)
    if (!loan) return
    App.showConfirm({
      title: 'ลบรายการให้ยืม',
      body: `ลบ "${loan.borrowerName}" ${fmt(loan.amount)} ออก?\nยอดจะถูกคืนกลับกระเป๋า`,
      danger: true,
      confirmLabel: 'ลบ',
      onConfirm() {
        LoanStore.delete(id)
        if (typeof toast === 'function') toast('ลบแล้ว', 'success')
        App.openLoansScreen()
        if (typeof S !== 'undefined' && S.page === 'plan') App.renderPlan?.()
      },
    })
  }

  // ── Repayment Form ────────────────────────────────────────────
  App.openRepaymentForm = function (loanId, opts = {}) {
    const loan = LoanStore.getById(loanId)
    if (!loan) return
    const rem = LoanStore.remaining(loan)
    _repDraft = {
      loanId,
      from: opts?.from === 'list' ? 'list' : 'detail',
      amount: String(rem > 0 ? rem : loan.amount),
      walletId: loan.walletId || '',
      date: today(),
      note: '',
    }
    return openRepaymentFormCalm(loan)
  }

  window._repDraft = function (key, val) {
    if (_repDraft) _repDraft[key] = val
  }

  App._repaySave = function () {
    if (!_repDraft) return
    const amount = parseFloat(_repDraft.amount)
    if (!amount || amount <= 0) { if (typeof toast === 'function') toast('กรุณากรอกจำนวนเงิน', 'error'); return }
    if (!_repDraft.walletId) { if (typeof toast === 'function') toast('กรุณาเลือกกระเป๋า', 'error'); return }
    const result = LoanStore.addRepayment(_repDraft.loanId, { ..._repDraft, amount })
    if (result?.error === 'OVERPAYMENT') { if (typeof toast === 'function') toast(`ยอดรับคืนเกินยอดคงค้าง ${fmt(result.remaining)}`, 'error'); return }
    if (result?.error === 'FUTURE_DATE') { if (typeof toast === 'function') toast('วันที่รับคืนต้องไม่เป็นวันในอนาคต', 'error'); return }
    if (result?.error === 'BEFORE_LOAN_DATE') { if (typeof toast === 'function') toast('วันที่รับคืนต้องไม่ก่อนวันที่ให้ยืม', 'error'); return }
    if (result?.error) { if (typeof toast === 'function') toast('บันทึกรายการรับคืนไม่ได้', 'error'); return }
    // Close first, so the toast sits at the bottom instead of above a closing sheet.
    App.closeDynamicSheet?.('loan-repay-sheet')
    if (typeof toast === 'function') toast('บันทึกการรับคืนแล้ว', 'success')
    // Started from the list row: stay on the list, where the row updates.
    if (_repDraft.from === 'list') App.openLoansScreen()
    else App.openLoanDetail(_repDraft.loanId)
    // Loan closed by this repayment: a milestone (spec §6.1 Confetti).
    const closed = LoanStore.getById?.(_repDraft.loanId)
    if (window.MTMotion && closed && LoanStore.isSettled(closed)) {
      requestAnimationFrame(() => {
        const anchor = document.querySelector('#sub-screen .loan-hero .cm-hero') || document.querySelector(`#sub-screen .loan-row[data-loan-id="${CSS.escape(String(closed.id))}"]`)
        if (anchor) window.MTMotion.confettiAt(anchor)
      })
    }
    _repDraft = null
    if (typeof S !== 'undefined' && S.page === 'plan') App.renderPlan?.()
  }

  App._loanDeleteRepayment = function (loanId, repId) {
    App.showConfirm({
      title: 'ลบรายการรับคืน',
      body: 'ลบรายการนี้ออก? ยอดกระเป๋าจะถูกปรับกลับ',
      danger: true,
      confirmLabel: 'ลบ',
      onConfirm() {
        LoanStore.deleteRepayment(loanId, repId)
        if (typeof toast === 'function') toast('ลบแล้ว', 'success')
        App.openLoanDetail(loanId)
      },
    })
  }

})()
