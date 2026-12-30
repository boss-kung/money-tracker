/* ============================================================
   Bulk balance reconcile (Calm Minimal) · App.openBalanceReconcileScreen
   Type the real balance of several wallets on one screen; each
   difference becomes a dated adjustment (same row a single wallet
   edit writes). Rules: balance_reconcile_core.js (MTBalanceReconcile)
   ============================================================ */
;(function() {
  const esc = MTSafeRender.escapeHtml
  const money = n => (typeof moneyFmt === 'function' ? moneyFmt(Number(n) || 0) : Calc.fmt(Number(n) || 0))
  const signedMoney = n => `${n > 0 ? '+' : n < 0 ? '−' : ''}${money(Math.abs(n))}`
  const core = () => window.MTBalanceReconcile
  let reconState = null

  function lastActivityByWallet(todayIso) {
    const last = {}
    for (const tx of (S.transactions || [])) {
      const d = String(tx?.date || '').slice(0, 10)
      if (!d || d > todayIso) continue
      for (const id of [tx.walletId, tx.toWalletId]) {
        if (id && (!last[id] || d > last[id])) last[id] = d
      }
    }
    return last
  }

  function shortDate(iso) {
    const d = new Date(`${iso}T00:00:00`)
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })
  }

  function rowSub(w, ledger, last) {
    const parts = []
    if (w.type === 'credit') {
      parts.push(ledger.balance > 0 ? `เครดิตคืนในแอป ${money(ledger.balance)}` : `ค้างในแอป ${money(Math.max(0, -ledger.balance))}`)
      const pending = Number(App._getUnpostedInstallmentDebt?.(w.id) || 0)
      if (pending > 0) parts.push(`ผ่อนรอเรียกเก็บ ${money(pending)}`)
    } else {
      parts.push(`ในแอป ${money(ledger.balance)}`)
    }
    parts.push(last ? `รายการล่าสุด ${shortDate(last)}` : 'ยังไม่มีรายการ')
    return parts.join(' · ')
  }

  function readInputs() {
    const inputs = {}
    document.querySelectorAll('#sub-screen .recon-input').forEach(el => { inputs[el.dataset.walletId] = el.value })
    return inputs
  }

  // The live preview reuses the flows read when the screen opened; saving
  // reads them again so the stored rows match the Ledger at that moment.
  function currentPlan({ fresh = false } = {}) {
    const R = core()
    if (!R || !reconState) return null
    return R.plan({
      wallets: S.wallets,
      flows: fresh || !reconState.flows ? App._ledgerFlows() : reconState.flows,
      inputs: readInputs(),
      date: getTODAY(),
      createdAt: new Date().toISOString(),
      genId: () => (typeof Calc?.genId === 'function' ? Calc.genId() : Date.now().toString(36) + Math.random().toString(36).slice(2)),
      nextSequence: (S.transactions || []).reduce((max, tx) => Math.max(max, Number(tx.createdSequence) || 0), 0) + 0.5,
    })
  }

  App._reconInput = function(el) {
    const R = core()
    if (!R || !el || !reconState) return
    const w = (S.wallets || []).find(x => x.id === el.dataset.walletId)
    const badge = document.getElementById(`${el.id}-diff`)
    if (!w || !badge) return
    const parsed = R.parseAmount(el.value)
    el.setAttribute('aria-invalid', parsed.valid ? 'false' : 'true')
    if (parsed.empty) badge.innerHTML = ''
    else if (!parsed.valid) badge.innerHTML = '<span class="cm-badge expense">ตัวเลขไม่ถูกต้อง</span>'
    else {
      const amount = Math.round((R.targetBalance(w, parsed.value) - R.ledgerBalance(w, reconState.flows).balance) * 100) / 100
      badge.innerHTML = amount === 0
        ? '<span class="cm-badge">ตรงแล้ว</span>'
        : `<span class="cm-badge ${amount > 0 ? 'income' : 'expense'}">${esc(signedMoney(amount))}</span>`
    }
    App._reconSyncFoot()
  }

  App._reconSyncFoot = function() {
    const plan = currentPlan()
    const total = document.getElementById('recon-total')
    const btn = document.getElementById('recon-save')
    if (!plan || !total || !btn) return
    const n = plan.changes.length
    if (plan.invalid.length) total.textContent = `แก้ตัวเลขที่ไม่ถูกต้อง ${plan.invalid.length} ช่องก่อนบันทึก`
    else if (!n) total.textContent = 'ยังไม่มีกระเป๋าที่ยอดต่างจากในแอป'
    else total.textContent = `ปรับ ${n} กระเป๋า · สินทรัพย์สุทธิ ${signedMoney(plan.net)}`
    total.classList.toggle('is-error', plan.invalid.length > 0)
    btn.disabled = !n || plan.invalid.length > 0
  }

  // Opened from a wallet's own screen, Back and Save return there (P2-9).
  let reconReturnWalletId = ''
  function reconLeave() {
    const id = reconReturnWalletId
    reconReturnWalletId = ''
    const w = id ? (S.wallets || []).find(x => x.id === id) : null
    if (!w) return App.closeSubScreen()
    if (w.type === 'credit' && App.openCCDetail) App.openCCDetail(id, false)
    else App.openWalletDetail(id, false)
  }

  App._reconBack = async function() {
    const typed = Object.values(readInputs()).some(v => String(v || '').trim())
    if (typed) {
      const leave = await App.askConfirm({ title: 'ทิ้งยอดที่กรอกไว้?', body: 'ยอดที่กรอกในหน้านี้จะยังไม่ถูกบันทึก', confirmLabel: 'ทิ้ง', cancelLabel: 'กรอกต่อ', danger: true })
      if (!leave) return
    }
    reconState = null
    reconLeave()
  }

  App._reconSave = function() {
    const R = core()
    const plan = currentPlan({ fresh: true })
    if (!R || !plan) return
    if (plan.invalid.length) { App._reconSyncFoot(); return }
    if (!plan.changes.length) { toast('ยังไม่มีกระเป๋าที่ต้องปรับยอด', 'info'); return }
    const before = cloneCommitValue(S.wallets || [])
    const byId = new Map((S.wallets || []).map(w => [w.id, w]))
    plan.changes.forEach(c => { const w = byId.get(c.walletId); if (w) Object.assign(w, c.patch) })
    if (plan.changes.some(c => c.kind === 'credit') && typeof MT_BOOT_FAST_LEDGER !== 'undefined') MT_BOOT_FAST_LEDGER = false
    App.recalculateWalletBalances?.({ save: false, recordSnapshot: false })
    const changes = plan.changes
    commitMutation({
      mutate: () => {},
      rollback: () => {
        S.wallets = before
        App.recalculateWalletBalances?.({ save: false, recordSnapshot: false })
      },
      onSuccess: () => {
        reconState = null
        reconLeave()
        App.render()
        App._withUndo(`ปรับยอด ${changes.length} กระเป๋าแล้ว`, () => {
          R.revert(S.wallets, changes)
          App.recalculateWalletBalances?.({ save: false, recordSnapshot: false })
          persist('balance-reconcile-undo', { dirtyKeys: ['wallets'] })
          App.render()
        }, () => {})
      },
    })
  }

  // Statement import lives in a lazy feature group (statement_import.js);
  // pdf.js itself loads only when a file is picked.
  App.openStatementImport = function() {
    return App.ensureFeatureAndCall('statement', '_openStatementImport')
  }

  App.openBalanceReconcileScreen = function(focusWalletId = '') {
    reconReturnWalletId = focusWalletId ? String(focusWalletId) : ''
    const R = core()
    const I = window.MTIcons
    if (!R || !I) { toast('เปิดหน้าปรับยอดไม่ได้ ลองรีโหลดแอป', 'error'); return }
    const flows = App._ledgerFlows()
    reconState = { flows }
    const todayIso = getTODAY()
    const last = lastActivityByWallet(todayIso)
    const wallets = R.eligibleWallets(S.wallets)
    const cash = wallets.filter(w => R.kindOf(w) === 'cash')
    const cards = wallets.filter(w => R.kindOf(w) === 'credit')
    let idx = 0
    const row = w => {
      const id = `recon-in-${idx++}`
      const ledger = R.ledgerBalance(w, flows)
      const isCard = w.type === 'credit'
      const label = isCard ? `ยอดค้างจริงของ ${w.name || 'บัตร'}` : `ยอดจริงของ ${w.name || 'กระเป๋า'}`
      return `<div class="cm-row recon-row" data-wallet-id="${esc(w.id)}" style="--wallet-color:${esc(App._walletDotColor ? App._walletDotColor(w) : '')}">
        ${I.tile(I.iconFor(w, 'wallet'), { size: 'sm', dot: App._walletDotColor ? App._walletDotColor(w) : undefined })}
        <div class="cm-row-main"><span class="cm-row-title">${esc(w.name || '')}</span><span class="cm-row-sub">${esc(rowSub(w, ledger, last[w.id]))}</span></div>
        <div class="recon-field">
          <input class="cm-input recon-input" type="number" inputmode="decimal" step="0.01" id="${id}" data-wallet-id="${esc(w.id)}" aria-label="${esc(label)}" aria-describedby="${id}-diff" placeholder="${isCard ? 'ยอดค้างจริง' : 'ยอดจริง'}" autocomplete="off" oninput="App._reconInput(this)">
          <span class="recon-diff" id="${id}-diff" aria-live="polite"></span>
        </div>
      </div>`
    }
    const head = `<div class="sub-header cm-subhead"><button type="button" class="btn-icon" aria-label="กลับ" onclick="App._reconBack()">${I.glyph('chevL', 22)}</button><h2>ปรับยอดตามยอดจริง</h2></div>`
    if (!wallets.length) {
      App.openSubScreen(`${head}<div class="sub-scroll recon-calm"><div class="cm-empty">${I.tile('wallet', { size: 'xl' })}<b>ยังไม่มีบัญชีหรือบัตรให้ปรับยอด</b><p>เพิ่มบัญชีธนาคาร เงินสด e-wallet หรือบัตรเครดิตก่อน</p><button type="button" class="cm-btn sm" onclick="App.closeSubScreen();App.openWalletForm(null)">เพิ่มกระเป๋า</button></div></div>`)
      return
    }
    App.openSubScreen(`${head}
      <div class="sub-scroll recon-calm">
        <div class="cm-banner info">${I.glyph('info', 18)}<span>เปิดแอปธนาคารแล้วกรอกยอดจริง ช่องที่เว้นว่างจะไม่เปลี่ยน ส่วนต่างบันทึกเป็นการปรับยอดวันนี้ ยอดย้อนหลังไม่เปลี่ยน และไม่นับเป็นรายรับหรือรายจ่าย</span></div>
        ${cash.length ? `<div class="cm-label"><span>บัญชีและเงินสด</span><span>${cash.length} กระเป๋า</span></div><div class="cm-card recon-list">${cash.map(row).join('')}</div>` : ''}
        ${cards.length ? `<div class="cm-label"><span>บัตรเครดิต</span><span>${cards.length} ใบ</span></div><p class="cm-caption recon-hint">กรอกยอดที่ยังไม่ได้ชำระตามแอปธนาคาร ไม่รวมงวดผ่อนที่ยังไม่ถึง ถ้ามีเครดิตคืนให้ใส่ติดลบ ส่วนต่างจะลงในรอบบิลล่าสุด</p><div class="cm-card recon-list">${cards.map(row).join('')}</div>` : ''}
        <div class="recon-foot">
          <p class="cm-caption recon-total" id="recon-total" aria-live="polite">ยังไม่มีกระเป๋าที่ยอดต่างจากในแอป</p>
          <button type="button" class="cm-btn" id="recon-save" disabled onclick="App._reconSave()">บันทึกการปรับยอด</button>
        </div>
      </div>`)
    // Opened for one wallet (e.g. from a card with several overdue cycles):
    // bring its field into view and focus it once the screen has slid in.
    if (focusWalletId) {
      setTimeout(() => {
        const input = [...document.querySelectorAll('#sub-screen .recon-input')].find(el => el.dataset.walletId === String(focusWalletId))
        if (!input) return
        try { input.scrollIntoView({ block: 'center', behavior: 'smooth' }) } catch (_) {}
        input.focus({ preventScroll: true })
      }, 380)
    }
  }

})();

// ── v32: Custom merchant picker (replaces unreliable <datalist>) ─────────────
;(function() {
  'use strict'

  // ── helpers ─────────────────────────────────────────────────
  // ── Override _renderAddTxDetail to clean up datalist/dropdown leftovers ──

})();

