/* ============================================================
   Dashboard / More / Utility Screens
   Dashboard cards, recurring alerts, CSV export, confirm dialog
   ============================================================ */

/* ============================================================
   V2.3 Features
   1. Recurring auto-post alert on Dashboard
   2. Replace confirm() dialogs with inline confirmation
   3. Export CSV
   4. Daily budget ฿/day chip on budget bars
   5. Dashboard month switcher
   6. Wire up Thai gold proxy URL setting in More page
   ============================================================ */
;(function() {

  // ── Shared helpers ──────────────────────────────────────────
  const ESC = MTSafeRender.escapeHtml
  const FMT = n => moneyFmt(Number(n) || 0)

  function mlabel(ym) {
    return Calc.monthLabel ? Calc.monthLabel(ym) : ''
  }

  function createStarterWallet() {
    return {
      id: Calc.genId ? Calc.genId() : `w_${Date.now()}`,
      name: 'กระเป๋าหลัก',
      type: 'cash',
      icon: '💵',
      color: '#059669',
      balance: 0,
    }
  }

  function cleanResetState() {
    return {
      transactions: [],
      wallets: [createStarterWallet()],
      categories: JSON.parse(JSON.stringify(DEFAULT_CATEGORIES)),
      budgets: [],
      settings: { ...JSON.parse(JSON.stringify(DEFAULT_SETTINGS)), hideMoney: false },
      recurring: [],
      upcomingBills: [],
      goals: [],
      privileges: [],
      merchants: [],
      ccBenefits: {},
      ccBenefitRules: [],
      creditLimitGroups: [],
      incomeBudgets: [],
      marketPrices: {},
      rewardAccounts: [],
      rewardLedger: [],
      netWorthSnapshots: [],
      investmentSnapshots: [],
      cryptoAssets: [],
      cryptoHoldings: [],
      cryptoTransactions: [],
      cryptoSyncMeta: {},
      splitBills: [],
      splitPeople: [],
      splitBillDraft: null,
      loans: [],
      bnplPlans: [],
      creditCardPromoSearches: [],
      creditCardPromotions: [],
      migrations: { cryptoCentralizedV1: false },
      deletedRows: {},
    }
  }

  // ── 1. Inline confirm dialog — replaces all 6 browser confirm() calls ──
  // The app's one dialog (spec §2.1 / §3.9). `input` turns it into a text
  // prompt: onConfirm receives the trimmed value. `icon` (MTIcons key) and
  // `cancelLabel` are optional. Never use window.alert/confirm/prompt.
  // `choices` ([{ value, label, sub }]) adds a radio group; onConfirm then gets the
  // picked value (`choice` is the default). `extraLabel` + `onExtra` add a third
  // action; the buttons then stack: confirm, extra, cancel.
  App.showConfirm = function({ title = 'ยืนยัน', body = '', bodyHtml = false, confirmLabel = 'ยืนยัน', cancelLabel = 'ยกเลิก', danger = false, requireText = '', input = null, icon = '', choices = null, choice = '', note = '', extraLabel = '', extraDanger = false, hideCancel = false, onExtra, onConfirm, onCancel } = {}) {
    document.getElementById('v23-confirm-overlay')?.remove()
    const el = document.createElement('div')
    el.id = 'v23-confirm-overlay'
    el.className = `v23-confirm-overlay${' cm-dialog'}`
    const inputAttrs = input ? `type="${input.type === 'password' ? 'password' : 'text'}" placeholder="${ESC(input.placeholder || '')}" value="${ESC(input.value || '')}"${input.maxLength ? ` maxlength="${Number(input.maxLength)}"` : ''} autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" aria-label="${ESC(input.label || title)}"` : ''
    el.innerHTML = `
      <div class="v23-confirm-sheet" role="alertdialog" aria-modal="true" aria-labelledby="v23-confirm-title">
        ${icon && MTIcons.has(icon) ? `<div class="cm-dialog-icon">${MTIcons.tile(icon, { size: 'lg' })}</div>` : ''}
        <div class="v23-confirm-title" id="v23-confirm-title">${ESC(title)}</div>
        ${body ? `<div class="v23-confirm-body">${bodyHtml ? body : ESC(body)}</div>` : ''}
        ${requireText ? `<div class="v23-confirm-body" style="margin-top:8px">พิมพ์ <strong>${ESC(requireText)}</strong> เพื่อยืนยัน</div><input id="v23-confirm-text-input" class="v23-confirm-text-input" type="text" placeholder="${ESC(requireText)}" autocomplete="off" autocorrect="off" spellcheck="false">` : ''}
        ${input ? `<input id="v23-confirm-text-input" class="v23-confirm-text-input v23-confirm-value-input" ${inputAttrs}>` : ''}
        ${Array.isArray(choices) && choices.length ? `<div class="v23-confirm-choices" role="radiogroup" aria-labelledby="v23-confirm-title">${choices.map((c, i) => `<label class="v23-confirm-choice"><input type="radio" name="v23-confirm-choice" value="${ESC(c.value)}"${(choice ? c.value === choice : i === 0) ? ' checked' : ''}><span><b>${ESC(c.label)}</b>${c.sub ? `<small>${ESC(c.sub)}</small>` : ''}</span></label>`).join('')}</div>` : ''}
        ${note ? `<div class="v23-confirm-note">${ESC(note)}</div>` : ''}
        <div class="v23-confirm-actions${extraLabel ? ' is-stacked' : ''}">
          ${hideCancel ? '' : `<button type="button" class="cm-btn ghost v23-cancel-btn">${ESC(cancelLabel)}</button>`}
          ${extraLabel ? `<button type="button" class="cm-btn ghost v23-extra-btn${extraDanger ? ' is-danger' : ''}">${ESC(extraLabel)}</button>` : ''}
          <button type="button" class="cm-btn ${danger ? 'v23-btn-danger' : ''} v23-ok-btn" ${requireText || (input && !input.value) ? 'disabled' : ''}>${ESC(confirmLabel)}</button>
        </div>
      </div>`
    document.body.appendChild(el)
    const okBtn = el.querySelector('.v23-ok-btn')
    const field = el.querySelector('#v23-confirm-text-input')
    if (field) {
      field.addEventListener('input', () => {
        okBtn.disabled = requireText ? field.value !== requireText : !field.value.trim()
      })
      field.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); okBtn.click() } })
      setTimeout(() => field.focus(), 50)
    }
    const cancelBtn = el.querySelector('.v23-cancel-btn')
    if (cancelBtn) cancelBtn.onclick = () => { el.remove(); onCancel?.() }
    const extraBtn = el.querySelector('.v23-extra-btn')
    if (extraBtn) extraBtn.onclick = () => { el.remove(); onExtra?.() }
    okBtn.onclick = () => {
      if (okBtn.disabled) return
      const picked = el.querySelector('input[name="v23-confirm-choice"]:checked')
      const value = input ? (input.type === 'password' ? field.value : field.value.trim()) : (picked ? picked.value : undefined)
      el.remove(); onConfirm?.(value)
    }
    el.addEventListener('click', e => { if (e.target === el) { el.remove(); onCancel?.() } })
  }

  // Promise forms for code that used window.confirm / window.prompt.
  App.askConfirm = function (opts = {}) {
    return new Promise(resolve => App.showConfirm({ ...opts, onConfirm: () => resolve(true), onCancel: () => resolve(false) }))
  }
  // Resolves 'confirm', 'extra' or null (cancel) for a dialog with a third action.
  App.askAction = function (opts = {}) {
    return new Promise(resolve => App.showConfirm({ ...opts, onConfirm: () => resolve('confirm'), onExtra: () => resolve('extra'), onCancel: () => resolve(null) }))
  }
  // Resolves the picked choice value, or null.
  App.askChoice = function (opts = {}) {
    return new Promise(resolve => App.showConfirm({ ...opts, onConfirm: v => resolve(v ?? null), onCancel: () => resolve(null) }))
  }
  App.askText = function (opts = {}) {
    const { label, placeholder, value, maxLength, type, ...rest } = opts
    return new Promise(resolve => App.showConfirm({ ...rest, input: { label, placeholder, value, maxLength, type }, onConfirm: v => resolve(v || null), onCancel: () => resolve(null) }))
  }

  App.resetData = function() {
    App.showConfirm({
      title: 'รีเซ็ตข้อมูลทั้งหมด',
      // Signed in with a cloud backup, the empty state is synced up too.
      body: window.MTAuthSync?.state?.vaultMeta
        ? 'การรีเซ็ตจะลบข้อมูลทั้งหมดและไม่สามารถกู้คืนได้ ข้อมูลสำรองบน cloud ของบัญชีนี้จะถูกแทนที่ด้วยข้อมูลว่างด้วย ส่งออกข้อมูลเก็บไว้ก่อน'
        : 'การรีเซ็ตจะลบข้อมูลทั้งหมดและไม่สามารถกู้คืนได้',
      confirmLabel: 'รีเซ็ต', danger: true, requireText: 'RESET',
      onConfirm() {
        try { Storage.createLocalBackup?.(S, 'before-reset-data') } catch (_) {}
        const resetOk = Storage.reset({ allowRecovery: true })
        if (!resetOk) {
          toast('รีเซ็ตข้อมูลไม่สำเร็จ — กรุณาส่งออกข้อมูลก่อนลองใหม่', 'error')
          return
        }
        Object.assign(S, cleanResetState())
        resetDeletionBaseline()
        if (!persist()) {
          App.showStorageRecoveryNotice?.()
          toast('รีเซ็ตข้อมูลแล้วในหน่วยความจำ แต่บันทึกลงอุปกรณ์ไม่สำเร็จ — กรุณาส่งออกข้อมูลทันที', 'error')
          return
        }
        applyTheme(); App.render()
        toast('รีเซ็ตข้อมูลแล้ว', 'info')
      }
    })
  }

  App.deleteRecurring = function(id) {
    App.showConfirm({
      title: 'ลบรายการประจำ',
      confirmLabel: 'ลบ', danger: true,
      onConfirm() {
        const idx = (S.recurring || []).findIndex(r => r.id === id)
        if (idx < 0) return
        const removed = S.recurring.splice(idx, 1)[0]
        App.openRecurringScreen()
        App._withUndo(`ลบ "${removed.name || 'รายการประจำ'}" แล้ว`, () => {
          S.recurring.splice(idx, 0, removed)
          App.openRecurringScreen()
        }, () => persist())
      }
    })
  }

  // ── 2. Export CSV ────────────────────────────────────────────
  // ── 3. Recurring due-alert helpers ──────────────────────────
  function getOverdueRecurring() {
    if (App._getOverdueRecurringLite) return App._getOverdueRecurringLite()
    const today = getTODAY()
    return (S.recurring || []).filter(r => {
      if (r.paused) return false
      if (!r.lastPostedAt) return true
      const daysSince = Math.floor((new Date(today) - new Date(r.lastPostedAt)) / 86400000)
      return daysSince >= (r.everyDays || 30)
    })
  }

  // ── 4. Dashboard: month switcher + recurring alerts + daily budget ──
  S.dashMonth = S.dashMonth || getTHISMONTH()

  App.setDashMonth = function(m) {
    S.dashMonth = m
    App.renderDashboard()
  }

  // The month only drives รายรับ/รายจ่าย and the lists under it, so its picker
  // sits on that card as a chip and opens the shared action sheet.
  App.openDashMonthSheet = function() {
    const current = S.dashMonth || getTHISMONTH()
    const months = Calc.getMonths ? Calc.getMonths(6) : [current]
    App.openActionSheet({
      title: 'เลือกเดือน',
      actions: months.map(m => ({ label: mlabel(m), icon: m === current ? 'check' : '', tone: m === current ? 'ghost is-current' : 'ghost', run: () => App.setDashMonth(m) })),
    })
  }

Calc.getUsableMoney = function(wallets, state = null) {
    const usableTypes = new Set(['cash', 'bank', 'ewallet', 'saving', 'fcd'])
    let liquid = 0
    let creditDebt = 0

    ;(wallets || []).forEach(w => {
      if (!w || w.hiddenFromWalletList) return

      const type = String(w.type || '').toLowerCase()

      if (usableTypes.has(type)) {
        const value = type === 'fcd'
          ? (App._investmentValueTHB ? App._investmentValueTHB(w) : Number(w.balance || 0))
          : Number(w.balance || 0)

        if (value > 0) liquid += value
        return
      }

      if (type === 'credit') {
        const balance = Number(w.balance || 0)
        const postedDebt = balance < 0 ? Math.abs(balance) : 0
        // Include future installment rows not yet posted — the full purchase
        // principal is already committed against the credit limit.
        const committedDebt = App._getUnpostedInstallmentDebt ? App._getUnpostedInstallmentDebt(w.id) : 0
        creditDebt += postedDebt + committedDebt
      }
    })

    const round2 = n => Math.round((Number(n) || 0) * 100) / 100

    // Pending upcoming bills reserve cash but are NOT credit debt — no double-count.
    const upcomingReserved = state && typeof Calc.getUpcomingReservedTotal === 'function'
      ? Calc.getUpcomingReservedTotal(state)
      : 0

    return {
      liquid: round2(liquid),
      creditDebt: round2(creditDebt),
      upcomingReserved: round2(upcomingReserved),
      net: round2(liquid - creditDebt - upcomingReserved),
    }
  }

  // ── Calm Minimal home (spec §4.1) ─────────────────────────────
  // Rendered only under the ui-v2 flag. Hooks keep working: they anchor after
  // `.home-calm-top` (hero, tiles, ต้องจัดการ, the month), digit-roll/diff use
  // [data-val-key="dashboard-usable-cash"], dedup reads
  // `.mt-recurring-alert-name` and `.home-bill-row .mt-alert-row-name`.
  // Row menu of a card with more than one unpaid statement on the home
  // ต้องจัดการ list. Several overdue cycles usually mean payments made outside
  // the app were never recorded, so the menu offers to set the real
  // outstanding balance (the reconcile screen settles the old cycles).
  App._homeCardDueActions = function(cardId) {
    const card = (S.wallets || []).find(w => w.id === cardId)
    if (!card) return
    const rows = (App.getCreditCardAlertRows?.([card]) || [])
    const total = rows.reduce((t, r) => t + Number(r.used || 0), 0)
    App.openActionSheet({
      title: card.name || 'บัตรเครดิต',
      sub: `ค้าง ${rows.length} รอบ · รวม ${FMT(total)}`,
      actions: [
        { label: 'ชำระรอบที่เก่าที่สุด', icon: 'wallet', run: () => App.openCCPay(cardId) },
        { label: 'จ่ายไปแล้วนอกแอป? กรอกยอดค้างจริง', sub: 'รอบเก่าที่จ่ายแล้วจะไม่ขึ้นค้างอีก', icon: 'edit', run: () => App.openBalanceReconcileScreen(cardId) },
        { label: 'ดูรายละเอียดบัตร', icon: 'list', run: () => App.openCCDetail(cardId) },
      ],
    })
  }

  const homeLink = (cls, title, sub, onclick, I, attrs = '') => `<button type="button" class="cm-row home-link ${cls}"${attrs} onclick="${onclick}"><span class="cm-row-main"><span class="cm-row-title">${title}</span><span class="cm-row-sub">${sub}</span></span>${I.glyph('chevR', 18)}</button>`

  // One line for every budget of the month: what is over first, then what is
  // nearly used up, then what is left.
  function homeBudgetRow(d, I) {
    const all = d.budgets
    if (!all.length) return ''
    const over = all.filter(b => b.over)
    const near = all.filter(b => !b.over && Number(b.pct) > 80)
    const names = (rows, text) => `${rows.slice(0, 2).map(text).join(' · ')}${rows.length > 2 ? ` · อีก ${rows.length - 2}` : ''}`
    const [cls, title, sub] = over.length
      ? ['is-over', `เกินงบ ${over.length} หมวด`, names(over, b => `${ESC(b.label)} ${FMT(b.spent - b.monthlyLimit)}`)]
      : near.length
        ? ['is-near', `ใกล้เต็มงบ ${near.length} หมวด`, names(near, b => `${ESC(b.label)} เหลือ ${FMT(b.monthlyLimit - b.spent)} ${d.dailyChip(b)}`)]
        : ['', 'อยู่ในงบทุกหมวด', `เหลือ ${FMT(all.reduce((sum, b) => sum + b.monthlyLimit - b.spent, 0))} จาก ${all.length} หมวด`]
    return homeLink(`home-budget ${cls}`, title, sub, "App.setRptView('budget');App.setRptMonth(" + MTSafeRender.jsArg(d.dm) + ");App.showPage('reports')", I)
  }

  // ต้องจัดการ: most urgent first, three at a time. Rows come from several
  // hooks, so this runs after each of them has added its own.
  const HOME_NEEDS_SHOWN = 3
  App._arrangeHomeNeeds = function () {
    const needs = document.querySelector('#dashboard-content #home-needs')
    const list = needs?.querySelector('.home-needs-list')
    if (!list) return
    // A bill made from a recurring item has the same name: one row is enough.
    const bills = new Set([...list.querySelectorAll('.home-bill-row .mt-alert-row-name')].map(el => el.textContent.trim().toLowerCase()))
    list.querySelectorAll('.mt-recurring-alert').forEach(row => {
      if (bills.has(row.querySelector('.mt-recurring-alert-name')?.textContent.trim().toLowerCase())) row.remove()
    })
    // The first overdue row may already sit inside its border beam.
    const rows = [...list.querySelectorAll('.home-need-row:not(.home-need-ghost)')]
      .map((row, i) => ({ el: row.closest('.home-need-beam') || row, i, due: Number(row.dataset.due || 0) }))
      .sort((a, b) => a.due - b.due || a.i - b.i)
    rows.forEach(({ el }, i) => { list.appendChild(el); el.hidden = !S._homeNeedsAll && i >= HOME_NEEDS_SHOWN })
    needs.hidden = !rows.length
    const more = needs.querySelector('.home-needs-more')
    if (more) {
      more.hidden = rows.length <= HOME_NEEDS_SHOWN
      more.textContent = S._homeNeedsAll ? 'แสดงน้อยลง' : `ดูทั้งหมด ${rows.length}`
      more.setAttribute('aria-expanded', String(!!S._homeNeedsAll))
    }
    App._refreshHomeInsights?.()
  }

  App.toggleHomeNeeds = function () {
    S._homeNeedsAll = !S._homeNeedsAll
    App._arrangeHomeNeeds()
  }

  // Where the hero figure comes from. Same numbers as Calc.getUsableMoney,
  // which every screen uses.
  App.openUsableMoneySheet = function () {
    const I = window.MTIcons
    const u = Calc.getUsableMoney(S.wallets, S)
    const minus = n => `${Number(n) > 0 && !S.settings?.hideMoney ? '−' : ''}${FMT(n)}`
    const cards = (S.wallets || []).filter(w => w.type === 'credit' && !w.hiddenFromWalletList).length
    const bills = Calc.getPendingUpcomingBills ? Calc.getPendingUpcomingBills(S).length : 0
    const row = (tile, title, sub, value, cls, onclick) => `<button type="button" class="cm-row" onclick="App.closeDynamicSheet('usable-money-sheet');${onclick}">${I.tile(tile, { size: 'sm' })}<span class="cm-row-main"><span class="cm-row-title">${title}</span><span class="cm-row-sub">${sub}</span></span><span class="cm-row-value ${cls}">${value}</span></button>`
    const wallets = anchor => `App.showPage('wallets');requestAnimationFrame(()=>requestAnimationFrame(()=>App._scrollToWalletSection?.('${anchor}')))`
    App.openDynamicSheet('usable-money-sheet', 'เงินพร้อมใช้มาจากไหน', `<div class="usable-sheet">
      <div class="cm-hero usable-sheet-total">${u.net < 0 && !S.settings?.hideMoney ? '−' : ''}${FMT(Math.abs(u.net))}</div>
      <div class="cm-card">
        ${row('cash', 'เงินสดและบัญชี', 'เฉพาะกระเป๋าที่ยอดเป็นบวก', FMT(u.liquid), '', wallets('wallet-anchor-assets'))}
        ${row('card', 'กันไว้จ่ายบัตร', cards ? `ยอดค้างและงวดผ่อนของ ${cards} ใบ` : 'ยังไม่มีบัตร', minus(u.creditDebt), u.creditDebt > 0 ? 'cm-out' : '', wallets('wallet-anchor-credits'))}
        ${row('calendar', 'กันไว้จ่ายบิล', bills ? `${bills} รายการที่รอจ่าย` : 'ไม่มีบิลรอจ่าย', minus(u.upcomingReserved), u.upcomingReserved > 0 ? 'cm-out' : '', "App.openUpcomingBillsScreen('pending')")}
      </div>
      <p class="cm-caption">ใช้สูตรนี้ทุกหน้า ไม่รวมเงินลงทุนและเงินกู้</p>
      <button type="button" class="cm-btn" onclick="App.closeDynamicSheet('usable-money-sheet')">เข้าใจแล้ว</button>
    </div>`)
  }

  function renderDashboardCalm(d) {
    const I = window.MTIcons
    const hide = !!S.settings?.hideMoney
    const signed = (n, plus = false) => `${n < 0 && !hide ? '−' : plus && n > 0 && !hide ? '+' : ''}${FMT(Math.abs(Number(n) || 0))}`
    const out = n => `${Number(n) > 0 && !hide ? '−' : ''}${FMT(Math.abs(Number(n) || 0))}`
    const dateText = (() => { try { return new Date().toLocaleDateString('th-TH', { weekday: 'long', day: 'numeric', month: 'long' }) } catch (_) { return '' } })()
    const sec = (title, actionLabel, action) => `<div class="home-sec-head"><h3>${ESC(title)}</h3>${actionLabel ? `<button type="button" class="cm-btn text sm" onclick="${action}">${ESC(actionLabel)}</button>` : ''}</div>`

    // ต้องจัดการ: cards due + recurring due (upcoming bills are added by their hook)
    // One row per card, not per statement: a card whose old statements were
    // never marked paid in the app (tracking started mid-way, or an imported
    // history) used to fill this section with a row per cycle and push real
    // bills out of sight. The row sums what is due and says how many cycles.
    const shortDue = iso => {
      const [y, m, dd] = String(iso || '').slice(0, 10).split('-').map(Number)
      if (!y || !m || !dd) return ''
      const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.']
      return `${dd} ${MONTHS[m - 1]}${String(y) === getTODAY().slice(0, 4) ? '' : ` ${String((y + 543) % 100).padStart(2, '0')}`}`
    }
    const cardGroups = []
    for (const card of d.alertCards || []) {
      let g = cardGroups.find(x => x.card.id === card.id)
      if (!g) cardGroups.push(g = { card, count: 0, total: 0, oldest: card })
      g.count += 1
      g.total += Number(card.used || 0)
      if (Number(card.due?.daysLeft ?? 0) < Number(g.oldest.due?.daysLeft ?? 0)) g.oldest = card
    }
    cardGroups.sort((a, b) => Number(a.oldest.due?.daysLeft ?? 0) - Number(b.oldest.due?.daysLeft ?? 0))
    const cardRows = cardGroups.map(({ card, count, total, oldest }) => {
      const left = Number(oldest.due?.daysLeft ?? 0)
      const tone = left < 0 ? 'expense' : left <= 3 ? 'amber' : ''
      const when = count > 1 ? `ค้าง ${count} รอบ` : left < 0 ? `เลยกำหนด ${-left} วัน` : left === 0 ? 'ครบกำหนดวันนี้' : `อีก ${left} วัน`
      const dueText = count > 1 ? `ตั้งแต่ ${shortDue(oldest.due?.dateStr)}` : `ครบกำหนด ${shortDue(oldest.due?.dateStr)}`
      const open = count > 1 ? `App._homeCardDueActions(${MTSafeRender.jsArg(card.id)})` : `App.openCCDetail(${MTSafeRender.jsArg(card.id)})`
      return `<div class="cm-row home-need-row" role="button" tabindex="0" data-due="${left}" data-card-id="${ESC(card.id)}" onclick="${open}">
        ${I.tile('card', { size: 'sm' })}
        <div class="cm-row-main"><div class="cm-row-title">${ESC(card.name)}</div><div class="cm-row-sub">${tone ? `<span class="cm-badge ${tone}">${ESC(when)}</span>` : ESC(when)} · ${ESC(dueText)}</div></div>
        <div class="cm-row-value">${FMT(total)}</div>
        <button type="button" class="cm-btn sm home-need-pay" onclick="event.stopPropagation();App.openCCPay(${MTSafeRender.jsArg(card.id)})">ชำระ</button>
      </div>`
    }).join('')
    // Same anatomy as the card and bill rows: badge · kind, amount, one action.
    // Tapping the row opens its actions (ข้ามรอบนี้, เลื่อน +7 วัน, หยุดชั่วคราว).
    const recurringRows = d.recurringDue.map(r => {
      const overdueCount = Number(r._overdueCount || 0)
      const due = String(r.nextDueDate || '').slice(0, 10)
      const lateDays = due ? Math.round((new Date(`${getTODAY()}T00:00:00`) - new Date(`${due}T00:00:00`)) / 86400000) : 0
      const badge = overdueCount > 1 ? `<span class="cm-badge expense">ค้าง ${overdueCount} รอบ</span>`
        : lateDays > 0 ? `<span class="cm-badge expense">เลยกำหนด ${lateDays} วัน</span>`
          : `<span class="cm-badge amber">ครบกำหนดวันนี้</span>`
      return `<div class="cm-row home-need-row mt-recurring-alert" role="button" tabindex="0" data-due="${-lateDays}" onclick="App.openRecurringActions(${MTSafeRender.jsArg(r.id)})">
        ${I.tile('recurring', { size: 'sm' })}
        <div class="cm-row-main"><div class="cm-row-title mt-recurring-alert-name">${ESC(r.name)}</div><div class="cm-row-sub">${badge} · รายการประจำ</div></div>
        <div class="cm-row-value">${FMT(r.amount)}</div>
        <button type="button" class="cm-btn sm home-need-pay" onclick="event.stopPropagation();App.postRecurringNow(${MTSafeRender.jsArg(r.id)})">บันทึก</button>
      </div>`
    }).join('')
    const hasNeeds = !!(cardRows || recurringRows)
    // Change since the previous month's last snapshot; hidden without one.
    const netDelta = d.netDelta && !hide ? (() => {
      const v = Number(d.netDelta.delta || 0)
      const tone = v > 0 ? 'up' : v < 0 ? 'down' : 'flat'
      return `<span class="home-net-delta ${tone}">${v ? `<b>${I.glyph(v > 0 ? 'up' : 'down', 14)}${FMT(Math.abs(v))}</b>จากสิ้นเดือนก่อน` : 'เท่ากับสิ้นเดือนก่อน'}</span>`
    })() : ''

    let html = `${S._ledgerIssues?.length ? `<button type="button" class="cm-card home-integrity" onclick="App._showLedgerIssues()">${I.tile('warn', { size: 'sm' })}<span>พบรายการ ${S._ledgerIssues.length} รายการอ้างถึงกระเป๋าที่ไม่มีอยู่แล้ว · แตะเพื่อดูรายละเอียด</span></button>` : ''}
    <section class="home-calm-top" aria-label="สรุปการเงิน">
      <header class="home-head">
        <div class="home-greet"><div class="home-hi">${ESC(d.greet)}${window.MTAuthSync ? '' : `<span id="mt-offline-dot" class="mt-offline-dot home-offline"${S._isOffline ? '' : ' hidden'}>ออฟไลน์</span>`}</div><div class="cm-caption">${ESC(dateText)}</div></div>
        <div class="home-head-actions">
          <button type="button" class="home-head-btn" onclick="App.openAskMyMoney&&App.openAskMyMoney()" aria-label="ถามเรื่องเงิน">${I.glyph('sparkle', 22)}</button>
          ${App._avatarSlot()}
        </div>
      </header>
      ${window.MTAuthSync ? `<div id="mt-sync-strip" role="status">${window.MTAuthSync.syncStripHtml()}</div>` : ''}
      <div class="home-net home-hero" onclick="if(!event.target.closest('button'))App.openUsableMoneySheet()">
        <div class="home-net-label"><button type="button" class="home-usable" onclick="App.openUsableMoneySheet()" aria-label="เงินพร้อมใช้มาจากไหน"><span>เงินพร้อมใช้</span>${I.glyph('info', 16)}</button><button type="button" class="home-eye" onclick="App.toggleHideMoney()" aria-label="${hide ? 'แสดงยอดเงิน' : 'ซ่อนยอดเงิน'}" aria-pressed="${hide}">${I.glyph(hide ? 'eyeOff' : 'eye', 18)}</button></div>
        <div class="cm-hero home-net-value mt-net-value" data-val-key="dashboard-usable-cash">${signed(d.usable.net)}</div>
        <div class="home-ptr" aria-live="polite"><svg class="home-ptr-ring" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle class="t" cx="12" cy="12" r="8"/><circle class="a" cx="12" cy="12" r="8" pathLength="50.3" stroke-dasharray="50.3" transform="rotate(-90 12 12)"/></svg><span class="home-ptr-label"></span></div>
        <div class="home-split" aria-hidden="true">${[['free', Math.max(0, d.usable.net)], ['card', d.usable.creditDebt], ['bill', d.usable.upcomingReserved]].filter(([, v]) => v > 0).map(([k, v]) => `<i class="is-${k}" style="--v:${v}"></i>`).join('') || '<i class="is-bill" style="--v:1"></i>'}</div>
        <div class="home-reserved">${!d.hasWallet ? 'เพิ่มกระเป๋าแรกเพื่อเริ่มคำนวณ' : d.usable.creditDebt > 0 || d.usable.upcomingReserved > 0 ? `กันไว้ ${[d.usable.creditDebt > 0 ? `บัตร ${FMT(d.usable.creditDebt)}` : '', d.usable.upcomingReserved > 0 ? `บิล ${FMT(d.usable.upcomingReserved)}` : ''].filter(Boolean).join(' · ')}` : 'ไม่มีบัตรหรือบิลที่ต้องกันเงินไว้'}</div>
      </div>
      ${d.hasWallet ? `<div class="home-tiles">
        <button type="button" class="cm-card home-tile" onclick="App.setRptView('assets');App.showPage('reports')"><span class="home-tile-label">สินทรัพย์สุทธิ</span><b data-val-key="dashboard-net-worth">${signed(d.netWorth)}</b>${netDelta}</button>
        <button type="button" class="cm-card home-tile home-hero-debt" onclick="App.showPage('wallets');requestAnimationFrame(()=>requestAnimationFrame(()=>App._scrollToWalletSection?.('wallet-anchor-credits')))"><span class="home-tile-label">หนี้สิน</span><b>${FMT(d.debtTotal)}</b></button>
      </div>` : ''}
      <section class="home-needs" id="home-needs"${hasNeeds ? '' : ' hidden'}>
        <div class="home-sec-head"><h3>ต้องจัดการ</h3><button type="button" class="cm-btn text sm home-needs-more" onclick="App.toggleHomeNeeds()" hidden></button></div>
        <div class="cm-card home-needs-list">${cardRows}${recurringRows}</div>
      </section>
      ${d.hasWallet ? `<section class="home-month">
        <div class="home-sec-head"><h3><button type="button" class="home-month-btn" onclick="App.openDashMonthSheet()" aria-label="เลือกเดือน ตอนนี้ ${ESC(mlabel(d.dm))}">${ESC(mlabel(d.dm))}${I.glyph('chevD', 16)}</button></h3><button type="button" class="cm-btn text sm" onclick="App.setRptView('expense');App.setRptMonth(${MTSafeRender.jsArg(d.dm)});App.showPage('reports')">ดูรายงาน</button></div>
        <div class="cm-card home-month-card">
          <div class="cm-stats home-stats">
            <div class="cm-stat"><span class="cm-stat-label">รายรับ</span><b class="cm-in">${Number(d.stats.income) > 0 && !hide ? '+' : ''}${FMT(d.stats.income)}</b><span class="cm-caption">${ESC(d.incomeSub)}</span></div>
            <div class="cm-stat"><span class="cm-stat-label">รายจ่าย</span><b class="cm-out">${out(d.stats.expense)}</b><span class="cm-caption">${ESC(d.expenseSub)}</span></div>
          </div>
          ${homeBudgetRow(d, I)}
          ${d.summary ? homeLink('home-summary', `สรุปเดือน ${ESC(Calc.monthLabel(d.summary.lastMonth))}`, `รับ ${FMT(d.summary.stats.income || 0)} · จ่าย ${FMT(d.summary.stats.expense || 0)}`, `App._showMonthlySummaryDetail(${MTSafeRender.jsArg(d.summary.lastMonth)});App._dismissMonthlySummary(${MTSafeRender.jsArg(d.summary.lastMonth)})`, I, ' id="mt-summary-banner"') : ''}
          ${d.health ? homeLink('home-health', `สุขภาพการเงิน ${Math.round(d.health.total)}/100`, ESC(d.health.level?.label || ''), 'App.openHomeHealth()', I) : ''}
        </div>
      </section>` : ''}
    </section>`
    if (!d.hasWallet) return html

    // Recent: three rows, each with its day
    html += `<section class="home-recent">${sec('ล่าสุด', 'ดูทั้งหมด', "S.txMonth=S.dashMonth||getTHISMONTH();App.showPage('transactions')")}`
    if (d.recent.length) {
      html += `<div class="cm-card tx-group-card">${d.recent.map(t => App._txRow(t, { showDate: true })).join('')}</div>`
    } else {
      html += `<div class="cm-card">${App._emptyState('clipboard', 'ยังไม่มีรายการ', 'แตะ + เพิ่มรายการแรก')}</div>`
    }
    html += `</section>`
    return html
  }

  App.renderDashboard = function() {
    const dashboardRenderStart = performance.now()
    window.MTBoot?.mark?.('app.renderDashboard.start', { month: S.dashMonth || getTHISMONTH() })
    App._ensureV2State?.()
    const dm = S.dashMonth || getTHISMONTH()
    const thisMonth = getTHISMONTH()
    const isCurrentMonth = dm === thisMonth

    const stats = Calc.getMonthlyStats(S.transactions, dm, S.loans, S.wallets)
    const usable = Calc.getUsableMoney
      ? Calc.getUsableMoney(S.wallets, S)
      : Calc.getNetWorth(S.wallets)
    const expBudgets = Calc.getBudgetProgress(S.transactions, S.budgets, S.categories, dm)
    const recent = [...S.transactions]
      .filter(t => (t.date || '').startsWith(dm) && String(t.date) <= getTODAY())
      .sort((a,b) => (b.date || '').localeCompare(a.date || ''))
      .slice(0, 3)
    const currentNetWorth = Calc.getNetWorth ? Calc.getNetWorth(S.wallets) : { net: usable.liquid || 0 }
    const dashboardNetWorth = Number(currentNetWorth.net || 0)
    const alertCards = App.getCreditCardAlertRows(S.wallets.filter(w => !w.hiddenFromWalletList))
    App.debugDashboardCreditAlerts = () => alertCards.map(card=>({id:card.id,name:card.name,due:card.due,remaining:card.used}))
    const nearDueCards = alertCards

    // Daily budget calculation
    const nowDate = new Date()
    const [dmY, dmM] = dm.split('-').map(Number)
    const totalDays = new Date(dmY, dmM, 0).getDate()
    const remainDays = isCurrentMonth ? Math.max(1, totalDays - nowDate.getDate() + 1) : 1

    function dailyChip(b) {
      if (!b.monthlyLimit) return ''
      const remaining = b.monthlyLimit - b.spent
      const daily = remaining > 0 ? Math.round(remaining / remainDays) : 0
      return `<span class="daily-budget-chip${remaining < 0 ? ' over' : ''}">${FMT(daily)}/วัน</span>`
    }

    const v2hour = new Date().getHours()
    const v2greet = v2hour < 12 ? 'สวัสดีตอนเช้า' : v2hour < 17 ? 'สวัสดีตอนบ่าย' : 'สวัสดีตอนค่ำ'

    const health = App._healthNow()

    const debtTotal = Number(currentNetWorth.liabilities || usable.creditDebt || 0)
    const prevMonth = Calc.getPreviousMonth?.(dm) || Calc.getMonths?.(2)?.[1] || ''
    const prevMonthly = prevMonth ? Calc.getMonthlyIncomeExpense(S.transactions, prevMonth, S.loans, S.wallets) : null
    const shortMonthLabel = ym => String(mlabel(ym) || '').split(' ')[0] || ''
    const pctText = pct => `${Math.abs(pct) >= 10 ? Math.abs(pct).toFixed(0) : Math.abs(pct).toFixed(1)}%`
    const monthCompareSub = (current, previous, emptyText) => {
      const cur = Number(current || 0)
      const prev = Number(previous || 0)
      if (cur <= 0) return emptyText
      if (!(prev > 0)) return 'เดือนนี้'
      const diffPct = ((cur - prev) / prev) * 100
      if (Math.abs(diffPct) < 0.05) return `เท่าเดิมจาก ${shortMonthLabel(prevMonth)}`
      return `${diffPct > 0 ? '▲' : '▼'} ${pctText(diffPct)} จาก ${shortMonthLabel(prevMonth)}`
    }
    const incomeCompareSub = monthCompareSub(stats.income, prevMonthly?.income, 'ยังไม่มีรายรับ')
    const expenseCompareSub = monthCompareSub(stats.expense, prevMonthly?.expense, 'ยังไม่มีรายจ่าย')

    const budgets = expBudgets.filter(b => Number(b.monthlyLimit || 0) > 0).sort((a, b) => Number(b.pct || 0) - Number(a.pct || 0))
    const calmHtml = renderDashboardCalm({
      dm, stats, greet: v2greet, netWorth: dashboardNetWorth,
      usable: { net: Number(usable.net || 0), creditDebt: Number(usable.creditDebt || 0), upcomingReserved: Number(usable.upcomingReserved || 0) },
      hasWallet: S.wallets.some(w => !w.hiddenFromWalletList),
      incomeSub: incomeCompareSub, expenseSub: expenseCompareSub,
      alertCards: nearDueCards, recurringDue: isCurrentMonth ? getOverdueRecurring() : [],
      health, debtTotal,
      netDelta: Calc.getNetWorthMonthDelta?.(S.netWorthSnapshots, dashboardNetWorth, getTODAY()) || null,
      summary: isCurrentMonth ? App._checkMonthlySummary?.() : null,
      budgets, dailyChip,
      recent,
    })
    const calmTarget = document.getElementById('dashboard-content')
    if (calmTarget) calmTarget.innerHTML = calmHtml
    App._bindTxRows?.('dashboard-content')
    App._headerB?.('page-dashboard', { title: 'เงินพร้อมใช้', figure: () => signedMoneyFmt(Calc.getUsableMoney(S.wallets, S).net) })
    try { document.getElementById('meta-theme')?.setAttribute('content', getComputedStyle(document.body).backgroundColor) } catch (_) {}
    window.MTBoot?.mark?.('app.renderDashboard.done', { duration: Math.round((performance.now() - dashboardRenderStart) * 10) / 10, calm: true })
  }

  // Sync offline indicator without full re-render
  App._syncOfflineIndicator = function() {
    const el = document.getElementById('mt-offline-dot')
    if (el) el.hidden = !S._isOffline
  }

  // One health score for the whole app: FinanceIntelligence.healthScore, 0–100,
  // about today (the month picker does not change it). null = nothing recorded.
  App._healthNow = function () {
    if (typeof FinanceIntelligence === 'undefined') return null
    return MT_DERIVED_MEMO.memoize('health', 'now', () => {
      try { return FinanceIntelligence.currentHealth(S) } catch (_) { return null }
    })
  }

  // Which month the score's income side is about, when it is not this one.
  const HEALTH_BASIS = { previous: 'รายรับเดือนนี้ยังเข้าไม่ครบ ใช้เดือนก่อน', average: 'รายรับเดือนนี้ยังเข้าไม่ครบ ใช้ค่าเฉลี่ย' }
  App._healthBasisText = h => HEALTH_BASIS[h?.incomeBasis] || ''

  // Calm Minimal (spec §3.9 dialog): score + one row per part, one button.
  App._healthBreakdownCalmHtml = function (h) {
    const E = MTSafeRender.escapeHtml
    const clamp = n => Math.round(Math.max(0, Math.min(100, Number(n) || 0)))
    const total = clamp(h.total)
    const c = h.components || {}
    const basis = App._healthBasisText?.(h) || ''
    const rows = [
      ['cash', 'สภาพคล่อง', 'เงินสดและบัญชี เทียบรายจ่าย 3 เดือน', c.liquidity],
      ['target', 'การออม', `ออม 20% ของรายรับ = เต็ม${basis ? ` · ${basis}` : ''}`, c.savings],
      ['card', 'ภาระหนี้', 'หนี้น้อยเทียบรายรับ = คะแนนสูง', c.debt],
      ['budget', 'วินัยงบ', 'ลด 25 ต่อหมวดที่เกินงบ', c.discipline],
      ['invest', 'เป้าหมาย', 'สัดส่วนเป้าหมายที่ยังทันกำหนด', c.goals],
      ['shield', 'ความยืดหยุ่น', 'เงินสำรอง และพอจ่ายภาระที่จะถึง', c.resilience],
    ]
    const tone = val => val >= 70 ? 'income' : val >= 40 ? 'amber' : 'expense'
    return `<div class="hb-calm">
      <p class="hb-caption">เฉลี่ยจาก 6 ด้าน น้ำหนักเท่ากัน</p>
      <div class="hb-score"><b class="cm-num">${total}</b><span>จาก 100</span><span class="cm-badge ${h.level.tone}">${E(h.level.label)}</span></div>
      <div class="cm-meter hb-meter ${{ income: 'ok', amber: 'warn', expense: 'over' }[h.level.tone]}" role="img" aria-label="${total} จาก 100" style="--v:${total}%"><i></i></div>
      <div class="hb-rows">${rows.map(([icon, title, sub, val]) => `<div class="hb-row">${MTIcons.tile(icon, { size: 'sm' })}<span class="hb-main"><span class="hb-title">${E(title)}</span><span class="hb-sub">${E(sub)}</span></span><b class="hb-value is-${tone(clamp(val))}">${clamp(val)}</b></div>`).join('')}</div>
    </div>`
  }

  App._monthlySummaryCalmHtml = function ({ stats, catBreakdown, overBudget, vsExpense }) {
    const E = MTSafeRender.escapeHtml
    const F = n => moneyFmt(Number(n) || 0)
    const net = Number(stats.net) || 0
    const deficit = net < 0
    const line = (label, value, cls = '') => `<div class="ms-line"><span>${E(label)}</span><b class="${cls}">${value}</b></div>`
    return `<div class="ms-calm">
      <div class="cm-stats ms-stats">
        <div class="cm-stat"><span class="cm-stat-label">รายรับ</span><b class="cm-num is-income">${F(stats.income)}</b></div>
        <div class="cm-stat"><span class="cm-stat-label">รายจ่าย</span><b class="cm-num">${F(stats.expense)}</b>${vsExpense ? `<span class="ms-vs is-${vsExpense.up ? 'expense' : 'income'}">${vsExpense.up ? 'เพิ่ม' : 'ลด'} ${vsExpense.pct}% จากเดือนก่อน</span>` : ''}</div>
      </div>
      <div class="ms-group">
        ${line(deficit ? 'ขาดดุล' : 'คงเหลือ', F(Math.abs(net)), deficit ? 'is-expense' : '')}
        ${line('อัตราออม', deficit ? 'ขาดดุล' : `${Math.round(stats.savingsRate || 0)}%`)}
      </div>
      <div class="ms-group">
        <p class="ms-cap">หมวดจ่ายสูงสุด</p>
        ${catBreakdown.length ? catBreakdown.map(c => line(c.label, F(c.amount))).join('') : '<p class="ms-empty">ไม่มีรายจ่าย</p>'}
      </div>
      ${overBudget ? `<span class="cm-badge expense ms-over">เกินงบ ${overBudget} หมวด</span>` : ''}
    </div>`
  }

  // แสดง popup รายละเอียด orphaned transactions
  App._showLedgerIssues = function() {
    const issues = S._ledgerIssues || []
    if (!issues.length) return
    App.showConfirm({
      title: 'พบรายการมีปัญหา',
      bodyHtml: true,
      body: `<div style="font-size:13px;line-height:1.6;color:var(--text)">
        <div style="margin-bottom:8px">พบ <strong>${issues.length}</strong> รายการที่อ้างถึงกระเป๋าเงินที่ถูกลบแล้ว อาจทำให้ยอดคงเหลือไม่ถูกต้อง</div>
        <div style="font-size:11px;color:var(--muted);background:var(--surface-2,#f8fafc);border-radius:6px;padding:8px 10px;max-height:120px;overflow-y:auto">
          ${issues.slice(0,10).map(i => `<div>${i.date || ''} · ${i.field === 'toWalletId' ? 'ปลายทาง' : 'ต้นทาง'} ไม่พบ (${i.value || 'ไม่ระบุ'})</div>`).join('')}
          ${issues.length > 10 ? `<div style="color:var(--muted)">... และอีก ${issues.length - 10} รายการ</div>` : ''}
        </div>
        <div style="margin-top:10px;font-size:11px;color:var(--muted)">แนะนำ: ส่งออกข้อมูลสำรองก่อน จากนั้นลบรายการที่มีปัญหาหรือ restore กระเป๋าเงินที่หายไป</div>
      </div>`,
      confirmLabel: 'เข้าใจแล้ว',
      onConfirm() {}
    })
  }

  // ── Monthly Financial Summary Banner ───────────────────────────
  App._checkMonthlySummary = function() {
    // เงื่อนไข 1: วันที่ 1-5 ของเดือน
    const today = getTODAY()
    const dayOfMonth = parseInt(today.slice(8))
    if (dayOfMonth > 5) return null

    // เงื่อนไข 2: ยังไม่แสดงเดือนที่ต้องสรุปนี้
    const thisMonth = typeof getTHISMONTH === 'function' ? getTHISMONTH() : today.slice(0,7)
    const lastMonth = Calc.getPreviousMonth(thisMonth)
    if ((S.settings || {}).lastSummaryShownFor === lastMonth) return null

    // เงื่อนไข 3: dismiss ใน session นี้แล้ว
    if (S._summaryDismissed === lastMonth) return null

    // เงื่อนไข 4: เดือนที่แล้วมีข้อมูล
    const stats = Calc.getMonthlyStats(S.transactions || [], lastMonth, S.loans, S.wallets)
    if (!stats.income && !stats.expense) return null

    return { stats, lastMonth }
  }

  App._dismissMonthlySummary = function(month) {
    S._summaryDismissed = month
    S.settings ||= {}
    S.settings.lastSummaryShownFor = month
    try { persist() } catch (_) {}
    const el = document.getElementById('mt-summary-banner')
    if (el) {
      el.style.transition = 'opacity .2s, max-height .3s'
      el.style.opacity = '0'
      el.style.overflow = 'hidden'
      el.style.maxHeight = el.offsetHeight + 'px'
      requestAnimationFrame(() => { el.style.maxHeight = '0'; el.style.margin = '0'; el.style.padding = '0' })
      setTimeout(() => el.remove(), 320)
    }
  }

  App._showMonthlySummaryDetail = function(month) {
    const stats = Calc.getMonthlyStats(S.transactions || [], month, S.loans, S.wallets)
    const prevMonth = Calc.getPreviousMonth(month)
    const prevStats = Calc.getMonthlyStats(S.transactions || [], prevMonth, S.loans, S.wallets)
    const mLabel = Calc.monthLabel(month)
    const expCats = S.categories?.expense || []
    const catBreakdown = Calc.getCategoryBreakdown(S.transactions, month, {
      type: 'expense', categories: expCats
    }).slice(0, 5)
    // Budgets overrun count
    const budgets = Calc.getBudgetProgress(S.transactions, S.budgets || [], S.categories, month)
    const overBudget = budgets.filter(b => (b.rawPct || 0) > 100)

    const calmBody = App._monthlySummaryCalmHtml({
      stats, catBreakdown, overBudget: overBudget.length,
      vsExpense: prevStats.expense > 0 && stats.expense > 0
        ? { up: stats.expense > prevStats.expense, pct: Math.round(Math.abs(stats.expense - prevStats.expense) / prevStats.expense * 100) }
        : null,
    })
    App.showConfirm?.({
      title: `สรุปเดือน ${mLabel}`,
      bodyHtml: true,
      body: calmBody,
      confirmLabel: 'ไปรายงาน',
      cancelLabel: 'ปิด',
      onConfirm() {
        App._dismissMonthlySummary?.(month)
        const yr = parseInt((month || '').slice(0,4))
        if (!isNaN(yr) && App._setRptYear) App._setRptYear(yr)
        if (App.setRptMonth) App.setRptMonth(month)
        App.showPage?.('reports')
      }
    })
  }


})();

