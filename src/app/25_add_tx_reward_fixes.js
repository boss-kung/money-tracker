/* ============================================================
   Add-Tx / Reward Selection / Recurring-Lite
   Late-stage transaction form fixes, reward toggles, recurring UX
   ============================================================ */

/* ============================================================
   Add-tx reward / recurring hotfixes
   Reward flags, recurring defaults, keyboard/focus stability
   ============================================================ */
;(function(){
  // ── Shared helpers ────────────────────────────────────────────────────────
  // ── Data migration: pointPerBahtEvery → bahtPerPoint ───────
  ;(function migratePointPerBaht() {
    const benefits = S.ccBenefits || {}
    let changed = false
    Object.keys(benefits).forEach(id => {
      const p = benefits[id]?.points || {}
      if (p.pointPerBahtEvery > 0 && !p.bahtPerPoint) {
        p.bahtPerPoint = p.pointPerBahtEvery
        changed = true
      }
      delete p.pointPerBahtEvery
    })
    if (changed) { try { persist() } catch(_){} }
  })()

  // ── Reward flags now live directly in cleanTxFromDraft ─────

  // ── Focused field scroll assistance ────────────────────────
  window.visualViewport?.addEventListener('resize', () => {
    const el = document.activeElement
    if (!el || !el.matches?.('input, textarea, select')) return
    requestAnimationFrame(() => {
      el.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
    })
  }, { passive: true })
})();

