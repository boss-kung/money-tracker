/* ============================================================
   Add-Tx Presentation Layer
   Amount keypad / detail step / recurring inline controls
   ============================================================ */
;(function uiStyleForV22(){
  const esc = MTSafeRender.escapeHtml
  const typeColor = type => type === 'income' ? 'var(--income)' : type === 'transfer' ? 'var(--primary)' : 'var(--expense)'
  const typeLabel = type => type === 'income' ? 'รายรับ' : type === 'transfer' ? 'โอนเงิน' : 'รายจ่าย'
  const primaryWallet = () => S.wallets.find(w => w.type !== 'credit' && w.type !== 'bnpl')?.id || S.wallets[0]?.id || ''
  const txToday = () => getTODAY()

  // Long amounts step down a size so they stay on one line (no motion: §6.1
  // keeps the add-tx form still). 50px is the spec size.
  function amountFit(text) {
    const n = String(text || '').length
    return n >= 15 ? 's' : n >= 12 ? 'm' : ''
  }

  function formatDraftAmount(raw) {
    let s = String(raw ?? '0').trim()
    if (!s || s === '.') return s === '.' ? '0.' : '0'
    s = s.replace(/[^0-9.]/g, '')
    const hasTrailingDot = s.endsWith('.')
    const dot = s.indexOf('.')
    let intPart = dot >= 0 ? s.slice(0, dot) : s
    let decPart = dot >= 0 ? s.slice(dot + 1).replace(/\./g, '').slice(0, 2) : ''
    intPart = intPart.replace(/^0+(?=\d)/, '') || '0'
    const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
    if (dot >= 0) return `${grouped}.${decPart}${hasTrailingDot && decPart === '' ? '' : ''}`
    return grouped
  }

  function numericAmount(raw) {
    return Number(String(raw || '0').replace(/,/g, '')) || 0
  }

  // Amount pad (spec §4.3 · §6.1 exception): each character is its own span so
  // the digit just typed can spring in; missing decimals show as faint ghosts
  // (".00", then "0"). fresh: the index to animate, 'all' for a preset.
  function amountPadHtml(prefix, display, fresh) {
    const dec = display.includes('.') ? display.split('.')[1].length : -1
    const ghost = dec < 0 ? '.00' : '0'.repeat(Math.max(0, 2 - dec))
    const chars = [...display].map((c, i) => {
      const isNew = fresh === 'all' || i === fresh
      return `<span class="amt-ch${isNew ? ' is-new' : ''}"${fresh === 'all' ? ` style="--i:${i}"` : ''}>${esc(c)}</span>`
    }).join('')
    return `<span class="amt-sym">${esc(prefix)}</span>${chars}${ghost ? `<span class="amt-ghost" aria-hidden="true">${ghost}</span>` : ''}`
  }
  App._amountPadHtml = amountPadHtml
  // Which character of the new display was just typed: one more character
  // added at the end (or the first digit replacing 0), else nothing.
  function amountFreshIndex(prevRaw, raw, display) {
    const prev = String(prevRaw ?? '')
    if (raw.length === prev.length + 1 && raw.startsWith(prev)) return display.length - 1
    if (prev === '0' && raw.length === 1 && raw !== '0') return display.length - 1
    return -1
  }
  App._amountFreshIndex = amountFreshIndex

  function handleFastTap(event, fn) {
    if (event) {
      if (event.pointerType === 'mouse' && event.button !== 0) return false
      event.preventDefault?.()
      event.stopPropagation?.()
    }
    fn?.()
    return false
  }

  // Calm Minimal add-tx (spec §4.3): presentation only; calculator logic untouched.

  function syncAddTxAmountUI() {
    if (S.tx?.step !== 'amount') return false
    const box = document.getElementById('add-tx-content')
    if (!box) return false
    const displayEl = box.querySelector('[data-role="tx-amount-display"]')
    const clearBtn = box.querySelector('[data-role="tx-amount-clear"]')
    const nextBtn = box.querySelector('[data-role="tx-next-btn"]')
    const typeLabelEl = box.querySelector('[data-role="tx-type-label"]')
    if (!displayEl || !nextBtn) return false
    const amount = String(S.tx.amount || '')
    const num = numericAmount(amount)
    const display = formatDraftAmount(amount)
    const color = typeColor(S.tx.type)
    const hasLeft = !!S.tx.calcOp && numericAmount(S.tx.calcLeft || '0') > 0
    const canNext = num > 0 || hasLeft
    displayEl.style.color = (num > 0 || S.tx.calcOp) ? color : ('var(--border-strong)')
    const prefix = `${S.tx.type === 'income' ? '+' : S.tx.type === 'expense' ? ('\u2212') : ''}฿`
    const fresh = App._padPresetPending ? 'all' : amountFreshIndex(displayEl.dataset.raw, amount, display)
    App._padPresetPending = false
    displayEl.innerHTML = amountPadHtml(prefix, display, fresh)
    displayEl.dataset.raw = amount
    displayEl.dataset.fit = amountFit(displayEl.textContent)
    box.querySelectorAll('[data-calc-op]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.calcOp === S.tx.calcOp)
    })
    if (clearBtn) {
      clearBtn.hidden = !canNext
      clearBtn.disabled = !canNext
    }
    if (typeLabelEl) typeLabelEl.textContent = typeLabel(S.tx.type)
    padSetHtml(box.querySelector('[data-role="pad-assist"]'), padAssistHtml())
    padSetHtml(box.querySelector('[data-role="pad-transfer"]'), padTransferHtml())
    padSetHtml(box.querySelector('[data-role="pad-picks"]'), padPicksHtml())
    // Choosing a transfer wallet needs the room the keypad takes.
    box.querySelector('.add-amount-calm')?.classList.toggle('is-picking', S.tx.type === 'transfer' && !!S.tx._transferPick)
    box.querySelectorAll('#cat-grid .cat-btn').forEach(btn => {
      const on = btn.dataset.catid === S.tx.categoryId
      btn.classList.toggle('active', on)
      btn.setAttribute('aria-pressed', String(on))
    })
    const action = padAction()
    nextBtn.textContent = action.label
    nextBtn.disabled = !!action.blocked
    nextBtn.classList.toggle('is-empty', !canNext)
    return true
  }

  // ── One-sheet add (spec §4.3) ──────────────────────────────────────────
  // A new record is amount → category → save on this one sheet; "เพิ่มเติม"
  // opens the full form. A draft that already carries more than that (shared,
  // instalments, a linked bill, or an amount edited from the full form) only
  // edits its amount here and goes on to the full form, where the rest shows.
  function isOneSheet() {
    const t = S.tx || {}
    return !(t._amountOnly || t.isInstallment || t.isRecurring || t.sharedExpense?.enabled || t.splitBillId
      || t.splitBillPaybackId || t.externalCapture || t.reimbursesSharedExpenseTxId)
  }

  function padSetHtml(el, html) {
    if (!el || el._mtHtml === html) return
    el.innerHTML = html
    el._mtHtml = html
  }

  // What the amount will be once a pending "40 + 25" is worked out.
  function pendingAmount() {
    if (!S.tx.calcOp) return numericAmount(S.tx.amount)
    return calcResult(numericAmount(S.tx.calcLeft), S.tx.calcOp, numericAmount(S.tx.amount))
  }

  const padMoney = n => Calc.fmt(Math.round(n * 100) / 100)

  function padAction() {
    const value = pendingAmount()
    if (!(value > 0)) return { label: 'ใส่จำนวนเงิน' }
    if (!isOneSheet()) return { label: 'ใช้จำนวนนี้' }
    if (S.tx.type === 'transfer') {
      return (App._addTxWallets?.('transfer') || []).length >= 2 ? { label: `บันทึก ${padMoney(value)}` } : { label: 'ต้องมีอย่างน้อย 2 กระเป๋า', blocked: true }
    }
    const cat = S.tx.categoryId ? App._findCat?.(S.tx.categoryId) : null
    return { label: `บันทึก ${padMoney(value)}${cat?.label ? ` · ${cat.label}` : ''}` }
  }

  // Purchases made the same way at least twice in the last 60 days: one tap
  // records today's. Anything that is more than a plain expense is left out.
  App._padRepeats = function (limit = 5) {
    const from = new Date(`${txToday()}T00:00:00`)
    from.setDate(from.getDate() - 60)
    const since = from.toLocaleDateString('sv-SE')
    const wallets = new Set((App._addTxWallets?.('expense') || []).filter(w => w.type !== 'bnpl').map(w => w.id))
    const cats = new Map((S.categories?.expense || []).filter(c => !c.archived).map(c => [c.id, c]))
    const groups = new Map()
    for (const t of S.transactions || []) {
      if (t.type !== 'expense' || String(t.date || '') < since || String(t.date || '') > txToday()) continue
      if (t.installmentGroupId || t.isInstallment || t.isRecurring || t.sourceRecurringId || t.splitBillId || t.splitBillPaybackId || t.sharedExpense?.enabled) continue
      if (!wallets.has(t.walletId) || !cats.has(t.categoryId)) continue
      const amount = Number(t.benefitBaseAmount || t.amount || 0)
      const name = String(t.merchant || '').trim()
      if (!(amount > 0)) continue
      const key = `${(name || t.categoryId).toLowerCase()}|${amount}`
      const g = groups.get(key)
      if (!g) groups.set(key, { name: name || cats.get(t.categoryId).label, amount, count: 1, last: t })
      else { g.count++; if (String(t.date) > String(g.last.date)) g.last = t }
    }
    return [...groups.values()].filter(g => g.count >= 2)
      .sort((a, b) => b.count - a.count || String(b.last.date).localeCompare(String(a.last.date)))
      .slice(0, limit)
  }

  App._padRepeat = function (index) {
    const pick = (App._padRepeatList || [])[index]
    if (!pick) return
    const t = pick.last
    Object.assign(S.tx, {
      type: 'expense', amount: String(pick.amount), calcOp: '', calcLeft: '', walletId: t.walletId, categoryId: t.categoryId,
      merchant: t.merchant || '', channel: t.channel || '', note: '', rewardRuleIds: [], rewardRulesTouched: false, _repeat: true,
    })
    App._syncAddTxAmountUI()
    App.saveTx()
  }

  // The line under the amount keeps its height, so nothing moves while typing:
  // repeat chips (or presets) → the running sum → what the budget will say.
  function padAssistHtml() {
    if (S.tx.calcOp) {
      const right = numericAmount(S.tx.amount)
      return `<span class="calc-expr-hint" data-role="calc-expr-hint">฿${formatDraftAmount(S.tx.calcLeft || '0')} ${S.tx.calcOp === '-' ? '\u2212' : S.tx.calcOp}${right ? ` ${formatDraftAmount(S.tx.amount)} = ${padMoney(pendingAmount())}` : ''}</span>`
    }
    if (!numericAmount(S.tx.amount)) {
      const list = isOneSheet() && S.tx.type === 'expense' ? (App._padRepeatList ||= App._padRepeats()) : []
      if (list.length) return `<div class="pad-repeats" role="group" aria-label="จดซ้ำ">${list.map((g, i) => `<button type="button" class="cm-chip" aria-label="จดซ้ำ ${esc(g.name)} ${esc(moneyFmt(g.amount))}" onclick="App._padRepeat(${i})">${window.MTIcons.glyph('refresh', 16)}<span>${esc(g.name)}</span>${S.settings?.hideMoney ? '' : `<b>${esc(padMoney(g.amount))}</b>`}</button>`).join('')}</div>`
      return `<div class="amount-presets" role="group" aria-label="จำนวนที่ใช้บ่อย">${[50, 100, 500].map(n => `<button type="button" class="amount-preset" onclick="App._padPreset(${n})">฿${n}</button>`).join('')}</div>`
    }
    const impact = isOneSheet() && S.tx.type === 'expense' ? App._budgetImpact?.(S.tx.categoryId, numericAmount(S.tx.amount)) : null
    return impact ? `<span class="cm-badge ${impact.tone}">${impact.exceeds ? window.MTIcons.glyph('warn', 14) : ''}<span>${esc(impact.text)}</span></span>` : ''
  }

  function padTransferHtml() {
    return S.tx.type === 'transfer' ? App._transferPairHtml?.(App._addTxWallets?.('transfer') || [], pendingAmount()) || '' : ''
  }

  function padDateLabel(value) {
    const days = Math.round((new Date(`${txToday()}T00:00:00`) - new Date(`${value}T00:00:00`)) / 86400000)
    if (days === 0) return 'วันนี้'
    if (days === 1) return 'เมื่อวาน'
    return new Date(`${value}T00:00:00`).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })
  }

  // Wallet and date are the system pickers, laid invisibly over a chip. A shop
  // already in the draft (a copy, a repeat not confirmed) shows on the last one.
  function padPicksHtml() {
    const I = window.MTIcons
    const shop = S.tx.type === 'transfer' ? '' : String(S.tx.merchant || '').trim()
    const wallets = App._addTxWallets?.(S.tx.type) || []
    const wallet = wallets.find(w => w.id === S.tx.walletId)
    const label = padDateLabel(S.tx.date || txToday())
    const walletChip = S.tx.type === 'transfer' ? '' : `<label class="cm-chip pad-pick is-wallet"><span class="cm-dot" style="--wallet-color:${esc(wallet?.color || 'var(--muted)')}"></span><span class="pad-pick-text">${esc(wallet?.name || 'เลือกกระเป๋า')}</span><select id="tx-wallet" aria-label="กระเป๋าที่ใช้" onchange="App._txField('walletId',this.value);App._syncAddTxAmountUI()">${wallet ? '' : '<option value="">เลือกกระเป๋า</option>'}${wallets.map(w => `<option value="${esc(w.id)}"${w.id === S.tx.walletId ? ' selected' : ''}>${esc(w.name)}</option>`).join('')}</select></label>`
    return `${walletChip}<label class="cm-chip pad-pick">${I.glyph('cal', 17)}<span class="pad-pick-text">${esc(label)}</span><input type="date" id="tx-date" aria-label="วันที่ ${esc(label)}" value="${esc(S.tx.date || txToday())}" onclick="try{this.showPicker?.()}catch(_){}" onchange="if(this.value){App._txField('date',this.value);App._syncAddTxAmountUI()}"></label>
      <button type="button" class="cm-chip pad-more"${shop ? ` aria-label="เพิ่มเติม ร้าน ${esc(shop)}"` : ''} onclick="App._goToDetail()">${I.glyph('dots', 18)}${shop ? `<span class="pad-pick-text">${esc(shop)}</span>` : 'เพิ่มเติม'}</button>`
  }

  App._padSubmit = function () {
    App._evalCalc()
    if (!numericAmount(S.tx.amount)) { App._padReject(); toast('กรุณาระบุจำนวนเงิน', 'error'); return false }
    if (!isOneSheet()) { App._goToDetail(); return false }
    return App.saveTx()
  }

  // The category and transfer handlers are shared by this sheet and the full
  // form: redraw whichever one is showing.
  App._refreshAddTx = function () {
    if (document.querySelector('#add-tx-content .add-amount-calm')) App._syncAddTxAmountUI()
    else App._renderAddTxDetail?.()
  }

  function initRecurringDefaults() {
    const date = S.tx?.date || txToday()
    const day = Math.max(1, Math.min(31, parseInt(String(date).slice(-2), 10) || new Date().getDate()))
    if (!S.tx.recurrenceType) S.tx.recurrenceType = 'monthly'
    if (!S.tx.recurringDayOfMonth) S.tx.recurringDayOfMonth = day
    if (!S.tx.everyDays) S.tx.everyDays = 30
    if (S.tx.durationMonths === undefined) S.tx.durationMonths = ''
  }

  function recurringInlineHtml() {
    initRecurringDefaults()
    const isDays = S.tx.recurrenceType === 'days'
    return `<div class="recurring-inline-options v64-recurring-options">
      <div class="v64-recurring-head"><b>ตั้งค่ารายการประจำ</b><span>สร้างรอบถัดไปจากรายการนี้</span></div>
      <div class="v64-recurring-tabs">
        <button type="button" class="v64-rec-tab${!isDays ? ' active' : ''}" onclick="App._setTxRecurringType('monthly')">รายเดือน</button>
        <button type="button" class="v64-rec-tab${isDays ? ' active' : ''}" onclick="App._setTxRecurringType('days')">ทุกกี่วัน</button>
      </div>
      ${isDays ? `
        <div class="form-group"><label class="form-label">ทุกกี่วัน</label><input class="form-input" type="number" min="1" inputmode="numeric" value="${esc(S.tx.everyDays || 30)}" oninput="App._txField('everyDays', this.value)"></div>
      ` : `
        <div class="form-split-row">
          <div><label class="form-label">ทุกวันที่ของเดือน</label><input class="form-input" type="number" min="1" max="31" inputmode="numeric" value="${esc(S.tx.recurringDayOfMonth || 1)}" oninput="App._txField('recurringDayOfMonth', this.value)"><div class="form-hint">*ถ้าเดือนนั้นไม่มีวันนี้ ระบบจะใช้วันสุดท้ายของเดือน</div></div>
          <div><label class="form-label">ระยะเวลา (เดือน)</label><input class="form-input" type="number" min="1" inputmode="numeric" value="${esc(S.tx.durationMonths || '')}" placeholder="ไม่จำกัด" oninput="App._txField('durationMonths', this.value)"></div>
        </div>
      `}
    </div>`
  }

  App._initRecurringDefaults = initRecurringDefaults
  App._recurringInlineHtml = recurringInlineHtml
  App._syncAddTxAmountUI = syncAddTxAmountUI
  App._bindAddTxAmountEvents = function() {
    const box = document.getElementById('add-tx-content')
    if (!box) return
    const numpad = box.querySelector('.numpad')
    if (!numpad || numpad.dataset.boundFastTap) return
    numpad.dataset.boundFastTap = '1'
    const press = target => {
      const btn = target.closest?.('[data-numpad-key], [data-calc-op]')
      if (!btn) return null
      return () => btn.dataset.calcOp ? App._calcOp(btn.dataset.calcOp) : App._numpad(btn.dataset.numpadKey || '')
    }
    numpad.addEventListener('pointerdown', (event) => {
      const run = press(event.target)
      if (run) handleFastTap(event, run)
    })
    // Keyboard and VoiceOver send a click without a pointer (detail 0).
    numpad.addEventListener('click', (event) => {
      if (event.detail !== 0) return
      press(event.target)?.()
    })
  }

  App._padPreset = function(n) {
    const value = String(Math.max(0, Number(n) || 0))
    if (!Number(value)) return
    S.tx.amount = value
    App._padPresetPending = true
    if (!App._syncAddTxAmountUI?.()) App._renderAddTxAmount()
    try { navigator.vibrate?.(6) } catch (_) {}
  }

  // A key the pad cannot take (a second ".", a third decimal, too many digits,
  // backspace on nothing) shakes the amount instead of doing nothing.
  App._padReject = function() {
    const el = document.querySelector('#add-tx-content [data-role="tx-amount-display"]')
    if (!el) return
    el.classList.remove('cm-shake')
    void el.offsetWidth
    el.classList.add('cm-shake')
    try { navigator.vibrate?.([10, 40, 10]) } catch (_) {}
  }

  App._renderAddTxAmount = function() {
    const title = S.txMode === 'edit' ? 'แก้ไขรายการ' : S.txMode === 'duplicate' ? 'ทำซ้ำรายการ' : 'เพิ่มรายการ'
    const amount = String(S.tx.amount || '')
    const num = numericAmount(amount)
    const display = formatDraftAmount(amount)
    const tabs = ['expense', 'income', 'transfer']
    const color = typeColor(S.tx.type)
    const canNext = num > 0
    const box = document.getElementById('add-tx-content')
    if (!box) return
    const I = window.MTIcons
    const one = isOneSheet()
    const isTransfer = S.tx.type === 'transfer'
    if (one && isTransfer) App._normalizeTransferDraft?.()
    App._padRepeatList = null
    const sign = S.tx.type === 'income' ? '+' : S.tx.type === 'expense' ? '\u2212' : ''
    const labels = { expense: 'รายจ่าย', income: 'รายรับ', transfer: 'โอน' }
    const keys = ['7','8','9','÷','4','5','6','×','1','2','3','-','.','0','⌫','+']
    const opNames = { '÷': 'หาร', '×': 'คูณ', '-': 'ลบ', '+': 'บวก' }
    const keyHtml = k => opNames[k]
      ? `<button type="button" class="calc-op-btn${S.tx.calcOp === k ? ' active' : ''}" data-calc-op="${k}" aria-label="${opNames[k]}">${k === '-' ? '\u2212' : k}</button>`
      : `<button type="button" class="numpad-key${k === '⌫' ? ' del' : ''}" data-numpad-key="${esc(k)}"${k === '⌫' ? ' aria-label="ลบตัวเลข"' : ''}>${k === '⌫' ? I.glyph('bs', 22) : k}</button>`
    const action = padAction()
    box.innerHTML = `<div class="add-amount-calm${one ? ' is-one-sheet' : ''}">
      <div class="sheet-header"><h2>${esc(title)}</h2><button type="button" class="btn-icon" onclick="App.closeAddTx()" aria-label="ปิด">${I.glyph('x', 20)}</button></div>
      <div class="type-tabs cm-seg tx-type-seg" role="group" aria-label="ประเภทรายการ">${tabs.map(v => `<button type="button" class="type-tab type-${v}${S.tx.type === v ? ' active' : ''}" aria-pressed="${S.tx.type === v}" onclick="App._setTxType('${v}')">${labels[v]}</button>`).join('')}</div>
      <div class="add-amount-stage">
        <div class="tx-amount-display-wrap">
          <div class="amount-display" data-role="tx-amount-display" data-raw="${esc(amount)}" data-fit="${amountFit(`${sign}฿${display}${display.includes('.') ? '' : '.00'}`)}" style="color:${canNext ? color : 'var(--border-strong)'}">${amountPadHtml(`${sign}฿`, display, -1)}</div>
          <button type="button" class="tx-amount-clear" data-role="tx-amount-clear" aria-label="ล้างจำนวนเงิน" onclick="App._clearTxAmount()"${canNext ? '' : ' hidden disabled'}>${I.glyph('x', 18)}</button>
        </div>
        <div class="pad-assist" data-role="pad-assist" aria-live="polite">${padAssistHtml()}</div>
        ${!one ? '' : isTransfer ? `<div class="pad-transfer" data-role="pad-transfer">${padTransferHtml()}</div>` : `<div class="pad-cats"><div id="cat-grid" class="cat-grid-calm${(S.categories?.[S.tx.type] || []).filter(c => !c.archived).length > 8 ? '' : ' is-few'}" role="group" aria-label="หมวดหมู่">${App._catButtonsHtml?.(S.tx.type) || ''}</div></div>`}
      </div>
      <div class="add-amount-pad">
        ${one ? `<div class="pad-picks" data-role="pad-picks">${padPicksHtml()}</div>` : ''}
        <div class="numpad">${keys.map(keyHtml).join('')}</div>
        <button type="button" class="cm-btn tx-next-btn${one ? ' tx-save-btn' : ''}${canNext ? '' : ' is-empty'}" data-role="tx-next-btn"${action.blocked ? ' disabled' : ''} onclick="App._padSubmit()">${esc(action.label)}</button>
      </div>
    </div>`
    App._orderOtherCategoryLast?.()
    App._bindAddTxAmountEvents()
  }

  App._calcOp = function(op) {
    const num = numericAmount(S.tx.amount)
    if (!num && !S.tx.calcLeft) return
    if (S.tx.calcOp && S.tx.amount !== '0') {
      // already have left + op + right → evaluate first, then chain
      App._evalCalc()
    }
    S.tx.calcLeft = S.tx.calcOp ? S.tx.calcLeft : S.tx.amount
    S.tx.calcOp = op
    S.tx.amount = '0'
    if (!App._syncAddTxAmountUI?.()) App._renderAddTxAmount()
  }

  function calcResult(left, op, right) {
    let result = left
    if (right !== 0) {
      if (op === '+') result = left + right
      else if (op === '-') result = left - right
      else if (op === '×') result = left * right
      else if (op === '÷') result = left / right
    }
    return Math.max(0, Math.round(result * 100) / 100)
  }

  App._evalCalc = function() {
    if (!S.tx.calcOp || !S.tx.calcLeft) return
    S.tx.amount = String(calcResult(numericAmount(S.tx.calcLeft), S.tx.calcOp, numericAmount(S.tx.amount)))
    S.tx.calcOp = ''
    S.tx.calcLeft = ''
    if (!App._syncAddTxAmountUI?.()) App._renderAddTxAmount()
  }

  App._clearTxAmount = function() {
    if (S.tx.calcOp) {
      S.tx.amount = S.tx.calcLeft || '0'
      S.tx.calcOp = ''
      S.tx.calcLeft = ''
    } else {
      S.tx.amount = '0'
    }
    if (!App._syncAddTxAmountUI?.()) App._renderAddTxAmount()
  }

  App.openAddTx = function() {
    S.txMode = 'add'
    S.editingTxId = null
    S.tx = { step:'amount', type:'expense', amount:'0', calcOp:'', calcLeft:'', walletId:primaryWallet(), toWalletId:'', categoryId:'', merchant:'', channel:'', note:'', date:txToday(), benefitDateOverride:'', isRecurring:false, isInstallment:false, installmentMonths:'', bnplInstallments:0, sharedExpense:{ enabled:false, peopleCount:2, myShare:0, reimbursableAmount:0, status:'pending' }, splitBillId:'', splitBillOwnerPersonId:'', splitBillOwnerShare:0, splitBillOwnerPaidAmount:0, rewardRuleIds:[], rewardRulesTouched:false, txSuggestedFields:{}, rewardEstimate:null, rewardIncludePoints:true, rewardIncludeCashback:true, recurrenceType:'monthly', everyDays:30, durationMonths:'', recurringDayOfMonth:parseInt(String(txToday()).slice(-2), 10) || 1 }
    App._renderAddTxAmount()
    App.openOverlay('overlay-add-tx')
  }
})();

