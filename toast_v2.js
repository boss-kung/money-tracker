/* ============================================================================
   Calm Minimal — shared toast (docs/UI_DESIGN_SPEC.md §3 Toast, §6.1)
   One stack above the bottom nav for every message the app shows:
   - toast(msg, type) and App.showToast go through MTToast.show.
   - App._withUndo goes through MTToast.undo: "เลิกทำ" with a 5s ring.
   - MTToast.promise shows "กำลัง…" with a spinner, then a drawn check (with
     undo when given) or an error with "ลองใหม่".
   The stack: the newest toast is in front, up to two peek behind it. Swipe
   up/down or the swap button moves to the next one; swipe sideways or the
   close button dismisses the front one. A toast leaves by itself after 6s,
   but not while a finger or pointer is on it, nor for 3s after you touched it.
   Text is always set with textContent. Colours come from ui_v2.css tokens.
   Ideas from Sonner (MIT) and the bencho stack mockup.
   ============================================================================ */
;(function (root) {
  'use strict'

  const LIFE = 6000
  const UNDO = 5000
  const IDLE = 3000
  const MAX = 3
  const TICK = 100

  // ── Pure helpers (unit tested) ─────────────────────────────────────────
  const clean = value => {
    const text = String(value ?? '')
    // The tone circle carries the meaning, so emoji in a message (literal or a
    // category icon from data) is dropped (docs/EMOJI_ICON_MIGRATION.md).
    return text.replace(/\p{Extended_Pictographic}️?\s*/gu, '').replace(/\s{2,}/g, ' ').trim() || text
  }
  const toneOf = type => {
    if (type === 'success' || type === 'ok') return 'ok'
    if (type === 'error') return 'error'
    if (type === 'warn' || type === 'warning') return 'warn'
    if (type === 'loading') return 'loading'
    return 'info'
  }
  // Where the k-th toast of n sits: lifted 10px per step, a little smaller and
  // fainter; the fourth and later are hidden behind.
  const stackPose = (k, n) => ({
    y: k ? -k * 10 : 0,
    scale: Math.round((1 - k * 0.05) * 100) / 100,
    opacity: k >= MAX ? 0 : Math.round((1 - k * 0.12) * 100) / 100,
    front: k === 0,
    hidden: k >= MAX || k >= n
  })
  // Which axis a drag follows once it has moved 8px.
  const dragAxis = (dx, dy) => Math.hypot(dx, dy) > 8 ? (Math.abs(dx) > Math.abs(dy) ? 'x' : 'y') : null
  // What letting go does: fling away sideways past 90px, cycle past 36px.
  const swipeOutcome = (axis, dx, dy) => {
    if (axis === 'x' && Math.abs(dx) > 90) return dx > 0 ? 'dismiss-right' : 'dismiss-left'
    if (axis === 'y' && dy < -36) return 'next'
    if (axis === 'y' && dy > 36) return 'prev'
    return null
  }
  const cycle = (order, step) => {
    const o = order.slice()
    if (o.length < 2) return o
    if (step > 0) o.push(o.shift())
    else o.unshift(o.pop())
    return o
  }
  const paused = (state, now) => !!(state.down || state.hover || state.hidden || (now - (state.touchedAt || 0)) < IDLE)

  const api = { LIFE, UNDO, IDLE, MAX, clean, toneOf, stackPose, dragAxis, swipeOutcome, cycle, paused }

  if (typeof document === 'undefined') {
    if (typeof module !== 'undefined' && module.exports) module.exports = api
    return
  }

  // ── DOM ────────────────────────────────────────────────────────────────
  const reduced = () => !!root.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  const glyph = (name, px) => root.MTIcons?.glyph?.(name, px) || ''
  const SPIN = '<svg class="cm-toast-spin" viewBox="0 0 28 28" width="28" height="28" aria-hidden="true"><circle cx="14" cy="14" r="11" fill="none" stroke="currentColor" stroke-opacity=".25" stroke-width="2.5"/><circle class="cm-toast-spin-arc" cx="14" cy="14" r="11" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-dasharray="20 70"/></svg>'
  const CHECK = '<svg class="cm-toast-check" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M5.5 12.5l4 4 9-9.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" pathLength="24" stroke-dasharray="24"/></svg>'
  const RING = '<svg class="cm-toast-ring" viewBox="0 0 18 18" width="18" height="18" aria-hidden="true"><circle cx="9" cy="9" r="7" fill="none" stroke="currentColor" stroke-opacity=".3" stroke-width="2"/><circle class="cm-toast-ring-fill" cx="9" cy="9" r="7" fill="none" stroke="currentColor" stroke-width="2" pathLength="44" stroke-dasharray="44" transform="rotate(-90 9 9)"/></svg>'
  const icon = tone => tone === 'loading' ? SPIN
    : `<span class="cm-toast-dot">${tone === 'ok' ? CHECK : glyph(tone === 'error' ? 'x' : tone === 'warn' ? 'warn' : 'info', 16)}</span>`

  let seq = 0
  const items = new Map()
  let order = []
  const state = { down: false, hover: false, hidden: false, touchedAt: 0 }
  let ticker = 0
  let drag = null
  let last = { key: '', at: 0 }

  const host = () => document.getElementById('toast-container')
  const lockOpen = () => !!document.querySelector?.('#mt-app-lock.open:not(.unlocked):not(.unlocking)')
  const touch = () => { state.touchedAt = Date.now() }

  function startTicker () {
    if (ticker) return
    let prev = Date.now()
    ticker = setInterval(() => {
      const now = Date.now()
      const dt = now - prev
      prev = now
      if (!order.length) { clearInterval(ticker); ticker = 0; return }
      const hold = paused(state, now)
      host()?.classList.toggle('is-paused', hold)
      if (hold) return
      for (const id of order.slice()) {
        const it = items.get(id)
        if (!it || !Number.isFinite(it.left)) continue
        it.left -= dt
        if (it.left <= 0) remove(id, 'expire')
        else paintBar(it)
      }
    }, TICK)
  }

  function paintBar (it) {
    const bar = it.el.querySelector('.cm-toast-bar')
    if (bar) bar.style.setProperty('--left', String(Math.max(0, it.left / it.life)))
  }

  // A tall sheet puts its title, save and close buttons where a top toast sits.
  // Then the toast goes just below that header instead of over it.
  function headerDrop (c, height) {
    if (!c.classList?.contains?.('cm-toast-top') || !document.querySelectorAll || typeof getComputedStyle !== 'function') return 0
    const head = [...document.querySelectorAll('.overlay.open:not(.mt-closing) .sheet-header')].pop()?.getBoundingClientRect?.()
    const bottom = parseFloat(getComputedStyle(c).top)
    if (!head?.height || !Number.isFinite(bottom)) return 0
    const top = bottom - height
    return head.top < bottom && head.bottom > top ? Math.round(head.bottom + 8 - top) : 0
  }

  function layout () {
    const n = order.length
    // Toasts behind the front one take its height, so only their edge peeks out.
    const front = items.get(order[0])
    const c = host()
    if (c && front) {
      // Behind toasts are held at --front-h: measure it as the front one.
      front.el.classList.add('is-front')
      c.style.setProperty('--front-h', front.el.offsetHeight + 'px')
      c.style.setProperty('--toast-drop', headerDrop(c, front.el.offsetHeight) + 'px')
    }
    order.forEach((id, k) => {
      const it = items.get(id)
      if (!it) return
      const pose = stackPose(k, n)
      const el = it.el
      el.style.setProperty('--ty', pose.y + 'px')
      el.style.setProperty('--sc', String(pose.scale))
      el.style.setProperty('--op', String(pose.opacity))
      el.style.zIndex = String(20 - k)
      el.classList.toggle('is-front', pose.front)
      el.setAttribute('aria-hidden', pose.front ? 'false' : 'true')
      el.inert = !pose.front
      const swap = el.querySelector('.cm-toast-swap')
      if (swap) {
        swap.hidden = n < 2
        swap.setAttribute('aria-label', `ข้อความถัดไป (${k + 1} จาก ${n})`)
      }
    })
  }

  function render (it) {
    const el = it.el
    const tone = it.tone
    el.className = `toast cm-toast tone-${tone}${tone === 'ok' ? ' ok' : tone === 'error' ? ' error' : ''}${it.undo ? ' has-undo' : ''}`
    el.setAttribute('role', tone === 'error' ? 'alert' : 'status')
    el.dataset.msg = it.raw
    el.innerHTML = `<span class="cm-toast-ic">${icon(tone)}</span>` +
      '<div class="cm-toast-body"><span class="cm-toast-title"></span><small hidden></small></div>' +
      (it.action ? `<button type="button" class="cm-toast-action">${it.undo ? RING : ''}<span></span></button>` : '') +
      `<button type="button" class="cm-toast-swap" hidden>${glyph('swap', 20)}</button>` +
      (tone === 'loading' ? '' : `<button type="button" class="cm-toast-close" aria-label="ปิดข้อความนี้">${glyph('x', 16)}</button>`) +
      (Number.isFinite(it.life) && !it.undo ? '<span class="cm-toast-bar" aria-hidden="true"></span>' : '')
    el.querySelector('.cm-toast-title').textContent = it.text
    const small = el.querySelector('small')
    if (it.sub) { small.textContent = it.sub; small.hidden = false; el.classList.add('has-sub') }
    if (it.action) {
      const btn = el.querySelector('.cm-toast-action')
      btn.querySelector('span').textContent = it.action.label
      btn.setAttribute('aria-label', `${it.action.label} ${it.text}`)
      btn.addEventListener('click', () => {
        touch()
        const run = it.action.run
        if (it.action.keep) { run?.(it.handle); return }
        remove(it.id, 'action')
        run?.(it.handle)
      })
      if (it.undo) btn.style.setProperty('--undo-ms', it.life + 'ms')
    }
    el.querySelector('.cm-toast-swap').addEventListener('click', () => { touch(); order = cycle(order, 1); layout() })
    el.querySelector('.cm-toast-close')?.addEventListener('click', () => { touch(); remove(it.id, 'close', 1) })
    paintBar(it)
  }

  function remove (id, reason = 'dismiss', fling = 0) {
    const it = items.get(id)
    if (!it || it.gone) return
    it.gone = true
    items.delete(id)
    order = order.filter(x => x !== id)
    const el = it.el
    el.inert = true
    el.style.zIndex = '30'
    if (fling) { el.style.setProperty('--tx', (fling * 460) + 'px'); el.style.setProperty('--rot', (fling * 6) + 'deg'); el.classList.add('is-flung') }
    else el.classList.add('mt-hiding')
    setTimeout(() => el.remove(), reduced() ? 0 : 320)
    layout()
    try { it.onDone?.(reason, it.handle) } catch (err) { console.error(err) }
  }

  function bindHost (c) {
    if (c._mtToastBound) return
    c._mtToastBound = true
    c.classList.add('cm-toast-stack')
    c.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') state.hover = true })
    c.addEventListener('pointerleave', () => { state.hover = false })
    c.addEventListener('pointerdown', e => {
      const front = items.get(order[0])
      if (!front || !front.el.contains(e.target) || e.target.closest('button')) return
      drag = { x: e.clientX, y: e.clientY, dx: 0, dy: 0, axis: null, id: front.id }
      state.down = true
      touch()
      try { front.el.setPointerCapture?.(e.pointerId) } catch (_) {}
      c.classList.add('is-dragging')
    })
    c.addEventListener('pointermove', e => {
      if (!drag) return
      drag.dx = e.clientX - drag.x
      drag.dy = e.clientY - drag.y
      drag.axis = drag.axis || dragAxis(drag.dx, drag.dy)
      const front = items.get(drag.id)
      if (!front) return
      if (drag.axis === 'x') {
        front.el.style.setProperty('--tx', drag.dx + 'px')
        front.el.style.setProperty('--rot', (drag.dx / 40) + 'deg')
        front.el.style.setProperty('--op', String(Math.max(0.2, 1 - Math.abs(drag.dx) / 260)))
      } else if (drag.axis === 'y') {
        front.el.style.setProperty('--ty', (drag.dy * 0.6) + 'px')
      }
    })
    const up = () => {
      if (!drag) return
      const d = drag
      drag = null
      state.down = false
      touch()
      c.classList.remove('is-dragging')
      const front = items.get(d.id)
      const out = swipeOutcome(d.axis, d.dx, d.dy)
      if (out === 'dismiss-right' || out === 'dismiss-left') return remove(d.id, 'close', out === 'dismiss-right' ? 1 : -1)
      if (front) { front.el.style.removeProperty('--tx'); front.el.style.removeProperty('--rot') }
      if (out) order = cycle(order, out === 'next' ? 1 : -1)
      layout()
    }
    c.addEventListener('pointerup', up)
    c.addEventListener('pointercancel', up)
  }

  if (typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', () => { state.hidden = document.visibilityState === 'hidden' })
  }

  /**
   * Show a toast. opts: { type, sub, action: { label, run, keep }, life, onDone }
   * Returns a handle { id, el, update(patch), dismiss() } or null without a host.
   */
  function show (msg, opts = {}) {
    if (typeof opts === 'string') opts = { type: opts }
    const c = host()
    const raw = String(msg ?? '')
    const type = opts.type || 'info'
    // A save just failed in this task (app_v2.js persist): its error toast is
    // the answer, so a success toast from the same handler is dropped.
    if (toneOf(type) === 'ok' && globalThis.__MT_PERSIST_FAILED_TICK === true) return null
    if (!c) { console[type === 'error' ? 'error' : 'log'](raw); return null }
    // Behind the app lock a message could show an amount and cover the PIN
    // keys. Only the lock's own messages are shown, at the top.
    const locked = lockOpen()
    if (locked && !opts.lock) { opts.onDone?.('lock', null); return null }
    bindHost(c)
    c.classList?.toggle('cm-toast-top', locked || !!document.querySelector?.('.overlay.open:not(.mt-closing), .v23-confirm-overlay, #mt-action-sheet, .cm-rk-layer.is-sheet'))
    const now = Date.now()
    const key = type + '|' + raw
    if (!opts.action && !opts.force) {
      const dupe = [...items.values()].some(it => it.key === key)
      if (dupe || (last.key === key && now - last.at < 1200)) return null
    }
    last = { key, at: now }
    const id = ++seq
    const el = document.createElement('div')
    const tone = toneOf(type)
    const life = opts.life ?? (tone === 'loading' ? Infinity : LIFE)
    const it = { id, el, key, raw, type, tone, text: clean(raw), sub: opts.sub ? clean(opts.sub) : '', action: opts.action || null, undo: !!opts.undo, life, left: life, onDone: opts.onDone }
    it.handle = {
      id, el,
      update: patch => update(id, patch),
      dismiss: (reason = 'dismiss') => remove(id, reason)
    }
    items.set(id, it)
    order.unshift(id)
    render(it)
    el.classList.add('is-entering')
    c.appendChild(el)
    // Older toasts beyond what the stack can show leave quietly.
    order.slice(MAX + 2).forEach(old => remove(old, 'overflow'))
    layout()
    requestAnimationFrame?.(() => requestAnimationFrame(() => el.classList.remove('is-entering')))
    startTicker()
    return it.handle
  }

  function update (id, patch = {}) {
    const it = items.get(id)
    if (!it) return null
    if (patch.type) { it.type = patch.type; it.tone = toneOf(patch.type) }
    if ('text' in patch) { it.raw = String(patch.text ?? ''); it.text = clean(it.raw) }
    if ('sub' in patch) it.sub = patch.sub ? clean(patch.sub) : ''
    if ('action' in patch) it.action = patch.action || null
    if ('undo' in patch) it.undo = !!patch.undo
    if ('onDone' in patch) it.onDone = patch.onDone
    if ('life' in patch || patch.type) { it.life = patch.life ?? (it.tone === 'loading' ? Infinity : LIFE); it.left = it.life }
    it.key = it.type + '|' + it.raw
    render(it)
    it.el.classList.add('is-swapped')
    layout()
    // Bring an updated toast to the front so its new state is seen.
    if (order[0] !== id) { order = [id].concat(order.filter(x => x !== id)); layout() }
    return it.handle
  }

  /** "label" with เลิกทำ and a 5s ring. onUndo runs on the button; onCommit on anything else. */
  function undo (label, { onUndo, onCommit, sub, life = UNDO } = {}) {
    return show(label, {
      type: 'success', sub, life, undo: true, force: true,
      action: { label: 'เลิกทำ', run: () => onUndo?.() },
      onDone: reason => { if (reason !== 'action') onCommit?.(reason) }
    })
  }

  /**
   * Run a task with a loading toast that turns into a check or an error.
   * task: a Promise, or a function returning a value or a Promise (then the
   * error state offers "ลองใหม่"). msgs: { loading, success, error, sub, undo }
   * success/error/sub may be functions of the result or error. undo(result)
   * adds เลิกทำ with the 5s ring.
   */
  function promise (task, msgs = {}) {
    const run = () => typeof task === 'function' ? task() : task
    const text = (v, arg, fallback) => typeof v === 'function' ? v(arg) : (v ?? fallback)
    const h = show(msgs.loading || 'กำลังบันทึก…', { type: 'loading', sub: msgs.sub && typeof msgs.sub !== 'function' ? msgs.sub : '', force: true })
    const attempt = () => Promise.resolve().then(run).then(result => {
      if (h) {
        const patch = { type: 'success', text: text(msgs.success, result, 'บันทึกแล้ว'), sub: text(msgs.sub, result, '') }
        if (typeof msgs.undo === 'function') Object.assign(patch, { undo: true, life: UNDO, action: { label: 'เลิกทำ', run: () => msgs.undo(result) } })
        else Object.assign(patch, { undo: false, action: null })
        update(h.id, patch)
      }
      return result
    }, err => {
      if (h) {
        update(h.id, {
          type: 'error',
          text: text(msgs.error, err, 'ทำไม่สำเร็จ'),
          sub: text(msgs.errorSub, err, ''),
          undo: false,
          life: Infinity,
          action: typeof task === 'function' ? { label: 'ลองใหม่', keep: true, run: () => { update(h.id, { type: 'loading', text: msgs.loading || 'กำลังบันทึก…', action: null, sub: '' }); attempt().catch(() => {}) } } : null
        })
      }
      throw err
    })
    return attempt()
  }

  function clear () { for (const id of order.slice()) remove(id, 'clear') }

  root.MTToast = Object.assign({ show, update, undo, promise, clear }, api)
  if (typeof module !== 'undefined' && module.exports) module.exports = root.MTToast
})(typeof window !== 'undefined' ? window : globalThis)
