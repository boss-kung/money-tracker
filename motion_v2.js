/* ============================================================================
   motion_v2.js — Calm Minimal motion components (docs/UI_DESIGN_SPEC.md §6.1)
   ----------------------------------------------------------------------------
   Small, shared motion pieces for the Calm UI. The ideas are adapted from
   Magic UI (https://github.com/magicuidesign/magicui, MIT licence) and HextaUI
   (https://github.com/preetsuthar17/hextaui, MIT licence); the code is
   written fresh for this vanilla-JS app: no React, no motion library.

   Rules (§6.1): one moving thing per screen at a time · play only when data
   changes or the user acts · no loops except "waiting" states · ≤ 400ms except
   celebrations · reduced motion = jump to the final state.

   Markup builders return strings (the app renders with innerHTML). DOM helpers
   take an element and are safe to call with null. Colours come from CSS tokens
   via the cm-* classes in ui_v2.css; nothing here hardcodes a colour.

   window.MTMotion = {
     reduced, toneFor,
     rollHtml, roll,                 // number flow: only changed digits spin
     countUp,                        // number ticker
     scrambleFrame, scramble,        // hyper text (reveal hidden money / recovery key)
     ringHtml,                       // circular progress
     confetti,                       // milestone burst
     firstTime,                      // true once per key: play a load effect once
     blurFade,                       // staggered blur-in of a list or section
     enter, leave,                   // animated list rows
     flowHtml, playFlow,             // animated beam between two tiles
     highlightHtml,                  // marker stroke behind one figure
     pblurHtml,                      // progressive blur edge
     rotateWords,                    // rotating example text over an input
     typeText,                       // typing animation for assistant answers
     themeReveal                     // circle reveal when the theme changes
   }
   ============================================================================ */
;(function (root) {
  'use strict'

  const doc = () => (root && root.document) || null
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  const clamp = (n, a, b) => Math.min(b, Math.max(a, n))

  function reduced () {
    try { return !!(root && root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches) } catch (_) { return false }
  }

  // Meter/ring tone by how full it is (§3 Meter): normal · near the limit · over.
  function toneFor (pct, opts) {
    const o = opts || {}
    const warn = o.warn == null ? 80 : o.warn
    if (o.done && pct >= 100) return 'income'
    if (pct > 100) return 'expense'
    if (pct >= warn) return 'amber'
    return o.base || 'primary'
  }

  /* ── Digit roll (NumberFlow) ───────────────────────────────────────────── */
  // Idea from HextaUI NumberFlow (MIT): only the digits that changed spin, the
  // rest stay still. Strings line up from the right, so units stay put. A digit
  // spins up when the value rises and down when it falls (wrapping 9→0 the
  // same way); a new leading digit grows in. Without `from` nothing moves.
  const ROLL_COL = '01234567890123456789'.split('').map(n => '<span>' + n + '</span>').join('')
  // The app writes negatives with U+2212 (−): read it as a minus sign so a
  // falling negative balance spins the right way.
  const digitsOf = (t) => Number(String(t).replace(/\u2212/g, '-').replace(/[^0-9.-]/g, '')) || 0
  function rollHtml (text, opts) {
    const o = opts || {}
    const to = Array.from(String(text == null ? '' : text))
    const fromStr = o.from == null ? null : String(o.from)
    const from = fromStr == null ? to : Array.from(fromStr)
    const up = fromStr == null || digitsOf(text) >= digitsOf(fromStr)
    const cells = to.map((ch, i) => {
      const old = from[from.length - to.length + i]
      if (!/[0-9]/.test(ch)) {
        const grow = old === undefined ? ' cm-roll-in' : ''
        return '<span class="cm-roll-ch' + grow + '" aria-hidden="true">' + (ch === ' ' ? '&nbsp;' : esc(ch)) + '</span>'
      }
      const d = +ch
      if (old === ch) return '<span class="cm-roll-ch" aria-hidden="true">' + ch + '</span>'
      const o0 = /[0-9]/.test(old || '') ? +old : 0
      // Column 0–9,0–9: rising moves down the column, falling moves up it.
      let a = o0, b = d
      if (up && d < o0) b = d + 10
      if (!up && d > o0) a = o0 + 10
      const grow = old === undefined ? ' cm-roll-in' : ''
      return '<span class="cm-roll-ch cm-roll-d' + grow + '" aria-hidden="true"><span class="cm-roll-col" style="--a:' + a + ';--b:' + b + '">' + ROLL_COL + '</span></span>'
    })
    return '<span class="cm-roll" role="text" aria-label="' + esc(o.label || to.join('')) + '">' + cells.join('') + '</span>'
  }

  // Spins el's text from `opts.from` (the figure it showed before) to `text`,
  // then restores plain text. With no `from`, or the same text, it just sets it.
  function roll (el, text, opts) {
    if (!el) return
    const o = opts || {}
    const t = text == null ? el.textContent.trim() : String(text)
    const from = o.from == null ? null : String(o.from).trim()
    clearTimeout(el._cmRollT)
    if (!t || t.includes('*') || !from || from.includes('*') || from === t || reduced()) { el.textContent = t; return }
    el.innerHTML = rollHtml(t, { ...o, from })
    el._cmRollT = setTimeout(() => { if (el.isConnected) el.textContent = t }, 700)
  }

  /* ── Number ticker ──────────────────────────────────────────────────────── */
  function countUp (el, from, to, opts) {
    if (!el) return
    const o = opts || {}
    const fmt = o.format || (n => Math.round(n).toLocaleString('en-US'))
    const dur = o.duration == null ? 900 : o.duration
    if (reduced() || dur <= 0 || from === to) { el.textContent = fmt(to); return }
    const raf = root.requestAnimationFrame || (fn => setTimeout(() => fn(Date.now()), 16))
    const now = () => (root.performance && root.performance.now ? root.performance.now() : Date.now())
    const t0 = now()
    const token = (el._cmTick = (el._cmTick || 0) + 1)
    const step = () => {
      if (token !== el._cmTick || !el.isConnected) return
      const p = clamp((now() - t0) / dur, 0, 1)
      const e = 1 - Math.pow(1 - p, 4)
      el.textContent = fmt(from + (to - from) * e)
      if (p < 1) raf(step)
    }
    raf(step)
  }

  /* ── Hyper text (scramble then settle, left to right) ───────────────────── */
  const POOL_DIGIT = '0123456789'
  const POOL_ALNUM = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  // progress 0..1 → string. Separators (, . - space ฿) never scramble.
  function scrambleFrame (text, progress, rand) {
    const r = rand || Math.random
    const chars = Array.from(String(text))
    const settled = Math.floor(clamp(progress, 0, 1) * chars.length)
    return chars.map((ch, i) => {
      if (i < settled) return ch
      if (/[0-9]/.test(ch)) return POOL_DIGIT[Math.floor(r() * 10)]
      if (/[A-Za-z]/.test(ch)) return POOL_ALNUM[Math.floor(r() * POOL_ALNUM.length)]
      return ch
    }).join('')
  }
  function scramble (el, text, opts) {
    if (!el) return
    const t = String(text)
    const dur = (opts && opts.duration) || 360
    clearInterval(el._cmScr)
    if (reduced()) { el.textContent = t; return }
    const t0 = Date.now()
    el.setAttribute('aria-label', t)
    el._cmScr = setInterval(() => {
      const p = (Date.now() - t0) / dur
      el.textContent = p >= 1 ? t : scrambleFrame(t, p)
      if (p >= 1) { clearInterval(el._cmScr); el.removeAttribute('aria-label') }
    }, 30)
  }

  /* ── Circular progress ──────────────────────────────────────────────────── */
  // size: outer px · stroke: px · tone: primary|amber|expense|income|muted · label: centre text
  function ringHtml (pct, opts) {
    const o = opts || {}
    const size = o.size || 44
    const stroke = o.stroke || (size >= 96 ? 12 : size >= 60 ? 6 : 4)
    const r = (size - stroke) / 2 - 0.5
    const c = 2 * Math.PI * r
    const p = clamp(Number(pct) || 0, 0, 100)
    const off = (c * (1 - p / 100)).toFixed(2)
    const tone = o.tone || toneFor(Number(pct) || 0)
    const cx = size / 2
    const label = o.label == null ? '' : '<span class="cm-ring-label">' + esc(o.label) + '</span>'
    return '<span class="cm-ring' + (o.animate === false ? ' still' : '') + ' tone-' + esc(tone) + '" style="--size:' + size + 'px" role="img" aria-label="' + esc(o.aria || (Math.round(Number(pct) || 0) + '%')) + '">' +
      '<svg viewBox="0 0 ' + size + ' ' + size + '" width="' + size + '" height="' + size + '" aria-hidden="true" focusable="false">' +
      '<circle class="cm-ring-track" cx="' + cx + '" cy="' + cx + '" r="' + r.toFixed(2) + '" stroke-width="' + stroke + '"/>' +
      '<circle class="cm-ring-fill" cx="' + cx + '" cy="' + cx + '" r="' + r.toFixed(2) + '" stroke-width="' + stroke + '" style="stroke-dasharray:' + c.toFixed(2) + ';stroke-dashoffset:' + off + ';--c:' + c.toFixed(2) + '"/>' +
      '</svg>' + label + '</span>'
  }

  /* ── Confetti ───────────────────────────────────────────────────────────── */
  // Milestones only (goal reached, last instalment, loan closed).
  function confetti (x, y, opts) {
    const d = doc()
    if (!d || !d.body || reduced()) return
    const n = (opts && opts.count) || 34
    const box = d.createElement('div')
    box.className = 'cm-confetti'
    box.setAttribute('aria-hidden', 'true')
    box.style.left = Math.round(x) + 'px'
    box.style.top = Math.round(y) + 'px'
    let html = ''
    for (let i = 0; i < n; i++) {
      const a = (-165 + Math.random() * 150) * Math.PI / 180
      const dist = 60 + Math.random() * 110
      const dx = Math.cos(a) * dist, dy = Math.sin(a) * dist
      html += '<i class="t' + (i % 4) + '" style="--dx:' + dx.toFixed(1) + 'px;--dy:' + dy.toFixed(1) + 'px;--dx2:' + (dx * 1.3).toFixed(1) + 'px;--dy2:' + (dy + 150 + Math.random() * 60).toFixed(1) + 'px;--r1:' + Math.round(Math.random() * 360) + 'deg;--r2:' + Math.round(360 + Math.random() * 540) + 'deg;--w:' + (5 + Math.round(Math.random() * 3)) + 'px;--h:' + (8 + Math.round(Math.random() * 5)) + 'px;animation-delay:' + Math.round(Math.random() * 90) + 'ms"></i>'
    }
    box.innerHTML = html
    d.body.appendChild(box)
    setTimeout(() => box.remove(), 1700)
  }
  function confettiAt (el) {
    if (!el || !el.getBoundingClientRect) return
    const r = el.getBoundingClientRect()
    confetti(r.left + r.width / 2, r.top + r.height / 2)
  }

  /* ── Blur fade ──────────────────────────────────────────────────────────── */
  // Staggers the children (or `selector` matches) of container. `once` keys a
  // first-visit-only effect (rule 4) for the life of the page.
  const played = new Set()
  // True the first time a key is seen in this page's life: a load effect
  // (ring draw, highlighter stroke) plays then and renders still after.
  function firstTime (key) {
    if (played.has('ft:' + key)) return false
    played.add('ft:' + key)
    return true
  }
  function blurFade (container, opts) {
    if (!container || reduced()) return
    const o = opts || {}
    if (o.once) { if (played.has(o.once)) return; played.add(o.once) }
    const items = o.selector ? container.querySelectorAll(o.selector) : container.children
    const stagger = o.stagger == null ? 45 : o.stagger
    const max = o.max == null ? 8 : o.max
    Array.from(items).forEach((el, i) => {
      el.classList.remove('cm-bf')
      void el.offsetWidth
      el.style.setProperty('--bf-d', (Math.min(i, max) * stagger) + 'ms')
      el.classList.add('cm-bf')
    })
  }

  /* ── Animated list ──────────────────────────────────────────────────────── */
  function animate (el, frames, ms) {
    return new Promise(resolve => {
      if (!el || reduced() || typeof el.animate !== 'function') { resolve(); return }
      const a = el.animate(frames, { duration: ms, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'both' })
      a.onfinish = () => resolve()
      a.oncancel = () => resolve()
    })
  }
  function enter (el) {
    if (!el) return Promise.resolve()
    const h = el.offsetHeight
    return animate(el, [
      { height: '0px', opacity: 0, transform: 'translateY(-10px) scale(.97)', overflow: 'hidden' },
      { height: h + 'px', opacity: 1, transform: 'none', overflow: 'hidden' }
    ], 450).then(() => { el.getAnimations && el.getAnimations().forEach(a => a.cancel()) })
  }
  // Resolves when the row is gone; the caller re-renders after that.
  function leave (el) {
    if (!el) return Promise.resolve()
    const h = el.offsetHeight
    return animate(el, [
      { height: h + 'px', opacity: 1, transform: 'none', overflow: 'hidden' },
      { height: '0px', opacity: 0, transform: 'translateX(28px)', overflow: 'hidden', paddingTop: '0px', paddingBottom: '0px', borderWidth: '0px' }
    ], 380)
  }

  /* ── Animated beam between two tiles ───────────────────────────────────── */
  // from/to: { tile: '<html from MTIcons.tile>', label } · amount: text
  function flowHtml (from, to, amount) {
    const side = (s, cls) => '<span class="cm-flow-end ' + cls + '">' + (s.tile || '') + '<span class="cm-flow-label">' + esc(s.label) + '</span></span>'
    return '<div class="cm-flow">' + side(from, 'from') +
      '<span class="cm-flow-line" aria-hidden="true"><svg viewBox="0 0 100 4" preserveAspectRatio="none" focusable="false"><path class="cm-flow-track" d="M0 2H100"/><path class="cm-flow-beam" d="M0 2H100" pathLength="460"/></svg></span>' +
      (amount ? '<span class="cm-flow-amount">' + esc(amount) + '</span>' : '') + side(to, 'to') + '</div>'
  }
  // Runs the beam once; resolves when it reaches the far end.
  function playFlow (flowEl) {
    return new Promise(resolve => {
      if (!flowEl || reduced()) { resolve(); return }
      flowEl.classList.remove('run'); void flowEl.offsetWidth
      flowEl.classList.add('run')
      setTimeout(resolve, 1000)
    })
  }

  /* ── Highlighter ────────────────────────────────────────────────────────── */
  function highlightHtml (text, opts) {
    return '<span class="cm-hl' + (opts && opts.animate === false ? ' still' : '') + '">' +
      '<svg aria-hidden="true" focusable="false" viewBox="0 0 100 20" preserveAspectRatio="none"><path d="M2 12C30 8 70 15 98 10" pathLength="100"/></svg>' +
      '<span>' + esc(text) + '</span></span>'
  }

  /* ── Progressive blur edge ─────────────────────────────────────────────── */
  function pblurHtml (edge) {
    return '<div class="cm-pblur ' + (edge === 'top' ? 'top' : 'bottom') + '" aria-hidden="true"><i></i><i></i><i></i><i></i></div>'
  }

  /* ── Word rotate over an input ─────────────────────────────────────────── */
  // overlay: an element positioned over the input · returns stop()
  function rotateWords (input, overlay, words, opts) {
    if (!input || !overlay || !words || !words.length) return () => {}
    const o = opts || {}
    const prefix = o.prefix || ''
    let i = 0, iv = null
    const show = () => {
      overlay.innerHTML = (prefix ? '<span class="cm-wr-prefix">' + esc(prefix) + '</span>' : '') + '<span class="cm-wr-word">' + esc(words[i % words.length]) + '</span>'
    }
    const visible = () => !input.value && d0() !== input
    const d0 = () => { const d = doc(); return d && d.activeElement }
    const sync = () => { overlay.hidden = !visible() }
    const start = () => {
      stop(); sync(); show()
      if (reduced()) return
      iv = setInterval(() => { if (!input.isConnected) { stop(); return } i++; if (visible()) show() }, o.interval || 2600)
    }
    const stop = () => { if (iv) clearInterval(iv); iv = null }
    input.addEventListener('focus', () => { stop(); sync() })
    input.addEventListener('input', sync)
    input.addEventListener('blur', () => { sync(); if (!input.value) start() })
    start()
    return stop
  }

  /* ── Typing animation ───────────────────────────────────────────────────── */
  // Grapheme-aware so Thai vowels and tone marks never show on their own.
  function graphemes (t) {
    try { if (typeof Intl !== 'undefined' && Intl.Segmenter) return Array.from(new Intl.Segmenter('th', { granularity: 'grapheme' }).segment(t), s => s.segment) } catch (_) {}
    return Array.from(t)
  }
  function typeText (el, text, opts) {
    return new Promise(resolve => {
      if (!el) { resolve(); return }
      const t = String(text)
      if (reduced()) { el.textContent = t; resolve(); return }
      const parts = graphemes(t)
      const ms = (opts && opts.ms) || 28
      let n = 0
      clearInterval(el._cmType)
      el.classList.add('cm-typing')
      el.textContent = ''
      el._cmType = setInterval(() => {
        n = Math.min(parts.length, n + 2)
        el.textContent = parts.slice(0, n).join('')
        if (n >= parts.length || !el.isConnected) { clearInterval(el._cmType); el.classList.remove('cm-typing'); resolve() }
      }, ms)
    })
  }

  /* ── Theme circle reveal ───────────────────────────────────────────────── */
  // apply() switches the theme; x/y are the tap point in viewport px.
  function themeReveal (x, y, apply) {
    const d = doc()
    if (!d || reduced() || typeof d.startViewTransition !== 'function') { apply(); return }
    const de = d.documentElement
    const r = Math.hypot(Math.max(x, (root.innerWidth || 0) - x), Math.max(y, (root.innerHeight || 0) - y))
    const vt = d.startViewTransition(() => apply())
    if (!vt || !vt.ready) return
    vt.ready.then(() => {
      const opts = { duration: 600, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'both' }
      // Keep the old snapshot opaque underneath while the new theme grows from the tap point.
      de.animate({ opacity: [1, 1] }, Object.assign({}, opts, { pseudoElement: '::view-transition-old(root)' }))
      de.animate({ clipPath: ['circle(0px at ' + x + 'px ' + y + 'px)', 'circle(' + Math.ceil(r) + 'px at ' + x + 'px ' + y + 'px)'] },
        Object.assign({}, opts, { pseudoElement: '::view-transition-new(root)' }))
    }).catch(() => {})
  }

  const api = Object.freeze({
    reduced, toneFor, rollHtml, roll, countUp, scrambleFrame, scramble, ringHtml,
    confetti, confettiAt, firstTime, blurFade, enter, leave, flowHtml, playFlow, highlightHtml,
    pblurHtml, rotateWords, graphemes, typeText, themeReveal
  })

  if (root) root.MTMotion = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
