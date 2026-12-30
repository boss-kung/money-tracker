/* ============================================================
   Credit Accounts / Reward Ledger / More Menu Extensions
   Shared credit limits, reward accounts, reward recording, More page links
   ============================================================ */

/* ============================================================
   Credit accounts / reward ledger / More-menu extensions
   Shared credit limits, reward accounts, reward recording, More links
   ============================================================ */
;(function(){
  'use strict'

  // ── Shared micro-helpers ────────────────────────────────────
  const esc = MTSafeRender.escapeHtml
  const money = n => (typeof moneyFmt === 'function' ? moneyFmt(Number(n) || 0) : Calc.fmt(Number(n) || 0))
  const today = () => getTODAY()
  const walletById = App.utils.walletById
  const genId = () => (typeof Calc !== 'undefined' && Calc.genId) ? Calc.genId() : (Date.now().toString(36) + Math.random().toString(36).slice(2))
  const nowISO = () => new Date().toISOString()
  const notify = (msg, type = 'info') => { try { toast(msg, type) } catch { console.log(msg) } }

  const TRANSFERABLE_MONEY_TYPES = new Set(['bank', 'cash', 'ewallet', 'saving'])
  function isTransferableMoneyWallet(w) { return TRANSFERABLE_MONEY_TYPES.has(String(w?.type || '').toLowerCase()) }

  // Alias showToast → toast
  App.showToast = App.showToast || notify

  const TH_MONTHS_SHORT = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.']
  function thaiDate(dateStr) {
    const [y,m,d] = String(dateStr || '').split('-').map(Number)
    if (!y||!m||!d) return esc(dateStr || '-')
    return `${d} ${TH_MONTHS_SHORT[m-1]} ${String((y+543)%100).padStart(2,'0')}`
  }
  const KNOWN_ISSUERS = ['KTC','SCB','KBank','BBL','Krungsri','UOB','TTB','Citi','CIMB','GHB','KBTG','Amex']

  // ── State migration ────────────────────────────────────────
  function migrateToV5() {
    if (!Array.isArray(S.creditLimitGroups)) S.creditLimitGroups = []
    if (!Array.isArray(S.rewardAccounts))    S.rewardAccounts    = []
    if (!Array.isArray(S.rewardLedger))      S.rewardLedger      = []
    ;(S.wallets || []).filter(w => w.type === 'credit').forEach(w => {
      if (!('issuer' in w))             w.issuer            = ''
      if (!('creditLimitMode' in w))    w.creditLimitMode   = 'individual'
      if (!('creditLimitGroupId' in w)) w.creditLimitGroupId = null
      if (!('rewardAccountId' in w))    w.rewardAccountId   = null
      if (w.installmentLimitMode !== 'due') w.installmentLimitMode = 'full'
    })
    ;(S.wallets || []).filter(w => w.type === 'credit' && w.rewardAccountId).forEach(w => {
      const legacy = S.ccBenefits?.[w.id]?.pointsValue
      const avgPoints = Number(legacy?.avgPoints || 0)
      const avgBaht = Number(legacy?.avgBaht || 0)
      if (!(avgPoints > 0) || !(avgBaht > 0)) return
      const acct = (S.rewardAccounts || []).find(a => a.id === w.rewardAccountId)
      if (acct && !acct.pointsValue) {
        acct.pointsValue = {
          avgPoints: Math.round(avgPoints * 100) / 100,
          avgBaht: Math.round(avgBaht * 100) / 100,
        }
      }
    })
  }
  migrateToV5()

  // ── Persist extension ──────────────────────────────────────
  App._beforePersistV50 = function() {
    migrateToV5()
    if (typeof App.ensureUpcomingBillsState === 'function') App.ensureUpcomingBillsState()
  }

  // ── ═══════════════════════════════════════════════════════
  // CREDIT LIMIT HELPERS
  // ══════════════════════════════════════════════════════════

  App.getCreditLimitGroup = function(groupId) {
    return (S.creditLimitGroups || []).find(g => g.id === groupId) || null
  }

  App.getCreditCardsInLimitGroup = function(groupId) {
    return (S.wallets || []).filter(w => w.type === 'credit' && w.creditLimitGroupId === groupId)
  }

  // Committed-but-not-yet-posted installment debt for a card (or all cards).
  // When a user buys ฿12,000 in 12 installments, the credit limit is fully
  // committed from day 1 even though only ฿1,000/month flows through the
  // ledger. This uses the same rule as net worth (MTLedger): every future-dated
  // installment expense counts, whether or not it carries the scheduled flag,
  // so available credit and net worth never disagree.
  App._getUnpostedInstallmentDebt = function(walletId, throughDate) {
    return window.MTLedger.getCommittedInstallmentDebt({
      transactions:S.transactions || [],
      today:getTODAY(),
      walletId:walletId || '',
      amountForTx:tx => App._expectedLedgerAmountForTx(tx),
      throughDate:throughDate || '',
    })
  }

  // How a card's installment plans use its credit limit (debt and net worth
  // always count the full remaining plan; only the limit view changes):
  //   'full' (default) — the bank holds the whole remaining plan.
  //   'due'            — the bank holds only the installment billed in the
  //                      current statement cycle.
  App.getInstallmentLimitMode = function(card) {
    return card?.installmentLimitMode === 'due' ? 'due' : 'full'
  }

  // End date of the card's open statement cycle, or '' if it cannot be worked out.
  App._openCycleEndForCard = function(card) {
    if (!card || typeof CreditCardCycles === 'undefined' || typeof CreditCardCycles.getStatementPeriod !== 'function') return ''
    return CreditCardCycles.getStatementPeriod(card, getTODAY(), { includeOpen:true })?.end || ''
  }

  // Unposted installments that count against the limit under the card's mode.
  App.getInstallmentLimitHold = function(card) {
    if (!card || card.type !== 'credit') return 0
    if (App.getInstallmentLimitMode(card) === 'due') {
      const cycleEnd = App._openCycleEndForCard(card)
      // Without a cycle, count the next month of installments.
      let until = cycleEnd
      if (!until) {
        const d = new Date(getTODAY() + 'T00:00:00')
        d.setDate(d.getDate() + 31)
        until = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      }
      return App._getUnpostedInstallmentDebt(card.id, until)
    }
    return App._getUnpostedInstallmentDebt(card.id)
  }

  // Credit limit usage for one card = posted balance + the installments the
  // card's mode holds against the limit. Total debt (net worth, debt summaries)
  // uses the full committed amount instead, whatever the mode.
  App.getCreditUsageForCard = function(cardId) {
    const card = walletById(cardId)
    if (!card || card.type !== 'credit') return 0
    return creditDebtBalance(card) + App.getInstallmentLimitHold(card)
  }

  // Usage for an entire shared group
  App.getCreditUsageForLimitGroup = function(groupId) {
    return App.getCreditCardsInLimitGroup(groupId)
      .reduce((s, c) => s + App.getCreditUsageForCard(c.id), 0)
  }

  // Effective credit limit for a card
  App.getCreditLimitForCard = function(card) {
    if (!card || card.type !== 'credit') return 0
    if (card.creditLimitMode === 'shared' && card.creditLimitGroupId) {
      const g = App.getCreditLimitGroup(card.creditLimitGroupId)
      return g ? Number(g.limit || 0) : Number(card.limit || 0)
    }
    return Number(card.limit || 0)
  }

  // Available credit for a card
  App.getAvailableCreditForCard = function(card) {
    if (!card || card.type !== 'credit') return Infinity
    const limit = App.getCreditLimitForCard(card)
    if (!limit) return Infinity
    if (card.creditLimitMode === 'shared' && card.creditLimitGroupId) {
      const used = App.getCreditUsageForLimitGroup(card.creditLimitGroupId)
      return Math.max(0, limit - used)
    }
    const used = App.getCreditUsageForCard(card.id)
    return Math.max(0, limit - used)
  }

  // ── ═══════════════════════════════════════════════════════
  // REWARD ACCOUNT HELPERS
  // ══════════════════════════════════════════════════════════

  App.getRewardAccountForCard = function(cardId) {
    const card = walletById(cardId)
    if (!card || !card.rewardAccountId) return null
    return (S.rewardAccounts || []).find(a => a.id === card.rewardAccountId) || null
  }

  App.getRewardAccountBalance = function(accountId) {
    const acct = (S.rewardAccounts || []).find(a => a.id === accountId)
    if (!acct) return 0
    const opening = Number(acct.openingBalance || 0)
    const net = (S.rewardLedger || [])
      .filter(r => r.accountId === accountId)
      .reduce((s, r) => {
        const pts = Number(r.points || 0)
        if (r.type === 'points_earned' || r.type === 'points_adjustment') return s + pts
        if (r.type === 'points_redeemed') return s - pts
        return s
      }, 0)
    return Math.max(0, opening + net)
  }

  App.getLinkedCardsForAccount = function(accountId) {
    return (S.wallets || []).filter(w => w.type === 'credit' && w.rewardAccountId === accountId)
  }

  // Check whether this statement already has a recorded reward entry
  function statementRewardRecorded(statementId) {
    return (S.rewardLedger || []).some(r =>
      r.statementId === statementId &&
      (r.type === 'cashback_received' || r.type === 'points_earned' || r.type === 'cashback_statement_credit' || r.type === 'history_only')
    )
  }

  // ── ═══════════════════════════════════════════════════════
  // Credit-limit-aware transaction validation
  // ══════════════════════════════════════════════════════════

  App._normalizeInstallmentCount = function(value, min = 1) {
    const raw = typeof value === 'string' ? value.trim() : value
    if (raw === '' || raw === null || raw === undefined) return null
    const count = Number(raw)
    return Number.isSafeInteger(count) && count >= min && count <= 600 ? count : null
  }

  App._isSafeMoneyAmount = function(value) {
    if (typeof Calc !== 'undefined' && typeof Calc.isSafeMoneyAmount === 'function') return Calc.isSafeMoneyAmount(value)
    const number = Number(value)
    const cents = Math.round(number * 100)
    return Number.isFinite(number) && Number.isSafeInteger(cents)
  }

  App.validateTransactionDraft = function(tx, opts = {}) {
    const { isEdit = false, editingTxId } = opts
    const amt = Number(tx.amount || 0)
    if (!tx.type) return 'ไม่พบประเภทรายการ'
    if (!App._isSafeMoneyAmount(amt) || !amt || amt <= 0) return 'กรุณาระบุจำนวนเงินที่ถูกต้องและไม่เกินขอบเขตที่รองรับ'
    if (!tx.walletId) return 'กรุณาเลือกกระเป๋าเงิน'
    const w = walletById(tx.walletId)
    if (!w) return 'ไม่พบกระเป๋าเงินที่เลือก'
    const _mErr = _fieldTooLong(tx.merchant, FIELD_MAX.merchant, 'ชื่อร้าน')
    if (_mErr) return _mErr
    const _nErr = _fieldTooLong(tx.note, FIELD_MAX.note, 'หมายเหตุ')
    if (_nErr) return _nErr
    if (tx.type === 'expense' && tx.isInstallment && App._normalizeInstallmentCount(tx.installmentMonths, 2) === null) {
      return 'กรุณาระบุจำนวนงวดเป็นจำนวนเต็มอย่างน้อย 2 งวด'
    }

    // For edits, simulate effective balance by reverting the original transaction
    const origTx = isEdit && editingTxId ? (S.transactions || []).find(t => t.id === editingTxId) : null
    // Today's Ledger balance as if the row being edited did not exist. The old
    // hand-written reversal ignored the row's posting state, personal share
    // and income/transfer sides; the Ledger already knows all of them.
    function effectiveBalance(walletId) {
      return App.getAvailableCashBalance(walletId, { excludeTxId: origTx?.id || '' })
    }

    if (tx.type === 'transfer') {
      if (!tx.toWalletId) return 'กรุณาเลือกกระเป๋าปลายทาง'
      if (tx.toWalletId === tx.walletId) return 'กระเป๋าต้นทางและปลายทางต้องไม่เหมือนกัน'
      const to = walletById(tx.toWalletId)
      if (!to) return 'ไม่พบกระเป๋าปลายทาง'
      if (!isTransferableMoneyWallet(w) || !isTransferableMoneyWallet(to)) return 'โอนเงินได้เฉพาะกระเป๋าเงินสด/ธนาคาร/e-wallet/ออมทรัพย์ หากเป็นทอง คริปโต หรือเงินต่างประเทศ ให้ใช้เมนูซื้อ/ขาย/ปรับจำนวนแทน'
      if (effectiveBalance(tx.walletId) < amt) return 'ยอดเงินในกระเป๋าต้นทางไม่เพียงพอ'
    } else if (tx.type === 'expense') {
      if (!tx.categoryId) return 'กรุณาเลือกหมวดหมู่รายจ่าย'
      if (w.type !== 'credit' && w.type !== 'bnpl' && effectiveBalance(tx.walletId) < amt) return 'ยอดเงินในกระเป๋าไม่เพียงพอ'
      if (w.type === 'credit') {
        const limit = App.getCreditLimitForCard(w)
        if (limit > 0) {
          const origAmt = (origTx && origTx.walletId === tx.walletId && origTx.type === 'expense') ? Number(origTx.amount || 0) : 0
          const available = App.getAvailableCreditForCard(w) + origAmt
          if (amt > available) {
            const modeLabel = (w.creditLimitMode === 'shared' && w.creditLimitGroupId) ? '(วงเงินร่วม)' : ''
            return `วงเงินบัตรคงเหลือ ${money(Math.max(0, available))} ${modeLabel} ไม่พอสำหรับ ${money(amt)}`
          }
        }
      }
      if (w.type === 'bnpl') {
        const rawBNPLInstallments = tx.bnplInstallments
        const hasBNPLInstallments = rawBNPLInstallments !== null
          && rawBNPLInstallments !== undefined
          && String(rawBNPLInstallments).trim() !== ''
          && Number(rawBNPLInstallments) !== 0
        if (hasBNPLInstallments && App._normalizeInstallmentCount(rawBNPLInstallments, 2) === null) {
          return 'กรุณาระบุจำนวนงวด BNPL เป็นจำนวนเต็มอย่างน้อย 2 งวด หรือเลือกไม่แบ่ง'
        }
        const limit = Number(w.creditLimit || 0)
        if (limit > 0) {
          // effectiveBalance already reverts the original expense once when
          // this is an edit. Adding origAmt again double-counts the credit.
          const available = limit + effectiveBalance(tx.walletId)
          if (amt > available) return `วงเงิน BNPL คงเหลือ ${money(Math.max(0, available))} ไม่พอสำหรับ ${money(amt)}`
        }
      }
    } else if (tx.type === 'income') {
      if (!tx.categoryId) return 'กรุณาเลือกหมวดหมู่รายรับ'
    }
    return null
  }

  // ── ═══════════════════════════════════════════════════════
  // UPDATED openWalletForm — adds CC fields
  // ══════════════════════════════════════════════════════════

  const WF_TYPE_ICONS = { bank: 'bank', cash: 'cash', ewallet: 'ewallet', credit: 'card', bnpl: 'installment', gold: 'gold', fcd: 'fcd' }
  App.openWalletForm = function(walletId) {
    S.editingWalletId = walletId
    const w = walletId ? (S.wallets || []).find(x => x.id === walletId) : null
    if (w?.hiddenFromWalletList) {
      notify('กระเป๋านี้ถูกซ่อนจากหน้ากระเป๋าแล้ว', 'info')
      return
    }
    const keepLegacyBNPL = w?.type === 'bnpl'
    const TYPES  = [['bank','ธนาคาร'],['cash','เงินสด'],['ewallet','E-Wallet'],['credit','บัตรเครดิต'],['bnpl','BNPL'],['gold','ทอง'],['fcd','FCD']]
      .filter(([value]) => BNPL_FEATURE_ENABLED || value !== 'bnpl' || keepLegacyBNPL)
    const walletFormTypes = new Set(TYPES.map(([value]) => value))
    const type   = walletFormTypes.has(w?.type) ? w.type : 'bank'
    const isCC   = type === 'credit'
    const isBNPL = type === 'bnpl'
    const isInv  = ['gold','fcd'].includes(type)
    // Calm Minimal (spec §3, wallet form): same ids and handlers, Calm cards,
    // an icon type grid and no emoji. Flag-off keeps the legacy markup.
    const formSection = (id, title, body, extraStyle = '') => `<section id="${id}" class="cm-card wf-section"${extraStyle ? ` style="${extraStyle}"` : ''}><h3 class="wf-section-title">${title}</h3><div>${body}</div></section>`

    const creditLimitMode = w?.creditLimitMode || 'individual'
    const installmentLimitMode = w?.installmentLimitMode === 'due' ? 'due' : 'full'
    const issuer          = w?.issuer || ''
    const rewardAcctId    = w?.rewardAccountId || ''
    const selectedGroupId = w?.creditLimitGroupId || ''

    const groups   = S.creditLimitGroups || []
    const accounts = S.rewardAccounts    || []

    // Group options
    const groupOpts = groups.map(g => {
      const used  = App.getCreditUsageForLimitGroup(g.id)
      const avail = Math.max(0, g.limit - used)
      return `<option value="${esc(g.id)}"${selectedGroupId===g.id?' selected':''}>${esc(g.name)} (คงเหลือ ${money(avail)})</option>`
    }).join('') + `<option value="new">+ สร้างกลุ่มวงเงินใหม่</option>`

    // Reward account options
    const acctOpts = `<option value="">ไม่มีบัญชีคะแนน</option>` +
      accounts.map(a => {
        const bal = App.getRewardAccountBalance(a.id)
        return `<option value="${esc(a.id)}"${rewardAcctId===a.id?' selected':''}>${esc(a.name)} (${bal.toLocaleString('en-US')} คะแนน)</option>`
      }).join('') +
      `<option value="new">+ สร้างบัญชีคะแนนใหม่</option>`

    // Same-issuer suggestion
    let issuerSuggestion = ''
    if (issuer) {
      const sameIssuerCards = (S.wallets||[]).filter(x => x.id !== walletId && x.type === 'credit' && x.issuer && x.issuer.toLowerCase() === issuer.toLowerCase())
      if (sameIssuerCards.length > 0 && creditLimitMode !== 'shared') {
        const names = sameIssuerCards.map(c => esc(c.name)).join(', ')
        issuerSuggestion = `<div class="form-hint v5-issuer-hint">พบบัตรจากผู้ออกบัตรเดียวกัน: ${names} — ลองเลือก "ใช้วงเงินร่วม"</div>`
      }
    }

    const ccExtraHtml = `
      <div id="wf-cc-extra">
        ${formSection('wf-cc-billing-acc', 'วงเงินและรอบบิล', `
          <div class="form-group">
            <label class="form-label">ผู้ออกบัตร / ธนาคาร</label>
            <input class="form-input" id="wf-issuer" list="wf-issuer-list" value="${esc(issuer)}" placeholder="เช่น KTC, SCB, KBank" oninput="App._onWfIssuerChange()">
            <datalist id="wf-issuer-list">${KNOWN_ISSUERS.map(i=>`<option value="${i}">`).join('')}</datalist>
            <div id="wf-issuer-hint">${issuerSuggestion}</div>
          </div>
          <div class="form-group">
            <label class="form-label">ประเภทวงเงิน</label>
            <div class="v5-limit-mode-tabs" id="wf-credit-limit-mode-tabs">
              <button type="button" class="v5-lm-tab${creditLimitMode==='individual'?' active':''}" onclick="App._selectCreditLimitMode('individual')">วงเงินแยกเฉพาะบัตรนี้</button>
              <button type="button" class="v5-lm-tab${creditLimitMode==='shared'?' active':''}" onclick="App._selectCreditLimitMode('shared')">ใช้วงเงินร่วม</button>
            </div>
            <input type="hidden" id="wf-credit-limit-mode" value="${creditLimitMode}">
          </div>
          <div id="wf-limit-individual" style="${creditLimitMode==='shared'?'display:none':''}">
            <div class="form-group"><label class="form-label">วงเงิน (฿)</label><input class="form-input" type="number" inputmode="decimal" id="wf-limit" value="${w?.limit||''}"></div>
          </div>
          <div id="wf-shared-group-section" style="${creditLimitMode==='shared'?'':'display:none'}">
            <div class="form-group">
              <label class="form-label">กลุ่มวงเงินร่วม</label>
              <select class="form-input" id="wf-shared-group-select" onchange="App._onCreditLimitGroupChange()">
                <option value="">— เลือกกลุ่ม —</option>
                ${groupOpts}
              </select>
            </div>
            <div id="wf-new-group-fields" style="${selectedGroupId==='new'?'':'display:none'}">
              <div class="form-group">
                <label class="form-label">ชื่อกลุ่มวงเงินร่วม</label>
                <input class="form-input" id="wf-new-group-name" placeholder="เช่น KTC วงเงินรวม">
              </div>
              <div class="form-group">
                <label class="form-label">วงเงินรวมของกลุ่ม (฿)</label>
                <input class="form-input" type="number" inputmode="decimal" min="0" id="wf-new-group-limit" placeholder="100000">
              </div>
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">ผ่อนชำระกันวงเงินอย่างไร</label>
            <div class="v5-limit-mode-tabs" id="wf-installment-limit-tabs">
              <button type="button" class="v5-lm-tab${installmentLimitMode==='full'?' active':''}" aria-pressed="${installmentLimitMode==='full'}" onclick="App._selectInstallmentLimitMode('full')">กันเต็มจำนวน</button>
              <button type="button" class="v5-lm-tab${installmentLimitMode==='due'?' active':''}" aria-pressed="${installmentLimitMode==='due'}" onclick="App._selectInstallmentLimitMode('due')">เฉพาะงวดรอบบิลนี้</button>
            </div>
            <input type="hidden" id="wf-installment-limit-mode" value="${installmentLimitMode}">
            <div class="form-hint" id="wf-installment-limit-hint" style="margin-top:6px">${App._installmentLimitHint(installmentLimitMode)}</div>
          </div>
          <div class="form-group"><label class="form-label">วันตัดรอบบัญชี</label>${App._cycleRulerHtml('wf-cycle-day', w?.cycleDay, '_refreshDueDatePreview')}</div>
          <div class="benefit-form-grid">
            <div class="form-group"><label class="form-label">ชำระหลังวันตัดยอดกี่วัน</label><input class="form-input" type="number" inputmode="numeric" id="wf-due-after-cycle-days" min="1" max="30" value="${w?.dueAfterCycleDays||''}" oninput="App._refreshDueDatePreview?.()"></div>
          </div>
          ${(() => {
            const dueMode        = w?.dueDateMode === 'fixedDay' ? 'fixedDay' : 'afterCycle'
            const fixedDueDay    = Number(w?.fixedDueDay) || 23
            const holidayShiftOn = w?.holidayShiftEnabled !== false
            const defaultsOn     = w?.includeDefaultHolidays !== false
            const customStr      = Array.isArray(w?.customHolidays) ? w.customHolidays.join('\n') : ''
            return `
            <div class="form-group" style="margin-top:4px">
              <label class="form-label">วิธีคำนวณวันชำระ</label>
              <div class="v5-limit-mode-tabs" id="wf-due-mode-tabs">
                <button type="button" class="v5-lm-tab${dueMode==='afterCycle'?' active':''}" onclick="App._selectDueDateMode('afterCycle')">หลังวันตัดรอบ X วัน</button>
                <button type="button" class="v5-lm-tab${dueMode==='fixedDay'?' active':''}" onclick="App._selectDueDateMode('fixedDay')">วันที่กำหนดของเดือนถัดไป</button>
              </div>
              <input type="hidden" id="wf-due-date-mode" value="${dueMode}">
              <div class="form-hint" id="wf-due-mode-hint" style="margin-top:6px">
                ${dueMode==='fixedDay'
                  ? 'กำหนดวันชำระตายตัวในแต่ละเดือน'
                  : 'นับจำนวนวันหลังวันตัดรอบแบบเดิม'}
              </div>
            </div>
            <div id="wf-due-fixed-block" style="${dueMode==='fixedDay'?'':'display:none'}">
              <div class="form-group">
                <label class="form-label">วันกำหนดชำระในทุก ๆ เดือน</label>
                <input class="form-input" type="number" inputmode="numeric" id="wf-fixed-due-day" min="1" max="31" value="${fixedDueDay}" placeholder="(1–31)" oninput="App._refreshDueDatePreview?.()">
                <div class="form-hint">หากวันที่กำหนดมากกว่าจำนวนวันในเดือนนั้น ระบบจะใช้วันสุดท้ายของเดือนแทนอัตโนมัติ</div>
              </div>
              <div class="form-group">
                <label class="cc-toggle-row">
                  <input type="checkbox" id="wf-holiday-shift" ${holidayShiftOn?'checked':''} onchange="App._refreshDueDatePreview?.()">
                  <span><strong style="font-weight: 600 !important;">เลื่อนวันจ่ายเมื่อตรงกับเสาร์–อาทิตย์หรือวันหยุดธนาคาร</strong><br><small>เลื่อนวันชำระไปเป็นวันทำการก่อนหน้า</small></span>
                </label>
              </div>
              <div class="form-group">
                <label class="cc-toggle-row">
                  <input type="checkbox" id="wf-default-holidays" ${defaultsOn?'checked':''} onchange="App._refreshDueDatePreview?.()">
                  <span>
                    <strong style="font-weight: 600 !important;">ใช้รายการวันหยุดธนาคารไทย</strong>
                    <br><small id="wf-holidays-meta">${(() => {
                      const meta = App._getThaiHolidayMeta?.()
                      if (!meta) return 'ปีใหม่ • สงกรานต์ • แรงงาน • พ่อ • แม่ ฯลฯ'
                      return App._thaiHolidayCoverageText(meta)
                    })()}</small>
                  </span>
                </label>
              </div>
              <div class="form-group">
                <label class="form-label">วันหยุดเพิ่มเติม (ไม่บังคับ)</label>
                <textarea class="form-input" id="wf-custom-holidays" rows="2" placeholder="เช่น 2026-05-13 หรือ 12-31" oninput="App._refreshDueDatePreview?.()">${esc(customStr)}</textarea>
                <div class="form-hint">รูปแบบ YYYY-MM-DD (ครั้งเดียว) หรือ MM-DD (วันเดิมทุกปี) — คั่นด้วยขึ้นบรรทัดใหม่หรือเครื่องหมายจุลภาค</div>
              </div>
            </div>
            <div id="wf-due-preview" class="form-hint cc-due-preview" style="margin-top:8px"></div>
            `
          })()}
        `)}
        ${formSection('wf-cc-reward-acc', 'บัญชีคะแนนสะสม', `
          ${(() => {
            const fallbackPts = App.DEFAULT_POINT_VALUE_POINTS || 1000
            const fallbackBaht = App.DEFAULT_POINT_VALUE_BAHT || 100
            return `
          <div class="form-group">
            <select class="form-input" id="wf-reward-account-select" onchange="App._onRewardAccountChange()">
              ${acctOpts}
            </select>
          </div>
          <div id="wf-new-account-fields" style="display:none">
            <div class="form-group"><label class="form-label">ชื่อบัญชีคะแนน</label><input class="form-input" id="wf-new-account-name" placeholder="เช่น KTC Forever Points"></div>
            <div class="form-group"><label class="form-label">คะแนนเริ่มต้น / ยอดปัจจุบัน</label><input class="form-input" type="number" inputmode="decimal" min="0" id="wf-new-account-opening" value="0" placeholder="0"></div>
            <div class="form-group">
              <label class="form-label">มูลค่าแต้มเฉลี่ย</label>
              <div class="benefit-form-grid">
                <div><input class="form-input" type="number" inputmode="numeric" step="1" min="1" id="wf-new-account-point-value-points" placeholder="${fallbackPts}"><div class="form-hint">แต้ม</div></div>
                <div><input class="form-input" type="number" inputmode="decimal" step="0.01" min="0.01" id="wf-new-account-point-value-baht" placeholder="${fallbackBaht}"><div class="form-hint">บาท</div></div>
              </div>
              <div class="form-hint">ใช้กับทุกบัตรที่ผูกบัญชีคะแนนนี้ ถ้าเว้นว่างจะใช้ ${fallbackPts.toLocaleString('en-US')} แต้ม = ${money(fallbackBaht)}</div>
            </div>
          </div>
            `
          })()}
        `)}
      </div>`

    const investHtml = `
      <div id="wf-invest-acc" class="cm-card wf-section"${isInv ? '' : ' style="display:none;"'}>
        <h3 class="wf-section-title">ข้อมูลสินทรัพย์</h3>
        <div id="wf-invest-fields" style="${isInv?'':'display:none'}">
          <div class="form-group"><label class="form-label">Symbol / สกุลเงิน</label><input class="form-input" id="wf-symbol" placeholder="USD, JPY, บาททอง" value="${esc(w?.symbol||w?.currency||'')}"></div>
          <div class="form-group"><label class="form-label">จำนวน Asset</label><input class="form-input" type="number" inputmode="decimal" step="0.00000001" id="wf-units" value="${w?.units||''}" placeholder="เช่น 1, 2.5, 1000"></div>
          <div class="form-group"><label class="form-label">ราคาต่อหน่วยสำรอง (บาท)</label><input class="form-input" type="number" inputmode="decimal" step="0.01" id="wf-manual-price" value="${w?.manualPrice||''}"></div>
        </div>
      </div>`

    document.getElementById('wallet-form-title').textContent = w ? 'แก้ไขกระเป๋า' : 'เพิ่มกระเป๋าเงิน'
    const walletSaveBtn = document.getElementById('wallet-form-save-btn')
    if (walletSaveBtn) walletSaveBtn.textContent = w ? 'บันทึก' : 'เพิ่ม'
    document.getElementById('wallet-form-content').innerHTML = `
      ${formSection('wf-basic-acc', 'ข้อมูลพื้นฐาน', `
        <div class="form-group"><label class="form-label">ชื่อกระเป๋า</label><input class="form-input" id="wf-name" value="${esc(w?.name||'')}"></div>
        <div class="form-group">
          <label class="form-label">ประเภท</label>
          ${`<div class="wf-type-grid" id="wf-type-grid" role="group" aria-label="ประเภทกระเป๋า">${TYPES.map(([v,lbl]) => `<button type="button" class="cat-btn wf-type-btn${type===v?' active':''}" aria-pressed="${type===v}" onclick="App._selectWalletType('${v}')" data-type="${v}">${window.MTIcons.tile(WF_TYPE_ICONS[v] || 'wallet', { size: 'sm' })}<small>${lbl}</small></button>`).join('')}</div>`}
          <input type="hidden" id="wf-type" value="${type}">
        </div>
        <div class="form-group">
          <label class="form-label">สี</label>
          ${App.renderEditorColor?.('wf', w?.color || '#2563EB', 'wf-color') || ''}
        </div>
        <div class="form-group" id="wf-balance-group" style="${(isCC || isBNPL)?'display:none':''}">
          <label class="form-label" id="wf-balance-label">${isInv?'มูลค่าปัจจุบัน / ราคาสำรอง (฿)':'มูลค่าปัจจุบัน (฿)'}</label>
          <input class="form-input" type="number" step="0.01" id="wf-balance" value="${w && !isCC && !isBNPL ? Number(w.balance || 0) : ''}">
          ${w && !isCC && !isInv && !isBNPL ? '<div class="form-hint">ถ้าแก้ยอด ส่วนต่างจะบันทึกเป็นการปรับยอดวันนี้ ยอดย้อนหลังไม่เปลี่ยน</div>' : ''}
        </div>
        <div class="form-group" id="wf-cc-balance-group" style="${(isCC || isBNPL)?'':'display:none'}">
          <label class="form-label">ยอดคงเหลือบัตร (฿) · ติดลบ = หนี้, บวก = เครดิต</label>
          <input class="form-input" type="number" step="0.01" id="wf-cc-balance" value="${w ? Number(w.balance || 0) : ''}">
          ${w?.type === 'credit' ? '<div class="form-hint">ส่วนต่างของยอดที่แก้จะลงในรอบล่าสุด</div>' : ''}
        </div>
      `)}
      <div id="wf-cc-fields" style="${isCC?'':'display:none'}">${ccExtraHtml}</div>
      <div id="wf-bnpl-fields" style="${isBNPL?'':'display:none'}">${formSection('wf-bnpl-acc', 'ตั้งค่า BNPL', `
        <div class="form-group">
          <label class="form-label">ผู้ให้บริการ</label>
          <input class="form-input" id="wf-bnpl-provider" list="wf-bnpl-provider-list" value="${esc(w?.provider||'')}" placeholder="เช่น Shopee PayLater, Aeon, Lazada">
          <datalist id="wf-bnpl-provider-list">
            <option value="Shopee PayLater">
            <option value="Lazada Wallet Credit">
            <option value="Aeon">
            <option value="KTC">
            <option value="True Money">
          </datalist>
        </div>
        <div class="form-group">
          <label class="form-label">วงเงิน (฿)</label>
          <input class="form-input" type="number" inputmode="decimal" min="0" id="wf-bnpl-limit" value="${w?.creditLimit||''}">
        </div>
        <div class="form-group">
          <label class="form-label">วันครบกำหนดชำระ (วันที่ 1–28)</label>
          <input class="form-input" type="number" inputmode="numeric" min="1" max="28" id="wf-bnpl-payday" value="${w?.payDay||''}" placeholder="ปล่อยว่าง = ใช้วันที่ซื้อ">
          <div class="form-hint">เช่น ใส่ 15 = ทุกงวดครบกำหนดวันที่ 15 ของเดือนถัดไป</div>
        </div>
      `)}</div>
      ${investHtml}
      ${!w ? '' : w.archived
        ? `<button type="button" class="cm-btn ghost wf-delete" onclick="App.unhideWallet(${MTSafeRender.jsArg(w.id)})">เลิกซ่อนกระเป๋านี้</button>`
        : `<button type="button" class="cm-btn danger-soft wf-delete" onclick="App.deleteWallet(${MTSafeRender.jsArg(w.id)})">ลบกระเป๋านี้</button>`}`
    App.openOverlay('overlay-wallet-form')
    App._syncWalletFormSections?.()
    if (isCC) try { App._refreshDueDatePreview?.() } catch (_) {}
  }

  App._syncWalletFormSections = function() {
    const type = document.getElementById('wf-type')?.value || 'bank'
    const isCC = type === 'credit'
    const isBNPL = type === 'bnpl'
    const isDebt = isCC || isBNPL
    const isInv = ['gold','fcd'].includes(type)
    const limitMode = document.getElementById('wf-credit-limit-mode')?.value || 'individual'
    const rewardAccountMode = document.getElementById('wf-reward-account-select')?.value || ''
    const groupMode = document.getElementById('wf-shared-group-select')?.value || ''
    const setVisible = (id, visible) => {
      const el = document.getElementById(id)
      if (!el) return
      el.style.display = visible ? '' : 'none'
    }
    setVisible('wf-cc-fields', isCC)
    setVisible('wf-bnpl-fields', isBNPL)
    setVisible('wf-invest-acc', isInv)
    setVisible('wf-invest-fields', isInv)
    setVisible('wf-balance-group', !isDebt)
    setVisible('wf-cc-balance-group', isDebt)
    setVisible('wf-shared-group-section', isCC && limitMode === 'shared')
    setVisible('wf-limit-individual', isCC && limitMode !== 'shared')
    setVisible('wf-new-group-fields', isCC && limitMode === 'shared' && groupMode === 'new')
    setVisible('wf-new-account-fields', isCC && rewardAccountMode === 'new')
  }

  // ── Credit limit mode toggle ────────────────────────────────
  App._selectCreditLimitMode = function(mode) {
    const hidden = document.getElementById('wf-credit-limit-mode')
    if (hidden) hidden.value = mode
    document.querySelectorAll('#wf-credit-limit-mode-tabs .v5-lm-tab').forEach(btn => btn.classList.toggle('active', btn.textContent.includes(mode === 'individual' ? 'แยก' : 'ร่วม')))
    App._syncWalletFormSections?.()
  }

  App._installmentLimitHint = function(mode) {
    return mode === 'due'
      ? 'วงเงินคงเหลือนับเฉพาะงวดผ่อนที่เรียกเก็บในรอบบิลนี้ ยอดหนี้และสินทรัพย์สุทธิยังนับยอดผ่อนที่เหลือทั้งหมด'
      : 'ธนาคารกันวงเงินเท่ายอดผ่อนที่เหลือทั้งหมด ยอดหนี้และสินทรัพย์สุทธินับเต็มจำนวนเช่นกัน'
  }

  App._selectInstallmentLimitMode = function(mode) {
    const next = mode === 'due' ? 'due' : 'full'
    const hidden = document.getElementById('wf-installment-limit-mode')
    if (hidden) hidden.value = next
    document.querySelectorAll('#wf-installment-limit-tabs .v5-lm-tab').forEach((btn, idx) => {
      const on = (idx === 0 && next === 'full') || (idx === 1 && next === 'due')
      btn.classList.toggle('active', on)
      btn.setAttribute('aria-pressed', String(on))
    })
    const hint = document.getElementById('wf-installment-limit-hint')
    if (hint) hint.textContent = App._installmentLimitHint(next)
  }

  App._onCreditLimitGroupChange = function() {
    const sel = document.getElementById('wf-shared-group-select')?.value
    App._syncWalletFormSections?.()
    // Auto-fill new group limit from card's own limit
    if (sel === 'new') {
      const limitInput = document.getElementById('wf-new-group-limit')
      const cardLimit  = document.getElementById('wf-limit')
      if (limitInput && cardLimit && !limitInput.value) limitInput.value = cardLimit.value
    }
  }

  App._onRewardAccountChange = function() {
    App._syncWalletFormSections?.()
  }

  App._onWfIssuerChange = function() {
    const issuer = (document.getElementById('wf-issuer')?.value || '').trim().toLowerCase()
    const hint   = document.getElementById('wf-issuer-hint')
    if (!hint || !issuer) { if (hint) hint.innerHTML = ''; return }
    const editingId = S.editingWalletId
    const sameIssuer = (S.wallets||[]).filter(x => x.id !== editingId && x.type === 'credit' && x.issuer && x.issuer.toLowerCase() === issuer)
    if (sameIssuer.length) {
      const names = sameIssuer.map(c => esc(c.name)).join(', ')
      const mode = document.getElementById('wf-credit-limit-mode')?.value
      hint.innerHTML = mode !== 'shared' ? `<div class="form-hint v5-issuer-hint">พบบัตร ${esc(sameIssuer.length)} ใบจากผู้ออกบัตรนี้: ${names}</div>` : ''
    } else {
      hint.innerHTML = ''
    }
  }

  // ── Due-date mode toggle (afterCycle vs fixedDay) ───────────
  App._selectDueDateMode = function(mode) {
    const next = mode === 'fixedDay' ? 'fixedDay' : 'afterCycle'
    const hidden = document.getElementById('wf-due-date-mode')
    if (hidden) hidden.value = next
    const tabs = document.getElementById('wf-due-mode-tabs')
    if (tabs) {
      tabs.querySelectorAll('.v5-lm-tab').forEach((btn, idx) => {
        const matches = (idx === 0 && next === 'afterCycle') || (idx === 1 && next === 'fixedDay')
        btn.classList.toggle('active', matches)
      })
    }
    const block = document.getElementById('wf-due-fixed-block')
    if (block) block.style.display = next === 'fixedDay' ? '' : 'none'
    const hint = document.getElementById('wf-due-mode-hint')
    if (hint) hint.textContent = next === 'fixedDay'
      ? 'เหมาะกับบัตรที่กำหนดวันจ่ายตายตัว เช่น ทุกวันที่ 23 ของเดือนถัดไป และเลื่อนเมื่อตรงกับวันหยุด'
      : 'ใช้การคำนวณแบบเดิม นับจำนวนวันหลังวันตัดรอบ (default)'
    App._refreshDueDatePreview?.()
  }

  // ── Live preview of the next due date as the user edits the form ──
  App._refreshDueDatePreview = function() {
    const previewEl = document.getElementById('wf-due-preview')
    if (!previewEl) return
    const mode = document.getElementById('wf-due-date-mode')?.value === 'fixedDay' ? 'fixedDay' : 'afterCycle'
    const cycleDay = parseInt(document.getElementById('wf-cycle-day')?.value, 10) || 25
    const draft = { type: 'credit', cycleDay, dueDateMode: mode }
    if (mode === 'fixedDay') {
      draft.fixedDueDay         = parseInt(document.getElementById('wf-fixed-due-day')?.value, 10) || 23
      draft.holidayShiftEnabled = !!document.getElementById('wf-holiday-shift')?.checked
      draft.includeDefaultHolidays = !!document.getElementById('wf-default-holidays')?.checked
      const raw = document.getElementById('wf-custom-holidays')?.value || ''
      draft.customHolidays = raw.split(/[\n,;]+/).map(s => s.trim()).filter(Boolean)
    } else {
      draft.dueAfterCycleDays = parseInt(document.getElementById('wf-due-after-cycle-days')?.value, 10) || 10
    }
    let next = ''
    try { next = App._buildNextDueDateFromCycle?.(draft) || '' } catch (_) {}
    if (!next) { previewEl.innerHTML = ''; return }
    const label = (typeof Calc?.labelDate === 'function') ? Calc.labelDate(next) : next
    const days  = (typeof Calc?.daysUntilDate === 'function') ? Calc.daysUntilDate(next) : null
    const daysSuffix = (Number.isFinite(days) && days > 0) ? ` · เหลืออีก ${days} วัน` : (days === 0 && label !== 'วันนี้' ? ' · วันนี้' : '')
    previewEl.innerHTML = `วันชำระรอบถัดไป (โดยประมาณ): <strong>${esc(label)}</strong>${daysSuffix}`
  }

  // ── Cut-day ruler (spec §4.6): a time scrubber for วันตัดรอบบัญชี ──
  // Ticks 1–31 slide under a fixed needle; drag coasts with inertia and
  // snaps to a day, ‹ › step one day, and the track is a role="slider".
  // The value lives in a hidden input with the old id, so save code and
  // the due-date preview read it as before.
  ;(function cycleRuler() {
    const STEP = 22, MIN = 1, MAX = 31, COAST_MS = 220
    const clampDay = d => Math.max(MIN, Math.min(MAX, Math.round(Number(d) || 25)))
    const shortDate = d => d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })
    const lastDay = (y, m) => new Date(y, m + 1, 0).getDate()
    const cutIn = (y, m, day) => new Date(y, m, Math.min(day, lastDay(y, m)))

    // The cycle that contains today: the day after last cut → the next cut.
    App._cycleRange = function(day, today = new Date()) {
      const t = new Date(today.getFullYear(), today.getMonth(), today.getDate())
      let end = cutIn(t.getFullYear(), t.getMonth(), day)
      if (t > end) end = cutIn(t.getFullYear(), t.getMonth() + 1, day)
      const prev = cutIn(end.getFullYear(), end.getMonth() - 1, day)
      const start = new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() + 1)
      const daysLeft = Math.round((end - t) / 86400000)
      return { start, end, daysLeft }
    }

    App._cycleRulerHtml = function(inputId, value, onChange) {
      const day = clampDay(value)
      const ticks = Array.from({ length: MAX }, (_, i) => {
        const d = i + 1
        const major = d === 1 || d % 5 === 0 || d === MAX
        return `<i class="cycle-ruler-tick${major ? ' is-major' : ''}" style="--d:${i}">${major ? `<b>${d}</b>` : ''}</i>`
      }).join('')
      const G = name => (window.MTIcons ? MTIcons.glyph(name, 20) : '')
      return `<div class="cycle-ruler" data-on="${esc(onChange || '')}" style="--pos:${day - 1}">
        <input type="hidden" id="${esc(inputId)}" value="${day}">
        <div class="cycle-ruler-head">
          <button type="button" class="cycle-ruler-step" data-step="-1" aria-label="เลื่อนวันตัดรอบก่อนหน้า 1 วัน">${G('chevL')}</button>
          <div class="cycle-ruler-day"><span class="cycle-ruler-num">${day}</span><span class="cycle-ruler-unit">ของทุกเดือน</span></div>
          <button type="button" class="cycle-ruler-step" data-step="1" aria-label="เลื่อนวันตัดรอบถัดไป 1 วัน">${G('chevR')}</button>
        </div>
        <div class="cycle-ruler-track" role="slider" tabindex="0" aria-label="วันตัดรอบบัญชี" aria-valuemin="${MIN}" aria-valuemax="${MAX}" aria-valuenow="${day}" aria-valuetext="วันที่ ${day} ของทุกเดือน">
          <div class="cycle-ruler-strip">${ticks}</div>
          <span class="cycle-ruler-needle" aria-hidden="true"></span>
        </div>
        <div class="cycle-ruler-hint" aria-live="polite">${rangeText(day)}</div>
      </div>`
    }

    function rangeText(day) {
      const r = App._cycleRange(day)
      const left = r.daysLeft === 0 ? 'ตัดรอบวันนี้' : `ตัดรอบอีก ${r.daysLeft} วัน`
      return `รอบปัจจุบัน <strong>${shortDate(r.start)} – ${shortDate(r.end)}</strong> · ${left}`
    }

    // Moves the strip to pos (0-based, may be fractional while dragging)
    // and commits the nearest day to the hidden input.
    function setPos(el, pos, { settle = false } = {}) {
      el.classList.toggle('is-settling', settle)
      el.style.setProperty('--pos', String(pos))
      const day = clampDay(pos + 1)
      const input = el.querySelector('input[type="hidden"]')
      if (!input || Number(input.value) === day) return
      input.value = String(day)
      const num = el.querySelector('.cycle-ruler-num')
      if (num) {
        num.textContent = String(day)
        num.classList.remove('is-bump'); void num.offsetWidth; num.classList.add('is-bump')
      }
      const track = el.querySelector('.cycle-ruler-track')
      track?.setAttribute('aria-valuenow', String(day))
      track?.setAttribute('aria-valuetext', `วันที่ ${day} ของทุกเดือน`)
      const hint = el.querySelector('.cycle-ruler-hint')
      if (hint) hint.innerHTML = rangeText(day)
      window.MTSound?.play('tick')
      const fn = el.dataset.on && App[el.dataset.on]
      if (typeof fn === 'function') fn.call(App)
    }
    const snapTo = (el, day) => setPos(el, clampDay(day) - 1, { settle: true })
    const current = el => clampDay(el.querySelector('input[type="hidden"]')?.value)
    App._cycleRulerSet = function(el, day) { if (el) snapTo(el, day) }

    if (App._cycleRulerBound) return
    App._cycleRulerBound = true

    document.addEventListener('click', e => {
      const btn = e.target.closest?.('.cycle-ruler-step')
      if (!btn) return
      const el = btn.closest('.cycle-ruler')
      snapTo(el, current(el) + Number(btn.dataset.step))
    })

    document.addEventListener('keydown', e => {
      const track = e.target.closest?.('.cycle-ruler-track')
      if (!track) return
      const el = track.closest('.cycle-ruler')
      const day = current(el)
      const next = { ArrowLeft: day - 1, ArrowDown: day - 1, ArrowRight: day + 1, ArrowUp: day + 1,
        PageDown: day - 5, PageUp: day + 5, Home: MIN, End: MAX }[e.key]
      if (next === undefined) return
      e.preventDefault()
      snapTo(el, next)
    })

    let drag = null
    document.addEventListener('pointerdown', e => {
      const track = e.target.closest?.('.cycle-ruler-track')
      if (!track || (e.pointerType === 'mouse' && e.button !== 0)) return
      const el = track.closest('.cycle-ruler')
      const start = parseFloat(el.style.getPropertyValue('--pos')) || 0
      drag = { el, track, id: e.pointerId, x0: e.clientX, start, pos: start, moved: false, samples: [[e.timeStamp, e.clientX]] }
      try { track.setPointerCapture(e.pointerId) } catch (_) {}
      el.classList.add('is-dragging')
      el.classList.remove('is-settling')
    })
    document.addEventListener('pointermove', e => {
      if (!drag || e.pointerId !== drag.id) return
      const dx = e.clientX - drag.x0
      if (!drag.moved && Math.abs(dx) < 4) return
      drag.moved = true
      let pos = drag.start - dx / STEP
      // Past either end the strip gives a little, then holds.
      if (pos < 0) pos = -Math.min(1, -pos * 0.35)
      if (pos > MAX - 1) pos = MAX - 1 + Math.min(1, (pos - (MAX - 1)) * 0.35)
      drag.pos = pos
      drag.samples.push([e.timeStamp, e.clientX])
      if (drag.samples.length > 6) drag.samples.shift()
      setPos(drag.el, pos)
    })
    const end = e => {
      if (!drag || e.pointerId !== drag.id) return
      const { el, track, moved, samples } = drag
      drag.el.classList.remove('is-dragging')
      if (!moved) {
        // A tap picks the tick under the finger.
        const r = track.getBoundingClientRect()
        const day = current(el) + Math.round((e.clientX - (r.left + r.width / 2)) / STEP)
        drag = null
        if (e.type === 'pointerup') snapTo(el, day)
        return
      }
      const [t0, x0] = samples[0], [t1, x1] = samples[samples.length - 1]
      const v = t1 > t0 ? (x1 - x0) / (t1 - t0) : 0
      const coast = drag.pos - (v * COAST_MS) / STEP
      drag = null
      snapTo(el, coast + 1)
    }
    document.addEventListener('pointerup', end)
    document.addEventListener('pointercancel', end)
  })()

  // ── CCB due-date mode helpers (benefit screen, ccb- IDs) ────
  App._selectCCBDueDateMode = function(mode) {
    const next = mode === 'fixedDay' ? 'fixedDay' : 'afterCycle'
    const hidden = document.getElementById('ccb-due-date-mode')
    if (hidden) hidden.value = next
    const tabs = document.getElementById('ccb-due-mode-tabs')
    if (tabs) {
      tabs.querySelectorAll('.v5-lm-tab').forEach((btn, idx) => {
        const matches = (idx === 0 && next === 'afterCycle') || (idx === 1 && next === 'fixedDay')
        btn.classList.toggle('active', matches)
      })
    }
    const block = document.getElementById('ccb-due-fixed-block')
    if (block) block.style.display = next === 'fixedDay' ? '' : 'none'
    const hint = document.getElementById('ccb-due-mode-hint')
    if (hint) hint.textContent = next === 'fixedDay'
      ? 'กำหนดวันชำระตายตัวในแต่ละเดือน'
      : 'นับจำนวนวันหลังวันตัดรอบแบบเดิม'
    App._refreshCCBDueDatePreview?.()
  }

  App._refreshCCBDueDatePreview = function() {
    const previewEl = document.getElementById('ccb-due-preview')
    if (!previewEl) return
    const mode = document.getElementById('ccb-due-date-mode')?.value === 'fixedDay' ? 'fixedDay' : 'afterCycle'
    const cycleDay = parseInt(document.getElementById('ccb-cycleDay')?.value, 10) || 25
    const draft = { type: 'credit', cycleDay, dueDateMode: mode }
    if (mode === 'fixedDay') {
      draft.fixedDueDay         = parseInt(document.getElementById('ccb-fixed-due-day')?.value, 10) || 23
      draft.holidayShiftEnabled = !!document.getElementById('ccb-holiday-shift')?.checked
      draft.includeDefaultHolidays = !!document.getElementById('ccb-default-holidays')?.checked
      const raw = document.getElementById('ccb-custom-holidays')?.value || ''
      draft.customHolidays = raw.split(/[\n,;]+/).map(s => s.trim()).filter(Boolean)
    } else {
      draft.dueAfterCycleDays = parseInt(document.getElementById('ccb-dueAfterCycleDays')?.value, 10) || 10
    }
    let next = ''
    try { next = App._buildNextDueDateFromCycle?.(draft) || '' } catch (_) {}
    if (!next) { previewEl.innerHTML = ''; return }
    const label = (typeof Calc?.labelDate === 'function') ? Calc.labelDate(next) : next
    const days  = (typeof Calc?.daysUntilDate === 'function') ? Calc.daysUntilDate(next) : null
    const daysSuffix = (Number.isFinite(days) && days > 0) ? ` · เหลืออีก ${days} วัน` : (days === 0 && label !== 'วันนี้' ? ' · วันนี้' : '')
    previewEl.innerHTML = `วันชำระรอบถัดไป (โดยประมาณ): <strong>${esc(label)}</strong>${daysSuffix}`
  }

  // ── Updated _selectWalletType ───────────────────────────────
  App._selectWalletType = function(type) {
    if (!new Set(['bank','cash','ewallet','credit','bnpl','gold','fcd']).has(type)) type = 'bank'
    document.getElementById('wf-type').value = type
    document.querySelectorAll('#wf-type-grid .cat-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.type === type)
      if (b.classList.contains('wf-type-btn')) b.setAttribute('aria-pressed', String(b.dataset.type === type))
    })
    const isInv = ['gold','fcd'].includes(type)
    const balLabel = document.getElementById('wf-balance-label')
    if (balLabel) balLabel.textContent = isInv ? 'มูลค่าปัจจุบัน / ราคาสำรอง (฿)' : 'มูลค่าปัจจุบัน (฿)'
    const sym = document.getElementById('wf-symbol')
    if (sym && type === 'gold' && !sym.value) { sym.value = 'บาททอง'; sym.readOnly = true }
    else if (sym) sym.readOnly = false
    App._syncWalletFormSections?.()
  }

  // ── Updated saveWallet ──────────────────────────────────────
  App.saveWallet = function() {
    const previousWalletState = {
      wallets: cloneCommitValue(S.wallets || []),
      creditLimitGroups: cloneCommitValue(S.creditLimitGroups || []),
      rewardAccounts: cloneCommitValue(S.rewardAccounts || []),
      bnplPlans: cloneCommitValue(S.bnplPlans || []),
    }
    const name  = document.getElementById('wf-name')?.value.trim()
    const walletFormTypes = new Set(['bank','cash','ewallet','credit','bnpl','gold','fcd'])
    const requestedType = document.getElementById('wf-type')?.value || 'bank'
    const type  = walletFormTypes.has(requestedType) ? requestedType : 'bank'
    const color = document.getElementById('wf-color')?.value || '#2563EB'
    const isCC  = type === 'credit'
    const isBNPL = type === 'bnpl'
    const isDebt = isCC || isBNPL
    const isInv = ['gold','fcd'].includes(type)
    const wId = S.editingWalletId || null
    const previousWallet = wId ? (S.wallets || []).find(w => w.id === wId) : null
    const previousPayDay = previousWallet?.type === 'bnpl' ? (previousWallet.payDay || null) : null
    const balanceInputId = isDebt ? 'wf-cc-balance' : 'wf-balance'
    const rawBalance = readNumberInput(balanceInputId, isCC ? NaN : 0)
    const editingCredit = isCC && previousWallet?.type === 'credit'
    const ICONS = { bank:'🏦', cash:'💵', ewallet:'📱', credit:'💳', bnpl:'🛍️', saving:'🏦', gold:'🥇', fcd:'💱' }

    if (!name) { notify('กรุณากรอกชื่อกระเป๋า', 'error'); return }
    if (isCC && (!Number.isSafeInteger(Math.round(rawBalance * 100)) || (editingCredit && !document.getElementById(balanceInputId)?.value.trim()))) {
      notify('กรุณาระบุยอดคงเหลือบัตรให้ถูกต้อง', 'error'); return
    }
    const _wErr = _fieldTooLong(name, FIELD_MAX.name, 'ชื่อกระเป๋า')
    if (_wErr) { notify(_wErr, 'error'); return }

    // Credit-card balances are signed: negative means debt, positive means
    // overpayment/credit. BNPL remains a debt-only wallet.
    const balance = isCC ? Math.round(rawBalance * 100) / 100 : (isBNPL ? -Math.abs(rawBalance) : rawBalance)

    const data = { name, type, color, icon: ICONS[type] || '💳', balance }
    // Created with the wallet, after every check has passed.
    let newGroup = null
    let newAcct = null

    if (isCC) {
      const issuer         = document.getElementById('wf-issuer')?.value.trim() || ''
      const creditLimitMode = document.getElementById('wf-credit-limit-mode')?.value || 'individual'
      const cycleDay = parseInt(document.getElementById('wf-cycle-day')?.value) || 25
      const dueAfterCycleDays = parseInt(document.getElementById('wf-due-after-cycle-days')?.value) || 10
      let   limit    = parseFloat(document.getElementById('wf-limit')?.value)

      let creditLimitGroupId = null

      if (creditLimitMode === 'shared') {
        const groupSel = document.getElementById('wf-shared-group-select')?.value
        if (groupSel === 'new') {
          const gName  = document.getElementById('wf-new-group-name')?.value.trim()
          const gLimit = parseFloat(document.getElementById('wf-new-group-limit')?.value)
          if (!gName) { notify('กรุณาระบุชื่อกลุ่มวงเงินร่วม', 'error'); return }
          if (!(gLimit > 0)) { App._showFieldError('wf-new-group-limit', 'กรอกวงเงินของกลุ่ม'); return }
          newGroup = { id:genId(), name:gName, issuer, limit:gLimit, createdAt:nowISO(), updatedAt:nowISO() }
          creditLimitGroupId = newGroup.id
          limit = gLimit
        } else if (groupSel) {
          creditLimitGroupId = groupSel
          const g = App.getCreditLimitGroup(groupSel)
          if (g) limit = g.limit
        } else {
          notify('กรุณาเลือกกลุ่มวงเงินร่วม หรือสร้างกลุ่มใหม่', 'error'); return
        }
      } else if (!(limit > 0)) {
        App._showFieldError('wf-limit', 'กรอกวงเงินบัตร'); return
      }

      // Reward account
      let rewardAccountId = document.getElementById('wf-reward-account-select')?.value || ''
      if (rewardAccountId === 'new') {
        const aName    = document.getElementById('wf-new-account-name')?.value.trim()
        const aOpening = parseInt(document.getElementById('wf-new-account-opening')?.value) || 0
        const rawAvgPoints = String(document.getElementById('wf-new-account-point-value-points')?.value || '').trim()
        const rawAvgBaht = String(document.getElementById('wf-new-account-point-value-baht')?.value || '').trim()
        if (!aName) { notify('กรุณาระบุชื่อบัญชีคะแนน', 'error'); return }
        if ((rawAvgPoints && !rawAvgBaht) || (!rawAvgPoints && rawAvgBaht)) {
          notify('กรุณาระบุทั้งจำนวนแต้มและมูลค่าเงินบาท หรือเว้นว่างทั้งคู่', 'error'); return
        }
        newAcct = { id:genId(), name:aName, issuer, type:'points', openingBalance:aOpening, createdAt:nowISO(), updatedAt:nowISO() }
        if (rawAvgPoints && rawAvgBaht) {
          const pointValue = App.normalizePointValueConfig?.({ avgPoints: rawAvgPoints, avgBaht: rawAvgBaht }) || null
          if (!pointValue) { notify('กรุณาระบุมูลค่าแต้มเฉลี่ยให้ถูกต้อง', 'error'); return }
          newAcct.pointsValue = pointValue
        }
        rewardAccountId = newAcct.id
      } else if (rewardAccountId === '') {
        rewardAccountId = null
      }

      // New: due-date mode (fixedDay + holiday shift) ─────────────
      const dueDateModeRaw = document.getElementById('wf-due-date-mode')?.value
      const dueDateMode = dueDateModeRaw === 'fixedDay' ? 'fixedDay' : 'afterCycle'
      let fixedDueDay = null
      let holidayShiftEnabled = null
      let includeDefaultHolidays = null
      let customHolidays = null
      if (dueDateMode === 'fixedDay') {
        const rawFixed = parseInt(document.getElementById('wf-fixed-due-day')?.value, 10)
        fixedDueDay = Math.max(1, Math.min(31, Number.isFinite(rawFixed) && rawFixed > 0 ? rawFixed : 23))
        holidayShiftEnabled    = !!document.getElementById('wf-holiday-shift')?.checked
        includeDefaultHolidays = !!document.getElementById('wf-default-holidays')?.checked
        const raw = document.getElementById('wf-custom-holidays')?.value || ''
        customHolidays = raw.split(/[\n,;]+/).map(s => s.trim()).filter(Boolean)
      }

      const installmentLimitMode = document.getElementById('wf-installment-limit-mode')?.value === 'due' ? 'due' : 'full'
      Object.assign(data, { limit, dueAfterCycleDays, cycleDay, issuer, creditLimitMode, creditLimitGroupId, rewardAccountId, dueDateMode, installmentLimitMode })
      if (dueDateMode === 'fixedDay') {
        Object.assign(data, { fixedDueDay, holidayShiftEnabled, includeDefaultHolidays, customHolidays })
      }
    }

    if (isBNPL) {
      const provider    = document.getElementById('wf-bnpl-provider')?.value.trim() || ''
      const creditLimit = parseFloat(document.getElementById('wf-bnpl-limit')?.value) || 0
      const payDayRaw   = parseInt(document.getElementById('wf-bnpl-payday')?.value) || 0
      const payDay      = payDayRaw >= 1 && payDayRaw <= 28 ? payDayRaw : null
      Object.assign(data, { provider, creditLimit, payDay })
    }

    if (isInv) {
      const symbol     = document.getElementById('wf-symbol')?.value.trim().toUpperCase() || (type==='gold'?'บาททอง':type==='fcd'?'USD':'')
      const units      = parseFloat(document.getElementById('wf-units')?.value) || 0
      const manualPrice = parseFloat(document.getElementById('wf-manual-price')?.value) || 0
      Object.assign(data, { symbol, currency:type==='fcd'?(symbol||'USD'):undefined, units, manualPrice })
    }

    const balanceEdited = editingCredit && Math.round(Number(previousWallet.balance || 0) * 100) !== Math.round(balance * 100)
    if (balanceEdited && typeof MT_BOOT_FAST_LEDGER !== 'undefined') MT_BOOT_FAST_LEDGER = false
    // Ledger-based opening balance
    const flows = typeof App._ledgerFlows === 'function' ? App._ledgerFlows() : { cash:{}, units:{} }
    const r2 = n => Math.round((Number(n)||0)*100)/100
    const r8 = n => Math.round((Number(n)||0)*1e8)/1e8
    if (isInv) {
      const flowU = wId ? Number(flows.units?.[wId]||0) : 0
      data.openingUnits = r8((data.units||0) - flowU)
      const price = App._investmentUnitPriceTHB?.(data) || data.manualPrice || 0
      if (price && data.units) data.balance = r2(data.units * price)
    } else if (editingCredit) {
      const flowC = Number(flows.cash?.[wId] || 0)
      const openingBalance = previousWallet.openingBalance ?? r2(Number(previousWallet.balance || 0) - flowC)
      const amount = r2(balance - r2(openingBalance + flowC))
      data.openingBalance = openingBalance
      if (balanceEdited && amount) {
        const date = today()
        // Put this edit after existing transactions and before the next one on the same day.
        const createdSequence = (S.transactions || []).reduce((max, tx) => Math.max(max, Number(tx.createdSequence) || 0), 0) + 0.5
        const ccBilling = previousWallet.ccBilling
        const adjustments = Array.isArray(ccBilling?.balanceAdjustments) ? ccBilling.balanceAdjustments : []
        data.ccBilling = {...ccBilling, balanceAdjustments:[...adjustments, {id:genId(), date, amount, createdAt:nowISO(), createdSequence}]}
      }
    } else {
      const flowC = wId ? Number(flows.cash?.[wId]||0) : 0
      const keepsLedger = !!previousWallet && previousWallet.type === type && previousWallet.openingBalance !== undefined
      if (keepsLedger) {
        // Editing a cash wallet's balance records the difference as a dated
        // adjustment; rewriting openingBalance would silently move every past
        // day's balance by the same amount.
        data.openingBalance = previousWallet.openingBalance
        const amount = r2(balance - r2(Number(previousWallet.openingBalance || 0) + flowC))
        if (amount) {
          const adjustments = Array.isArray(previousWallet.balanceAdjustments) ? previousWallet.balanceAdjustments : []
          data.balanceAdjustments = [...adjustments, { id:genId(), date:today(), amount, createdAt:nowISO() }]
        }
      } else {
        data.openingBalance = r2(balance - flowC)
      }
    }

    const bnplScheduleUpdates = []
    const nextPayDay = isBNPL ? (data.payDay || null) : null
    if (isBNPL && previousWallet?.type === 'bnpl' && previousPayDay !== nextPayDay && typeof BNPL !== 'undefined') {
      for (const plan of (S.bnplPlans || [])) {
        if (plan.walletId !== wId || plan.status !== 'active') continue
        const rebuilt = BNPL.calc.rebuildSchedulePreservingPayments(
          plan, plan.totalAmount, plan.installments, nextPayDay
        )
        if (rebuilt.error) {
          notify('ไม่สามารถปรับตาราง BNPL ได้ เนื่องจากข้อมูลยอดที่ชำระแล้วไม่สอดคล้องกัน', 'error')
          return
        }
        bnplScheduleUpdates.push({ plan, rebuilt })
      }
    }

    if (newGroup) S.creditLimitGroups = [...(S.creditLimitGroups || []), newGroup]
    if (newAcct) S.rewardAccounts = [...(S.rewardAccounts || []), newAcct]
    if (S.editingWalletId) {
      const idx = (S.wallets||[]).findIndex(w => w.id === S.editingWalletId)
      if (idx >= 0) S.wallets[idx] = { ...S.wallets[idx], ...data }
    } else {
      S.wallets.push({ id:genId(), ...data })
    }

    bnplScheduleUpdates.forEach(({ plan, rebuilt }) => {
      plan.schedule = rebuilt.schedule
      plan.totalAmount = rebuilt.totalAmount
      plan.installments = rebuilt.installments
      plan.status = plan.schedule.every(row => row.paidTxId) ? 'paid_off' : 'active'
    })

    const _savedEditId = S.editingWalletId
    const _ccDetailCardId = document.querySelector('.cc-detail-screen')?.dataset.cardId || ''
    App.recalculateWalletBalances?.({ save:false, recordSnapshot:false })
    commitMutation({
      mutate: () => {},
      rollback: () => {
        S.wallets = previousWalletState.wallets
        S.creditLimitGroups = previousWalletState.creditLimitGroups
        S.rewardAccounts = previousWalletState.rewardAccounts
        S.bnplPlans = previousWalletState.bnplPlans
      },
      onSuccess: () => {
        App.closeOverlay('overlay-wallet-form')
        if (isCC && _savedEditId && _ccDetailCardId === _savedEditId) {
          if (data.ccBilling && S.ccDetailCycleOffsets) S.ccDetailCycleOffsets[_savedEditId] = 0
          App.openCCDetail(_savedEditId)
        }
        App.render()
        notify(_savedEditId ? 'แก้ไขกระเป๋าแล้ว' : 'เพิ่มกระเป๋าแล้ว', 'success')
      },
    })
  }

  // ── Updated saveCCBenefit — saves cycleDay/dueDay too ────────
  App.saveCCBenefit = function(id) {
    const v = i => parseFloat(document.getElementById(i)?.value) || 0
    const w = walletById(id)
    if (!w) return
    const cycleDay = parseInt(document.getElementById('ccb-cycleDay')?.value) || w.cycleDay || 25
    const dueAfterCycleDays = parseInt(document.getElementById('ccb-dueAfterCycleDays')?.value) || w.dueAfterCycleDays || 10
    const dueDateModeRaw = document.getElementById('ccb-due-date-mode')?.value
    const dueDateMode = dueDateModeRaw === 'fixedDay' ? 'fixedDay' : 'afterCycle'
    let fixedDueDay = null, holidayShiftEnabled = null, includeDefaultHolidays = null, customHolidays = null
    if (dueDateMode === 'fixedDay') {
      const rawFixed = parseInt(document.getElementById('ccb-fixed-due-day')?.value, 10)
      fixedDueDay = Number.isFinite(rawFixed) && rawFixed > 0 ? Math.max(1, Math.min(31, rawFixed)) : 23
      holidayShiftEnabled    = !!document.getElementById('ccb-holiday-shift')?.checked
      includeDefaultHolidays = !!document.getElementById('ccb-default-holidays')?.checked
      const raw = document.getElementById('ccb-custom-holidays')?.value || ''
      customHolidays = raw.split(/[\n,;]+/).map(s => s.trim()).filter(Boolean)
    }
    const idx = (S.wallets||[]).findIndex(x => x.id === id)
    if (idx >= 0) {
      Object.assign(S.wallets[idx], { cycleDay, dueAfterCycleDays, dueDateMode })
      if (dueDateMode === 'fixedDay') {
        Object.assign(S.wallets[idx], { fixedDueDay, holidayShiftEnabled, includeDefaultHolidays, customHolidays })
      } else {
        delete S.wallets[idx].fixedDueDay
        delete S.wallets[idx].holidayShiftEnabled
        delete S.wallets[idx].includeDefaultHolidays
        delete S.wallets[idx].customHolidays
      }
    }
    const existingBenefit = { ...(S.ccBenefits?.[id] || {}) }
    if (document.getElementById('ccb-points-enabled') || document.getElementById('ccb-cash-enabled')) {
      S.ccBenefits[id] = {
        ...existingBenefit,
        enabled: false,
        points: {
          ...(existingBenefit.points || {}),
          enabled: document.getElementById('ccb-points-enabled')?.classList.contains('on'),
          bahtPerPoint:     v('ccb-bahtPerPoint'),
          multiplier:       v('ccb-multi') || 1,
          maxPerTxn:        v('ccb-maxTxnPoint'),
          maxPerCycle:      v('ccb-maxCyclePoint'),
        },
        cashback: {
          ...(existingBenefit.cashback || {}),
          enabled: document.getElementById('ccb-cash-enabled')?.classList.contains('on'),
          percent:       v('ccb-cbPercent'),
          minSpend:      v('ccb-cbMin'),
          tierThreshold: v('ccb-cbTier'),
          everyBaht:     v('ccb-cbEvery') || 1,
          maxPerTxn:     v('ccb-cbMaxTxn'),
          maxPerCycle:   v('ccb-cbMaxCycle'),
        },
      }
    } else {
      if (Object.keys(existingBenefit).length) S.ccBenefits[id] = existingBenefit
      else if (S.ccBenefits?.[id]) delete S.ccBenefits[id]
    }
    persist(); App.closeDynamicSheet?.('cc-cycle-sheet'); App.openCCBenefitScreen(id); notify('บันทึกรอบบัญชีแล้ว', 'success')
  }

  // ── ═══════════════════════════════════════════════════════
  // RECORD ACTUAL REWARDS FLOW  (replaces markCashbackReceived)
  // ══════════════════════════════════════════════════════════

  App.recordActualRewards = function(cardId) {
    const card = walletById(cardId)
    const offset = App._getCCDetailCycleOffset?.(cardId) || 0
    const st = App._getCCDetailStatementAtOffset?.(card, offset) || App.getCardStatement?.(cardId)
    if (!card || !st?.id) { notify('ยังไม่มีข้อมูลรอบบัญชี', 'warn'); return }

    const calcPoints   = Number(st.reward?.points   || 0)
    const calcCashback = Number(st.reward?.cashback  || 0)
    if (!calcPoints && !calcCashback) { notify('ไม่มีสิทธิประโยชน์ในรอบนี้', 'warn'); return }

    const alreadyRecorded = statementRewardRecorded(st.id)
    const otherWallets    = (S.wallets||[]).filter(w => w.id !== cardId && !w.archived && !w.hiddenFromWalletList && ['bank', 'cash', 'ewallet', 'saving'].includes(w.type))
    return recordActualRewardsCalm(card, st, calcPoints, calcCashback, alreadyRecorded, otherWallets)
  }

  // Calm Minimal record sheet: same field ids as the legacy dialog so
  // App._confirmRecordRewards reads either. The destination is a segmented
  // control backed by #v50-dest-value; the duplicate warning is a Calm dialog.
  const REWARD_DEST = {
    income: ['รายรับ', 'สร้างรายการรายรับเข้ากระเป๋าที่เลือก'],
    statement_credit: ['ลดหนี้บัตร', 'เครดิตคืนเข้าบัตร ลดยอดค้างชำระ ไม่นับเป็นรายรับ'],
    history_only: ['เก็บประวัติ', 'บันทึกไว้ดูย้อนหลัง ไม่กระทบยอดเงินใด'],
  }
  function recordActualRewardsCalm(card, st, calcPoints, calcCashback, alreadyRecorded, otherWallets) {
    const id = 'v50-record-rewards-dlg'
    const arg = MTSafeRender.jsArg
    document.getElementById(id)?.remove()
    const dest = otherWallets.length ? 'income' : 'history_only'
    const signedBal = n => `${Number(n || 0) < 0 && !S.settings?.hideMoney ? '−' : ''}${money(n || 0)}`
    const walletOpts = otherWallets.map(w => `<option value="${esc(w.id)}">${esc(`${w.name} (${signedBal(w.balance)})`)}</option>`).join('')
    const body = `<div class="reward-form-calm reward-record-calm">
      <p class="cm-caption reward-record-sub">${esc(`${card.name} · รอบ ${thaiDate(st.start)} – ${thaiDate(st.end)}`)}</p>
      ${alreadyRecorded ? `<div class="cm-banner reward-record-dup">${MTIcons.glyph('warn', 18)}<span>รอบนี้บันทึกแล้ว ถ้าบันทึกอีกครั้งจะเพิ่มเป็นอีกรายการ</span></div>` : ''}
      ${calcCashback ? `<div class="form-group"><label class="form-label" for="v50-actual-cashback">เงินคืนที่ได้จริง</label><div class="reward-suffix"><input class="form-input" type="number" inputmode="decimal" min="0" step="0.01" id="v50-actual-cashback" value="${calcCashback.toFixed(2)}"><span>บาท</span></div><span class="cm-hint">${esc(`ระบบคำนวณได้ ${money(calcCashback)}`)}</span></div>` : ''}
      ${calcPoints ? `<div class="form-group"><label class="form-label" for="v50-actual-points">คะแนนที่ได้จริง</label><div class="reward-suffix"><input class="form-input" type="number" inputmode="numeric" min="0" step="1" id="v50-actual-points" value="${calcPoints}"><span>คะแนน</span></div><span class="cm-hint">${esc(`ระบบคำนวณได้ ${calcPoints.toLocaleString('en-US')} คะแนน`)}</span></div>` : ''}
      <div class="form-group"><label class="form-label" for="v50-actual-date">วันที่ได้รับ</label><input class="form-input" type="date" id="v50-actual-date" value="${today()}"></div>
      ${calcCashback ? `<div class="form-group"><span class="form-label" id="v50-dest-label">เงินคืนบันทึกเป็น</span>
        <input type="hidden" id="v50-dest-value" value="${dest}">
        <div class="cm-seg reward-dest-seg" role="group" aria-labelledby="v50-dest-label">${Object.entries(REWARD_DEST).map(([v, [label]]) => `<button type="button" data-dest="${v}" aria-pressed="${v === dest}" onclick="App._setRewardDestCalm(${arg(v)})">${label}</button>`).join('')}</div>
        <span class="cm-hint" id="v50-dest-hint">${REWARD_DEST[dest][1]}</span></div>
      <div class="form-group" id="v50-income-wallet-row"${dest === 'income' ? '' : ' hidden'}><label class="form-label" for="v50-income-wallet">กระเป๋าที่รับเงินคืน</label><select class="form-input" id="v50-income-wallet">${walletOpts}</select></div>` : ''}
      <button type="button" class="cm-btn reward-record-save" onclick="App._confirmRecordRewards(${arg(card.id)}, ${arg(st.id)})">บันทึก</button>
    </div>`
    App.openDynamicSheet(id, 'บันทึกสิทธิประโยชน์ที่ได้จริง', body)
    document.getElementById(id)?.classList.add('reward-record-sheet')
  }
  App._setRewardDestCalm = function(value) {
    if (!REWARD_DEST[value]) return
    const input = document.getElementById('v50-dest-value')
    if (input) input.value = value
    document.querySelectorAll('.reward-dest-seg [data-dest]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.dest === value)))
    const hint = document.getElementById('v50-dest-hint')
    if (hint) hint.textContent = REWARD_DEST[value][1]
    const row = document.getElementById('v50-income-wallet-row')
    if (row) row.hidden = value !== 'income'
  }
  function closeRecordRewardsSheet() {
    const el = document.getElementById('v50-record-rewards-dlg')
    if (el?.classList.contains('reward-record-sheet')) App.closeDynamicSheet('v50-record-rewards-dlg')
    else el?.remove()
  }

  App._confirmRecordRewards = function(cardId, statementId) {
    const actualPoints   = parseInt(document.getElementById('v50-actual-points')?.value)   || 0
    const actualCashback = parseFloat(document.getElementById('v50-actual-cashback')?.value) || 0
    const destination    = document.querySelector('input[name="v50-dest"]:checked')?.value || document.getElementById('v50-dest-value')?.value || 'history_only'
    const incomeWalletId = document.getElementById('v50-income-wallet')?.value || ''
    const recordDate     = document.getElementById('v50-actual-date')?.value || today()

    if (actualCashback < 0) {
      if (App._showFieldError) App._showFieldError('v50-actual-cashback', 'ยอดเงินคืนต้องไม่ติดลบ')
      else notify('ยอดเงินคืนต้องไม่ติดลบ', 'error')
      return
    }
    if (actualPoints < 0) {
      if (App._showFieldError) App._showFieldError('v50-actual-points', 'คะแนนต้องไม่ติดลบ')
      else notify('คะแนนต้องไม่ติดลบ', 'error')
      return
    }
    if (actualCashback === 0 && actualPoints === 0) {
      notify('ไม่มียอดที่บันทึก', 'warn')
      return
    }

    // Idempotency guard: if this statement was already recorded, require a second
    // deliberate confirmation rather than silently double-counting.
    // The guard is bypassed when _forceRecordRewards is the caller.
    const alreadyRecorded = !App._rewardRecordBypassGuard && (S.rewardLedger || []).some(r =>
      r.statementId === statementId &&
      (r.type === 'cashback_received' || r.type === 'points_earned' ||
       r.type === 'cashback_statement_credit' || r.type === 'points_received')
    )
    if (alreadyRecorded) {
      App.showConfirm({
        title: 'บันทึกซ้ำ?',
        body: 'รอบนี้บันทึกสิทธิประโยชน์แล้ว ถ้าบันทึกอีกครั้งจะนับคะแนนหรือเงินคืนเพิ่มอีกรายการ',
        confirmLabel: 'บันทึกซ้ำ',
        danger: true,
        onConfirm: () => App._forceRecordRewards(cardId, statementId),
      })
      return
    }

    const incomeWallet = actualCashback > 0 && destination === 'income' ? walletById(incomeWalletId) : null
    if (actualCashback > 0 && destination === 'income' && !incomeWallet) {
      if (App._showFieldError) App._showFieldError('v50-income-wallet', 'กรุณาเลือกกระเป๋าที่รับเงินคืน')
      else notify('กรุณาเลือกกระเป๋าที่รับเงินคืน', 'error')
      return
    }
    const previousTransactions = S.transactions.slice()
    const previousRewardLedger = (S.rewardLedger || []).slice()
    closeRecordRewardsSheet()

    const card       = walletById(cardId)
    const rewardAcct = App.getRewardAccountForCard(cardId)
    const now        = nowISO()
    const ledgerId   = genId()

    // ── Points → reward account ledger
    if (actualPoints > 0) {
      if (rewardAcct) {
        S.rewardLedger.push({ id:genId(), type:'points_earned', accountId:rewardAcct.id, cardId, statementId, points:actualPoints, amount:0, date:recordDate, note:'รับคะแนนจากรอบบัญชี', createdAt:now })
      } else {
        S.rewardLedger.push({ id:genId(), type:'points_received', cardId, statementId, points:actualPoints, amount:0, date:recordDate, note:'รับคะแนน (ยังไม่ได้เชื่อมบัญชีคะแนน)', createdAt:now })
      }
    }

    // ── Cashback handling
    if (actualCashback > 0) {
      if (destination === 'income') {
        const tx = { id:genId(), type:'income', amount:actualCashback, walletId:incomeWalletId, categoryId:'other_income', merchant:'Cashback', note:`รับ Cashback ${card?.name||''}`, date:recordDate, isRewardReceived:true, statementId, rewardLedgerId:ledgerId, createdAt: now, createdSequence: nextTransactionCreationSequence() }
        S.transactions.unshift(tx)
        S.rewardLedger.push({ id:ledgerId, type:'cashback_received', cardId, statementId, amount:actualCashback, points:0, date:recordDate, note:'รับเป็นรายรับ', createdAt:now })
        App.recalculateWalletBalances?.({ save:false, recordSnapshot:true })
      } else if (destination === 'statement_credit') {
        const stCreditTx = {
          id: genId(), type: 'income', amount: actualCashback,
          walletId: cardId, categoryId: 'other_income',
          merchant: 'Cashback', note: `Statement Credit – ${card?.name || ''}`,
          date: recordDate, isRewardReceived: true, incomeTreatment: 'card_credit', statementId, rewardLedgerId: ledgerId,
          createdAt: now, createdSequence: nextTransactionCreationSequence(),
        }
        S.transactions.unshift(stCreditTx)
        S.rewardLedger.push({ id:ledgerId, type:'cashback_statement_credit', cardId, statementId, amount:actualCashback, points:0, date:recordDate, note:'เครดิตคืนลดหนี้บัตร', createdAt:now })
        App.recalculateWalletBalances?.({ save:false, recordSnapshot:true })
      } else {
        // history_only
        S.rewardLedger.push({ id:ledgerId, type:'cashback_received', cardId, statementId, amount:actualCashback, points:0, date:recordDate, note:'บันทึกเฉพาะประวัติ', createdAt:now })
      }
    }

    if (!persist('credit-reward')) {
      S.transactions = previousTransactions
      S.rewardLedger = previousRewardLedger
      App.recalculateWalletBalances?.({save:false,recordSnapshot:false})
      return
    }
    notify(`บันทึกแล้ว${actualPoints ? ` · ${actualPoints.toLocaleString('en-US')} คะแนน` : ''}${actualCashback ? ` · ${money(actualCashback)}` : ''}`, 'success')
    App.openRewardLedgerScreen(cardId)
  }

  // Force-record after the user explicitly confirmed a duplicate (second click).
  // Sets a bypass flag so the guard inside _confirmRecordRewards is skipped.
  App._forceRecordRewards = function(cardId, statementId) {
    App._rewardRecordBypassGuard = true
    try { App._confirmRecordRewards(cardId, statementId) } finally { App._rewardRecordBypassGuard = false }
  }

  // ── ═══════════════════════════════════════════════════════
  // DATA HEALTH CHECK
  // Detects common integrity issues. Does NOT modify data.
  // Call App.runDataHealthCheck() from console or More page.
  // ══════════════════════════════════════════════════════════
  // ── Calm Minimal data check (atlas "ความถูกต้องของข้อมูล"). The legacy
  // check only toasted and logged to the console, which a phone cannot show;
  // this groups the same findings into named checks on a screen.
  const HEALTH_CHECKS_CALM = [
    ['ids', 'รายการไม่ซ้ำและยอดถูกต้อง', /duplicate transaction ID|missing id|invalid amount/],
    ['wallets', 'ทุกรายการมีกระเป๋าที่ยังอยู่', /^tx\[.*(walletId|WalletId|cardId).*not found/],
    ['categories', 'หมวดหมู่ของรายการยังอยู่', /categoryId .* not found in categories/],
    ['future', 'รายการล่วงหน้าตั้งเป็นรายการตามแผน', /future-dated/],
    ['installments', 'แผนผ่อนครบงวดถูกต้อง', /installment/i],
    ['recurring', 'รายการประจำผูกกับกระเป๋าที่มีอยู่', /isRecurring|^recurring\[/],
    ['rewards', 'ประวัติคะแนนและเงินคืนไม่ซ้ำ', /rewardLedger/],
  ]

  App._openDataHealthCalm = function(result, stats = {}) {
    const I = window.MTIcons
    const e = MTSafeRender.escapeHtml
    const findings = [...result.errors.map(text => ({ text, level: 'error' })), ...result.warnings.map(text => ({ text, level: 'warn' }))]
    const groups = HEALTH_CHECKS_CALM.map(([key, label]) => ({ key, label, rows: [] }))
    const other = { key: 'other', label: 'เรื่องอื่น ๆ', rows: [] }
    findings.forEach(f => {
      const idx = HEALTH_CHECKS_CALM.findIndex(([, , re]) => re.test(f.text))
      ;(idx >= 0 ? groups[idx] : other).rows.push(f)
    })
    if (other.rows.length) groups.push(other)
    const passed = groups.filter(g => !g.rows.length).length
    const meta = S.settings?.storageMeta || {}
    const lastExport = meta.lastExportedAt ? new Date(meta.lastExportedAt) : null
    const exportDays = lastExport ? Math.floor((Date.now() - lastExport.getTime()) / 86400000) : null
    const exportOk = exportDays !== null && exportDays <= 7
    const row = g => {
      const bad = g.rows.length
      const isError = g.rows.some(r => r.level === 'error')
      const badge = bad ? `<span class="cm-badge ${isError ? 'expense' : 'amber'}">${isError ? 'ต้องแก้' : 'ควรดู'} ${bad} จุด</span>` : ''
      const detail = bad ? `<details class="hc-detail"><summary>ดูรายละเอียด${I.glyph('chevD', 14)}</summary><ul>${g.rows.slice(0, 20).map(r => `<li>${e(r.text)}</li>`).join('')}${bad > 20 ? `<li>และอีก ${bad - 20} จุด</li>` : ''}</ul></details>` : ''
      return `<div class="cm-row hc-row${bad ? ` is-${isError ? 'error' : 'warn'}` : ''}" data-check="${g.key}"><span class="hc-ic" aria-hidden="true">${I.glyph(bad ? 'warn' : 'check', 16)}</span><div class="cm-row-main"><div class="cm-row-title">${e(g.label)}</div>${badge ? `<div class="cm-row-badges">${badge}</div>` : ''}${detail}</div></div>`
    }
    const when = new Date()
    App.openSubScreen(`<div class="sub-header cm-subhead"><button type="button" class="btn-icon" aria-label="กลับ" onclick="App.closeSubScreen()">${I.glyph('chevL', 22)}</button><h2>ความถูกต้องของข้อมูล</h2><button type="button" class="btn-icon" aria-label="ตรวจอีกครั้ง" onclick="App.runDataHealthCheck()">${I.glyph('refresh', 20)}</button></div>
      <div class="sub-scroll hc-calm">
        <section class="hc-hero">
          <div class="cm-hero">ผ่าน ${passed} จาก ${groups.length} ข้อ</div>
          <p class="cm-caption">ตรวจเมื่อ ${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')} · ${Number(stats.transactions || 0).toLocaleString('en-US')} รายการ · ${Number(stats.wallets || 0).toLocaleString('en-US')} กระเป๋า · ไม่แก้ข้อมูลให้อัตโนมัติ</p>
        </section>
        <div class="cm-card hc-list">${groups.map(row).join('')}
          <div class="cm-row hc-row${exportOk ? '' : ' is-warn'}" data-check="backup"><span class="hc-ic" aria-hidden="true">${I.glyph(exportOk ? 'check' : 'warn', 16)}</span><div class="cm-row-main"><div class="cm-row-title">สำรองข้อมูลภายใน 7 วัน</div><div class="cm-row-sub">${exportDays === null ? 'ยังไม่เคยส่งออกข้อมูล' : exportDays === 0 ? 'ส่งออกล่าสุดวันนี้' : `ส่งออกล่าสุด ${exportDays} วันก่อน`}</div></div>${exportOk ? '' : '<button type="button" class="cm-btn ghost sm" onclick="App.exportData()">สำรอง</button>'}</div>
        </div>
        <button type="button" class="cm-row cm-card hc-link" onclick="App.openBalanceRepairScreen()">${I.tile('wallet', { size: 'sm' })}<span class="cm-row-main"><span class="cm-row-title">ตรวจยอดคงเหลือของกระเป๋า</span><span class="cm-row-sub">เทียบยอดที่เก็บไว้กับยอดที่คำนวณจากรายการ</span></span><span class="cm-chev">${I.glyph('chevR', 18)}</span></button>
      </div>`, { animate: !document.querySelector('#sub-screen .hc-calm') })
  }

  App.runDataHealthCheck = function() {
    const warnings = [], errors = []
    const todayStr = getTODAY()

    const txns     = S.transactions  || []
    const wallets  = S.wallets        || []
    const cats     = [...(S.categories?.expense || []), ...(S.categories?.income || [])]
    const rLedger  = S.rewardLedger   || []
    const recurring = S.recurring    || []

    const walletIds   = new Set(wallets.map(w => w.id).filter(Boolean))
    const catIds      = new Set(cats.map(c => c.id).filter(Boolean))
    const txIdsSeen   = new Set()
    const installmentGroups = new Map()

    txns.forEach((t, i) => {
      const ref = `tx[${i}] id=${t.id || '(none)'}`

      // Duplicate IDs
      if (t.id) {
        if (txIdsSeen.has(t.id)) errors.push(`${ref}: duplicate transaction ID`)
        else txIdsSeen.add(t.id)
      } else {
        warnings.push(`${ref}: missing id`)
      }

      // Missing or invalid amount
      const amt = Number(t.amount)
      if (!Number.isFinite(amt) || amt < 0) errors.push(`${ref}: invalid amount (${t.amount})`)

      // All transaction types share the ledger wallet-reference contract.
      const referenceIssues = window.MTLedger?.validateTransactionWalletReferences?.(t, walletIds) || []
      referenceIssues.forEach(issue => {
        const label = `${issue.field} "${issue.value || ''}"`
        if (issue.field === 'walletId') errors.push(`${ref}: ${label} not found`)
        else warnings.push(`${ref}: ${label} not found`)
      })

      // Orphaned category
      if (t.categoryId && !catIds.has(t.categoryId))
        warnings.push(`${ref}: categoryId "${t.categoryId}" not found in categories`)

      // Future-dated non-scheduled transactions (may be intentional but flag for review)
      if (t.date > todayStr && t.scheduled !== true && !t.installmentGroupId)
        warnings.push(`${ref}: future-dated (${t.date}) without scheduled flag — will affect balance if date is today or past`)

      // Installment without group parent
      if (t.isInstallment && !t.installmentGroupId)
        warnings.push(`${ref}: isInstallment=true but no installmentGroupId`)

      if (t.installmentGroupId) {
        const group = installmentGroups.get(t.installmentGroupId) || []
        group.push(t)
        installmentGroups.set(t.installmentGroupId, group)
      }

      // Recurring transaction without template reference
      if (t.isRecurring && !t.sourceRecurringId)
        warnings.push(`${ref}: isRecurring=true but no sourceRecurringId`)
    })

    installmentGroups.forEach((rows, groupId) => {
      const refs = rows.map(row => Number(row.installmentNo))
      const months = rows.map(row => Number(row.installmentMonths))
      const monthValues = [...new Set(months)]
      const expectedMonths = monthValues.length === 1 && Number.isSafeInteger(monthValues[0]) ? monthValues[0] : null
      const uniqueNos = new Set(refs)
      if (rows.some(row => row.isInstallment !== true))
        warnings.push(`installment group "${groupId}": row missing isInstallment flag`)
      if (refs.some(no => !Number.isSafeInteger(no) || no < 1) || uniqueNos.size !== refs.length)
        warnings.push(`installment group "${groupId}": duplicate installmentNo`)
      if (expectedMonths === null || expectedMonths < 2 || rows.length !== expectedMonths || refs.some(no => no > expectedMonths))
        warnings.push(`installment group "${groupId}": incomplete installment count`)
      const invalidDeclaredTotal = rows.some(row => row.installmentTotalAmount !== undefined && !Number.isFinite(Number(row.installmentTotalAmount)))
      if (invalidDeclaredTotal)
        warnings.push(`installment group "${groupId}": invalid total metadata`)
      const declaredTotals = rows.map(row => Number(row.installmentTotalAmount)).filter(Number.isFinite)
      const declaredTotal = declaredTotals.length ? Math.max(...declaredTotals) : 0
      const actualTotal = Math.round(rows.reduce((sum, row) => sum + Number(row.amount || 0), 0) * 100) / 100
      if (declaredTotal > 0 && Math.abs(actualTotal - declaredTotal) > 0.01)
        warnings.push(`installment group "${groupId}": total mismatch`)
    })

    // Duplicate reward ledger entries per statement
    const rewardByStatement = {}
    rLedger.forEach(r => {
      if (!r.statementId) return
      const key = `${r.statementId}:${r.type}`
      rewardByStatement[key] = (rewardByStatement[key] || 0) + 1
    })
    Object.entries(rewardByStatement).forEach(([key, count]) => {
      if (count > 1) warnings.push(`rewardLedger: possible duplicate for key "${key}" (${count} entries)`)
    })

    // Orphaned reward ledger — references non-existent card
    rLedger.forEach((r, i) => {
      if (r.cardId && !walletIds.has(r.cardId))
        warnings.push(`rewardLedger[${i}]: cardId "${r.cardId}" not found`)
    })

    // Recurring templates without wallets
    recurring.forEach((r, i) => {
      if (r.walletId && !walletIds.has(r.walletId))
        warnings.push(`recurring[${i}] id=${r.id}: walletId "${r.walletId}" not found`)
    })

    const result = { errors, warnings, ok: errors.length === 0 }
    const lines = [
      `=== Data Health Check (${todayStr}) ===`,
      `Transactions: ${txns.length} · Wallets: ${wallets.length} · RewardLedger: ${rLedger.length}`,
      `Errors: ${errors.length} · Warnings: ${warnings.length}`,
      ...(errors.length ? ['', '── ERRORS ──', ...errors] : []),
      ...(warnings.length ? ['', '── WARNINGS ──', ...warnings] : []),
      ...(errors.length === 0 && warnings.length === 0 ? ['✓ ไม่พบปัญหา'] : []),
    ]
    console.log(lines.join('\n'))
    App._openDataHealthCalm(result, { transactions: txns.length, wallets: wallets.length })
    return result
  }

  // ── ═══════════════════════════════════════════════════════
  // CENTRALIZED REWARDS BOOK
  // ══════════════════════════════════════════════════════════

  // ── Calm Minimal reward points + shared credit limits (atlas "บัญชีคะแนน" /
  // "ประวัติคะแนน" / "เพิ่มบัญชีคะแนน" / "กลุ่มวงเงินร่วม" / "ฟอร์มกลุ่มวงเงิน").
  // Points accounts are cards with the balance and its baht value; the recent
  // and history lists share one row (tile · what happened · when · +/- points).
  // Both forms can link credit cards directly with chips.
  const jsArgR = v => MTSafeRender.jsArg(String(v ?? ''))
  const REWARD_KIND = {
    cashback_received: ['รับเงินคืน', 'cashback'],
    cashback_statement_credit: ['เครดิตเงินคืนลดยอดบัตร', 'cashback'],
    points_earned: ['ได้คะแนน', 'star'],
    points_received: ['ได้คะแนน', 'star'],
    points_adjustment: ['ปรับคะแนน', 'sliders'],
    points_redeemed: ['แลกคะแนน', 'gift'],
    history_only: ['บันทึกประวัติ', 'clipboard'],
  }
  const fmtPts = n => Math.floor(Math.abs(Number(n) || 0)).toLocaleString('th-TH')

  function rewardPointValue(acct) {
    const cfg = App.normalizePointValueConfig?.(acct?.pointsValue || null)
    return cfg
      ? { pts: cfg.avgPoints, baht: cfg.avgBaht, isDefault: false }
      : { pts: App.DEFAULT_POINT_VALUE_POINTS || 1000, baht: App.DEFAULT_POINT_VALUE_BAHT || 100, isDefault: true }
  }

  function rewardLedgerRowCalm(r) {
    const I = window.MTIcons
    const [label, tile] = REWARD_KIND[r.type] || ['รายการคะแนน', 'star']
    const pts = Number(r.points || 0)
    const amt = Number(r.amount || 0)
    const out = r.type === 'points_redeemed' || pts < 0
    const card = r.cardId ? walletById(r.cardId) : null
    const acct = r.accountId ? (S.rewardAccounts || []).find(a => a.id === r.accountId) : null
    const title = r.note && r.note !== label ? r.note : label
    const sub = [title !== label ? label : '', thaiDate(r.date || ''), card?.name || acct?.name || ''].filter(Boolean).join(' · ')
    const value = pts
      ? `<span class="${out ? 'cm-out' : 'cm-in'}">${out ? '−' : '+'}${fmtPts(pts)}</span>${amt > 0 ? `<small>${esc(money(amt))}</small>` : '<small>คะแนน</small>'}`
      : amt > 0 ? `<span class="cm-in">+${esc(money(amt))}</span>` : '<span class="cm-neutral">–</span>'
    return `<div class="cm-row reward-row">${I.tile(tile)}<div class="cm-row-main"><div class="cm-row-title">${esc(title)}</div><div class="cm-row-sub">${esc(sub)}</div></div><div class="cm-row-value">${value}</div></div>`
  }

  const byDateDesc = (a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.createdAt || '').localeCompare(String(a.createdAt || ''))

  function openRewardLedgerCalm(cardId, animate) {
    const I = window.MTIcons
    const tab = S.rewardLedgerTab
    const cards = (S.wallets || []).filter(w => w.type === 'credit')
    const accounts = S.rewardAccounts || []
    let body = ''
    if (tab === 'accounts') {
      if (!accounts.length) {
        body = `<div class="cm-empty">${I.tile('star', { size: 'xl' })}<b>ยังไม่มีบัญชีคะแนน</b><p>รวมคะแนนจากบัตรหลายใบไว้ในบัญชีเดียว ดูยอดและมูลค่าเป็นบาทได้ทันที</p><button type="button" class="cm-btn sm" onclick="App.openRewardAccountForm()">${I.glyph('plus', 18)}เพิ่มบัญชีคะแนน</button></div>`
      } else {
        const acctCards = accounts.map(acct => {
          const balance = App.getRewardAccountBalance(acct.id)
          const pv = rewardPointValue(acct)
          const worth = pv.pts > 0 ? balance * pv.baht / pv.pts : 0
          const linked = App.getLinkedCardsForAccount(acct.id)
          return `<div class="cm-card reward-acct" role="button" tabindex="0" aria-label="${esc(`จัดการ ${acct.name}`)}" onclick="App.openRewardAccountForm(${jsArgR(acct.id)})">
            ${I.tile('star', { size: 'lg' })}
            <div class="cm-caption reward-acct-name">${esc(acct.name)}${acct.issuer ? ` · ${esc(acct.issuer)}` : ''}</div>
            <div class="cm-hero md">${balance.toLocaleString('th-TH')} <small>คะแนน</small></div>
            <p class="reward-acct-sub">${esc(`${pv.pts.toLocaleString('th-TH')} คะแนน = ${money(pv.baht)}${pv.isDefault ? ' (ค่าเริ่มต้น)' : ''} · มูลค่าประมาณ ${money(worth)}`)}</p>
            <p class="cm-caption">${esc(linked.length ? `ผูกกับ ${linked.map(c => c.name).join(', ')}` : 'ยังไม่ได้ผูกบัตร แตะเพื่อเลือกบัตร')}</p>
          </div>`
        }).join('')
        const ids = new Set(accounts.map(a => a.id))
        const recent = (S.rewardLedger || []).filter(r => (r.accountId && ids.has(r.accountId)) || String(r.type || '').startsWith('points')).slice().sort(byDateDesc).slice(0, 5)
        body = `${acctCards}
          ${recent.length ? `<div class="cm-label"><span>ล่าสุด</span></div><div class="cm-card">${recent.map(rewardLedgerRowCalm).join('')}</div>` : ''}
          <button type="button" class="cm-btn ghost reward-redeem-btn" onclick="App._rewardRedeemPickCalm()">บันทึกการแลกคะแนน</button>`
      }
    } else if (tab === 'pending') {
      const rows = cards.map(c => {
        const st = App.getCardStatement?.(c.id)
        if (!st || !(st.reward?.points > 0 || st.reward?.cashback > 0)) return ''
        const recorded = statementRewardRecorded(st.id)
        const what = [st.reward.points ? `${fmtPts(st.reward.points)} คะแนน` : '', st.reward.cashback ? money(st.reward.cashback) : ''].filter(Boolean).join(' · ')
        return `<div class="cm-row reward-pending-row">${I.tile(I.iconFor(c, 'card'))}
          <div class="cm-row-main"><div class="cm-row-title">${esc(c.name)}</div><div class="cm-row-sub">${esc(`รอบ ${thaiDate(st.start)} – ${thaiDate(st.end)} · ${what}`)}</div>${recorded ? '<div class="cm-row-badges"><span class="cm-badge income">บันทึกแล้ว</span></div>' : ''}</div>
          <button type="button" class="cm-btn sm${recorded ? ' ghost' : ''}" onclick="App.recordActualRewards(${jsArgR(c.id)})">${recorded ? 'แก้ยอดที่บันทึก' : 'บันทึกยอด'}</button>
        </div>`
      }).filter(Boolean).join('')
      body = rows
        ? `<p class="cm-caption reward-tab-note">ยอดที่แอปคำนวณจากรอบบัตรปัจจุบัน บันทึกยอดจริงเมื่อธนาคารให้แล้ว</p><div class="cm-card">${rows}</div>`
        : `<div class="cm-empty">${I.tile('gift', { size: 'xl' })}<b>ไม่มีสิทธิ์รอรับ</b><p>เมื่อรอบบัตรมีเงินคืนหรือคะแนน จะขึ้นที่นี่ให้บันทึกยอดจริง</p></div>`
    } else {
      const selected = cardId && cardId !== 'all' && cards.some(c => c.id === cardId) ? cardId : ''
      const rows = (S.rewardLedger || [])
        .filter(r => !selected || r.cardId === selected || (r.accountId && App.getLinkedCardsForAccount(r.accountId).some(c => c.id === selected)))
        .slice().sort(byDateDesc)
      const groups = []
      rows.forEach(r => {
        const [y, m] = String(r.date || '').split('-').map(Number)
        const key = y && m ? `${TH_MONTHS_SHORT[m - 1]} ${y + 543}` : 'ไม่ระบุวันที่'
        const last = groups[groups.length - 1]
        if (last && last.key === key) last.rows.push(r)
        else groups.push({ key, rows: [r] })
      })
      const chips = cards.length > 1 ? `<div class="cm-chips reward-hist-chips" role="group" aria-label="กรองตามบัตร">
          <button type="button" class="cm-chip" aria-pressed="${!selected}" onclick="App.openRewardLedgerScreen('all','history',false)">ทุกบัตร</button>
          ${cards.map(c => `<button type="button" class="cm-chip" aria-pressed="${c.id === selected}" onclick="App.openRewardLedgerScreen(${jsArgR(c.id)},'history',false)">${esc(c.name)}</button>`).join('')}
        </div>` : ''
      body = chips + (groups.length
        ? groups.map(g => `<div class="cm-label"><span>${esc(g.key)}</span></div><div class="cm-card">${g.rows.map(rewardLedgerRowCalm).join('')}</div>`).join('')
        : `<div class="cm-empty">${I.tile('clipboard', { size: 'xl' })}<b>ยังไม่มีประวัติ</b><p>คะแนนและเงินคืนที่บันทึกจะเรียงตามเดือนที่นี่</p></div>`)
    }
    const seg = [['accounts', 'บัญชีคะแนน'], ['pending', 'สิทธิ์รอรับ'], ['history', 'ประวัติ']]
      .map(([key, label]) => `<button type="button" aria-pressed="${tab === key}" onclick="App.openRewardLedgerScreen(${jsArgR(cardId)},'${key}',false)">${label}</button>`).join('')
    App.openSubScreen(`<div class="sub-header cm-subhead">
        <button type="button" class="btn-icon" aria-label="กลับ" onclick="App.closeSubScreen()">${I.glyph('chevL', 22)}</button>
        <h2>บัญชีคะแนน</h2>
        <button type="button" class="btn-icon" aria-label="เพิ่มบัญชีคะแนน" onclick="App.openRewardAccountForm()">${I.glyph('plus', 22)}</button>
      </div>
      <div class="sub-scroll reward-calm">
        <div class="cm-seg reward-seg" role="group" aria-label="บัญชีคะแนน">${seg}</div>
        ${body}
      </div>`, { animate })
  }

  App._rewardRedeemPickCalm = function() {
    const accounts = S.rewardAccounts || []
    if (accounts.length === 1) return App._openRewardRedeemCalm(accounts[0].id)
    App.openActionSheet({
      title: 'แลกคะแนนจากบัญชีไหน',
      actions: accounts.map(a => ({ label: `${a.name} · ${App.getRewardAccountBalance(a.id).toLocaleString('th-TH')} คะแนน`, icon: 'star', run: () => App._openRewardRedeemCalm(a.id) })),
    })
  }

  App._openRewardRedeemCalm = function(accountId) {
    const acct = (S.rewardAccounts || []).find(a => a.id === accountId)
    if (!acct) return
    const balance = App.getRewardAccountBalance(acct.id)
    App.openDynamicSheet('reward-redeem-sheet', 'บันทึกการแลกคะแนน', `<div class="reward-form-calm">
        <p class="cm-caption">${esc(`${acct.name} · มี ${balance.toLocaleString('th-TH')} คะแนน`)}</p>
        <div class="form-group"><label class="form-label" for="rr-points">ใช้ไปกี่คะแนน</label><div class="reward-suffix"><input class="form-input" id="rr-points" type="number" inputmode="numeric" min="1" step="1" placeholder="0"><span>คะแนน</span></div></div>
        <div class="form-group"><label class="form-label" for="rr-note">แลกเป็นอะไร</label><input class="form-input" id="rr-note" maxlength="80" placeholder="เช่น บัตรกำนัล ฿500"></div>
        <div class="form-group"><label class="form-label" for="rr-date">วันที่</label><input class="form-input" id="rr-date" type="date" value="${esc(today())}"></div>
      </div>`,
      `<button type="button" class="cm-btn sm" onclick="App._saveRewardRedeemCalm(${jsArgR(acct.id)})">บันทึก</button>`)
  }

  App._saveRewardRedeemCalm = function(accountId) {
    const points = parseInt(document.getElementById('rr-points')?.value, 10) || 0
    const note = String(document.getElementById('rr-note')?.value || '').trim()
    const date = String(document.getElementById('rr-date')?.value || '') || today()
    const balance = App.getRewardAccountBalance(accountId)
    if (points <= 0) { notify('ใส่จำนวนคะแนนที่ใช้', 'error'); return }
    if (points > balance) { notify(`มีคะแนนแค่ ${balance.toLocaleString('th-TH')} คะแนน`, 'error'); return }
    const before = (S.rewardLedger || []).slice()
    S.rewardLedger.push({ id: genId(), type: 'points_redeemed', accountId, cardId: '', statementId: '', points, amount: 0, date, note: note ? `แลก ${note}` : 'แลกคะแนน', createdAt: nowISO() })
    if (!persist()) { S.rewardLedger = before; return }
    App.closeDynamicSheet('reward-redeem-sheet')
    App.openRewardLedgerScreen('', 'accounts', false)
    notify(`บันทึกการแลก ${points.toLocaleString('th-TH')} คะแนนแล้ว`, 'success')
  }

  // Credit-card chips for the two forms. Pressed = linked to this account/group.
  function cardLinkChipsCalm(cls, isOn, label) {
    const cards = (S.wallets || []).filter(w => w.type === 'credit' && !w.archived)
    if (!cards.length) return '<p class="cm-caption">ยังไม่มีบัตรเครดิต</p>'
    return `<div class="cm-chips" role="group" aria-label="${esc(label)}">${cards.map(c => `<button type="button" class="cm-chip ${cls}" data-card-id="${esc(c.id)}" aria-pressed="${!!isOn(c)}" onclick="this.setAttribute('aria-pressed', this.getAttribute('aria-pressed') === 'true' ? 'false' : 'true')">${window.MTIcons.tile(window.MTIcons.iconFor(c, 'card'), { size: 'sm' })}${esc(c.name)}</button>`).join('')}</div>`
  }

  function linkedChipIds(sheetId, cls) {
    const chips = [...document.querySelectorAll(`#${sheetId} .${cls}`)]
    return chips.length ? chips.map(el => ({ id: el.dataset.cardId, on: el.getAttribute('aria-pressed') === 'true' })) : null
  }

  function openRewardAccountFormCalm(accountId, a) {
    const pv = App.normalizePointValueConfig?.(a?.pointsValue || null)
    const fallbackPts = App.DEFAULT_POINT_VALUE_POINTS || 1000
    const fallbackBaht = App.DEFAULT_POINT_VALUE_BAHT || 100
    const balance = a ? App.getRewardAccountBalance(a.id) : 0
    App.openDynamicSheet('reward-account-form-overlay', `${a ? 'แก้ไข' : 'เพิ่ม'}บัญชีคะแนน`, `<div class="reward-form-calm">
        ${a ? `<p class="cm-caption">${esc(`คะแนนตอนนี้ ${balance.toLocaleString('th-TH')} คะแนน`)}</p>` : ''}
        <div class="form-group"><label class="form-label" for="ra-name">ชื่อบัญชี</label><input class="form-input" id="ra-name" value="${esc(a?.name || '')}" placeholder="เช่น KTC Forever Points"></div>
        <div class="form-group"><label class="form-label" for="ra-issuer">ผู้ออกบัตร / ธนาคาร</label><input class="form-input" id="ra-issuer" list="ra-issuer-list" value="${esc(a?.issuer || '')}" placeholder="เช่น KTC"><datalist id="ra-issuer-list">${KNOWN_ISSUERS.map(i => `<option value="${i}">`).join('')}</datalist></div>
        <div class="form-group"><span class="form-label">ผูกกับบัตร</span>${cardLinkChipsCalm('ra-card-link', c => a && c.rewardAccountId === a.id, 'บัตรที่ผูกกับบัญชีนี้')}<span class="cm-hint">คะแนนของบัตรที่เลือกจะรวมในบัญชีนี้</span></div>
        <div class="reward-pair">
          <div class="form-group"><label class="form-label" for="ra-point-value-points">ทุก ๆ</label><div class="reward-suffix"><input class="form-input" id="ra-point-value-points" type="number" inputmode="numeric" min="1" step="1" value="${pv?.avgPoints || ''}" placeholder="${fallbackPts}"><span>คะแนน</span></div></div>
          <div class="form-group"><label class="form-label" for="ra-point-value-baht">มีมูลค่า</label><div class="reward-suffix"><input class="form-input" id="ra-point-value-baht" type="number" inputmode="decimal" min="0.01" step="0.01" value="${pv?.avgBaht || ''}" placeholder="${fallbackBaht}"><span>บาท</span></div></div>
        </div>
        <span class="cm-hint reward-pair-hint">${esc(`เว้นว่างได้ จะใช้ ${fallbackPts.toLocaleString('th-TH')} คะแนน = ${money(fallbackBaht)}`)}</span>
        <div class="form-group"><label class="form-label" for="ra-opening">คะแนนตั้งต้น</label><input class="form-input" id="ra-opening" type="number" inputmode="numeric" min="0" value="${a?.openingBalance || 0}"><span class="cm-hint">คะแนนที่มีอยู่แล้วก่อนเริ่มใช้แอป</span></div>
        ${a ? `<div class="form-group"><label class="form-label" for="ra-adjust-points">ปรับคะแนน (+ เพิ่ม / − ลด)</label><input class="form-input" id="ra-adjust-points" type="number" inputmode="numeric" placeholder="เช่น 500 หรือ -200"></div>
        <div class="form-group"><label class="form-label" for="ra-adjust-note">เหตุผลที่ปรับ</label><input class="form-input" id="ra-adjust-note" placeholder="เช่น คะแนนจากโปรโมชัน"></div>
        <button type="button" class="cm-btn text danger reward-form-delete" onclick="App.deleteRewardAccount(${jsArgR(a.id)})">ลบบัญชีคะแนนนี้</button>` : ''}
      </div>`,
      `<button type="button" class="cm-btn sm" onclick="App.saveRewardAccount(${jsArgR(accountId || '')})">บันทึก</button>`)
  }

  App.openCreditLimitGroupScreen = function() {
    const I = window.MTIcons
    const groups = S.creditLimitGroups || []
    const body = groups.length ? groups.map(g => {
      const cards = App.getCreditCardsInLimitGroup(g.id)
      const limit = Number(g.limit || 0)
      const used = App.getCreditUsageForLimitGroup(g.id)
      const avail = Math.max(0, limit - used)
      const pct = limit > 0 ? Math.min(100, (used / limit) * 100) : 0
      const tone = pct >= 100 ? 'over' : pct > 80 ? 'warn' : 'ink'
      const rows = cards.map(c => {
        const cu = App.getCreditUsageForCard(c.id)
        const share = limit > 0 ? Math.round((cu / limit) * 100) : 0
        return `<div class="cm-row limit-card-row" role="button" tabindex="0" aria-label="${esc(`เปิด ${c.name}`)}" onclick="App.openCCDetail(${jsArgR(c.id)})">${I.tile(I.iconFor(c, 'card'))}<div class="cm-row-main"><div class="cm-row-title">${esc(c.name)}</div><div class="cm-row-sub">${esc(`${share}% ของวงเงินรวม`)}</div></div><div class="cm-row-value">${esc(money(cu))}</div></div>`
      }).join('')
      return `<div class="cm-card limit-calm-card">
          <div class="limit-calm-top"><b>${esc(g.name)}</b><button type="button" class="btn-icon" aria-label="${esc(`แก้ไข ${g.name}`)}" onclick="App.openCreditLimitGroupForm(${jsArgR(g.id)})">${I.glyph('edit', 20)}</button></div>
          <div class="cm-caption">คงเหลือ</div>
          <div class="cm-hero md">${esc(money(avail))}</div>
          <div class="cm-meter ${tone}" role="progressbar" aria-valuemin="0" aria-valuemax="${limit}" aria-valuenow="${Math.min(used, limit)}" aria-label="ใช้วงเงินร่วม"><i style="--v:${pct.toFixed(1)}%"></i></div>
          <p class="cm-caption limit-calm-used">${esc(`ใช้ไป ${money(used)} จากวงเงินรวม ${money(limit)}`)}</p>
        </div>
        <div class="cm-label"><span>บัตรในกลุ่ม</span><span>${cards.length} ใบ</span></div>
        ${rows ? `<div class="cm-card">${rows}</div>` : '<p class="cm-caption limit-calm-none">ยังไม่มีบัตรในกลุ่มนี้ แตะแก้ไขเพื่อเลือกบัตร</p>'}`
    }).join('') : `<div class="cm-empty">${I.tile('layers', { size: 'xl' })}<b>ยังไม่มีกลุ่มวงเงินร่วม</b><p>บัตรหลายใบที่ธนาคารให้ใช้วงเงินก้อนเดียวกัน รวมไว้เป็นกลุ่มเพื่อดูวงเงินคงเหลือจริง</p><button type="button" class="cm-btn sm" onclick="App.openCreditLimitGroupForm()">${I.glyph('plus', 18)}สร้างกลุ่ม</button></div>`
    App.openSubScreen(`<div class="sub-header cm-subhead">
        <button type="button" class="btn-icon" aria-label="กลับ" onclick="App.closeSubScreen()">${I.glyph('chevL', 22)}</button>
        <h2>กลุ่มวงเงินร่วม</h2>
        <button type="button" class="btn-icon" aria-label="สร้างกลุ่มวงเงิน" onclick="App.openCreditLimitGroupForm()">${I.glyph('plus', 22)}</button>
      </div>
      <div class="sub-scroll limit-calm">${body}</div>`)
  }

  function openCreditLimitGroupFormCalm(groupId, g) {
    App.openDynamicSheet('credit-limit-group-form-overlay', `${g ? 'แก้ไข' : 'สร้าง'}กลุ่มวงเงิน`, `<div class="reward-form-calm">
        <div class="form-group"><label class="form-label" for="clg-name">ชื่อกลุ่ม</label><input class="form-input" id="clg-name" value="${esc(g?.name || '')}" placeholder="เช่น วงเงินร่วม KTC"></div>
        <div class="form-group"><label class="form-label" for="clg-issuer">ผู้ออกบัตร / ธนาคาร</label><input class="form-input" id="clg-issuer" list="clg-issuer-list" value="${esc(g?.issuer || '')}" placeholder="เช่น KTC"><datalist id="clg-issuer-list">${KNOWN_ISSUERS.map(i => `<option value="${i}">`).join('')}</datalist></div>
        <div class="form-group"><label class="form-label" for="clg-limit">วงเงินรวม</label><div class="reward-suffix"><input class="form-input" id="clg-limit" type="number" inputmode="decimal" min="0" value="${g?.limit || ''}" placeholder="0"><span>บาท</span></div></div>
        <div class="form-group"><span class="form-label">บัตรในกลุ่ม</span>${cardLinkChipsCalm('clg-card-link', c => g && c.creditLimitMode === 'shared' && c.creditLimitGroupId === g.id, 'บัตรในกลุ่ม')}<span class="cm-hint">บัตรในกลุ่มเดียวกันจะใช้วงเงินก้อนเดียวกัน</span></div>
        ${g ? `<button type="button" class="cm-btn text danger reward-form-delete" onclick="App.deleteCreditLimitGroup(${jsArgR(g.id)})">ลบกลุ่มนี้</button>` : ''}
      </div>`,
      `<button type="button" class="cm-btn sm" onclick="App.saveCreditLimitGroup(${jsArgR(groupId || '')})">บันทึก</button>`)
  }

  App.openRewardLedgerScreen = function(cardId = '', tab = S.rewardLedgerTab || 'accounts', animate = true) {
    migrateToV5()
    S.rewardLedgerTab = ['accounts', 'pending', 'history'].includes(tab) ? tab : 'accounts'
    return openRewardLedgerCalm(cardId, animate)
  }

  // ── ═══════════════════════════════════════════════════════
  // REWARD ACCOUNT MANAGEMENT
  // ══════════════════════════════════════════════════════════

  App.openDynamicSheet = function(id, title, bodyHtml, actionsHtml = '') {
    App._commitPendingUndo?.()
    let overlay = document.getElementById(id)
    if (!overlay) {
      overlay = document.createElement('div')
      overlay.id = id
      overlay.className = 'overlay'
      overlay.dataset.dynamic = '1'
      document.body.appendChild(overlay)
    }
    overlay.innerHTML = `
      <div class="overlay-backdrop" onclick="App.closeDynamicSheet(${MTSafeRender.jsArg(id)})"></div>
      <div class="sheet">
        <div class="sheet-handle"></div>
        <div class="sheet-header">
          <h2>${esc(title)}</h2>
          <div style="display:flex;align-items:center;gap:6px">
            ${actionsHtml}
            <button class="btn-icon" onclick="App.closeDynamicSheet(${MTSafeRender.jsArg(id)})" aria-label="ปิด">${MTIcons.glyph('x', 18)}</button>
          </div>
        </div>
        <div class="sheet-body">${bodyHtml}</div>
      </div>`
    App.openOverlay(id)
  }

  App.closeDynamicSheet = function(id) {
    const overlay = document.getElementById(id)
    if (!overlay) return
    App.closeOverlay(id)
    setTimeout(() => {
      if (!overlay.classList.contains('open')) overlay.remove()
    }, 390)
  }

  App.openRewardAccountForm = function(accountId) {
    const a = accountId ? (S.rewardAccounts||[]).find(x => x.id === accountId) : null
    const pointValueCfg = App.normalizePointValueConfig?.(a?.pointsValue || null)
    const balance = a ? App.getRewardAccountBalance(a.id) : 0
    return openRewardAccountFormCalm(accountId, a)
  }

  App.saveRewardAccount = function(id) {
    const name    = document.getElementById('ra-name')?.value.trim()
    const issuer  = document.getElementById('ra-issuer')?.value.trim() || ''
    const opening = parseInt(document.getElementById('ra-opening')?.value) || 0
    const rawAvgPoints = String(document.getElementById('ra-point-value-points')?.value || '').trim()
    const rawAvgBaht = String(document.getElementById('ra-point-value-baht')?.value || '').trim()
    const hasPartialPointValue = !!((rawAvgPoints && !rawAvgBaht) || (!rawAvgPoints && rawAvgBaht))
    if (!name) { App._showFieldError('ra-name', 'กรุณากรอกชื่อบัญชีคะแนน'); return }
    if (hasPartialPointValue) {
      notify('กรุณากรอกมูลค่าแต้มเฉลี่ยให้ครบทั้งแต้มและบาท หรือเว้นว่างทั้งคู่', 'error')
      return
    }
    const pointsValue = rawAvgPoints && rawAvgBaht
      ? App.normalizePointValueConfig?.({ avgPoints: Number(rawAvgPoints), avgBaht: Number(rawAvgBaht) })
      : null
    if (rawAvgPoints && rawAvgBaht && !pointsValue) {
      notify('มูลค่าแต้มเฉลี่ยต้องมากกว่า 0', 'error')
      return
    }
    const rawAdjustPoints = id ? String(document.getElementById('ra-adjust-points')?.value || '').trim() : ''
    const adjustPoints = rawAdjustPoints ? parseInt(rawAdjustPoints, 10) || 0 : 0
    const adjustNote = document.getElementById('ra-adjust-note')?.value.trim() || 'ปรับคะแนน'
    if (rawAdjustPoints) {
      const bal = App.getRewardAccountBalance(id)
      if (!adjustPoints) { notify('กรุณาระบุจำนวนคะแนนที่ปรับให้ถูกต้อง หรือเว้นว่างไว้', 'error'); return }
      if (bal + adjustPoints < 0) { notify(`คะแนนหลังปรับจะติดลบ (${(bal+adjustPoints).toLocaleString('en-US')}) กรุณาตรวจสอบ`, 'error'); return }
    }
    if (id) {
      const idx = (S.rewardAccounts||[]).findIndex(a => a.id === id)
      if (idx >= 0) {
        const next = { ...S.rewardAccounts[idx], name, issuer, openingBalance:opening, updatedAt:nowISO() }
        if (pointsValue) next.pointsValue = pointsValue
        else delete next.pointsValue
        S.rewardAccounts[idx] = next
        if (rawAdjustPoints) {
          S.rewardLedger.push({ id:genId(), type:'points_adjustment', accountId:id, cardId:'', statementId:'', points:adjustPoints, amount:0, date:today(), note:adjustNote, createdAt:nowISO() })
        }
      }
    }
    const accountKey = id || genId()
    if (!id) S.rewardAccounts.push({ id:accountKey, name, issuer, type:'points', openingBalance:opening, ...(pointsValue ? { pointsValue } : {}), createdAt:nowISO(), updatedAt:nowISO() })
    // Calm form only: card chips link (or unlink) cards to this account.
    ;(linkedChipIds('reward-account-form-overlay', 'ra-card-link') || []).forEach(({ id: cardId, on }) => {
      const w = walletById(cardId)
      if (!w) return
      if (on) w.rewardAccountId = accountKey
      else if (w.rewardAccountId === accountKey) w.rewardAccountId = null
    })
    persist(); App.closeDynamicSheet('reward-account-form-overlay'); App.openRewardLedgerScreen(); notify('บันทึกบัญชีคะแนนแล้ว', 'success')
  }

  App.deleteRewardAccount = function(id) {
    App.showConfirm?.({ title:'ลบบัญชีคะแนน', danger:true, confirmLabel:'ลบ',
      body:'ลบบัญชีคะแนนนี้? บัตรที่เชื่อมอยู่จะไม่มีบัญชีคะแนน',
      onConfirm() {
        S.rewardAccounts = (S.rewardAccounts||[]).filter(a => a.id !== id)
        ;(S.wallets||[]).filter(w => w.rewardAccountId === id).forEach(w => { w.rewardAccountId = null })
        persist(); App.closeDynamicSheet('reward-account-form-overlay'); App.openRewardLedgerScreen(); notify('ลบบัญชีคะแนนแล้ว', 'success')
      }
    })
  }

  // ── ═══════════════════════════════════════════════════════
  // CREDIT LIMIT GROUP MANAGEMENT
  // ══════════════════════════════════════════════════════════

  App.openCreditLimitGroupForm = function(groupId) {
    const g = groupId ? (S.creditLimitGroups||[]).find(x => x.id === groupId) : null
    return openCreditLimitGroupFormCalm(groupId, g)
  }

  App.saveCreditLimitGroup = function(id) {
    const name   = document.getElementById('clg-name')?.value.trim()
    const issuer = document.getElementById('clg-issuer')?.value.trim() || ''
    const limit  = parseFloat(document.getElementById('clg-limit')?.value) || 0
    if (!name)    { App._showFieldError('clg-name', 'กรุณาระบุชื่อกลุ่ม'); return }
    if (limit<=0) { App._showFieldError('clg-limit', 'กรุณาระบุวงเงินรวมมากกว่า 0'); return }
    const groupKey = id || genId()
    if (id) {
      const idx = (S.creditLimitGroups||[]).findIndex(g => g.id === id)
      if (idx >= 0) { S.creditLimitGroups[idx] = { ...S.creditLimitGroups[idx], name, issuer, limit, updatedAt:nowISO() } }
    } else {
      S.creditLimitGroups.push({ id:groupKey, name, issuer, limit, createdAt:nowISO(), updatedAt:nowISO() })
    }
    // Calm form only: card chips move cards into (or out of) this group.
    ;(linkedChipIds('credit-limit-group-form-overlay', 'clg-card-link') || []).forEach(({ id: cardId, on }) => {
      const w = walletById(cardId)
      if (!w) return
      if (on) { w.creditLimitMode = 'shared'; w.creditLimitGroupId = groupKey }
      else if (w.creditLimitGroupId === groupKey) { w.creditLimitMode = 'individual'; w.creditLimitGroupId = null }
    })
    persist(); App.closeDynamicSheet('credit-limit-group-form-overlay'); App.openCreditLimitGroupScreen(); notify('บันทึกกลุ่มวงเงินแล้ว', 'success')
  }

  App.deleteCreditLimitGroup = function(id) {
    const linkedCards = App.getCreditCardsInLimitGroup(id)
    App.showConfirm?.({ title:'ลบกลุ่มวงเงินร่วม', danger:true, confirmLabel:'ลบ',
      body:`ลบกลุ่มนี้? บัตร ${linkedCards.length} ใบที่เชื่อมอยู่จะกลับเป็นวงเงินเฉพาะบัตร`,
      onConfirm() {
        S.creditLimitGroups = (S.creditLimitGroups||[]).filter(g => g.id !== id)
        linkedCards.forEach(c => { c.creditLimitMode = 'individual'; c.creditLimitGroupId = null })
        persist(); App.closeDynamicSheet('credit-limit-group-form-overlay'); App.openCreditLimitGroupScreen(); notify('ลบกลุ่มวงเงินแล้ว', 'success')
      }
    })
  }

  // ── Apply ──────────────────────────────────────────────────
  try { persist() } catch (_) {}
})();

