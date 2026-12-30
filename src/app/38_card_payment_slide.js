/* ============================================================
   Card payment slide (docs/UI_DESIGN_SPEC.md §4.4)
   Drag the knob past the mark (72%) to pay: the track floods with ink,
   the knob spins while the payment is saved, then turns into a check on
   --income before the sheet closes. Enter/Space on the knob and the
   ยืนยันด้วยปุ่มแทน button pay without dragging. A refused payment (a field
   error from App.saveCCPay) slides the knob back.
   ============================================================ */
;(function ccPaySlide(){
  const MARK = 0.72
  const FLOOD_MS = 320
  const BUSY_MS = 450
  const PAID_MS = 900
  const el = () => document.getElementById('cc-pay-slide')
  const reduced = () => !!window.MTMotion?.reduced?.()
  let pending = false

  function geometry(slide) {
    const knob = slide.querySelector('.cc-pay-slide-knob')
    const pad = 6
    const max = Math.max(1, slide.clientWidth - pad * 2 - knob.offsetWidth)
    return { knob, pad, max }
  }
  function setX(slide, x, max) {
    slide.style.setProperty('--x', `${Math.round(x)}px`)
    slide.style.setProperty('--p', Math.max(0, Math.min(1, x / max)).toFixed(3))
  }

  App._syncCCPaySlide = function(cashAmount) {
    const slide = el()
    if (!slide || slide.dataset.state !== 'idle') return
    const amount = typeof moneyFmt === 'function' ? moneyFmt(cashAmount || 0) : Calc.fmt(cashAmount || 0)
    slide.dataset.amount = cashAmount > 0 ? amount : ''
    const label = slide.querySelector('.cc-pay-slide-label')
    if (label) label.textContent = cashAmount > 0 ? `เลื่อนเพื่อชำระ ${amount}` : 'ใส่ยอดที่ชำระ'
    const knob = slide.querySelector('.cc-pay-slide-knob')
    if (knob) knob.setAttribute('aria-label', `ชำระ ${amount}: เลื่อนไปทางขวา หรือกด Enter เพื่อยืนยัน`)
  }

  function reset(slide) {
    slide.dataset.state = 'idle'
    setX(slide, 0, 1)
    App.updateCCPayPreview?.()
  }

  function complete(slide) {
    if (slide.dataset.state !== 'idle') return
    const { max } = geometry(slide)
    setX(slide, max, max)
    slide.dataset.state = 'flood'
    const label = slide.querySelector('.cc-pay-slide-label')
    if (label) label.textContent = 'กำลังบันทึก'
    setTimeout(() => {
      if (!slide.isConnected) return
      slide.dataset.state = 'busy'
      setTimeout(() => {
        if (!slide.isConnected) return
        pending = true
        try { App.saveCCPay() } finally { pending = false }
        // Still busy: the payment was refused with a field error, so let the user fix it.
        if (slide.isConnected && slide.dataset.state === 'busy') reset(slide)
      }, reduced() ? 0 : BUSY_MS)
    }, reduced() ? 0 : FLOOD_MS)
  }

  App._ccPayPaidThenClose = function() {
    const slide = el()
    if (!pending || !slide) return false
    slide.dataset.state = 'paid'
    const label = slide.querySelector('.cc-pay-slide-label')
    const done = `ชำระแล้ว ${slide.dataset.amount || ''}`.trim()
    if (label) label.textContent = done
    const knob = slide.querySelector('.cc-pay-slide-knob')
    knob?.setAttribute('aria-label', done)
    setTimeout(() => App.closeOverlay('overlay-cc-pay'), reduced() ? 300 : PAID_MS)
    return true
  }

  App._bindCCPaySlide = function() {
    const slide = el()
    if (!slide || slide.dataset.bound) return
    slide.dataset.bound = '1'
    const knob = slide.querySelector('.cc-pay-slide-knob')
    let drag = null
    knob.addEventListener('pointerdown', e => {
      if (slide.dataset.state !== 'idle' || (e.pointerType === 'mouse' && e.button !== 0)) return
      const { max } = geometry(slide)
      drag = { x0: e.clientX, max, x: 0, moved: 0, past: false }
      knob.setPointerCapture?.(e.pointerId)
      slide.classList.add('is-dragging')
    })
    knob.addEventListener('pointermove', e => {
      if (!drag) return
      const x = Math.max(0, Math.min(drag.max, e.clientX - drag.x0))
      drag.x = x
      drag.moved = Math.max(drag.moved, Math.abs(e.clientX - drag.x0))
      setX(slide, x, drag.max)
      const past = x >= drag.max * MARK
      if (past !== drag.past) {
        drag.past = past
        slide.classList.toggle('is-past', past)
        if (past) { window.MTSound?.play('tick'); try { navigator.vibrate?.(10) } catch (_) {} }
      }
    })
    const end = () => {
      if (!drag) return
      const d = drag
      drag = null
      slide.classList.remove('is-dragging', 'is-past')
      slide.dataset.moved = d.moved > 4 ? '1' : ''
      if (d.past) complete(slide)
      else setX(slide, 0, d.max)
    }
    knob.addEventListener('pointerup', end)
    knob.addEventListener('pointercancel', end)
    knob.addEventListener('click', e => {
      if (slide.dataset.state !== 'idle') return
      if (slide.dataset.moved) { slide.dataset.moved = ''; return }
      // Enter / Space (no pointer) pays; a tap only hints at the slide.
      if (e.detail === 0) { complete(slide); return }
      slide.classList.remove('is-nudge')
      void slide.offsetWidth
      slide.classList.add('is-nudge')
    })
    slide.addEventListener('animationend', () => slide.classList.remove('is-nudge'))
  }
})()

