/* ============================================================
   Investment buy / sell sheet (spec §4.5)
   Creates investment_buy / investment_sell transactions that the ledger
   already reconciles: cash leaves (or returns to) cashWalletId and units
   move on walletId. Selling more units than the wallet holds is an inline
   error, never a negative holding.
   ============================================================ */
;(function () {
  if (typeof App === 'undefined' || typeof S === 'undefined') return
  const esc = MTSafeRender.escapeHtml
  const jsArg = MTSafeRender.jsArg
  const SHEET = 'overlay-invest-trade'
  const CASH_TYPES = new Set(['cash', 'bank', 'ewallet', 'saving'])
  const genId = () => (typeof Calc?.genId === 'function' ? Calc.genId() : (Date.now().toString(36) + Math.random().toString(36).slice(2)))
  const round8 = n => Math.round((Number(n) || 0) * 1e8) / 1e8
  const round2 = n => Math.round((Number(n) || 0) * 100) / 100
  const num = v => { const n = Number(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : NaN }
  const unitLabel = w => w?.type === 'gold' ? 'บาททอง' : (w?.symbol || 'หน่วย')
  let state = null

  App._investTradeQuote = function (w, side) {
    const p = S.marketPrices || {}
    const gold = p.thaiGold || p.auroraGold || {}
    if (w?.type === 'gold') return Number((side === 'sell' ? gold.jewelryBuy : gold.jewelrySell) || gold.jewelryBuy || w.manualPrice || 0)
    return Number(App._investmentUnitPriceTHB?.(w) || 0)
  }

  // Units this sale may take: what the wallet holds now, plus the units of
  // the sale being edited (they are already deducted from the holding).
  App._investTradeMaxSell = function (w, editingTx) {
    const held = Number(w?.units || 0)
    const back = editingTx?.type === 'investment_sell' ? Math.abs(Number(editingTx.units || 0)) : editingTx?.type === 'investment_buy' ? -Math.abs(Number(editingTx.units || 0)) : 0
    return round8(Math.max(0, held + back))
  }

  // The least a bought row may shrink to: units already sold out of it.
  App._investTradeMinBuy = function (w, editingTx) {
    if (editingTx?.type !== 'investment_buy') return 0
    return round8(Math.max(0, Math.abs(Number(editingTx.units || 0)) - Number(w?.units || 0)))
  }

  const unitsText = n => Number(n).toLocaleString('en-US', { maximumFractionDigits: 4 })

  App._validateInvestTrade = function ({ side, units, amount, cashWalletId, maxSell, minBuy = 0 }) {
    const errors = {}
    if (!(units > 0)) errors.units = 'ใส่จำนวนมากกว่า 0'
    else if (side === 'buy' && units < minBuy - 1e-9) errors.units = `ใส่ได้ไม่ต่ำกว่า ${unitsText(minBuy)} เพราะขายออกไปแล้ว`
    else if (side === 'sell' && minBuy > 0) errors.units = 'เปลี่ยนเป็นการขายไม่ได้ เพราะหน่วยที่ซื้อครั้งนี้ขายออกไปแล้ว'
    else if (side === 'sell' && units > maxSell + 1e-9) errors.units = `ขายได้ไม่เกิน ${Number(maxSell).toLocaleString('en-US', { maximumFractionDigits: 4 })}`
    if (!(amount > 0)) errors.amount = 'ใส่ยอดเงินมากกว่า 0'
    if (!cashWalletId) errors.cash = 'เลือกกระเป๋าที่ใช้จ่ายหรือรับเงิน'
    return errors
  }

  // Deleting a buy whose units were sold later would leave a negative holding.
  function guardBoughtUnits(id) {
    const tx = (S.transactions || []).find(t => t.id === id)
    if (tx?.type !== 'investment_buy') return true
    const w = (S.wallets || []).find(x => x.id === tx.walletId)
    if (!w || Number(w.units || 0) - Math.abs(Number(tx.units || 0)) >= -1e-9) return true
    S.deleteConfirm = false
    App._renderTxDetail?.()
    toast(`ลบไม่ได้ หน่วยที่ซื้อครั้งนี้ขายออกไปแล้ว ลบรายการขาย${w.name || ''}ก่อน`, 'warn')
    return false
  }
  App.registerDeleteTxMiddleware?.('confirm', 'invest.units', context => guardBoughtUnits(S.selectedTxId) ? context.next() : undefined, { priority: 90 })
  App.registerDeleteTxMiddleware?.('sub', 'invest.units', context => guardBoughtUnits(context.args[0]) ? context.next() : undefined, { priority: 90 })

  function cashWallets() {
    return (S.wallets || []).filter(w => w && !w.archived && CASH_TYPES.has(String(w.type || '').toLowerCase()))
  }

  App.openInvestTrade = function (walletId, side = 'buy', opts = {}) {
    const w = (S.wallets || []).find(x => x.id === walletId)
    if (!w) return
    const editing = opts.txId ? (S.transactions || []).find(t => t.id === opts.txId) : null
    const source = editing || (opts.copyFrom ? (S.transactions || []).find(t => t.id === opts.copyFrom) : null)
    const cash = cashWallets()
    state = {
      walletId, side: side === 'sell' ? 'sell' : 'buy', editingId: editing?.id || '',
      units: source ? String(Math.abs(Number(source.units || 0))) : '',
      price: source?.unitPrice ? String(source.unitPrice) : '',
      amount: source ? String(source.amount || '') : '',
      cashWalletId: source?.cashWalletId || source?.sourceWalletId || cash[0]?.id || '',
      date: editing?.date || getTODAY(),
      // an auto-written note is rebuilt from the new numbers on save
      note: source && !source.noteAuto ? (source.note || '') : '',
      amountTouched: Boolean(source),
      errors: {}
    }
    if (!state.price) {
      const q = App._investTradeQuote(w, state.side)
      state.price = q ? String(q) : ''
    }
    renderSheet(true)
  }

  function readForm() {
    const v = id => document.getElementById(id)?.value ?? ''
    state.units = v('it-units'); state.price = v('it-price'); state.amount = v('it-amount')
    state.cashWalletId = v('it-cash'); state.date = v('it-date') || getTODAY(); state.note = v('it-note')
  }

  App._investTradeSide = function (side) {
    readForm()
    state.side = side === 'sell' ? 'sell' : 'buy'
    const w = (S.wallets || []).find(x => x.id === state.walletId)
    const q = App._investTradeQuote(w, state.side)
    if (q && !state.editingId) { state.price = String(q); if (!state.amountTouched) state.amount = '' }
    state.errors = {}
    renderSheet(false)
  }

  // Total follows units × price until the user types a total themselves.
  App._investTradeInput = function (field) {
    readForm()
    if (field === 'amount') state.amountTouched = true
    if (!state.amountTouched && field !== 'amount') {
      const units = num(state.units), price = num(state.price)
      const el = document.getElementById('it-amount')
      if (el) el.value = units > 0 && price > 0 ? String(round2(units * price)) : ''
      state.amount = el?.value || ''
    }
    if (state.errors[field === 'cash' ? 'cash' : field]) { delete state.errors[field]; markErrors() }
  }

  function markErrors() {
    for (const [key, id] of [['units', 'it-units'], ['amount', 'it-amount'], ['cash', 'it-cash']]) {
      const el = document.getElementById(id)
      const hint = document.getElementById(`${id}-err`)
      if (el) el.setAttribute('aria-invalid', state.errors[key] ? 'true' : 'false')
      if (hint) { hint.textContent = state.errors[key] || ''; hint.hidden = !state.errors[key] }
    }
  }

  function renderSheet(open) {
    const w = (S.wallets || []).find(x => x.id === state.walletId)
    if (!w) return
    const editingTx = state.editingId ? (S.transactions || []).find(t => t.id === state.editingId) : null
    const maxSell = App._investTradeMaxSell(w, editingTx)
    const unit = unitLabel(w)
    const field = (id, label, input, hint = '') => `<div class="form-group cm-field"><label class="form-label" for="${id}">${label}</label>${input}${hint ? `<div class="form-hint">${hint}</div>` : ''}<div class="cm-hint invest-trade-err" id="${id}-err" role="alert" hidden></div></div>`
    const cash = cashWallets()
    const body = `<div class="invest-trade" data-wallet-id="${esc(w.id)}">
      <div class="cm-seg invest-trade-side" role="group" aria-label="ซื้อหรือขาย">
        <button type="button" aria-pressed="${state.side === 'buy'}" onclick="App._investTradeSide('buy')">ซื้อ</button>
        <button type="button" aria-pressed="${state.side === 'sell'}" onclick="App._investTradeSide('sell')">ขาย</button>
      </div>
      ${field('it-units', `จำนวน (${esc(unit)})`, `<input class="form-input" id="it-units" inputmode="decimal" autocomplete="off" value="${esc(state.units)}" oninput="App._investTradeInput('units')">`, state.side === 'sell' && !S.settings?.hideMoney ? `มีอยู่ ${Number(maxSell).toLocaleString('en-US', { maximumFractionDigits: 4 })} ${esc(unit)}` : '')}
      ${field('it-price', `ราคาต่อ${w.type === 'gold' ? 'บาททอง' : 'หน่วย'}`, `<input class="form-input" id="it-price" inputmode="decimal" autocomplete="off" value="${esc(state.price)}" oninput="App._investTradeInput('price')">`, w.type === 'gold' ? (state.side === 'sell' ? 'ราคารับซื้อ (เราขายได้)' : 'ราคาขายออก (เราซื้อ)') : '')}
      ${field('it-amount', state.side === 'sell' ? 'ยอดเงินที่ได้รับ' : 'ยอดเงินที่จ่าย', `<input class="form-input" id="it-amount" inputmode="decimal" autocomplete="off" value="${esc(state.amount)}" oninput="App._investTradeInput('amount')">`, 'รวมค่ากำเหน็จหรือค่าธรรมเนียมได้')}
      ${field('it-cash', state.side === 'sell' ? 'รับเงินเข้า' : 'จ่ายจาก', `<select class="form-input" id="it-cash" onchange="App._investTradeInput('cash')"><option value="">เลือกกระเป๋า</option>${cash.map(c => `<option value="${esc(c.id)}"${c.id === state.cashWalletId ? ' selected' : ''}>${esc(c.name || '')}</option>`).join('')}</select>`)}
      ${field('it-date', 'วันที่', `<input class="form-input" id="it-date" type="date" value="${esc(state.date)}">`)}
      ${field('it-note', 'โน้ต', `<input class="form-input" id="it-note" autocomplete="off" maxlength="120" value="${esc(state.note)}">`)}
      <button type="button" class="cm-btn invest-trade-save" onclick="App.saveInvestTrade()">${state.editingId ? 'บันทึกการแก้ไข' : state.side === 'sell' ? 'บันทึกการขาย' : 'บันทึกการซื้อ'}</button>
    </div>`
    App.openDynamicSheet(SHEET, `${state.side === 'sell' ? 'ขาย' : 'ซื้อ'}${esc(w.name || '')}`, body)
    markErrors()
    if (open) setTimeout(() => document.getElementById('it-units')?.focus(), 120)
  }

  App.saveInvestTrade = function () {
    if (!state) return false
    readForm()
    const w = (S.wallets || []).find(x => x.id === state.walletId)
    if (!w) return false
    const editingTx = state.editingId ? (S.transactions || []).find(t => t.id === state.editingId) : null
    const units = round8(num(state.units))
    const amount = round2(num(state.amount))
    const price = num(state.price)
    state.errors = App._validateInvestTrade({ side: state.side, units, amount, cashWalletId: state.cashWalletId, maxSell: App._investTradeMaxSell(w, editingTx), minBuy: App._investTradeMinBuy(w, editingTx) })
    if (Object.keys(state.errors).length) { markErrors(); return false }
    const type = state.side === 'sell' ? 'investment_sell' : 'investment_buy'
    const unit = unitLabel(w)
    const noteAuto = !state.note.trim()
    const tx = {
      ...(editingTx || {}),
      id: editingTx?.id || genId(),
      type, walletId: w.id, cashWalletId: state.cashWalletId,
      units, amount, unitPrice: price > 0 ? price : round2(amount / units),
      date: state.date || getTODAY(),
      note: state.note.trim() || `${state.side === 'sell' ? 'ขาย' : 'ซื้อ'}${w.name || ''} ${Number(units).toLocaleString('en-US', { maximumFractionDigits: 4 })} ${unit}`,
      noteAuto,
      createdAt: editingTx?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }
    delete tx.sourceWalletId
    const before = S.transactions.slice()
    if (editingTx) S.transactions = S.transactions.map(t => t.id === tx.id ? tx : t)
    else S.transactions = [...S.transactions, tx]
    const ok = persist('investment-trade')
    if (ok === false) {
      S.transactions = before
      try { App.recalculateWalletBalances?.() } catch (_) {}
      toast('บันทึกไม่สำเร็จ ลองอีกครั้ง', 'error')
      return false
    }
    state = null
    App.closeDynamicSheet(SHEET)
    toast(editingTx ? 'แก้ไขรายการแล้ว' : type === 'investment_sell' ? 'บันทึกการขายแล้ว' : 'บันทึกการซื้อแล้ว', 'success')
    if (S.walletDetailId === w.id && document.getElementById('sub-screen')?.classList.contains('open')) App.openWalletDetail(w.id, false)
    try { if (S.page === 'wallets') App.renderWallets?.(); else App.render?.() } catch (_) {}
    return true
  }
})()

// Stable extension Seam: feature modules register named post-render Adapters.
window.MTScreenHooks?.install?.(App, {
  dashboard: 'renderDashboard',
  wallets: 'renderWallets',
  reports: 'renderReports',
  transactions: 'renderTransactions',
  transactionList: 'renderTransactionsList',
  transactionSave: 'saveTx',
  transactionClose: 'closeAddTx',
  plan: 'renderPlan',
  more: 'renderMore',
  addTransactionDetail: '_renderAddTxDetail',
})

