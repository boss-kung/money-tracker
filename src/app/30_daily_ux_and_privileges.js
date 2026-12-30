/* ============================================================
   Phase 2 — Daily UX Improvements
   Duplicate detection, merchant smart-defaults, empty states,
   recurring date choice, installment progress, reports income fix,
   search UX, hidden-balance audit guard
   ============================================================ */
;(function() {
  'use strict'

  // ── Local helpers ────────────────────────────────────────
  const esc = MTSafeRender.escapeHtml
  const money  = n  => (typeof moneyFmt === 'function' ? moneyFmt(Number(n)||0) : Calc.fmt(Number(n)||0))
  const today  = () => getTODAY()
  const thisMonth = () => getTHISMONTH()
  const persist = () => { try { return App.saveAll?.('daily-ux') === true } catch (_) { return false } }
  const walletById = id => (S.wallets||[]).find(w => w.id === id)
  const TH_MONTHS_P2 = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.']
  function thaiDateP2(dateStr) {
    const [y,m,d] = String(dateStr||'').split('-').map(Number)
    if (!y||!m||!d) return dateStr||''
    return `${d} ${TH_MONTHS_P2[m-1]} ${String(y+543).slice(-2)}`
  }

  // ════════════════════════════════════════════════════════════
  // 1. DUPLICATE TRANSACTION DETECTION
  // Prevent accidental double-save of the same transaction.
  // Matching: type + amount (±0) + same date + same wallet +
  //   merchant (if both have it, must match).
  // Does NOT block the user — shows a confirmation modal.
  // ════════════════════════════════════════════════════════════

  App._detectDuplicateTx = function(draft, editingTxId) {
    if (!draft || !Number(draft.amount || 0)) return null
    const type         = draft.type
    const roundedAmt   = Math.round(Number(draft.amount || 0) * 100)
    const dateStr      = String(draft.date || '')
    const walletId     = draft.walletId || ''
    const normMerchant = String(draft.merchant || '').trim().toLowerCase()

    return (S.transactions || []).find(t => {
      if (editingTxId && t.id === editingTxId) return false          // skip self when editing
      if (t.type !== type) return false
      if (Math.round(Number(t.amount || 0) * 100) !== roundedAmt) return false
      if (String(t.date || '') !== dateStr) return false
      if (t.walletId !== walletId) return false
      // Merchant: if both sides have a merchant, they must match.
      // If either side has no merchant, the other fields are enough.
      const tNorm = String(t.merchant || '').trim().toLowerCase()
      if (normMerchant && tNorm && tNorm !== normMerchant) return false
      return true
    }) || null
  }

  // ════════════════════════════════════════════════════════════
  // 2. SMART DEFAULTS — Wallet prefill + merchant suggestion
  // ════════════════════════════════════════════════════════════

  // Keep the base wallet default from openAddTx. Merchant selection may still
  // override walletId from matching merchant history below.
  const _prevOpenAddTx = App.openAddTx?.bind(App)
  App.openAddTx = function() {
    if (_prevOpenAddTx) _prevOpenAddTx()
    if (!S.tx) return
    S.tx._walletAutoSet = false
    S.tx._walletManuallySet = false
  }

  // When user picks a merchant from dropdown, auto-suggest category and wallet
  // from the most recent transaction with that merchant for the same type.
  // Guards: never override a field the user has already manually changed.
const _prevPickMerchant = App._pickMerchant?.bind(App)
App._pickMerchant = function(name, opts = {}) {
  if (_prevPickMerchant) _prevPickMerchant(name, opts)

  const cleanName = String(name || '').trim()
  if (!cleanName || !S.tx) return

  const norm = cleanName.toLowerCase()
  const history = (S.transactions || [])
    .filter(t => String(t.merchant || '').trim().toLowerCase() === norm
              && t.type === (S.tx.type || 'expense'))
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
  if (!history.length) return

    const best = history[0]
    let needsRerender = false

    // Suggest category — only if user has not manually picked one yet
    if (!S.tx._categoryManuallySet && best.categoryId && (!S.tx.categoryId || String(S.tx.categoryId) === String(S.tx.txSuggestedFields?.categoryId || ''))) {
      S.tx.categoryId = best.categoryId
      S.tx.txSuggestedFields ||= {}
      S.tx.txSuggestedFields.categoryId = best.categoryId
      needsRerender = true
    }

    // Suggest wallet — only if user has not manually changed it
    if (!S.tx._walletManuallySet && best.walletId) {
      const targetW = (S.wallets || []).find(w => w.id === best.walletId && !w.archived)
      if (targetW) {
        S.tx.walletId = best.walletId
        S.tx._walletAutoSet = true
        needsRerender = true
      }
    }

    if (needsRerender) App._renderAddTxDetail?.()
  }

  // Track when the user manually selects a category button
  const _prevSelectCat = App._selectCat?.bind(App)
  App._selectCat = function(id) {
    if (_prevSelectCat) _prevSelectCat(id)
    if (S.tx) S.tx._categoryManuallySet = true
  }

  // Track when the user manually changes wallet via the form select
  const _prevTxField = App._txField?.bind(App)
  App._txField = function(key, value) {
    if (_prevTxField) _prevTxField(key, value)
    if (S.tx && key === 'walletId') {
      S.tx._walletManuallySet = true
      S.tx._walletAutoSet = false
    }
  }

  // ════════════════════════════════════════════════════════════
  // 3. EMPTY STATES — Dashboard first-use setup guidance
  // When there are no wallets, inject a clear call-to-action
  // below the net-worth card so new users know what to do next.
  // ════════════════════════════════════════════════════════════

  MTScreenHooks.register('dashboard', 'onboarding.phase2-setup', function () {
    const visibleWalletCount = (S.wallets || []).filter(w => !w.hiddenFromWalletList).length

    // No wallets at all → first-use guidance card
    if (visibleWalletCount === 0) {
      const netCard = document.querySelector('#dashboard-content .home-calm-top')
      if (netCard) {
        // Calm Minimal: tile + title + one ink button (no emoji).
        const banner = document.createElement('div')
        banner.className = 'cm-card cm-empty p2-setup-banner p2-setup-calm'
        banner.innerHTML = `${window.MTIcons.tile('wallet', { size: 'xl' })}<b>เริ่มต้นใช้งาน</b><p>เพิ่มกระเป๋าเงินก่อน แล้วค่อยบันทึกรายการแรก</p><button type="button" class="cm-btn" onclick="App.showPage('wallets')">เพิ่มกระเป๋าเงิน</button>`
        netCard.insertAdjacentElement('afterend', banner)
      }
    }

  }, { priority: 10 })

  // ════════════════════════════════════════════════════════════
  // 4. SEARCH EMPTY STATE — Clear-filter action button
  // When search/filter returns no results, show a "ล้างตัวกรอง"
  // button inside the empty state so the user can escape easily.
  // ════════════════════════════════════════════════════════════

  MTScreenHooks.register('transactionList', 'transactions.empty-filter-hint', function() {

    const listEl = document.getElementById('tx-list-content')
    if (!listEl) return
    const emptyEl = listEl.querySelector('.empty-state')
    if (!emptyEl) return   // has results, nothing to do

    const hasFilters = S.txSearch
      || (S.txType && S.txType !== 'all')
      || S.txWalletFilter || S.txCategoryFilter
      || S.txAmtMin || S.txAmtMax

    if (hasFilters) {
      const btn = document.createElement('div')
      btn.style.cssText = 'text-align:center;margin-top:10px'
      btn.innerHTML = `<button class="cm-btn ghost sm" onclick="App.clearTxFilters()">ล้างตัวกรอง / ค้นหา</button>`
      listEl.appendChild(btn)
    }
  }, { priority:10 })

  // ════════════════════════════════════════════════════════════
  // 5. RECURRING — Overdue date choice modal
  // When a recurring item is overdue (due date < today), ask
  // the user whether to record it on the original due date or today.
  // This preserves the existing "skip" / "advance" sequence.
  // ════════════════════════════════════════════════════════════

  const _prevPostRecurringNow = App.postRecurringNow?.bind(App)
  App.postRecurringNow = function(id) {
    const r = (S.recurring || []).find(x => x.id === id)
    // If paused or missing, delegate immediately
    if (!r || r.paused) { if (_prevPostRecurringNow) _prevPostRecurringNow(id); return }

    const todayStr = today()
    const dueDate  = r.nextDueDate || todayStr
    const daysDiff = Math.round((new Date(todayStr) - new Date(dueDate)) / 86400000)

    // Only prompt when genuinely overdue by at least 1 day
    if (daysDiff < 1) {
      if (_prevPostRecurringNow) _prevPostRecurringNow(id)
      return
    }

    // Option B posts with today first, then moves the new tx to the due date.
    const postOnDueDate = () => {
      const beforeIds = new Set((S.transactions || []).map(t => t.id))
      if (_prevPostRecurringNow) _prevPostRecurringNow(id)
      const newTx = (S.transactions || []).find(t => !beforeIds.has(t.id) && t.sourceRecurringId === id)
      if (newTx && dueDate) {
        newTx.date = dueDate
        // dueDate is past → not scheduled
        if (newTx.scheduled === true) delete newTx.scheduled
        App.refreshTransactionRewardEstimates?.({ transactionIds: [newTx.id] })
        App.recalculateWalletBalances?.({ save:false, recordSnapshot:true })
        persist()
        App._refreshRecurringSurface()
      }
    }

    // Calm: the app's one dialog, no emoji. Both dates are named on the buttons.
    App.showConfirm({
      title: r.name || 'รายการประจำ',
      icon: 'calendar',
      body: `ครบกำหนด ${thaiDateP2(dueDate)} (${daysDiff} วันที่แล้ว) จะบันทึกด้วยวันที่ใด`,
      confirmLabel: `วันนี้ (${thaiDateP2(todayStr)})`,
      extraLabel: `วันครบกำหนด (${thaiDateP2(dueDate)})`,
      onConfirm: () => { if (_prevPostRecurringNow) _prevPostRecurringNow(id) },
      onExtra: postOnDueDate,
    })
  }

  // ════════════════════════════════════════════════════════════
  // 6. INSTALLMENT — Progress display (postedCount / totalCount)
  // Adds postedCount and totalCount to every installment group so
  // the UI can show "ชำระแล้ว 3/12 งวด" instead of just "งวด 4/12".
  // ════════════════════════════════════════════════════════════

  const _prevGetInstallmentGroups = App.getInstallmentGroups?.bind(App)
  App.getInstallmentGroups = function() {
    const groups = _prevGetInstallmentGroups ? _prevGetInstallmentGroups() : []
    const todayStr = today()
    groups.forEach(g => {
      g.totalCount       = g.rows.length
      g.postedCount      = g.rows.filter(t => String(t.date || '') <= todayStr && App._isPostedTx(t)).length
      g.scheduledFuture  = g.rows.filter(t => t.scheduled === true && String(t.date || '') > todayStr).length
    })
    return groups
  }

  // ── Calm Minimal installment center (atlas "ศูนย์ผ่อนชำระ") ──────
  // Totals on top (ยอดผ่อนคงเหลือ / ต่อเดือน), one row per plan with a
  // progress meter; the row opens the edit sheet (which also deletes).
  // A card filter in the header when plans sit on more than one card.
  const jsArgI = v => MTSafeRender.jsArg(String(v ?? ''))

  function instRowCalm(g, cardId) {
    const I = window.MTIcons
    const w = walletById(g.walletId)
    const cat = (S.categories?.expense || []).find(c => c.id === g.categoryId)
    const total = g.totalCount ?? g.rows.length
    const posted = g.postedCount ?? g.rows.filter(t => String(t.date || '') <= today()).length
    const pct = total > 0 ? Math.round(posted / total * 100) : 0
    const done = !g.next
    const sub = [w?.name || '', done ? `ครบ ${total} งวด` : `งวด ${posted}/${total}`, done ? '' : `ถัดไป ${thaiDateP2(g.next.date)}`].filter(Boolean).join(' · ')
    const ring = App._cmRing(done ? 100 : pct, { size: 52, label: `${done ? total : posted}/${total}`, aria: `ผ่อนไปแล้ว ${done ? total : posted} จาก ${total} งวด`, tone: done ? 'income' : 'primary', key: `inst:${g.id}:${posted}` })
    return `<div class="cm-row inst-row${done ? ' is-done' : ''}" role="button" tabindex="0" data-group-id="${esc(g.id)}" onclick="App.openEditInstallmentGroup(${jsArgI(g.id)}, ${jsArgI(cardId)})">
      ${window.MTMotion ? ring : I.tile(I.iconFor(cat || {}, 'card'))}
      <div class="cm-row-main">
        <span class="cm-row-title">${esc(g.merchant || 'ผ่อนชำระ')}</span>
        <span class="cm-row-sub">${esc(sub)}</span>
      </div>
      <div class="cm-row-value inst-value">${done ? '<span class="cm-badge income">ครบแล้ว</span>' : `<b class="cm-num">${money(g.remaining || 0)}</b><span class="cm-caption">คงเหลือ</span>`}</div>
      ${I.glyph('chevR', 18)}
    </div>`
  }

  function openInstallmentCenterCalm(cardId, groups) {
    const I = window.MTIcons
    const back = cardId ? `App.openCCDetail(${jsArgI(cardId)})` : 'App.closeSubScreen()'
    const allGroups = App.getInstallmentGroups?.() || []
    const cardIds = [...new Set(allGroups.map(g => g.walletId).filter(Boolean))]
    const filterLabel = cardId ? (walletById(cardId)?.name || 'บัตรนี้') : 'ทุกบัตร'
    const filterBtn = cardIds.length > 1 || (cardId && cardIds.length)
      ? `<button type="button" class="cm-btn outline sm inst-filter" aria-haspopup="dialog" aria-label="เลือกบัตร: ${esc(filterLabel)}" onclick="App._installmentCardFilterCalm(${jsArgI(cardId)})"><span>${esc(filterLabel)}</span>${I.glyph('chevD', 16)}</button>`
      : '<span class="inst-filter-gap" aria-hidden="true"></span>'
    const active = groups.filter(g => g.next)
    const finished = groups.filter(g => !g.next)
    const remaining = active.reduce((sum, g) => sum + Number(g.remaining || 0), 0)
    const monthly = active.reduce((sum, g) => sum + Number(g.next?.amount || 0), 0)
    const hint = '<p class="cm-caption inst-hint">เปิดผ่อนได้ตอนบันทึกรายจ่ายด้วยบัตรเครดิต</p>'
    const body = groups.length
      ? `<div class="cm-stats inst-stats">
          <div class="cm-stat"><span class="cm-stat-label">ยอดผ่อนคงเหลือ</span><b class="cm-num">${money(remaining)}</b></div>
          <div class="cm-stat"><span class="cm-stat-label">ต่อเดือน</span><b class="cm-num">${money(monthly)}</b></div>
        </div>
        ${active.length ? `<div class="cm-card inst-list">${active.map(g => instRowCalm(g, cardId)).join('')}</div>` : ''}
        ${finished.length ? `<div class="cm-label"><span>ผ่อนครบแล้ว</span><span>${finished.length} แผน</span></div><div class="cm-card inst-list">${finished.map(g => instRowCalm(g, cardId)).join('')}</div>` : ''}
        ${hint}`
      : `<div class="cm-empty">${I.tile('card', { size: 'xl' })}<b>ยังไม่มีรายการผ่อน</b><p>บันทึกรายจ่ายด้วยบัตรเครดิต แล้วเปิด "ผ่อนชำระ" แอปจะแบ่งงวดและติดตามยอดคงเหลือให้</p></div>`
    App.openSubScreen(`<div class="sub-header cm-subhead">
        <button type="button" class="btn-icon" aria-label="กลับ" onclick="${back}">${I.glyph('chevL', 22)}</button>
        <h2>ศูนย์ผ่อนชำระ</h2>
        ${filterBtn}
      </div>
      <div class="sub-scroll inst-calm" data-card-id="${esc(cardId)}">${body}</div>`)
  }

  App._installmentCardFilterCalm = function(cardId = '') {
    const ids = [...new Set((App.getInstallmentGroups?.() || []).map(g => g.walletId).filter(Boolean))]
    const actions = [{ label: 'ทุกบัตร', icon: cardId ? '' : 'check', run: () => App.openInstallmentCenter('') }]
      .concat(ids.map(id => ({ label: walletById(id)?.name || 'บัตร', icon: id === cardId ? 'check' : '', run: () => App.openInstallmentCenter(id) })))
      .filter(Boolean)
    App.openActionSheet({ title: 'แสดงแผนผ่อนของ', actions })
  }

  // Override installment center to show progress bar + "ชำระแล้ว X/Y งวด"
  App.openInstallmentCenter = function(cardId = '') {
    const groups = (App.getInstallmentGroups?.() || []).filter(g => !cardId || g.walletId === cardId)
    App._installmentCenterCardId = cardId || ''
    return openInstallmentCenterCalm(cardId, groups)
  }

  // ════════════════════════════════════════════════════════════
  // 7. REPORTS — Fix income category breakdown
  // Calc.getMonthlyStats only builds byCategory for expense.
  // After the original renderReports runs, if income view is
  // active and shows an empty state, replace it with the correct
  // income-by-category breakdown computed here.
  // ════════════════════════════════════════════════════════════

  MTScreenHooks.register('reports', 'reports.income-empty-repair', function () {
    if (S.rptView !== 'income') return

    const content = document.getElementById('reports-content')
    if (!content) return

    // Only fix if the original produced an empty state (income byCategory is empty)
    const emptyEl = content.querySelector('.empty-state')
    if (!emptyEl) return   // original found data — nothing to fix

    const month = S.rptMonth || thisMonth()
    const byIncomeCat = {}
    ;(S.transactions || [])
      .filter(t => String(t.date||'').startsWith(month) && t.type === 'income' && !Calc.isNonIncomeTx?.(t) && Calc.isPostedTx(t))
      .forEach(t => { if (t.categoryId) byIncomeCat[t.categoryId] = (byIncomeCat[t.categoryId]||0) + Number(t.amount||0) })

    const cats = S.categories?.income || []
    const data = cats
      .map(c => ({ label:c.icon, name:c.label, value:byIncomeCat[c.id]||0, color:c.color }))
      .filter(d => d.value > 0)
      .sort((a, b) => b.value - a.value)

    if (!data.length) return   // truly no income → keep original empty state

    const total = data.reduce((s,d) => s+d.value, 0)
    let catHtml = `<div class="card card-pad report-category-card">` +
                  `<div class="report-category-title">รายรับตามหมวด</div>` +
                  `<div class="report-category-list">`
    data.forEach(d => {
      const pct      = total > 0 ? (d.value / total * 100) : 0
      const pctLabel = pct >= 10 ? pct.toFixed(0) : pct.toFixed(1)
      catHtml += `<div class="report-cat-row">
        <div class="report-cat-top">
          <div class="report-cat-name"><span class="report-cat-icon">${esc(d.label)}</span><span>${esc(d.name)}</span></div>
          <div class="report-cat-value"><strong>${money(d.value)}</strong><span style="font-weight:400">${pctLabel}%</span></div>
        </div>
        <div class="report-cat-bar"><div class="report-cat-fill" style="width:${Math.min(100,Math.max(0,pct))}%;background:${esc(d.color)}"></div></div>
      </div>`
    })
    catHtml += `</div></div>`

    // Replace the empty-state element (or its nearest .card wrapper) with the category card
    const wrapper = emptyEl.closest('.card') || emptyEl
    const tmp = document.createElement('div')
    tmp.innerHTML = catHtml
    wrapper.replaceWith(tmp.firstChild)
  }, { priority: 10 })

  // ════════════════════════════════════════════════════════════
  // 8. HIDDEN BALANCE CONSISTENCY — Global render guard
  // Expose a convenience helper used by any render path that
  // needs to hide money amounts. Existing code already checks
  // S.settings.hideMoney per-call; this ensures new code has
  // a canonical single helper.
  // ════════════════════════════════════════════════════════════

  // Already covered by the global moneyFmt(n) at line ~129 which
  // reads S.settings.hideMoney.  The cc-benefit IIFE uses its own
  // money() that does NOT hide — but that screen shows rule config
  // (cashback %, point rates) which are not personal balances.
  // Sensitive balance amounts (wallet cards, dashboard, CC detail,
  // reports, crypto, wallets summary) all use moneyFmt or the
  // S.settings.hideMoney inline guard already. ✓

  // ════════════════════════════════════════════════════════════
  // 9. iOS KEYBOARD USABILITY — Verify existing guard is active
  // syncKeyboardClass (defined earlier) already toggles
  // .keyboard-open on document.body which hides nav/FAB via CSS.
  // No additional changes needed here.
  // ════════════════════════════════════════════════════════════

  // ════════════════════════════════════════════════════════════
  // 10. CREDIT CARD — Dashboard alert uses committed balance
  // The dashboard alert card shows `card.used` = Math.abs(w.balance).
  // This is the CURRENT STATEMENT amount (what to actually pay),
  // which is correct for the payment reminder context.
  // The wallet card itself now shows totalOwed (phase 2 CC fix).
  // ════════════════════════════════════════════════════════════

})()

try { window.__mountUpcomingBillsFeature?.() } catch (err) { console.error('Upcoming bills feature failed to mount', err) }

;(function() {
  const esc = MTSafeRender.escapeHtml
  const money = n => moneyFmt(Number(n) || 0)
  const nowISO = () => new Date().toISOString()
  const todayLocalISO = () => {
    if (typeof Calc?.todayLocalISO === 'function') return Calc.todayLocalISO()
    if (typeof getTODAY === 'function') return getTODAY()
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }

  const PRIVILEGE_TYPES = [
    ['discount_code', 'โค้ดส่วนลด'],
    ['voucher', 'Voucher'],
    ['free_item', 'ฟรีสินค้า'],
  ]
  // P1-24: "ลด 120 บาท" in the title is the value when none was entered, so
  // "อาจประหยัดได้" is not ฿0 for a privilege that plainly says what it saves.
  // A percentage is not a baht value and is never taken.
  function inferPrivilegeValueFromTitle(title) {
    const text = String(title || '').replace(/,/g, '')
    const hit = text.match(/(?:ลด|ส่วนลด|คืน|เครดิต|cashback|off)\s*฿?\s*(\d+(?:\.\d+)?)(?!\s*%|\d)/i)
      || text.match(/฿\s*(\d+(?:\.\d+)?)(?!\s*%|\d)/)
      || text.match(/(\d+(?:\.\d+)?)\s*(?:บาท|thb)/i)
    const n = hit ? Number(hit[1]) : 0
    return Number.isFinite(n) && n > 0 && n < 1e7 ? n : 0
  }
  function privilegeSaving(p) {
    if (!p) return 0
    const estimated = Number(p.estimatedSaving || 0)
    if (estimated > 0) return estimated
    if (p.valueType === 'amount' && Number(p.value || 0) > 0) return Number(p.value)
    return inferPrivilegeValueFromTitle(p.title)
  }
  App._privilegeSaving = privilegeSaving
  App._inferPrivilegeValueFromTitle = inferPrivilegeValueFromTitle

  const PRIVILEGE_VALUE_TYPES = [
    ['amount', 'จำนวนเงิน'],
    ['percent', 'เปอร์เซ็นต์'],
    ['free_item', 'ฟรีสินค้า'],
  ]
  const PRIVILEGE_FILTERS = [
    ['active', 'ใช้ได้'],
    ['expiring', 'ใกล้หมดอายุ'],
    ['used', 'ใช้แล้ว'],
    ['expired', 'หมดอายุ'],
    ['all', 'ทั้งหมด'],
    ['archived', 'เก็บถาวร'],
  ]

  function daysUntilDate(dateISO, refDate = todayLocalISO()) {
    if (typeof Calc?.daysUntilDate === 'function') return Calc.daysUntilDate(dateISO, refDate)
    const [y, m, d] = String(dateISO || '').split('-').map(Number)
    const [ry, rm, rd] = String(refDate || todayLocalISO()).split('-').map(Number)
    if (!y || !m || !d || !ry || !rm || !rd) return 0
    const target = new Date(y, m - 1, d)
    const base = new Date(ry, rm - 1, rd)
    return Math.round((target - base) / 86400000)
  }

  function typeLabel(type) {
    return PRIVILEGE_TYPES.find(([key]) => key === type)?.[1] || 'อื่นๆ'
  }


  function normalizeNumber(value, fallback = 0) {
    const num = Number(value)
    return Number.isFinite(num) ? num : fallback
  }

  function normalizePrivilegeCodes(rawCodes, fallbackCode = '') {
    const source = Array.isArray(rawCodes) ? rawCodes : [fallbackCode]
    return source
      .map(code => String(code || '').trim())
      .filter(Boolean)
      .slice(0, 20)
  }

  function normalizePrivilegeDraftCodes(rawCodes, fallbackCode = '') {
    if (Array.isArray(rawCodes)) {
      return rawCodes
        .map(code => String(code || '').trim())
        .slice(0, 20)
    }
    const code = String(fallbackCode || '').trim()
    return code ? [code] : []
  }

  function getPrivilegeCodes(privilege) {
    return normalizePrivilegeCodes(privilege?.codes, privilege?.code)
  }

  function getPrimaryPrivilegeCode(privilege) {
    return getPrivilegeCodes(privilege)[0] || ''
  }

  function normalizePrivilege(raw = {}) {
    const now = nowISO()
    const status = ['active', 'used', 'archived'].includes(raw.status) ? raw.status : 'active'
    const rawType = String(raw.type || '').trim()
    const migratedType =
      rawType === 'free_shipping' ? 'voucher'
      : rawType === 'cashback' ? 'voucher'
      : rawType === 'points' ? 'voucher'
      : rawType === 'other' ? 'voucher'
      : rawType
    const type = PRIVILEGE_TYPES.some(([key]) => key === migratedType) ? migratedType : 'voucher'
    const rawValueType = String(raw.valueType || '').trim()
    const migratedValueType =
      rawValueType === 'free_shipping' ? 'amount'
      : rawValueType === 'cashback' ? 'amount'
      : rawValueType === 'points' ? 'amount'
      : rawValueType === 'other' ? 'amount'
      : rawValueType
    const inferredValueType = type === 'free_item' ? 'free_item' : 'amount'
    const valueType = PRIVILEGE_VALUE_TYPES.some(([key]) => key === migratedValueType) ? migratedValueType : inferredValueType
    const rawQuantity = Math.max(0, Math.floor(normalizeNumber(raw.quantity, 1) || 0))
    const quantity = status === 'active' ? Math.max(1, rawQuantity || 1) : Math.max(0, rawQuantity)
    const estimatedSaving = Math.max(0, normalizeNumber(raw.estimatedSaving, 0))
    const actualSaving = raw.actualSaving === null || raw.actualSaving === undefined || raw.actualSaving === ''
      ? null
      : Math.max(0, normalizeNumber(raw.actualSaving, 0))
    const expiryDate = /^\d{4}-\d{2}-\d{2}$/.test(String(raw.expiryDate || '')) ? String(raw.expiryDate) : todayLocalISO()
    const usedAt = raw.usedAt && /^\d{4}-\d{2}-\d{2}$/.test(String(raw.usedAt).slice(0, 10)) ? String(raw.usedAt).slice(0, 10) : null
    const tags = Array.isArray(raw.tags)
      ? raw.tags.map(tag => String(tag || '').trim()).filter(Boolean).slice(0, 12)
      : []
    return {
      id: String(raw.id || `priv_${Calc.genId()}`),
      title: String(raw.title || '').trim(),
      type,
      platform: String(raw.platform || '').trim(),
      merchant: String(raw.merchant || '').trim(),
      code: getPrimaryPrivilegeCode(raw),
      codes: getPrivilegeCodes(raw),
      valueType,
      value: Math.max(0, normalizeNumber(raw.value, 0)),
      minSpend: Math.max(0, normalizeNumber(raw.minSpend, 0)),
      maxDiscount: Math.max(0, normalizeNumber(raw.maxDiscount, 0)),
      freeItemName: String(raw.freeItemName || '').trim(),
      quantity,
      expiryDate,
      estimatedSaving,
      actualSaving,
      status,
      usedAt,
      note: String(raw.note || '').trim(),
      tags,
      createdAt: raw.createdAt || now,
      updatedAt: raw.updatedAt || raw.createdAt || now,
    }
  }

  function ensurePrivilegesState() {
    S.privileges = Array.isArray(S.privileges) ? S.privileges.map(normalizePrivilege) : []
    S.privilegesFilter ||= 'active'
    S.privilegeSearch ||= ''
    return S.privileges
  }

  function ensurePrivilegesStorageKey() {
    try {
      ensurePrivilegesState()
      if (typeof localStorage === 'undefined' || typeof Storage?.save !== 'function' || typeof KEYS?.privileges === 'undefined') return
      if (localStorage.getItem(KEYS.privileges) !== null) return
      Storage.save(KEYS.privileges, S.privileges || [])
    } catch (_) {}
  }

  function isPrivilegeExpired(privilege, refDate = todayLocalISO()) {
    return privilege?.status === 'active' && /^\d{4}-\d{2}-\d{2}$/.test(String(privilege?.expiryDate || '')) && String(privilege.expiryDate) < String(refDate)
  }

  function isPrivilegeExpiringSoon(privilege, refDate = todayLocalISO()) {
    if (!privilege || privilege.status !== 'active' || isPrivilegeExpired(privilege, refDate)) return false
    const diff = daysUntilDate(privilege.expiryDate, refDate)
    return diff >= 0 && diff <= 7
  }

  function isPrivilegeExpiringToday(privilege, refDate = todayLocalISO()) {
    if (!privilege || privilege.status !== 'active' || isPrivilegeExpired(privilege, refDate)) return false
    return daysUntilDate(privilege.expiryDate, refDate) === 0
  }

  // icon key for a privilege tile (platform first, then type)
  function privilegeTypeIcon(privilege) {
    const platform = String(privilege?.platform || '').trim().toLowerCase()
    if (platform.includes('shopee')) return 'shopping'
    if (platform.includes('lazada')) return 'gift'
    if (platform.includes('line man')) return 'food'
    if (platform.includes('grab')) return 'car'
    if (privilege?.type === 'free_item') return 'food'
    if (privilege?.type === 'voucher') return 'ticket'
    return 'tag'
  }

  function privilegeStatusMeta(privilege, refDate = todayLocalISO()) {
    if (!privilege) return { key: 'active', label: 'ใช้ได้', className: 'status-pill info' }
    if (privilege.status === 'used') return { key: 'used', label: 'ใช้แล้ว', className: 'status-pill info' }
    if (privilege.status === 'archived') return { key: 'archived', label: 'เก็บถาวร', className: 'status-pill muted' }
    if (isPrivilegeExpired(privilege, refDate)) return { key: 'expired', label: 'หมดอายุ', className: 'status-pill muted' }
    if (isPrivilegeExpiringToday(privilege, refDate)) return { key: 'expiring_today', label: 'หมดอายุวันนี้', className: 'status-pill danger' }
    if (isPrivilegeExpiringSoon(privilege, refDate)) return { key: 'expiring', label: 'ใกล้หมดอายุ', className: 'status-pill amber' }
    return { key: 'active', label: 'ใช้ได้', className: 'status-pill info' }
  }

  function privilegeSupportsCode(type) {
    return ['voucher', 'coupon', 'discount_code'].includes(String(type || '').toLowerCase())
  }

  function privilegeSupportsCopy(privilege) {
    return privilegeSupportsCode(privilege?.type) && getPrivilegeCodes(privilege).length > 0
  }



  function getPrivilegeRows(filter = S.privilegesFilter || 'active', query = S.privilegeSearch || '', opts = {}) {
    ensurePrivilegesState()
    const includeArchived = !!opts.includeArchived || filter === 'archived'
    const q = String(query || '').trim().toLowerCase()
    const rows = (S.privileges || []).filter(privilege => includeArchived || privilege.status !== 'archived')
      .filter(privilege => {
        const meta = privilegeStatusMeta(privilege)
        if (filter === 'all') return true
        if (filter === 'active') return privilege.status === 'active' && !isPrivilegeExpired(privilege)
        if (filter === 'expiring') return meta.key === 'expiring' || meta.key === 'expiring_today'
        if (filter === 'expired') return meta.key === 'expired'
        if (filter === 'used') return meta.key === 'used'
        if (filter === 'archived') return privilege.status === 'archived'
        return true
      })
      .filter(privilege => {
        if (!q) return true
        const hay = [privilege.title, privilege.platform, privilege.merchant, privilege.note, privilege.freeItemName, ...getPrivilegeCodes(privilege)]
          .map(value => String(value || '').toLowerCase())
          .join(' ')
        return hay.includes(q)
      })

    return rows.sort((a, b) => {
      const aUsed = a.status === 'used', bUsed = b.status === 'used'
      if (aUsed !== bUsed) return aUsed ? 1 : -1
      if (aUsed && bUsed) return String(b.usedAt || '').localeCompare(String(a.usedAt || ''))
      return String(a.expiryDate || '').localeCompare(String(b.expiryDate || ''))
        || Number(b.estimatedSaving || 0) - Number(a.estimatedSaving || 0)
        || Number(b.quantity || 0) - Number(a.quantity || 0)
        || String(a.title || '').localeCompare(String(b.title || ''))
    })
  }

  function getPrivilegesSummary() {
    ensurePrivilegesState()
    const activeNow = (S.privileges || []).filter(row => row.status === 'active' && !isPrivilegeExpired(row))
    const expiring = (S.privileges || []).filter(row => {
      const key = privilegeStatusMeta(row).key
      return key === 'expiring' || key === 'expiring_today'
    })
    const expired = (S.privileges || []).filter(row => privilegeStatusMeta(row).key === 'expired')
    const used = (S.privileges || []).filter(row => row.status === 'used')
    return {
      activeCount: activeNow.length,
      expiringCount: expiring.length,
      expiredCount: expired.length,
      usedCount: used.length,
      totalActualSaving: (S.privileges || []).reduce((sum, row) => sum + Number(row.actualSaving || 0), 0),
      totalPotentialSaving: activeNow.reduce((sum, row) => sum + privilegeSaving(row), 0),
      expiringRows: getPrivilegeRows('expiring', '', { includeArchived: false }).slice(0, 3),
    }
  }

  function privilegeDraftFromExisting(privilege = null) {
    return normalizePrivilege(privilege || {
      id: `priv_${Calc.genId()}`,
      title: '',
      type: 'discount_code',
      platform: '',
      merchant: '',
      code: '',
      codes: [],
      valueType: 'amount',
      value: 0,
      minSpend: 0,
      maxDiscount: 0,
      freeItemName: '',
      quantity: 1,
      expiryDate: todayLocalISO(),
      estimatedSaving: 0,
      actualSaving: null,
      status: 'active',
      usedAt: null,
      note: '',
      tags: [],
      createdAt: nowISO(),
      updatedAt: nowISO(),
    })
  }

  function setPrivilegeDraftField(field, value) {
    ensurePrivilegesState()
    S.privilegeDraft ||= privilegeDraftFromExisting()
    if (field === 'codes') {
      const nextCodes = normalizePrivilegeCodes(value)
      S.privilegeDraft.codes = nextCodes
      S.privilegeDraft.code = nextCodes[0] || ''
      return
    }
    if (['quantity'].includes(field)) {
      const minQty = S.privilegeDraft.status === 'used' ? 0 : 1
      S.privilegeDraft[field] = Math.max(minQty, Math.floor(normalizeNumber(value, minQty) || minQty))
      return
    }
    if (['value', 'minSpend', 'maxDiscount', 'estimatedSaving'].includes(field)) {
      S.privilegeDraft[field] = Math.max(0, normalizeNumber(value, 0))
      return
    }
    S.privilegeDraft[field] = value
    if (field === 'type') {
      if (value === 'free_item') {
        S.privilegeDraft.valueType = 'free_item'
      } else {
        S.privilegeDraft.valueType = 'amount'
      }
      if (!privilegeSupportsCode(value)) {
        S.privilegeDraft.codes = []
        S.privilegeDraft.code = ''
      } else {
        const nextCodes = getPrivilegeCodes(S.privilegeDraft)
        S.privilegeDraft.codes = nextCodes
        S.privilegeDraft.code = nextCodes[0] || ''
      }
    }
  }

  function setPrivilegeDraftCodeAt(index, value) {
    ensurePrivilegesState()
    S.privilegeDraft ||= privilegeDraftFromExisting()
    const codes = privilegeSupportsCode(S.privilegeDraft.type) ? [...(S.privilegeDraft.codes || (S.privilegeDraft.code ? [S.privilegeDraft.code] : ['']))] : []
    while (codes.length <= index) codes.push('')
    codes[index] = String(value || '')
    S.privilegeDraft.codes = codes
    S.privilegeDraft.code = normalizePrivilegeCodes(codes)[0] || ''
  }

  function addPrivilegeDraftCode() {
    ensurePrivilegesState()
    S.privilegeDraft ||= privilegeDraftFromExisting()
    const codes = privilegeSupportsCode(S.privilegeDraft.type) ? [...(S.privilegeDraft.codes || (S.privilegeDraft.code ? [S.privilegeDraft.code] : []))] : []
    codes.push('')
    S.privilegeDraft.codes = codes
    S.privilegeDraft.code = normalizePrivilegeCodes(codes)[0] || ''
  }

  function removePrivilegeDraftCode(index) {
    ensurePrivilegesState()
    S.privilegeDraft ||= privilegeDraftFromExisting()
    const codes = privilegeSupportsCode(S.privilegeDraft.type) ? [...(S.privilegeDraft.codes || (S.privilegeDraft.code ? [S.privilegeDraft.code] : []))] : []
    if (index < 0 || index >= codes.length) return
    codes.splice(index, 1)
    S.privilegeDraft.codes = codes
    S.privilegeDraft.code = normalizePrivilegeCodes(codes)[0] || ''
  }

  function privilegeCodeInputsHtml(draft) {
    if (!privilegeSupportsCode(draft.type)) return ''
    const codes = draft.codes?.length ? [...draft.codes] : (draft.code ? [draft.code] : [''])
    const I = window.MTIcons
    return `<div class="form-group priv-codes-field" id="privilege-code-section">
        <span class="form-label">โค้ด</span>
        <div class="privilege-code-inputs">
          ${codes.map((code, index) => `<div class="privilege-code-input-row">
            <input class="form-input" value="${esc(code)}" placeholder="เช่น PAYDAY10" aria-label="โค้ดที่ ${index + 1}" autocapitalize="characters" oninput="App.updatePrivilegeDraftCode(${index}, this.value)">
            ${codes.length > 1 ? `<button type="button" class="btn-icon privilege-code-remove" aria-label="ลบโค้ดที่ ${index + 1}" onclick="App.removePrivilegeDraftCodeInline(${index})">${I.glyph('x', 18)}</button>` : ''}
          </div>`).join('')}
        </div>
        <button type="button" class="cm-btn text sm priv-code-add" onclick="App.addPrivilegeDraftCodeInline()">${I.glyph('plus', 16)}เพิ่มโค้ด</button>
        <span class="cm-hint">หลายโค้ดอยู่ในสิทธิ์เดียวกันได้</span>
      </div>`
  }

  function refreshPrivilegeCodeSection() {
    const section = document.getElementById('privilege-code-section')
    if (!section || !S.privilegeDraft || !privilegeSupportsCode(S.privilegeDraft.type)) return
    section.outerHTML = privilegeCodeInputsHtml(S.privilegeDraft)
    const rows = document.querySelectorAll('#privilege-code-section .privilege-code-input-row input')
    rows[rows.length - 1]?.focus()
  }

  function persistPrivilegesAndRefresh(keepScreen = true) {
    persist()
    if (S.page === 'dashboard') App.renderDashboard?.()
    if (['wallets', 'more'].includes(S.page)) App.render()
    if (keepScreen) App.openPrivilegesScreen(S.privilegesFilter || 'active', S.privilegeSearch || '', false)
  }

  function privilegeTemplateMeta(type = 'voucher') {
    if (type === 'discount_code') {
      return {
        title: 'โค้ดส่วนลด',
        hint: 'เหมาะกับโค้ดที่ต้องคัดลอกไปกรอกตอนจ่าย เช่น PAYDAY10',
        titlePlaceholder: 'เช่น Shopee 10% OFF',
        platformPlaceholder: 'เช่น Shopee, Lazada',
        showCodeQuick: true,
        showFreeItemQuick: false,
      }
    }
    if (type === 'free_item') {
      return {
        title: 'ฟรีสินค้า',
        hint: 'เหมาะกับสิทธิ์ของแถมหรือซื้อ 1 แถม 1',
        titlePlaceholder: 'เช่น ซื้อ 1 แถม 1 กาแฟ',
        platformPlaceholder: 'เช่น Cafe Amazon, McDonald’s',
        showCodeQuick: false,
        showFreeItemQuick: true,
      }
    }
    return {
      title: 'Voucher',
      hint: 'เหมาะกับคูปองหรือสิทธิ์ที่มีอยู่ในแอปอยู่แล้ว',
      titlePlaceholder: 'เช่น Lazada Voucher ลด 80 บาท',
      platformPlaceholder: 'เช่น Lazada, LINE MAN',
      showCodeQuick: true,
      showFreeItemQuick: false,
    }
  }

  function openPrivilegeNoteUrl(event, url) {
    if (event && typeof event.preventDefault === 'function') event.preventDefault()
    if (event && typeof event.stopPropagation === 'function') event.stopPropagation()
    const href = String(url || '').trim()
    if (!/^https?:\/\//i.test(href)) return
    try {
      const opened = window.open(href, '_blank')
      if (opened) opened.opener = null
    } catch (_) {}
  }

  function openPrivilegeUsedDialog(privilegeId) {
    ensurePrivilegesState()
    const privilege = (S.privileges || []).find(row => row.id === privilegeId)
    if (!privilege || privilege.status !== 'active') return
    document.getElementById('privilege-used-overlay')?.remove()
    return openPrivilegeUsedCalm(privilege)
  }

  function openPrivilegeActionsSheet(privilegeId) {
    ensurePrivilegesState()
    const privilege = (S.privileges || []).find(row => row.id === privilegeId)
    if (!privilege) return
    document.getElementById('privilege-actions-overlay')?.remove()
    return openPrivilegeActionsCalm(privilege)
  }

  function openPrivilegeDetailSheet(privilegeId) {
    ensurePrivilegesState()
    const privilege = (S.privileges || []).find(row => row.id === privilegeId)
    if (!privilege) return
    document.getElementById('privilege-detail-overlay')?.remove()
    return openPrivilegeDetailCalm(privilege)
  }

  App.todayLocalISO = todayLocalISO
  App.daysUntilDate = daysUntilDate
  App.isPrivilegeExpired = isPrivilegeExpired
  App.isPrivilegeExpiringToday = isPrivilegeExpiringToday
  App.isPrivilegeExpiringSoon = isPrivilegeExpiringSoon
  App.ensurePrivilegesState = ensurePrivilegesState
  App.ensurePrivilegesStorageKey = ensurePrivilegesStorageKey
  App.getPrivilegesSummary = getPrivilegesSummary

  App._updatePrivilegeDraft = function(field, value) {
    setPrivilegeDraftField(field, value)
  }

  App.updatePrivilegeDraftCode = function(index, value) {
    setPrivilegeDraftCodeAt(index, value)
  }

  App.addPrivilegeDraftCode = function() {
    addPrivilegeDraftCode()
  }

  App.removePrivilegeDraftCode = function(index) {
    removePrivilegeDraftCode(index)
  }

  App.addPrivilegeDraftCodeInline = function() {
    addPrivilegeDraftCode()
    refreshPrivilegeCodeSection()
  }

  App.removePrivilegeDraftCodeInline = function(index) {
    removePrivilegeDraftCode(index)
    refreshPrivilegeCodeSection()
  }

  // ── Calm Minimal privileges (atlas "สิทธิพิเศษ" / "รายละเอียดสิทธิ์" /
  // "เพิ่มสิทธิพิเศษ" / "เมนูสิทธิ์" / "ยืนยันใช้สิทธิ์" / "ลิงก์ในโน้ตสิทธิ์").
  // Rows keep one action ("ใช้แล้ว" while the privilege is usable); tapping a
  // row opens the detail sheet, whose "…" opens the shared row menu. Sheets
  // open and close through the overlay stack.
  const jsArgP = v => MTSafeRender.jsArg(String(v ?? ''))
  const privTile = privilege => privilegeTypeIcon(privilege)
  const shortDateP = iso => (Calc.shortDate ? Calc.shortDate(iso) : iso)
  const longDateP = iso => (Calc.labelDate ? Calc.labelDate(iso) : iso)

  // Badge for how soon it runs out (or why it no longer counts).
  function privBadgeCalm(privilege) {
    const meta = privilegeStatusMeta(privilege)
    if (meta.key === 'used') return '<span class="cm-badge">ใช้แล้ว</span>'
    if (meta.key === 'archived') return '<span class="cm-badge">เก็บถาวร</span>'
    if (meta.key === 'expired') return '<span class="cm-badge">หมดอายุแล้ว</span>'
    if (meta.key === 'expiring_today') return '<span class="cm-badge expense">หมดอายุวันนี้</span>'
    if (meta.key === 'expiring') {
      const days = daysUntilDate(privilege.expiryDate)
      return `<span class="cm-badge amber">${days === 1 ? 'หมดพรุ่งนี้' : `อีก ${days} วัน`}</span>`
    }
    return ''
  }

  function privRowCalm(privilege) {
    const I = window.MTIcons
    const active = privilege.status === 'active' && !isPrivilegeExpired(privilege)
    const codes = getPrivilegeCodes(privilege)
    const qty = Number(privilege.quantity || 0)
    const source = privilege.platform || privilege.merchant || typeLabel(privilege.type)
    const sub = privilege.status === 'used' && privilege.usedAt
      ? `${source} · ใช้เมื่อ ${shortDateP(privilege.usedAt)}`
      : privilegeSupportsCopy(privilege)
        ? `โค้ด ${codes[0]}${codes.length > 1 ? ` +${codes.length - 1}` : ''}`
        : `${source}${active && qty > 1 ? ` · ${qty.toLocaleString('th-TH')} สิทธิ์` : ''}${privilegeStatusMeta(privilege).key === 'active' ? ` · หมดอายุ ${shortDateP(privilege.expiryDate)}` : ''}`
    const badge = privBadgeCalm(privilege)
    return `<div class="cm-row priv-row${active ? '' : ' is-done'}" role="button" tabindex="0" data-privilege-id="${esc(privilege.id)}" aria-label="${esc(`${privilege.title || typeLabel(privilege.type)} รายละเอียด`)}" onclick="App.openPrivilegeDetail(${jsArgP(privilege.id)})">
      ${I.tile(privTile(privilege))}
      <div class="cm-row-main"><div class="cm-row-title">${esc(privilege.title || typeLabel(privilege.type))}</div><div class="cm-row-sub">${esc(sub)}</div>${badge ? `<div class="cm-row-badges">${badge}</div>` : ''}</div>
      ${!active ? '' : privilegeSupportsCopy(privilege)
        // A code is what you need at the till: copy it from the row (P1-24).
        ? `<button type="button" class="cm-btn ghost sm priv-row-copy" aria-label="คัดลอกโค้ด ${esc(codes[0] || '')}" onclick="event.stopPropagation();App.copyPrivilegeCode(${jsArgP(privilege.id)}, 0, this)">${I.glyph('copy', 16)}คัดลอก</button>`
        : `<button type="button" class="cm-btn ghost sm" onclick="event.stopPropagation();App.openPrivilegeUsedDialog(${jsArgP(privilege.id)})">ใช้สิทธิ์</button>`}
    </div>`
  }

  function privListCalm(rows) {
    const I = window.MTIcons
    if (rows.length) return `<div class="cm-card priv-list">${rows.map(privRowCalm).join('')}</div>`
    if (S.privilegesFilter !== 'archived' && !(S.privileges || []).some(row => row.status !== 'archived')) {
      return `<div class="cm-empty">${I.tile('ticket', { size: 'xl' })}<b>ยังไม่มีสิทธิพิเศษ</b><p>เก็บโค้ดส่วนลดหรือคูปองไว้ที่นี่ แอปจะเตือนก่อนหมดอายุ</p><button type="button" class="cm-btn sm" onclick="App.openPrivilegeForm()">${I.glyph('plus', 18)}เพิ่มสิทธิพิเศษ</button></div>`
    }
    return S.privilegeSearch
      ? `<div class="cm-empty">${I.tile('search', { size: 'xl' })}<b>ไม่พบสิทธิ์ที่ตรงกัน</b><p>ลองคำอื่น หรือเปลี่ยนตัวกรอง</p></div>`
      : `<div class="cm-empty">${I.tile('ticket', { size: 'xl' })}<b>ไม่มีสิทธิ์ในกลุ่มนี้</b><p>ดูกลุ่มอื่นได้จากแถบด้านบน</p></div>`
  }

  function openPrivilegesScreenCalm(rows, animate) {
    const I = window.MTIcons
    const summary = getPrivilegesSummary()
    const filter = S.privilegesFilter || 'active'
    const counts = { active: summary.activeCount, expiring: summary.expiringCount, used: summary.usedCount, expired: summary.expiredCount, archived: (S.privileges || []).filter(p => p.status === 'archived').length }
    const seg = PRIVILEGE_FILTERS.filter(([key]) => key !== 'archived' || counts.archived || filter === 'archived').map(([key, label]) => `<button type="button" aria-pressed="${filter === key}" onclick="App.openPrivilegesScreen('${key}', document.getElementById('privilege-search')?.value || '', false)">${label}${counts[key] ? ` ${counts[key].toLocaleString('th-TH')}` : ''}</button>`).join('')
    const q = S.privilegeSearch || ''
    App.openSubScreen(`<div class="sub-header cm-subhead">
        <button type="button" class="btn-icon" aria-label="กลับ" onclick="App.closeSubScreen()">${I.glyph('chevL', 22)}</button>
        <h2>สิทธิพิเศษ</h2>
        <button type="button" class="btn-icon" aria-label="เพิ่มสิทธิพิเศษ" onclick="App.openPrivilegeForm()">${I.glyph('plus', 22)}</button>
      </div>
      <div class="sub-scroll priv-calm">
        <div class="search-field-wrap cm-search">${I.glyph('search', 18)}<input class="cm-input" id="privilege-search" type="search" autocomplete="off" placeholder="ค้นหาร้าน โค้ด หรือโน้ต" aria-label="ค้นหาสิทธิพิเศษ" value="${esc(q)}" oninput="App._syncSearchClear(this); App.openPrivilegesScreen(${jsArgP(filter)}, this.value, false)"><button type="button" class="search-clear-btn" aria-label="ล้างการค้นหา"${q ? '' : ' hidden'} onclick="const input=this.parentElement.querySelector('input'); input.value=''; App.openPrivilegesScreen(${jsArgP(filter)}, '', false); App._syncSearchClear(input); input.focus()">${I.glyph('x', 18)}</button></div>
        <div class="cm-seg scroll priv-seg" role="group" aria-label="กรองสิทธิพิเศษ">${seg}</div>
        <div class="cm-stats priv-stats">
          <div class="cm-stat"><span class="cm-stat-label">ประหยัดแล้ว</span><span class="cm-stat-value cm-in">${esc(money(summary.totalActualSaving))}</span></div>
          <div class="cm-stat"><span class="cm-stat-label">อาจประหยัดได้</span><span class="cm-stat-value">${esc(money(summary.totalPotentialSaving))}</span></div>
        </div>
        ${filter === 'expired' && rows.length ? `<div class="priv-archive-all"><button type="button" class="cm-btn text sm" onclick="App.archiveExpiredPrivileges()">เก็บถาวรทั้งหมด (${rows.length})</button></div>` : ''}
        <div id="privilege-list-items">${privListCalm(rows)}</div>
      </div>`, { animate })
    // The filter bar scrolls sideways: keep the chosen group in sight.
    const chosen = document.querySelector('.priv-seg [aria-pressed="true"]')
    if (chosen) chosen.parentElement.scrollLeft = Math.max(0, chosen.offsetLeft + chosen.offsetWidth - chosen.parentElement.clientWidth + 8)
  }

  // Note text with links shown as their domain plus an "opens outside" glyph.
  function privNoteCalm(note) {
    const text = String(note || '')
    if (!text.trim()) return ''
    let html = ''
    let last = 0
    text.replace(/https?:\/\/[^\s<>"']+/gi, (match, offset) => {
      html += esc(text.slice(last, offset))
      let url = match
      let trailing = ''
      while (/[.,!?;:)\]}]+$/.test(url)) { trailing = url.slice(-1) + trailing; url = url.slice(0, -1) }
      let host = url
      try { host = new URL(url).hostname.replace(/^www\./, '') } catch (_) {}
      if (url) html += `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer" onclick="App.openPrivilegeNoteUrl(event, this.href)">${esc(host)}${window.MTIcons.glyph('ext', 14)}</a>`
      html += esc(trailing)
      last = offset + match.length
      return match
    })
    html += esc(text.slice(last))
    return `<div class="cm-label"><span>โน้ต</span></div><div class="priv-note">${html}</div>`
  }

  const firstNoteUrl = note => (String(note || '').match(/https?:\/\/[^\s<>"']+/i)?.[0] || '').replace(/[.,!?;:)\]}]+$/, '')
  const closePrivDetail = () => { if (document.getElementById('privilege-detail-overlay')) App.closeDynamicSheet('privilege-detail-overlay') }

  function openPrivilegeDetailCalm(privilege) {
    const I = window.MTIcons
    const id = jsArgP(privilege.id)
    const codes = getPrivilegeCodes(privilege)
    const active = privilege.status === 'active' && !isPrivilegeExpired(privilege)
    const qty = Number(privilege.quantity || 0)
    const meta = privilegeStatusMeta(privilege)
    const badge = privBadgeCalm(privilege) || (meta.key === 'active' ? '<span class="cm-badge income">ใช้ได้</span>' : '')
    // "มูลค่า" and "คงเหลือ" are two facts; joined, a row read "มูลค่า: เหลือ 1 สิทธิ์" (P1-24).
    const saving = privilegeSaving(privilege)
    const rows = [
      ['ประเภท', typeLabel(privilege.type)],
      privilege.platform || privilege.merchant ? ['Platform', privilege.platform || privilege.merchant] : null,
      privilege.type === 'free_item' && privilege.freeItemName ? ['ของฟรี', privilege.freeItemName] : null,
      privilege.expiryDate ? ['หมดอายุ', longDateP(privilege.expiryDate)] : null,
      privilege.usedAt ? ['ใช้ล่าสุด', longDateP(privilege.usedAt)] : null,
      saving > 0 ? ['มูลค่า', `${money(saving)}${qty > 1 ? ' ต่อสิทธิ์' : ''}`] : null,
      active ? ['คงเหลือ', `${qty.toLocaleString('th-TH')} สิทธิ์`] : null,
      Number(privilege.actualSaving || 0) > 0 ? ['ประหยัดแล้ว', money(privilege.actualSaving)] : null,
    ].filter(Boolean)
    const codeHtml = privilegeSupportsCode(privilege.type) && codes.length
      ? `<div class="priv-codes">${codes.map((code, index) => `<div class="priv-code"><b>${esc(code)}</b><button type="button" class="cm-btn ghost sm" onclick="App.copyPrivilegeCode(${id}, ${index}, this)">${I.glyph('copy', 16)}คัดลอก</button></div>`).join('')}</div>`
      : ''
    App.openDynamicSheet('privilege-detail-overlay', 'รายละเอียดสิทธิ์', `<div class="priv-detail-calm">
        <div class="priv-detail-head">${I.tile(privTile(privilege), { size: 'lg' })}<b>${esc(privilege.title || typeLabel(privilege.type))}</b>${badge}</div>
        ${codeHtml}
        <div class="priv-facts">${rows.map(([label, val]) => `<div class="priv-fact"><span>${esc(label)}</span><b>${esc(val)}</b></div>`).join('')}</div>
        ${privNoteCalm(privilege.note)}
        ${active
          ? `<button type="button" class="cm-btn priv-detail-main" onclick="App.openPrivilegeUsedDialog(${id})">ทำเครื่องหมายว่าใช้แล้ว</button>`
          : `<button type="button" class="cm-btn ghost priv-detail-main" onclick="App.duplicatePrivilege(${id})">ใช้ซ้ำเป็นสิทธิ์ใหม่</button>`}
      </div>`,
      `<button type="button" class="btn-icon" aria-label="ตัวเลือกเพิ่มเติม" onclick="App.openPrivilegeActions(${id})">${I.glyph('dots', 20)}</button>`)
  }

  function openPrivilegeActionsCalm(privilege) {
    const id = privilege.id
    const active = privilege.status === 'active' && !isPrivilegeExpired(privilege)
    const url = firstNoteUrl(privilege.note)
    App.openActionSheet({
      title: privilege.title || 'สิทธิพิเศษ',
      sub: privilege.platform || privilege.merchant || typeLabel(privilege.type),
      actions: [
        privilegeSupportsCopy(privilege) ? { label: 'คัดลอกโค้ด', icon: 'copy', run: () => App.copyPrivilegeCode(id) } : null,
        active ? { label: 'ทำเครื่องหมายว่าใช้แล้ว', icon: 'check', run: () => App.openPrivilegeUsedDialog(id) } : null,
        { label: 'แก้ไข', icon: 'edit', run: () => { closePrivDetail(); App.openPrivilegeForm(id) } },
        { label: 'ทำสำเนา', icon: 'list', run: () => App.duplicatePrivilege(id) },
        url ? { label: 'เปิดลิงก์ในโน้ต', icon: 'link', run: () => openPrivilegeNoteUrl(null, url) } : null,
        privilege.status === 'active' ? { label: 'เก็บถาวร', icon: 'inbox', run: () => { closePrivDetail(); App.archivePrivilege(id) } } : null,
        privilege.status === 'archived' ? { label: 'นำกลับมาแสดง', icon: 'refresh', run: () => { closePrivDetail(); App.restorePrivilege(id) } } : null,
        { label: 'ลบสิทธิ์', icon: 'trash', tone: 'text danger', run: () => App.deletePrivilege(id) },
      ].filter(Boolean),
    })
  }

  function openPrivilegeUsedCalm(privilege) {
    closePrivDetail()
    const currentQty = Math.max(1, Number(privilege.quantity || 1))
    const id = jsArgP(privilege.id)
    App.openDynamicSheet('privilege-used-overlay', 'ใช้สิทธิ์นี้แล้ว', `<div class="priv-used-calm">
        <p class="cm-caption">${esc(privilege.title || typeLabel(privilege.type))}${currentQty > 1 ? ` · เหลือ ${currentQty.toLocaleString('th-TH')} สิทธิ์` : ''}</p>
        ${currentQty > 1 ? `<div class="form-group"><label class="form-label" for="privilege-used-qty">ใช้กี่สิทธิ์</label><input class="form-input" id="privilege-used-qty" type="number" min="1" max="${currentQty}" step="1" value="1" inputmode="numeric"></div>` : ''}
        <div class="form-group"><label class="form-label" for="privilege-used-saving">${currentQty > 1 ? 'ประหยัดได้ต่อ 1 สิทธิ์' : 'ประหยัดได้เท่าไร'}</label><div class="priv-suffix"><input class="form-input" id="privilege-used-saving" type="number" min="0" step="0.01" value="${esc(Math.max(0, privilegeSaving(privilege)))}" inputmode="decimal"><span>บาท</span></div></div>
        <div class="form-group"><label class="form-label" for="privilege-used-date">วันที่ใช้</label><input class="form-input" id="privilege-used-date" type="date" value="${esc(todayLocalISO())}"></div>
        <button type="button" class="cm-btn" onclick="App.confirmPrivilegeUsed(${id})">บันทึกการใช้</button>
      </div>`)
  }

  function privilegeFormBodyCalm(privilegeId, existing, draft, template) {
    const I = window.MTIcons
    const typeSeg = PRIVILEGE_TYPES.map(([key, label]) => `<button type="button" aria-pressed="${draft.type === key}" onclick="App._updatePrivilegeDraft('type', '${key}'); App.openPrivilegeForm(${jsArgP(privilegeId)}, true, false)">${label}</button>`).join('')
    return `<div class="priv-form-calm">
      <div class="cm-seg priv-type-seg" role="group" aria-label="ชนิดสิทธิ์">${typeSeg}</div>
      <p class="cm-hint priv-type-hint">${esc(template.hint)}</p>
      <div class="form-group"><label class="form-label" for="priv-form-title">ชื่อสิทธิ์</label><input id="priv-form-title" class="form-input" value="${esc(draft.title)}" placeholder="${esc(template.titlePlaceholder)}" oninput="App._updatePrivilegeDraft('title', this.value)"></div>
      <div class="form-group"><label class="form-label" for="priv-form-platform">Platform / ร้าน</label><input id="priv-form-platform" class="form-input" value="${esc(draft.platform)}" placeholder="${esc(template.platformPlaceholder)}" oninput="App._updatePrivilegeDraft('platform', this.value)"></div>
      ${privilegeCodeInputsHtml(draft)}
      ${draft.type === 'free_item' ? `<div class="form-group"><label class="form-label" for="priv-form-free">ชื่อของฟรี</label><input id="priv-form-free" class="form-input" value="${esc(draft.freeItemName)}" placeholder="เช่น อเมริกาโน่เย็น" oninput="App._updatePrivilegeDraft('freeItemName', this.value)"></div>` : ''}
      <div class="priv-pair">
        <div class="form-group"><label class="form-label" for="priv-form-expiry">หมดอายุ</label><input id="priv-form-expiry" class="form-input" type="date" value="${esc(draft.expiryDate)}" oninput="App._updatePrivilegeDraft('expiryDate', this.value)"></div>
        <div class="form-group"><label class="form-label" for="priv-form-saving">มูลค่า</label><div class="priv-suffix"><input id="priv-form-saving" class="form-input" type="number" min="0" step="0.01" inputmode="decimal" value="${Number(draft.estimatedSaving || 0) > 0 ? esc(draft.estimatedSaving) : ''}" placeholder="${inferPrivilegeValueFromTitle(draft.title) || 0}" oninput="App._updatePrivilegeDraft('estimatedSaving', this.value)"><span>บาท</span></div></div>
      </div>
      <div class="form-group"><label class="form-label" for="priv-form-qty">จำนวนสิทธิ์</label><input id="priv-form-qty" class="form-input" type="number" min="${draft.status === 'used' ? 0 : 1}" step="1" inputmode="numeric" value="${esc(draft.quantity)}" oninput="App._updatePrivilegeDraft('quantity', this.value)"></div>
      <div class="form-group"><label class="form-label" for="priv-form-note">โน้ต</label><textarea id="priv-form-note" class="form-input" rows="3" placeholder="เงื่อนไข หรือวางลิงก์หน้าโปร" oninput="App._updatePrivilegeDraft('note', this.value)">${esc(draft.note)}</textarea></div>
      ${existing ? `<button type="button" class="cm-btn text danger priv-form-delete" onclick="App.deletePrivilege(${jsArgP(existing.id)})">ลบสิทธิพิเศษ</button>` : ''}
    </div>`
  }

  App.openPrivilegesScreen = function(filter = S.privilegesFilter || 'active', query = S.privilegeSearch || '', animate = true) {
    ensurePrivilegesState()
    const nextFilter = PRIVILEGE_FILTERS.some(([key]) => key === filter) ? filter : 'active'
    const nextQuery = String(query || '')
    const existingList = document.getElementById('privilege-list-items')
    const canRefreshListOnly = animate === false
      && nextFilter === S.privilegesFilter
      && existingList
      && document.getElementById('sub-screen')?.classList.contains('open')
    const queryChanged = nextQuery !== String(S.privilegeSearch || '')
    S.privilegesFilter = nextFilter
    S.privilegeSearch = nextQuery
    const rows = getPrivilegeRows(S.privilegesFilter, S.privilegeSearch)
    // Typing in search swaps only the list (keeps focus); any other refresh
    // re-renders the screen so the counts and totals stay right.
    if (canRefreshListOnly && queryChanged) {
      existingList.innerHTML = privListCalm(rows)
      App._syncSearchClear(document.getElementById('privilege-search'))
      return
    }
    return openPrivilegesScreenCalm(rows, animate)
  }

  App.openPrivilegeForm = function(privilegeId = '', preserveDraft = false, animate = true) {
    ensurePrivilegesState()
    const existing = privilegeId ? (S.privileges || []).find(row => row.id === privilegeId) : null
    S.editingPrivilegeId = privilegeId || ''
    const reuseDraft = preserveDraft && S.privilegeDraft && String(S.privilegeDraft.id || '') === String(existing?.id || S.privilegeDraft.id || '')
      && String(S.editingPrivilegeId || '') === String(privilegeId || '')
    const previousDraft = reuseDraft ? { ...S.privilegeDraft } : null
    S.privilegeDraft = reuseDraft ? normalizePrivilege(S.privilegeDraft) : privilegeDraftFromExisting(existing)
    if (reuseDraft && privilegeSupportsCode(S.privilegeDraft.type)) {
      S.privilegeDraft.codes = normalizePrivilegeDraftCodes(previousDraft?.codes, previousDraft?.code)
      S.privilegeDraft.code = normalizePrivilegeCodes(S.privilegeDraft.codes)[0] || ''
    }
    const draft = S.privilegeDraft
    const template = privilegeTemplateMeta(draft.type)
    const bodyHtml = privilegeFormBodyCalm(privilegeId, existing, draft, template)
    let overlay = document.getElementById('privilege-form-overlay')
    if (!overlay) {
      overlay = document.createElement('div')
      overlay.id = 'privilege-form-overlay'
      overlay.className = 'overlay'
      document.body.appendChild(overlay)
    }
    overlay.innerHTML = `
      <div class="overlay-backdrop" onclick="App.closePrivilegeForm()"></div>
      <div class="sheet privilege-sheet privilege-form-sheet">
        <div class="sheet-handle"></div>
        <div class="sheet-header">
          <h2>${existing ? 'แก้ไขสิทธิพิเศษ' : 'เพิ่มสิทธิพิเศษ'}</h2>
          <div style="display:flex;align-items:center;gap:6px">
            <button class="cm-btn sm" onclick="App.savePrivilege(${MTSafeRender.jsArg(privilegeId)})" style="width:auto">บันทึก</button>
            <button class="btn-icon" onclick="App.closePrivilegeForm()" aria-label="ปิด">${MTIcons.glyph('x', 18)}</button>
          </div>
        </div>
        <div class="sheet-body privilege-form-screen">${bodyHtml}</div>
      </div>`
    if (animate || !overlay.classList.contains('open')) App.openOverlay('privilege-form-overlay')
  }

  App.closePrivilegeForm = function() {
    const overlay = document.getElementById('privilege-form-overlay')
    if (!overlay) return
    App.closeOverlay('privilege-form-overlay')
    setTimeout(() => {
      if (!overlay.classList.contains('open')) overlay.remove()
    }, 390)
  }

  App.savePrivilege = function(privilegeId = '') {
    ensurePrivilegesState()
    const draft = normalizePrivilege({
      ...(S.privilegeDraft || privilegeDraftFromExisting()),
      id: privilegeId || S.privilegeDraft?.id || `priv_${Calc.genId()}`,
      quantity: S.privilegeDraft?.quantity || 1,
      updatedAt: nowISO(),
    })
    draft.codes = privilegeSupportsCode(draft.type) ? getPrivilegeCodes(draft) : []
    // Left empty: keep the value the title states, so later screens agree.
    if (!(Number(draft.estimatedSaving || 0) > 0)) draft.estimatedSaving = privilegeSaving(draft)
    draft.code = draft.codes[0] || ''
    if (!draft.title) return App._showFieldError('priv-form-title', 'กรุณากรอกชื่อสิทธิพิเศษ')
    const _pvTErr = _fieldTooLong(draft.title, FIELD_MAX.title, 'ชื่อสิทธิพิเศษ')
    if (_pvTErr) return App._showFieldError('priv-form-title', _pvTErr)
    const _pvNErr = _fieldTooLong(draft.note, FIELD_MAX.note, 'หมายเหตุสิทธิพิเศษ')
    if (_pvNErr) return toast(_pvNErr, 'error')
    if (!draft.expiryDate) return App._showFieldError('priv-form-expiry', 'กรุณาเลือกวันหมดอายุ')
    if (draft.status === 'active' && !(Number(draft.quantity || 0) >= 1)) return App._showFieldError('priv-form-qty', 'จำนวนสิทธิ์ต้องไม่น้อยกว่า 1')
    if (draft.status !== 'active' && Number(draft.quantity || 0) < 0) return App._showFieldError('priv-form-qty', 'จำนวนสิทธิ์ต้องไม่ติดลบ')
    if (Number(draft.estimatedSaving || 0) < 0 || Number(draft.value || 0) < 0 || Number(draft.minSpend || 0) < 0 || Number(draft.maxDiscount || 0) < 0) {
      return toast('ค่าตัวเลขต้องเป็นจำนวนไม่ติดลบ', 'error')
    }
    const idx = (S.privileges || []).findIndex(row => row.id === draft.id)
    if (idx >= 0) {
      S.privileges[idx] = { ...S.privileges[idx], ...draft, createdAt: S.privileges[idx].createdAt || draft.createdAt }
    } else {
      S.privileges.unshift(draft)
    }
    App.closePrivilegeForm()
    persistPrivilegesAndRefresh(true)
    toast(idx >= 0 ? 'แก้ไขสิทธิพิเศษแล้ว' : 'เพิ่มสิทธิพิเศษแล้ว', 'success')
  }

  App.openPrivilegeUsedDialog = function(privilegeId) {
    openPrivilegeUsedDialog(privilegeId)
  }

  App.openPrivilegeActions = function(privilegeId) {
    openPrivilegeActionsSheet(privilegeId)
  }

  App.openPrivilegeDetail = function(privilegeId) {
    openPrivilegeDetailSheet(privilegeId)
  }

  App.openPrivilegeNoteUrl = openPrivilegeNoteUrl

  App.confirmPrivilegeUsed = function(privilegeId) {
    ensurePrivilegesState()
    const privilege = (S.privileges || []).find(row => row.id === privilegeId)
    if (!privilege) return toast('ไม่พบสิทธิพิเศษ', 'error')
    const currentQty = Math.max(1, Number(privilege.quantity || 1))
    const usedQty = currentQty > 1
      ? Math.max(1, Math.floor(normalizeNumber(document.getElementById('privilege-used-qty')?.value, 1) || 1))
      : 1
    const savingPerUnit = Math.max(0, normalizeNumber(document.getElementById('privilege-used-saving')?.value, 0))
    const usedAt = String(document.getElementById('privilege-used-date')?.value || todayLocalISO())
    if (usedQty > currentQty) return toast('จำนวนสิทธิ์ที่ใช้มากกว่าที่เหลืออยู่', 'error')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(usedAt)) return toast('กรุณาเลือกวันที่ใช้', 'error')
    const actualSaving = savingPerUnit * usedQty
    const remainingQty = Math.max(0, currentQty - usedQty)
    privilege.quantity = remainingQty
    privilege.status = remainingQty === 0 ? 'used' : 'active'
    privilege.usedAt = usedAt
    privilege.actualSaving = Math.max(0, Number(privilege.actualSaving || 0) + actualSaving)
    privilege.updatedAt = nowISO()
    App.closeDynamicSheet('privilege-used-overlay')
    persistPrivilegesAndRefresh(true)
    toast(remainingQty === 0 ? 'บันทึกการใช้สิทธิ์แล้ว' : `บันทึกแล้ว เหลือ ${remainingQty.toLocaleString('en-US')} สิทธิ์`, 'success')
  }

  App.copyPrivilegeCode = async function(privilegeId, codeIndex = 0, btn = null) {
    ensurePrivilegesState()
    const privilege = (S.privileges || []).find(row => row.id === privilegeId)
    const code = String(getPrivilegeCodes(privilege)[codeIndex] || '').trim()
    if (!code) return
    return App.copyText(code, btn, { toastMsg: `คัดลอกโค้ด ${code} แล้ว` })
  }

  App.archivePrivilege = function(privilegeId) {
    ensurePrivilegesState()
    const privilege = (S.privileges || []).find(row => row.id === privilegeId)
    if (!privilege) return
    if (privilege.status === 'used') return App.deletePrivilege(privilegeId)
    App.showConfirm?.({
      title: 'เก็บถาวรสิทธิพิเศษ',
      body: `ซ่อน “${privilege.title || 'สิทธิพิเศษ'}” ออกจากรายการหลัก`,
      confirmLabel: 'เก็บถาวร',
      onConfirm() {
        privilege.status = 'archived'
        privilege.updatedAt = nowISO()
        persistPrivilegesAndRefresh(true)
        toast('เก็บถาวรสิทธิพิเศษแล้ว', 'success')
      },
    })
  }

  App.restorePrivilege = function(privilegeId) {
    ensurePrivilegesState()
    const privilege = (S.privileges || []).find(row => row.id === privilegeId && row.status === 'archived')
    if (!privilege) return
    privilege.status = 'active'
    privilege.updatedAt = nowISO()
    // Leave the archived tab once it is empty.
    if (!(S.privileges || []).some(row => row.status === 'archived')) S.privilegesFilter = 'active'
    persistPrivilegesAndRefresh(true)
    toast(isPrivilegeExpired(privilege) ? 'นำกลับมาแล้ว อยู่ในกลุ่มหมดอายุ' : 'นำสิทธิพิเศษกลับมาแล้ว', 'success')
  }

  App.archiveExpiredPrivileges = function() {
    ensurePrivilegesState()
    const expired = (S.privileges || []).filter(row => privilegeStatusMeta(row).key === 'expired')
    if (!expired.length) return
    App.showConfirm?.({
      title: 'เก็บถาวรหมดอายุทั้งหมด',
      body: `เก็บถาวร ${expired.length} สิทธิ์ที่หมดอายุแล้ว`,
      confirmLabel: 'เก็บถาวร',
      danger: false,
      onConfirm() {
        const now = nowISO()
        expired.forEach(row => { row.status = 'archived'; row.updatedAt = now })
        persistPrivilegesAndRefresh(true)
        toast(`เก็บถาวร ${expired.length} สิทธิ์แล้ว`, 'success')
      },
    })
  }

  App.deletePrivilege = function(privilegeId) {
    ensurePrivilegesState()
    const idx = (S.privileges || []).findIndex(row => row.id === privilegeId)
    if (idx < 0) return
    const removed = S.privileges.splice(idx, 1)[0]
    App.closePrivilegeForm?.()
    document.getElementById('privilege-actions-overlay')?.remove()
    App.closeDynamicSheet('privilege-detail-overlay')
    App.openPrivilegesScreen(S.privilegesFilter || 'active', S.privilegeSearch || '')
    App._withUndo(`ลบ “${removed.title || 'สิทธิพิเศษ'}” แล้ว`, () => {
      S.privileges.splice(idx, 0, removed)
      App.openPrivilegesScreen(S.privilegesFilter || 'active', S.privilegeSearch || '')
    }, () => persist())
  }

  App.duplicatePrivilege = function(privilegeId) {
    ensurePrivilegesState()
    const original = (S.privileges || []).find(row => row.id === privilegeId)
    if (!original) return toast('ไม่พบสิทธิพิเศษ', 'error')
    const now = nowISO()
    S.privilegeDraft = normalizePrivilege({
      ...original,
      id: `priv_${Calc.genId ? Calc.genId() : Date.now()}`,
      status: 'active',
      usedAt: null,
      actualSaving: null,
      quantity: Math.max(1, Number(original.quantity || 1)),
      createdAt: now,
      updatedAt: now,
    })
    App.closeDynamicSheet('privilege-detail-overlay')
    document.getElementById('privilege-actions-overlay')?.remove()
    App.openPrivilegeForm('', true)
  }

  function injectDashboardPrivilegeAlerts() {
    ensurePrivilegesState()
    const container = document.getElementById('dashboard-content')
    if (!container) return
    const list = container.querySelector('#home-needs .home-needs-list')
    list?.querySelector('.home-privilege-row')?.remove()
    const summary = getPrivilegesSummary()
    if (!summary.expiringCount || !list) return
    // One row, after everything that has to be paid.
    const I = window.MTIcons
    const first = summary.expiringRows[0]
    const many = summary.expiringCount > 1
    const until = `ใช้ได้ถึง ${Calc.shortDate ? Calc.shortDate(first.expiryDate) : first.expiryDate}`
    list.insertAdjacentHTML('beforeend', `<div class="cm-row home-need-row home-privilege-row" role="button" tabindex="0" data-due="9999" onclick="App.openPrivilegesScreen('expiring')">
      ${I.tile(privilegeTypeIcon(first), { size: 'sm' })}
      <div class="cm-row-main"><div class="cm-row-title">${many ? `สิทธิ์ใกล้หมดอายุ ${summary.expiringCount} รายการ` : esc(first.title)}</div><div class="cm-row-sub"><span class="cm-badge amber">${esc(until)}</span>${many ? ` ${esc(first.title)}` : ''}</div></div>
      <div class="cm-row-value">${!many && (App._privilegeSaving?.(first) || 0) > 0 ? money(App._privilegeSaving(first)) : ''}</div>
      <button type="button" class="cm-btn sm home-need-pay" onclick="event.stopPropagation();App.openPrivilegesScreen('expiring')">ดู</button>
    </div>`)
  }

  MTScreenHooks.register('dashboard', 'privileges.alerts', function () {
    injectDashboardPrivilegeAlerts()
  }, { priority: 20 })

  ensurePrivilegesState()
  ensurePrivilegesStorageKey()
})()

