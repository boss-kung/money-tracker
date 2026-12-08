/* ============================================================================
   Calm Minimal — feedback sounds (docs/UI_DESIGN_SPEC.md §4.10, §6.1)
   Short Web Audio tones, made on the fly (no audio files). Off by default;
   Settings › เสียงตอบสนอง turns them on and picks เบา / กลาง / ดัง.
   - paid: a bill or card payment is done.
   - till: income is saved, a statement import finishes.
   - tick: a segmented control switches (more places call it as they come).
   S.settings.sounds = { on: boolean, level: 'low' | 'mid' | 'high' }.
   window.MTSound = { play, prefs, LEVELS, SOUNDS, names }
   ============================================================================ */
;(function (root) {
  'use strict'

  const LEVELS = { low: 0.35, mid: 0.7, high: 1 }
  const LEVEL_LABELS = { low: 'เบา', mid: 'กลาง', high: 'ดัง' }
  // [frequency Hz, start s, length s, wave, peak gain]
  const SOUNDS = {
    paid: [[880, 0, 0.18, 'sine', 0.22], [1318.5, 0.09, 0.32, 'sine', 0.2]],
    till: [[2093, 0, 0.06, 'square', 0.05], [1568, 0.05, 0.4, 'triangle', 0.2], [2349, 0.05, 0.4, 'sine', 0.08]],
    tick: [[1900, 0, 0.03, 'triangle', 0.16]]
  }
  const names = Object.keys(SOUNDS)

  // Reads the saved choice; anything missing or unknown means off / กลาง.
  function prefsOf (settings) {
    const s = settings && typeof settings.sounds === 'object' && settings.sounds ? settings.sounds : {}
    return { on: s.on === true, level: Object.prototype.hasOwnProperty.call(LEVELS, s.level) ? s.level : 'mid' }
  }
  const prefs = () => prefsOf(root.App?._getState?.()?.settings)

  let ctx = null
  let lastTick = 0
  function audio () {
    if (!ctx) {
      const A = root.AudioContext || root.webkitAudioContext
      if (!A) return null
      try { ctx = new A() } catch (_) { return null }
    }
    return ctx
  }

  /**
   * Play a sound. Silent unless sounds are on, except with { preview: true }
   * (the play buttons in Settings). { level } overrides the saved level.
   * Returns true when it was scheduled.
   */
  function play (name, opts = {}) {
    const notes = SOUNDS[name]
    if (!notes) return false
    const p = prefs()
    if (!opts.preview && !p.on) return false
    // No "saved" sound right after a failed save (app_v2.js persist).
    if (!opts.preview && globalThis.__MT_PERSIST_FAILED_TICK === true) return false
    if (name === 'tick') {
      const now = Date.now()
      if (now - lastTick < 40) return false
      lastTick = now
    }
    const c = audio()
    if (!c) return false
    const k = LEVELS[opts.level] ?? LEVELS[p.level]
    // iOS starts the context suspended: schedule the notes once it has
    // resumed, or the first sound is cut off (P3-5).
    if (c.state === 'suspended' && typeof c.resume === 'function') {
      try {
        const resumed = c.resume()
        if (resumed && typeof resumed.then === 'function') {
          resumed.then(() => schedule(c, notes, k), () => {})
          return true
        }
      } catch (_) { return false }
    }
    return schedule(c, notes, k)
  }

  function schedule (c, notes, k) {
    try {
      for (const [f, at, dur, type, g] of notes) {
        const o = c.createOscillator()
        const a = c.createGain()
        const t = c.currentTime + at
        o.type = type
        o.frequency.setValueAtTime(f, t)
        a.gain.setValueAtTime(0.0001, t)
        a.gain.exponentialRampToValueAtTime(Math.max(0.0002, g * k), t + 0.006)
        a.gain.exponentialRampToValueAtTime(0.0001, t + dur)
        o.connect(a).connect(c.destination)
        o.start(t)
        o.stop(t + dur + 0.02)
      }
    } catch (_) { return false }
    return true
  }

  // A segmented control (cm-seg) ticks when it switches.
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('click', e => {
      const btn = e.target?.closest?.('.cm-seg button')
      if (btn && !btn.disabled && !btn.classList.contains('on') && !btn.classList.contains('active') && btn.getAttribute('aria-pressed') !== 'true') play('tick')
    }, true)
  }

  const api = { play, prefs, prefsOf, LEVELS, LEVEL_LABELS, SOUNDS, names }
  root.MTSound = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
