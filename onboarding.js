/* ============================================================
   Onboarding — New User Flow (B + D)
   Progressive checklist card + smart empty states
   Self-contained IIFE: inline styles for the legacy look; under the
   .ui-v2 flag the Calm card uses the ob-* rules in ui_v2.css
   Extends App screens through the named MTScreenHooks Seam.
   ============================================================ */
;(function () {
  'use strict'
  if (typeof App === 'undefined' || typeof S === 'undefined') return

  // ── State helpers ────────────────────────────────────────────
  // localStorage key: 'mt_onboarding'
  // { dismissed, reportVisited, firstTxNudgeSeen, moreHintSeen }

  function _obGet() {
    try { return JSON.parse(localStorage.getItem('mt_onboarding') || '{}') } catch (_) { return {} }
  }
  function _obPatch(patch) {
    try { localStorage.setItem('mt_onboarding', JSON.stringify(Object.assign(_obGet(), patch))) } catch (_) {}
  }
  function _obDismissed() { return !!_obGet().dismissed }

  // ── Bootstrap: auto-dismiss for existing users ───────────────
  // If user already has wallet + transaction data (not a new user),
  // silently dismiss the checklist so they never see it.
  ;(function () {
    if (_obDismissed()) return
    const hasWallet = (S.wallets || []).filter(w => !w.hiddenFromWalletList).length > 0
    const hasTx     = (S.transactions || []).length > 0
    if (hasWallet && hasTx) _obPatch({ dismissed: true })
  })()

  // ── Shared helpers ───────────────────────────────────────────
  const SafeRender = globalThis.MTSafeRender || (typeof require === 'function' ? require('./safe_render.js') : null)
  const esc = SafeRender.escapeHtml

  // ════════════════════════════════════════════════════════════
  // PRIORITY 1: Checklist Card on Dashboard
  // Replaces the Phase 2 p2-setup-banner with a 3-step checklist.
  // Auto-ticks each step, disappears permanently when all done.
  // ════════════════════════════════════════════════════════════

  MTScreenHooks.register('dashboard', 'onboarding.checklist', function () {
    // Always remove Phase 2 banners — checklist replaces them
    document.querySelector('.p2-setup-banner')?.remove()
    document.querySelector('.p2-first-tx-hint')?.remove()

    if (_obDismissed()) return

    const hasWallet = (S.wallets || []).filter(w => !w.hiddenFromWalletList).length > 0
    const hasTx     = (S.transactions || []).length > 0
    const reportVisited = !!_obGet().reportVisited

    // All done → dismiss permanently and stop rendering
    if (hasWallet && hasTx && reportVisited) {
      _obPatch({ dismissed: true })
      return
    }

    // Remove old checklist before re-injecting (prevent duplication on re-render)
    document.querySelector('.ob-checklist')?.remove()

    const netCard = document.querySelector('#dashboard-content .home-calm-top') || document.querySelector('#dashboard-content .mt-net-card')
    if (!netCard) return
    const calmIcons = document.documentElement.classList.contains('ui-v2') && window.MTIcons ? window.MTIcons : null

    const doneCount = [hasWallet, hasTx, reportVisited].filter(Boolean).length
    const pct       = Math.round(doneCount / 3 * 100)

    if (calmIcons) {
      // Calm Minimal: one card, a meter, and one row per step with a single
      // right-aligned action (or a check once done).
      const I = calmIcons
      const step = (done, tile, label, sub, actionKey, disabled) => `<div class="cm-row ob-step${done ? ' is-done' : ''}">
          ${done ? `<span class="ob-check" aria-hidden="true">${I.glyph('check', 16)}</span>` : I.tile(tile, { size: 'sm' })}
          <div class="cm-row-main"><div class="cm-row-title">${esc(label)}</div><div class="cm-row-sub">${esc(done ? 'เสร็จแล้ว' : sub)}</div></div>
          ${done ? '' : `<button type="button" class="cm-btn sm"${disabled ? ' disabled' : ` data-ob-action="${esc(actionKey)}"`} aria-label="${esc(label)}">ทำเลย</button>`}
        </div>`
      const card = document.createElement('section')
      card.className = 'cm-card ob-checklist ob-calm'
      card.setAttribute('aria-label', 'เริ่มต้นใช้งาน')
      card.innerHTML = `<div class="ob-head"><b>เริ่มต้น 3 ขั้น</b><span class="cm-caption">${doneCount}/3 เสร็จแล้ว</span></div>
        <div class="cm-meter ink" role="progressbar" aria-label="ความคืบหน้า" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><i style="--v:${pct}%"></i></div>
        ${step(hasWallet, 'wallet', 'เพิ่มกระเป๋าเงิน', 'บัญชีธนาคาร เงินสด หรือบัตรเครดิต', 'wallets', false)}
        ${step(hasTx, 'review', 'บันทึกรายการแรก', hasWallet ? 'รายจ่ายหรือรายรับก็ได้' : 'ทำได้หลังเพิ่มกระเป๋า', 'first-tx', !hasWallet)}
        ${step(reportVisited, 'summary', 'ดูรายงานเดือนนี้', hasTx ? 'ดูว่าเงินไปที่ไหน' : 'ทำได้หลังบันทึกรายการแรก', 'reports', !hasTx)}`
      netCard.insertAdjacentElement('afterend', card)
      card.querySelectorAll('[data-ob-action]').forEach(button => {
        button.addEventListener('click', () => {
          const action = button.dataset.obAction
          if (action === 'wallets') App.showPage?.('wallets')
          else if (action === 'first-tx') App.openAddTx?.()
          else if (action === 'reports') App.showPage?.('reports')
        })
      })
      return
    }

    function stepRow(done, emoji, label, actionKey, disabled) {
      if (done) {
        return `<div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-top:1px solid var(--border)">
          <span style="font-size:16px;width:22px;text-align:center;color:var(--income)">✓</span>
          <span style="flex:1;font-size:13px;color:var(--muted);text-decoration:line-through">${esc(label)}</span>
        </div>`
      }
      const btnStyle = disabled
        ? 'width:auto;flex-shrink:0;opacity:.35;cursor:not-allowed'
        : 'width:auto;flex-shrink:0'
      const btnAttr  = disabled ? 'disabled' : `data-ob-action="${esc(actionKey)}"`
      return `<div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-top:1px solid var(--border)">
        ${calmIcons ? calmIcons.tile(calmIcons.iconFor({ icon: emoji }, ({ '📝': 'review', '📊': 'summary' })[emoji] || 'other'), { size: 'sm' }) : `<span style="font-size:16px;width:22px;text-align:center">${esc(emoji)}</span>`}
        <span style="flex:1;font-size:13px;color:var(--text)">${esc(label)}</span>
        <button class="btn btn-primary btn-sm" style="${btnStyle}" ${btnAttr}>ทำเลย</button>
      </div>`
    }

    const card = document.createElement('div')
    card.className = 'card card-pad ob-checklist'
    card.style.cssText = 'margin-top:16px;margin-bottom:16px'
    card.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
        <span style="font-size:13px;font-weight:600;color:var(--text)">เริ่มต้น 3 ขั้น</span>
        <span style="font-size:12px;color:var(--muted)">${doneCount}/3 เสร็จแล้ว</span>
      </div>
      <div style="height:4px;background:var(--border);border-radius:999px;overflow:hidden;margin-bottom:4px">
        <div style="height:100%;width:${pct}%;background:var(--primary);border-radius:999px;transition:width .4s"></div>
      </div>
      ${stepRow(hasWallet, '👛', 'เพิ่มกระเป๋าเงิน', 'wallets', false)}
      ${stepRow(hasTx,     '📝', 'บันทึกรายการแรก',  'first-tx', !hasWallet)}
      ${stepRow(reportVisited, '📊', 'ดูรายงานเดือนนี้', 'reports', !hasTx)}
    `
    netCard.insertAdjacentElement('afterend', card)
    card.querySelectorAll('[data-ob-action]').forEach(button => {
      button.addEventListener('click', () => {
        const action = button.dataset.obAction
        if (action === 'wallets') App.showPage?.('wallets')
        else if (action === 'first-tx') App.openAddTx?.()
        else if (action === 'reports') App.showPage?.('reports')
      })
    })
  }, { priority: 100 })

  // ════════════════════════════════════════════════════════════
  // PRIORITY 2a: Track when user visits Reports tab
  // Sets reportVisited flag → triggers checklist step 3 tick
  // ════════════════════════════════════════════════════════════

  const _prevShowPageOB = App.showPage?.bind(App)
  App.showPage = function (page) {
    if (page === 'reports' && !_obDismissed() && !_obGet().reportVisited) {
      _obPatch({ reportVisited: true })
    }
    return _prevShowPageOB?.(page)
  }

  // ════════════════════════════════════════════════════════════
  // PRIORITY 2b: First-Tx Toast Nudge
  // Shows a one-time toast 600ms after saving the first transaction
  // ════════════════════════════════════════════════════════════

  MTScreenHooks.register('transactionSave', 'onboarding.capture-first-save', function (context) {
    context.metadata.onboardingFirstSave = (S.transactions || []).length === 0 && !(S.txMode === 'edit' && S.editingTxId)
  }, { phase:'before', priority:30 })

  MTScreenHooks.register('transactionSave', 'onboarding.first-save-nudge', function (context) {
    if (context.result !== true || !context.metadata.onboardingFirstSave || !(S.transactions || []).length) return
    if (!_obGet().firstTxNudgeSeen) {
      _obPatch({ firstTxNudgeSeen:true })
      setTimeout(function () {
        try {
          const calm = typeof document !== 'undefined' && document.documentElement?.classList?.contains('ui-v2') && globalThis.MTIcons
          toast(calm ? 'บันทึกรายการแรกแล้ว ดูสรุปได้ที่หน้ารายงาน' : 'บันทึกรายการแรกแล้ว 🎉 ดูสรุปได้ที่ Reports', 'success')
        } catch (_) {}
      }, 600)
    }
  }, { priority:60 })

  // ════════════════════════════════════════════════════════════
  // PRIORITY 3: Smart Empty State — Wallets Tab
  // Shows a welcome card with CTA when there are no wallets yet
  // ════════════════════════════════════════════════════════════

  MTScreenHooks.register('wallets', 'onboarding.empty-wallets', function () {
    if (_obDismissed()) return
    // The Calm Minimal wallets list has its own empty rows with an add action.
    if (document.documentElement?.classList?.contains('ui-v2')) return

    const hasWallet = (S.wallets || []).filter(w => !w.hiddenFromWalletList).length > 0
    if (hasWallet) return

    const content = document.getElementById('wallets-content')
    if (!content || content.querySelector('.ob-wallet-hint')) return

    const hint = document.createElement('div')
    hint.className = 'ob-wallet-hint'
    hint.style.cssText = 'text-align:center;padding:20px 16px;background:var(--card);border-radius:var(--radius,12px);border:1px solid var(--border);margin-bottom:12px'
    hint.innerHTML = `
      <div style="font-size:32px;margin-bottom:6px">👛</div>
      <div style="font-size:14px;font-weight:600;margin-bottom:4px;color:var(--text)">ยังไม่มีกระเป๋าเงิน</div>
      <div style="font-size:12px;color:var(--muted);margin-bottom:12px">เพิ่มบัญชีธนาคาร เงินสด หรือบัตรเครดิต</div>
      <button class="btn btn-primary btn-sm" style="width:auto" onclick="App.openWalletForm(null)">+ เพิ่มกระเป๋าแรก</button>
    `
    content.insertAdjacentElement('afterbegin', hint)
  }, { priority: 100 })

  // ════════════════════════════════════════════════════════════
  // PRIORITY 4: Smart Empty State — Reports Tab
  // Shows a one-line hint with CTA when there are no transactions
  // ════════════════════════════════════════════════════════════

  MTScreenHooks.register('reports', 'onboarding.empty-reports', function () {
    if (_obDismissed()) return
    if ((S.transactions || []).length > 0) return

    const content = document.getElementById('reports-content')
    if (!content || content.querySelector('.ob-reports-hint')) return

    const hint = document.createElement('div')
    hint.className = 'ob-reports-hint'
    hint.style.cssText = 'display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:8px;padding:14px 16px;background:var(--card);border-radius:var(--radius,12px);border:1px solid var(--border);margin-bottom:12px;font-size:13px;color:var(--muted)'
    const calmHead = document.documentElement.classList.contains('ui-v2') ? content.querySelector(':scope > .rpt-head') : null
    hint.innerHTML = calmHead
      ? `<span>รายงานจะแสดงทันทีหลังบันทึกรายการแรก</span>
      <button type="button" class="cm-btn sm" onclick="App.openAddTx()">บันทึกรายการ</button>`
      : `
      <span>📊 รายงานจะแสดงทันทีหลังบันทึกรายการแรก</span>
      <button class="btn btn-primary btn-sm" style="width:auto" onclick="App.openAddTx()">+ บันทึกรายการ</button>
    `
    if (calmHead) calmHead.insertAdjacentElement('afterend', hint)
    else content.insertAdjacentElement('afterbegin', hint)
  }, { priority: 100 })

  // ════════════════════════════════════════════════════════════
  // PRIORITY 5: More Tab — One-time Context Hint
  // Nudges user toward Recurring after first transaction exists
  // but no advanced features are set up yet. Dismissable.
  // ════════════════════════════════════════════════════════════

  App._dismissMoreHint = function () {
    _obPatch({ moreHintSeen: true })
    document.querySelector('.ob-more-hint')?.remove()
  }

  MTScreenHooks.register('more', 'onboarding.recurring-hint', function () {
    if (_obGet().moreHintSeen) return

    const hasTx        = (S.transactions || []).length > 0
    const hasRecurring = (S.recurring || []).length > 0
    const hasBudget    = ((S.budgets || []).length + (S.incomeBudgets || []).length) > 0
    if (!hasTx || hasRecurring || hasBudget) return

    const content = document.getElementById('more-content')
    if (!content || content.querySelector('.ob-more-hint')) return

    // Find "ควบคุมเงินเดือนนี้" section title to inject before it
    const secTitles  = content.querySelectorAll('.sec-title, .more-sec-label')
    const targetSec  = Array.from(secTitles).find(el => el.textContent.includes('ควบคุมเงินเดือนนี้'))
    if (!targetSec) return

    const hint = document.createElement('div')
    hint.className = 'ob-more-hint'
    if (document.documentElement?.classList?.contains('ui-v2') && window.MTIcons) {
      // Calm Minimal: info banner with a line glyph instead of the emoji hint.
      hint.className = 'ob-more-hint cm-banner info'
      hint.innerHTML = `${window.MTIcons.glyph('info', 20)}<span>มีรายการจ่ายซ้ำทุกเดือน? ตั้ง "รายการประจำ" ให้บันทึกเองอัตโนมัติ</span><button type="button" onclick="App._dismissMoreHint()" aria-label="ปิดคำแนะนำ">ปิด</button>`
      targetSec.insertAdjacentElement('beforebegin', hint)
      return
    }
    hint.style.cssText = 'display:flex;align-items:flex-start;gap:10px;background:var(--card);border-radius:var(--radius,12px);border:1px solid var(--border);padding:12px 14px;margin-bottom:8px'
    hint.innerHTML = `
      <span style="font-size:16px;margin-top:1px">💡</span>
      <span style="flex:1;font-size:13px;color:var(--muted)">มีรายการจ่ายซ้ำทุกเดือน? ตั้ง "รายการประจำ" ให้บันทึกเองอัตโนมัติ</span>
      <button class="btn-icon" style="font-size:13px;flex-shrink:0;padding:0 4px;line-height:1;color:var(--muted)" onclick="App._dismissMoreHint()" aria-label="ปิด">✕</button>
    `
    targetSec.insertAdjacentElement('beforebegin', hint)
  }, { priority: 200 })

  // ════════════════════════════════════════════════════════════
  // INITIAL PAINT
  // Join the boot render coordinator so the checklist and empty-state
  // hooks are present before the first screen is built.
  // ════════════════════════════════════════════════════════════
  try { App.requestRender('onboarding-ready') } catch (_) {}

})()
