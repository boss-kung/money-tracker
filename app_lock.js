/* ============================================================
   Money Tracker App Lock
   Local-first PIN gate for PWA privacy.
   ============================================================ */
;(function () {
  'use strict'

  const CONFIG_KEY = 'mt_app_lock'
  const SESSION_KEY = 'mt_app_lock_session'
  const ITERATIONS = 210000
  const MIN_PIN_LENGTH = 6
  const MAX_PIN_LENGTH = 12
  const encoder = new TextEncoder()

  let appStarted = false
  let bootCallback = null
  let unlocked = false
  let enteredPin = ''
  let mode = 'idle'
  let overlayCloseTimer = null
  let biometricAutoInFlight = false
  let biometricAutoLastAt = 0
  // Calm Minimal (spec §4.9): two-step keypad setup + lockout countdown
  let setupStep = 1
  let setupFirst = ''
  let setupKind = 'new'
  let calmVerifying = false
  let lockoutTimer = null
  // Forgot PIN (spec §4.9): null | { phase: 'ask' | 'verifying' | 'mismatch' | 'error', other }
  const RESET_KEY = 'mt_app_lock_reset'
  const RESET_TTL_MS = 15 * 60 * 1000
  const RESET_VERIFIED_MS = 5 * 60 * 1000
  let resetState = null
  let resetVerifiedAt = 0
  let resetFailsafe = null

  function now() { return Date.now() }
  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]))
  }
  function notify(msg, type = 'info') {
    try {
      if (typeof toast === 'function') toast(msg, type)
      else console[type === 'error' ? 'error' : 'log'](msg)
    } catch (_) {}
  }
  function hasWebCrypto() {
    return !!(window.crypto?.subtle && window.crypto?.getRandomValues)
  }
  function bytesToBase64(bytes) {
    let binary = ''
    new Uint8Array(bytes).forEach(b => { binary += String.fromCharCode(b) })
    return btoa(binary)
  }
  function base64ToBytes(value) {
    const binary = atob(String(value || ''))
    const out = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
    return out
  }
  function randomBytes(length = 32) {
    const bytes = new Uint8Array(length)
    crypto.getRandomValues(bytes)
    return bytes
  }
  function hasWebAuthn() {
    return !!(
      window.isSecureContext &&
      window.PublicKeyCredential &&
      navigator.credentials?.create &&
      navigator.credentials?.get
    )
  }
  async function hasPlatformAuthenticator() {
    if (!hasWebAuthn()) return false
    try {
      if (typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== 'function') return true
      return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
    } catch (_) {
      return false
    }
  }
  function randomSalt() {
    const bytes = new Uint8Array(16)
    crypto.getRandomValues(bytes)
    return bytesToBase64(bytes)
  }
  async function deriveHash(pin, salt, iterations = ITERATIONS) {
    if (!hasWebCrypto()) throw new Error('อุปกรณ์นี้ไม่รองรับ Web Crypto สำหรับ App Lock')
    const key = await crypto.subtle.importKey('raw', encoder.encode(String(pin)), 'PBKDF2', false, ['deriveBits'])
    const bits = await crypto.subtle.deriveBits({
      name: 'PBKDF2',
      salt: base64ToBytes(salt),
      iterations: Number(iterations) || ITERATIONS,
      hash: 'SHA-256',
    }, key, 256)
    return bytesToBase64(bits)
  }
  function safeEqual(a, b) {
    const left = String(a || '')
    const right = String(b || '')
    if (left.length !== right.length) return false
    let diff = 0
    for (let i = 0; i < left.length; i++) diff |= left.charCodeAt(i) ^ right.charCodeAt(i)
    return diff === 0
  }
  function readConfig() {
    try {
      const parsed = JSON.parse(localStorage.getItem(CONFIG_KEY) || 'null')
      return parsed && typeof parsed === 'object' ? parsed : null
    } catch (_) {
      return null
    }
  }
  function writeConfig(config) {
    localStorage.setItem(CONFIG_KEY, JSON.stringify({
      version: 1,
      enabled: false,
      lockOnBackground: true,
      lockTimeoutMs: 0,
      failureCount: 0,
      lockedUntil: 0,
      biometric: { enabled: false },
      ...config,
      updatedAt: new Date().toISOString(),
    }))
  }
  function getStatus() {
    const config = readConfig()
    return {
      supported: hasWebCrypto(),
      enabled: !!config?.enabled,
      lockOnBackground: config?.lockOnBackground !== false,
      lockTimeoutMs: Number(config?.lockTimeoutMs || 0),
      biometricSupported: hasWebAuthn(),
      biometricEnabled: !!(config?.biometric?.enabled && config?.biometric?.credentialId),
      locked: !!config?.enabled && !unlocked,
    }
  }
  function ensureOverlay() {
    let overlay = document.getElementById('mt-app-lock')
    if (overlay) return overlay
    overlay = document.createElement('div')
    overlay.id = 'mt-app-lock'
    overlay.setAttribute('aria-live', 'polite')
    overlay.innerHTML = '<div class="mt-lock-panel"></div>'
    document.body.appendChild(overlay)
    return overlay
  }
  function calmOverlay() {
    const overlay = ensureOverlay()
    overlay.classList.add('cm-lock')
    return overlay
  }
  function legacyOverlay() {
    const overlay = ensureOverlay()
    overlay.classList.remove('cm-lock')
    return overlay
  }
  function setOverlay(open, privacyOnly = false) {
    const overlay = ensureOverlay()
    clearTimeout(overlayCloseTimer)
    if (open) {
      const alreadyOpen = overlay.classList.contains('open') && !overlay.classList.contains('unlocking')
      overlay.classList.remove('unlocking', 'unlocked')
      overlay.classList.add('open')
      if (!(alreadyOpen && isCalm())) overlay.classList.add('locking')
      overlay.classList.toggle('privacy-only', !!privacyOnly)
      document.documentElement.classList.add('mt-app-lock-open')
      document.body.classList.add('mt-app-lock-open')
      setTimeout(() => overlay.classList.remove('locking'), 280)
      return
    }
    overlay.classList.remove('locking', 'privacy-only')
    overlay.classList.add('unlocking')
    overlayCloseTimer = setTimeout(() => {
      overlay.classList.remove('open', 'unlocking')
      document.documentElement.classList.remove('mt-app-lock-open')
      document.body.classList.remove('mt-app-lock-open')
    }, 260)
  }
  function keypadHtml() {
    const config = readConfig()
    const canUseBiometric = !!(config?.biometric?.enabled && config?.biometric?.credentialId && hasWebAuthn())
    const dotCount = Math.max(MIN_PIN_LENGTH, Number(config?.pinLength || MIN_PIN_LENGTH))
    return `<div class="mt-lock-dots" aria-hidden="true">${Array.from({ length: dotCount }).map((_, i) => `<span class="${enteredPin.length > i ? 'filled' : ''}"></span>`).join('')}</div>
      ${canUseBiometric ? `<button class="mt-lock-biometric-btn" type="button" onclick="MTAppLock.unlockWithBiometric()">ใช้ Face ID / Touch ID</button>` : ''}
      <div class="mt-lock-keypad">
        ${[1,2,3,4,5,6,7,8,9].map(n => `<button type="button" onpointerdown="MTAppLock.pressFromPointer(event,'${n}')">${n}</button>`).join('')}
        <button type="button" class="ghost" onpointerdown="MTAppLock.cancelFromPointer(event)">ยกเลิก</button>
        <button type="button" onpointerdown="MTAppLock.pressFromPointer(event,'0')">0</button>
        <button type="button" class="ghost" onpointerdown="MTAppLock.backspaceFromPointer(event)">ลบ</button>
      </div>`
      + `<button type="button" class="btn btn-primary mt-lock-submit" onclick="MTAppLock.verify()" ${enteredPin.length < MIN_PIN_LENGTH ? 'disabled' : ''}>ยืนยัน</button>`
  }
  function renderUnlock(message = '', opts = {}) {
    mode = 'unlock'
    enteredPin = ''
    const config = readConfig()
    const lockedUntil = Number(config?.lockedUntil || 0)
    const waitSec = Math.ceil(Math.max(0, lockedUntil - now()) / 1000)
    const canUseBiometric = !!(config?.biometric?.enabled && config?.biometric?.credentialId && hasWebAuthn())
    if (isCalm()) {
      renderUnlockCalm(message, config, waitSec, canUseBiometric, opts)
      if (opts.auto !== false && waitSec <= 0) queueAutoBiometric(config)
      return
    }
    const panel = legacyOverlay().querySelector('.mt-lock-panel')
    panel.innerHTML = `<div class="mt-lock-brand">Financial Tracker</div>
      <div class="mt-lock-icon" aria-label="ล็อกอยู่">
        <div class="mt-lock-shackle"></div>
        <div class="mt-lock-body"><span></span></div>
      </div>
      <p>${waitSec > 0 ? `รอ ${waitSec} วินาที` : (canUseBiometric ? 'กำลังยืนยันตัวตน' : 'ใส่รหัสเพื่อเข้าแอป')}</p>
      ${message ? `<div class="mt-lock-error">${esc(message)}</div>` : ''}
      ${keypadHtml()}`
    setOverlay(true, false)
    if (opts.auto !== false) queueAutoBiometric(config)
  }
  function renderSetup() {
    if (isCalm()) return startSetupCalm('new')
    mode = 'setup'
    const panel = legacyOverlay().querySelector('.mt-lock-panel')
    panel.innerHTML = `<div class="mt-lock-brand">Financial Tracker</div>
      <h1>ตั้งค่า App Lock</h1>
      <p>ตั้งรหัสตัวเลข ${MIN_PIN_LENGTH}-${MAX_PIN_LENGTH} หลักเพื่อป้องกันข้อมูลเมื่อเปิด PWA หรือกลับเข้ามาในแอป</p>
      <div class="mt-lock-form">
        <label>รหัสใหม่</label>
        <input class="form-input" id="mt-lock-pin-a" inputmode="numeric" autocomplete="new-password" type="password" maxlength="${MAX_PIN_LENGTH}">
        <label>ยืนยันรหัส</label>
        <input class="form-input" id="mt-lock-pin-b" inputmode="numeric" autocomplete="new-password" type="password" maxlength="${MAX_PIN_LENGTH}">
      </div>
      <div class="mt-lock-actions">
        <button class="btn btn-secondary" type="button" onclick="MTAppLock.closeSettings()">ยกเลิก</button>
        <button class="btn btn-primary" type="button" onclick="MTAppLock.saveSetup()">เปิดใช้</button>
      </div>`
    setOverlay(true, false)
    setTimeout(() => document.getElementById('mt-lock-pin-a')?.focus(), 80)
  }
  function renderSettings() {
    if (isCalm() && typeof window.App?.openSubScreen === 'function') return renderSettingsCalm()
    const config = readConfig()
    const enabled = !!config?.enabled
    const biometricEnabled = !!(config?.biometric?.enabled && config?.biometric?.credentialId)
    const biometricSupported = hasWebAuthn()
    const panel = legacyOverlay().querySelector('.mt-lock-panel')
    panel.innerHTML = `<div class="mt-lock-brand">ความปลอดภัย</div>
      <h1>App Lock</h1>
      <p>${enabled ? 'เปิดใช้งานเพื่อป้องกันการเห็นข้อมูล' : 'ยังไม่ได้เปิดใช้งานรหัสผ่านแอป'}</p>
      <div class="mt-lock-setting-row">
        <div><strong>ล็อกเมื่อออกจากแอป</strong><span>ล็อกรหัสอัตโนมัติทันที</span></div>
        <button class="toggle${config?.lockOnBackground !== false ? ' on' : ''}" type="button" onclick="MTAppLock.toggleBackgroundLock()"></button>
      </div>
      ${enabled ? `<div class="mt-lock-setting-row">
        <div><strong>Face ID / Touch ID</strong><span>${biometricSupported ? (biometricEnabled ? 'ใช้ปลดล็อกแทนการกด PIN บนอุปกรณ์นี้' : 'ยังสามารถใช้ PIN ได้เป็นทางเลือกได้อยู่') : 'ต้องเปิดผ่าน HTTPS หรือ PWA ที่รองรับ WebAuthn'}</span></div>
        <button class="toggle${biometricEnabled ? ' on' : ''}" type="button" ${biometricSupported ? 'onclick="MTAppLock.toggleBiometric()"' : 'disabled'}></button>
      </div>` : ''}
      <div class="mt-lock-actions stacked">
        ${enabled ? `<button class="btn btn-primary" type="button" onclick="MTAppLock.lockNow()">ล็อกตอนนี้</button>
          <button class="btn btn-secondary" type="button" onclick="MTAppLock.changePin()">เปลี่ยนรหัส</button>
          <button class="btn btn-secondary danger" type="button" onclick="MTAppLock.disable()">ปิด App Lock</button>`
        : `<button class="btn btn-primary" type="button" onclick="MTAppLock.showSetup()">ตั้งรหัสและเปิดใช้</button>`}
        <button class="btn btn-secondary" type="button" onclick="MTAppLock.closeSettings()">ปิด</button>
      </div>`
    setOverlay(true, false)
  }
  function refreshKeypad() {
    if (isCalm()) return refreshCalm()
    if (mode !== 'unlock') return
    const dots = document.querySelector('#mt-app-lock .mt-lock-dots')
    if (!dots) return
    const dotCount = Math.max(MIN_PIN_LENGTH, Number(readConfig()?.pinLength || MIN_PIN_LENGTH))
    dots.innerHTML = Array.from({ length: dotCount })
      .map((_, i) => `<span class="${enteredPin.length > i ? 'filled' : ''}"></span>`)
      .join('')
    const submit = document.querySelector('#mt-app-lock .mt-lock-submit')
    const configuredLength = Number(readConfig()?.pinLength || 0)
    if (submit) submit.disabled = configuredLength > 0 ? enteredPin.length !== configuredLength : enteredPin.length < MIN_PIN_LENGTH
  }
  function unlockSuccess(config, method = 'pin') {
    unlocked = true
    enteredPin = ''
    clearInterval(lockoutTimer)
    writeConfig({
      ...config,
      failureCount: 0,
      lockedUntil: 0,
      lastUnlockedAt: new Date().toISOString(),
      lastUnlockMethod: method,
    })
    try { sessionStorage.setItem(SESSION_KEY, String(now())) } catch (_) {}
    const overlay = ensureOverlay()
    overlay.classList.add('unlocked')
    setTimeout(() => setOverlay(false), 360)
    try { if (typeof App !== 'undefined') App.renderMore?.() } catch (_) {}
    if (!appStarted && typeof bootCallback === 'function') {
      appStarted = true
      bootCallback()
    }
    return true
  }
  async function verifyEnteredPin() {
    const config = readConfig()
    if (!config?.enabled) return true
    const lockedUntil = Number(config.lockedUntil || 0)
    if (lockedUntil > now()) {
      renderUnlock(`ใส่ผิดหลายครั้ง กรุณารอ ${Math.ceil((lockedUntil - now()) / 1000)} วินาที`)
      return false
    }
    try {
      const hash = await deriveHash(enteredPin, config.salt, config.iterations)
      if (safeEqual(hash, config.hash)) {
        return unlockSuccess(config, 'pin')
      }
    } catch (err) {
      renderUnlock(err?.message || 'ตรวจสอบรหัสไม่สำเร็จ')
      return false
    }
    const failures = Number(config.failureCount || 0) + 1
    const delay = failures >= 5 ? Math.min(300000, 30000 * (failures - 4)) : 0
    writeConfig({ ...config, failureCount: failures, lockedUntil: delay ? now() + delay : 0 })
    renderUnlock(delay ? `ใส่ผิด ${failures} ครั้ง กรุณารอสักครู่` : 'รหัสไม่ถูกต้อง')
    return false
  }
  async function createBiometricCredential(config) {
    if (!config?.enabled) throw new Error('กรุณาเปิด App Lock ด้วย PIN ก่อน')
    if (!await hasPlatformAuthenticator()) throw new Error('อุปกรณ์หรือเบราว์เซอร์นี้ยังไม่พร้อมใช้ biometric')
    const userId = randomBytes(16)
    const credential = await navigator.credentials.create({
      publicKey: {
        challenge: randomBytes(32),
        rp: { name: 'Financial Tracker' },
        user: {
          id: userId,
          name: 'money-tracker-local-user',
          displayName: 'Financial Tracker',
        },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          residentKey: 'preferred',
          userVerification: 'required',
        },
        timeout: 60000,
        attestation: 'none',
      },
    })
    if (!credential?.rawId) throw new Error('สร้าง biometric credential ไม่สำเร็จ')
    return {
      enabled: true,
      credentialId: bytesToBase64(credential.rawId),
      userId: bytesToBase64(userId),
      createdAt: new Date().toISOString(),
      lastUsedAt: '',
    }
  }
  async function verifyBiometricCredential(config) {
    const bio = config?.biometric || {}
    if (!bio.enabled || !bio.credentialId) throw new Error('ยังไม่ได้เปิด biometric')
    if (!await hasPlatformAuthenticator()) throw new Error('อุปกรณ์หรือเบราว์เซอร์นี้ยังไม่พร้อมใช้ biometric')
    const credential = await navigator.credentials.get({
      publicKey: {
        challenge: randomBytes(32),
        allowCredentials: [{
          type: 'public-key',
          id: base64ToBytes(bio.credentialId),
        }],
        userVerification: 'required',
        timeout: 60000,
      },
    })
    if (!credential?.rawId) throw new Error('ยืนยัน biometric ไม่สำเร็จ')
    if (bytesToBase64(credential.rawId) !== bio.credentialId) throw new Error('biometric credential ไม่ตรงกับอุปกรณ์นี้')
    return true
  }
  function queueAutoBiometric(config) {
    const bio = config?.biometric || {}
    if (!bio.enabled || !bio.credentialId || bio.auto === false) return
    if (!hasWebAuthn() || document.visibilityState !== 'visible') return
    if (biometricAutoInFlight || (now() - biometricAutoLastAt) < 1600) return
    biometricAutoInFlight = true
    biometricAutoLastAt = now()
    setTimeout(() => {
      window.MTAppLock?.unlockWithBiometric?.({ auto: true })
        .finally(() => { biometricAutoInFlight = false })
    }, 280)
  }
  function lockForPrivacy() {
    const config = readConfig()
    if (!config?.enabled || config.lockOnBackground === false) return
    unlocked = false
    enteredPin = ''
    try { sessionStorage.removeItem(SESSION_KEY) } catch (_) {}
    mode = 'privacy'
    clearInterval(lockoutTimer)
    if (isCalm()) {
      calmOverlay().querySelector('.mt-lock-panel').innerHTML = `<div class="cm-lock-cover">${window.MTIcons.tile('lock', { size: 'lg' })}<h1 class="cm-lock-title">ข้อมูลถูกปิดไว้</h1><p class="cm-lock-sub">กลับเข้าแอปแล้วปลดล็อกเพื่อใช้งานต่อ</p></div>`
      setOverlay(true, true)
      return
    }
    const panel = legacyOverlay().querySelector('.mt-lock-panel')
    panel.innerHTML = `<div class="mt-lock-brand">Financial Tracker</div><h1>ข้อมูลถูกปิดไว้</h1><p>กลับเข้าแอปแล้วปลดล็อกเพื่อใช้งานต่อ</p>`
    setOverlay(true, true)
  }
  function setupLifecyclePrivacy() {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') lockForPrivacy()
      else if (readConfig()?.enabled && !unlocked) renderUnlock()
    }, { passive: true })
    window.addEventListener('pagehide', lockForPrivacy, { passive: true })
    window.addEventListener('blur', () => {
      if (window.matchMedia?.('(display-mode: standalone)')?.matches || navigator.standalone === true) {
        setTimeout(() => {
          if (document.visibilityState !== 'visible') lockForPrivacy()
        }, 50)
      }
    }, { passive: true })
    window.addEventListener('pageshow', () => {
      if (readConfig()?.enabled && !unlocked) renderUnlock()
    }, { passive: true })
  }

  // ── Calm Minimal App Lock (spec §4.9), behind the ui-v2 flag ─────────────
  // Unlock dots match the saved PIN length and check as soon as they are full;
  // setup and "change PIN" use the same keypad in two steps; settings is a
  // regular sub-screen so dialogs and toasts sit above it.
  function isCalm() {
    return !!(document.documentElement?.classList.contains('ui-v2') && window.MTIcons)
  }
  function savedPinLength(config = readConfig()) {
    const len = Number(config?.pinLength || 0)
    return len >= MIN_PIN_LENGTH && len <= MAX_PIN_LENGTH ? len : 0
  }
  function clockText(sec) {
    const s = Math.max(0, Math.ceil(sec))
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
  }
  function calmDotCount() {
    if (mode === 'setup') return setupStep === 2 ? setupFirst.length : Math.max(MIN_PIN_LENGTH, enteredPin.length)
    return savedPinLength() || Math.max(MIN_PIN_LENGTH, enteredPin.length)
  }
  function calmDotsInner() {
    return Array.from({ length: calmDotCount() }).map((_, i) => `<span class="${enteredPin.length > i ? 'on' : ''}"></span>`).join('')
  }
  function calmDots(error = false) {
    if (!error) return `<div class="cm-lock-dots" aria-hidden="true">${calmDotsInner()}</div>`
    // A wrong entry shows the dots full and red while they shake, then clears.
    setTimeout(() => {
      const dots = document.querySelector('#mt-app-lock .cm-lock-dots.is-error')
      if (dots && !enteredPin) { dots.classList.remove('is-error', 'cm-shake'); dots.innerHTML = calmDotsInner() }
    }, 420)
    return `<div class="cm-lock-dots is-error cm-shake" aria-hidden="true">${Array.from({ length: calmDotCount() }).map(() => '<span class="on"></span>').join('')}</div>`
  }
  function calmKey(label, value, attrs = '') {
    return `<button type="button" class="cm-lock-key" onpointerdown="MTAppLock.pressFromPointer(event,'${value}')" onclick="if(event.detail===0)MTAppLock.press('${value}')"${attrs}>${label}</button>`
  }
  function calmKeypad({ left = '', disabled = false } = {}) {
    const I = window.MTIcons
    const dis = disabled ? ' disabled' : ''
    const leftKey = left === 'face'
      ? `<button type="button" class="cm-lock-key is-icon" aria-label="ใช้ Face ID / Touch ID" onclick="MTAppLock.unlockWithBiometric()"${dis}>${I.glyph('face', 26)}</button>`
      : '<span class="cm-lock-key is-blank" aria-hidden="true"></span>'
    return `<div class="cm-lock-keypad" role="group" aria-label="แป้นตัวเลข">
      ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => calmKey(n, n, dis)).join('')}
      ${leftKey}${calmKey(0, 0, dis)}
      <button type="button" class="cm-lock-key is-icon" aria-label="ลบ" onpointerdown="MTAppLock.backspaceFromPointer(event)" onclick="if(event.detail===0)MTAppLock.backspace()"${dis}>${I.glyph('bs', 26)}</button>
    </div>`
  }
  function calmHead(step = '') {
    const I = window.MTIcons
    return `<div class="cm-lock-head"><button type="button" class="btn-icon" aria-label="กลับ" onclick="MTAppLock.setupBack()">${I.glyph('chevL', 22)}</button>${step ? `<span class="cm-caption">${step}</span>` : ''}</div>`
  }
  function calmHero(title, sub = '', { error = false, countdown = false } = {}) {
    return `<div class="cm-lock-hero">${window.MTIcons.tile('lock', { size: 'lg' })}<h1 class="cm-lock-title">${esc(title)}</h1><p class="cm-lock-sub${error ? ' is-error' : ''}"${countdown ? ' data-lock-countdown' : ''} aria-live="polite">${esc(sub)}</p></div>`
  }
  function startLockoutCountdown(lockedUntil) {
    clearInterval(lockoutTimer)
    lockoutTimer = setInterval(() => {
      const left = (lockedUntil - now()) / 1000
      if (left <= 0) {
        clearInterval(lockoutTimer)
        if (mode === 'unlock' && !unlocked) renderUnlock('', { auto: false })
        return
      }
      const el = document.querySelector('#mt-app-lock [data-lock-countdown]')
      if (el) el.textContent = `ลองใหม่ได้ใน ${clockText(left)}`
    }, 1000)
  }
  function renderUnlockCalm(message, config, waitSec, canUseBiometric, opts) {
    clearInterval(lockoutTimer)
    if (resetVerifiedAt && now() - resetVerifiedAt < RESET_VERIFIED_MS) return startSetupCalm('reset')
    const waiting = waitSec > 0
    const len = savedPinLength(config)
    const title = waiting ? `ใส่ผิด ${Number(config?.failureCount || 0)} ครั้ง` : 'ใส่รหัสเพื่อเข้าแอป'
    const sub = waiting
      ? `ลองใหม่ได้ใน ${clockText(waitSec)}`
      : (message || (canUseBiometric && opts.auto !== false ? 'กำลังยืนยันตัวตน' : ''))
    const panel = calmOverlay().querySelector('.mt-lock-panel')
    panel.innerHTML = `<div class="cm-lock-screen is-unlock">
      <div class="cm-lock-main">${calmHero(title, sub, { error: !!message && !waiting, countdown: waiting })}${waiting ? '' : calmDots(!!message)}</div>
      ${calmKeypad({ left: canUseBiometric ? 'face' : '', disabled: waiting })}
      ${len || waiting ? '' : `<button type="button" class="cm-btn cm-lock-submit" onclick="MTAppLock.verify()" disabled>ยืนยัน</button>`}
      ${resetOwner() ? '<button type="button" class="cm-btn text cm-lock-forgot" onclick="MTAppLock.forgotPin()">ลืมรหัส?</button>' : ''}
    </div>${resetSheetHtml()}`
    setOverlay(true, false)
    if (waiting) startLockoutCountdown(Number(config.lockedUntil))
  }
  function resetOwner() {
    try { return window.MTAuthSync?.lockResetOwner?.() || null } catch (_) { return null }
  }
  function readResetPending() {
    try {
      const record = JSON.parse(localStorage.getItem(RESET_KEY) || 'null')
      const age = now() - Number(record?.startedAt || 0)
      return record?.ownerId && age >= 0 && age < RESET_TTL_MS ? record : null
    } catch (_) {
      return null
    }
  }
  function maskEmail(email) {
    const [name, domain] = String(email || '').split('@')
    return name && domain ? `${name[0]}•••@${domain}` : 'บัญชีนี้'
  }
  function resetSheetHtml() {
    if (!resetState) return ''
    const I = window.MTIcons
    const email = resetOwner()?.email || readResetPending()?.email || ''
    const hero = (title, sub) => `<div class="cm-lock-hero">${I.tile('key', { size: 'lg' })}<h2 class="cm-lock-title" id="cm-lock-sheet-title">${esc(title)}</h2>${sub ? `<p class="cm-lock-sub">${esc(sub)}</p>` : ''}</div>`
    const actions = `<button type="button" class="cm-btn outline" onclick="MTAppLock.startReset()">ดำเนินการต่อด้วย Google</button><button type="button" class="cm-btn ghost" onclick="MTAppLock.closeForgot()">ยกเลิก</button>`
    let body
    if (resetState.phase === 'verifying') {
      body = `<div role="status">${hero('กำลังยืนยันบัญชี', email)}<div class="cm-lock-spin" aria-hidden="true"></div></div>`
    } else if (resetState.phase === 'mismatch') {
      body = `${hero('ใช้บัญชีนี้ตั้งรหัสใหม่ไม่ได้', email ? `ข้อมูลในเครื่องนี้เป็นของ ${email}` : '')}<div class="cm-banner error">${I.glyph('warn', 20)}<span>${esc(maskEmail(resetState.other))} ไม่ใช่เจ้าของข้อมูลนี้</span></div>${actions}`
    } else if (resetState.phase === 'error') {
      body = `${hero('ยืนยันบัญชีไม่สำเร็จ', resetState.message || 'ตรวจการเชื่อมต่ออินเทอร์เน็ตแล้วลองอีกครั้ง')}${actions}`
    } else {
      body = `${hero('ตั้งรหัสใหม่ด้วยบัญชี Google', `เข้าสู่ระบบด้วย ${email || 'บัญชีเจ้าของข้อมูล'} อีกครั้ง แล้วตั้งรหัสใหม่ ข้อมูลในเครื่องยังอยู่ครบ`)}${actions}`
    }
    const dismiss = resetState.phase === 'verifying' ? '' : ' onclick="MTAppLock.closeForgot()"'
    // Slide in only when the sheet first appears, not on every phase change.
    const enter = !document.querySelector('#mt-app-lock .cm-lock-sheet') ? ' is-entering' : ''
    return `<div class="cm-lock-sheet-wrap${enter}"><div class="cm-lock-backdrop"${dismiss} aria-hidden="true"></div><div class="cm-lock-sheet" role="dialog" aria-modal="true" aria-labelledby="cm-lock-sheet-title"><div class="cm-lock-handle" aria-hidden="true"></div>${body}</div></div>`
  }
  function armResetFailsafe() {
    clearTimeout(resetFailsafe)
    // If the account check never answers, offer a retry instead of spinning forever.
    resetFailsafe = setTimeout(() => {
      if (resetState?.phase !== 'verifying' || unlocked) return
      resetState = { phase: 'error' }
      if (mode === 'unlock') renderUnlock('', { auto: false })
    }, 45000)
  }
  function startSetupCalm(kind) {
    setupKind = kind
    setupStep = 1
    setupFirst = ''
    enteredPin = ''
    renderSetupCalm()
  }
  function renderSetupCalm({ error = false } = {}) {
    mode = 'setup'
    const second = setupStep === 2
    const change = setupKind !== 'new'
    const title = second ? 'ใส่รหัสอีกครั้ง' : (change ? 'ตั้งรหัสใหม่' : `ตั้งรหัส ${MIN_PIN_LENGTH}–${MAX_PIN_LENGTH} หลัก`)
    const sub = second ? (error ? 'รหัสไม่ตรงกัน ลองอีกครั้ง' : 'ยืนยันว่าจำได้') : (setupKind === 'reset' ? `ยืนยันบัญชีแล้ว · ตั้ง ${MIN_PIN_LENGTH}–${MAX_PIN_LENGTH} หลัก` : change ? `ตั้ง ${MIN_PIN_LENGTH}–${MAX_PIN_LENGTH} หลัก` : 'ใช้ปลดล็อกทุกครั้งที่เปิดแอป')
    const action = second ? (change ? 'บันทึกรหัสใหม่' : 'เปิดใช้ App Lock') : 'ถัดไป'
    calmOverlay().querySelector('.mt-lock-panel').innerHTML = `<div class="cm-lock-screen">
      ${calmHead(`${setupStep}/2`)}
      <div class="cm-lock-main">${calmHero(title, sub, { error })}${calmDots(error)}</div>
      ${calmKeypad()}
      <button type="button" class="cm-btn cm-lock-submit" onclick="MTAppLock.setupNext()" disabled>${action}</button>
    </div>`
    setOverlay(true, false)
    refreshCalm()
  }
  function renderCurrentPinCalm({ error = false } = {}) {
    mode = 'current'
    enteredPin = ''
    calmOverlay().querySelector('.mt-lock-panel').innerHTML = `<div class="cm-lock-screen">
      ${calmHead()}
      <div class="cm-lock-main">${calmHero('ใส่รหัสปัจจุบัน', error ? 'รหัสไม่ถูกต้อง' : 'ก่อนตั้งรหัสใหม่', { error })}${calmDots(error)}</div>
      ${calmKeypad()}
      ${savedPinLength() ? '' : '<button type="button" class="cm-btn cm-lock-submit" onclick="MTAppLock.verifyCurrent()" disabled>ถัดไป</button>'}
    </div>`
    setOverlay(true, false)
  }
  function refreshCalm() {
    const dots = document.querySelector('#mt-app-lock .cm-lock-dots')
    if (dots) {
      dots.classList.remove('is-error', 'cm-shake')
      dots.innerHTML = calmDotsInner()
    }
    document.querySelector('#mt-app-lock .cm-lock-sub.is-error')?.classList.remove('is-error')
    const submit = document.querySelector('#mt-app-lock .cm-lock-submit')
    if (!submit) return
    const ready = mode === 'setup'
      ? (setupStep === 2 ? enteredPin.length === setupFirst.length : enteredPin.length >= MIN_PIN_LENGTH)
      : enteredPin.length >= MIN_PIN_LENGTH
    submit.disabled = !ready
  }
  function calmPress(value) {
    if (!/^\d$/.test(value) || calmVerifying) return
    const config = readConfig()
    if (mode === 'unlock' && (!config?.enabled || Number(config.lockedUntil || 0) > now())) return
    const limit = mode === 'setup' && setupStep === 2 ? setupFirst.length : (savedPinLength(config) && mode !== 'setup' ? savedPinLength(config) : MAX_PIN_LENGTH)
    if (enteredPin.length >= limit) return
    enteredPin += value
    refreshCalm()
    const len = savedPinLength(config)
    if (!len || enteredPin.length !== len || (mode !== 'unlock' && mode !== 'current')) return
    // The saved length is known, so a full entry is checked right away.
    calmVerifying = true
    const check = mode === 'unlock' ? verifyEnteredPin : verifyCurrentPin
    setTimeout(() => {
      Promise.resolve(check()).finally(() => { calmVerifying = false })
    }, 90)
  }
  async function verifyCurrentPin() {
    const config = readConfig()
    if (!config?.enabled) return renderSettings()
    try {
      const hash = await deriveHash(enteredPin, config.salt, config.iterations)
      if (safeEqual(hash, config.hash)) {
        startSetupCalm('change')
        return true
      }
    } catch (_) {}
    renderCurrentPinCalm({ error: true })
    return false
  }
  async function savePin(pin, { kind = 'new' } = {}) {
    try {
      const salt = randomSalt()
      const hash = await deriveHash(pin, salt, ITERATIONS)
      writeConfig({
        enabled: true,
        salt,
        hash,
        iterations: ITERATIONS,
        lockOnBackground: true,
        lockTimeoutMs: 0,
        pinLength: pin.length,
        failureCount: 0,
        lockedUntil: 0,
        createdAt: new Date().toISOString(),
      })
      if (kind === 'reset') {
        resetVerifiedAt = 0
        notify('ตั้งรหัสใหม่แล้ว', 'success')
        return unlockSuccess(readConfig(), 'reset')
      }
      unlocked = true
      notify(kind === 'change' ? 'เปลี่ยนรหัสแล้ว' : 'เปิด App Lock แล้ว', 'success')
      renderSettings()
      try { if (typeof App !== 'undefined') App.renderMore?.() } catch (_) {}
      return true
    } catch (err) {
      notify(err?.message || 'เปิด App Lock ไม่สำเร็จ', 'error')
      return false
    }
  }
  function lockSettingsBody() {
    const I = window.MTIcons
    const config = readConfig()
    const enabled = !!config?.enabled
    const supported = hasWebCrypto()
    const bioSupported = hasWebAuthn()
    const bioOn = !!(config?.biometric?.enabled && config?.biometric?.credentialId)
    const bgOn = config?.lockOnBackground !== false
    const toggle = (on, label, onclick, disabled = false) => `<button type="button" class="cm-toggle" role="switch" aria-checked="${on ? 'true' : 'false'}" aria-label="${esc(label)}"${disabled ? ' disabled' : ` onclick="${onclick}"`}></button>`
    const row = (icon, title, sub, control, dim = false) => `<div class="cm-row lock-row${dim ? ' is-dim' : ''}">${I.tile(icon)}<div class="cm-row-main"><div class="cm-row-title">${esc(title)}</div><div class="cm-row-sub">${esc(sub)}</div></div>${control}</div>`
    if (!enabled) {
      return `<div class="lock-calm-hero">${I.tile('lock', { size: 'xl' })}<h3>ยังไม่ได้ตั้งรหัส</h3><p class="cm-caption">${supported ? `ตั้งรหัส ${MIN_PIN_LENGTH}–${MAX_PIN_LENGTH} หลัก กันคนอื่นเห็นข้อมูลเมื่อเปิดแอป` : 'อุปกรณ์นี้ยังใช้ App Lock ไม่ได้ ต้องเปิดผ่าน HTTPS หรือแอปที่ติดตั้งบนหน้าจอโฮม'}</p></div>
        <div class="cm-card">${row('clock', 'ล็อกเมื่อออกจากแอป', 'ใช้ได้หลังตั้งรหัส', toggle(false, 'ล็อกเมื่อออกจากแอป', '', true), true)}</div>
        <button type="button" class="cm-btn lock-calm-primary" onclick="MTAppLock.showSetup()"${supported ? '' : ' disabled'}>ตั้งรหัสและเปิดใช้</button>`
    }
    const len = savedPinLength(config)
    return `<div class="cm-card">
        ${row('lock', 'App Lock', len ? `รหัส ${len} หลัก` : 'เปิดอยู่', toggle(true, 'App Lock', 'MTAppLock.disable()'))}
        ${row('faceid', 'Face ID / Touch ID', bioSupported ? (bioOn ? 'ใช้แทนการกดรหัสบนเครื่องนี้' : 'ปลดล็อกโดยไม่ต้องกดรหัส') : 'ต้องเปิดผ่านแอปที่ติดตั้งบนหน้าจอโฮม', toggle(bioOn, 'Face ID / Touch ID', 'MTAppLock.toggleBiometric()', !bioSupported), !bioSupported)}
        ${row('clock', 'ล็อกเมื่อออกจากแอป', 'ล็อกทันทีเมื่อสลับไปแอปอื่น', toggle(bgOn, 'ล็อกเมื่อออกจากแอป', 'MTAppLock.toggleBackgroundLock()'))}
      </div>
      <div class="lock-calm-actions">
        <button type="button" class="cm-btn ghost" onclick="MTAppLock.lockNow()">${I.glyph('lock', 20)}ล็อกตอนนี้</button>
        <button type="button" class="cm-btn ghost" onclick="MTAppLock.changePin()">${I.glyph('key', 20)}เปลี่ยนรหัส</button>
      </div>
      <button type="button" class="cm-btn text danger lock-calm-off" onclick="MTAppLock.disable()">ปิด App Lock</button>`
  }
  function renderSettingsCalm() {
    const overlay = document.getElementById('mt-app-lock')
    if (overlay?.classList.contains('open') && mode !== 'unlock' && mode !== 'privacy') setOverlay(false)
    if (mode !== 'unlock' && mode !== 'privacy') mode = 'settings'
    const body = document.querySelector('#sub-screen.open .lock-calm')
    if (body) {
      body.innerHTML = lockSettingsBody()
      return
    }
    window.App.openSubScreen(`<div class="sub-header cm-subhead"><button type="button" class="btn-icon" aria-label="กลับ" onclick="App.closeSubScreen()">${window.MTIcons.glyph('chevL', 22)}</button><h2>ล็อกแอป</h2></div>
      <div class="sub-scroll lock-calm">${lockSettingsBody()}</div>`)
  }
  function onCalmKeydown(event) {
    if (!isCalm() || !['unlock', 'setup', 'current'].includes(mode)) return
    if (!document.getElementById('mt-app-lock')?.classList.contains('open')) return
    if (event.metaKey || event.ctrlKey || event.altKey) return
    if (/^\d$/.test(event.key)) { event.preventDefault(); window.MTAppLock.press(event.key) }
    else if (event.key === 'Backspace') { event.preventDefault(); window.MTAppLock.backspace() }
    else if (event.key === 'Enter') document.querySelector('#mt-app-lock .cm-lock-submit:not([disabled])')?.click()
  }

  window.MTAppLock = {
    start(callback) {
      bootCallback = callback
      setupLifecyclePrivacy()
      document.addEventListener('keydown', onCalmKeydown)
      if (!readConfig()?.enabled) {
        unlocked = true
        appStarted = true
        callback()
        return
      }
      if (readResetPending()) {
        resetState = { phase: 'verifying' }
        armResetFailsafe()
      }
      renderUnlock('', { auto: !resetState })
      if (!appStarted && typeof callback === 'function') {
        appStarted = true
        callback()
      }
      // init() applies the theme and the ui-v2 flag, so redraw the lock in that look.
      const overlay = document.getElementById('mt-app-lock')
      if (mode === 'unlock' && !unlocked && overlay && overlay.classList.contains('cm-lock') !== isCalm()) renderUnlock('', { auto: false })
    },
    status: getStatus,
    openSettings: renderSettings,
    closeSettings() {
      if (readConfig()?.enabled && !unlocked) return renderUnlock()
      setOverlay(false)
      try { if (typeof App !== 'undefined') App.renderMore?.() } catch (_) {}
    },
    showSetup: renderSetup,
    async saveSetup() {
      const pinA = String(document.getElementById('mt-lock-pin-a')?.value || '').replace(/\D/g, '')
      const pinB = String(document.getElementById('mt-lock-pin-b')?.value || '').replace(/\D/g, '')
      if (pinA.length < MIN_PIN_LENGTH || pinA.length > MAX_PIN_LENGTH) return notify(`รหัสต้องมี ${MIN_PIN_LENGTH}-${MAX_PIN_LENGTH} หลัก`, 'warn')
      if (pinA !== pinB) return notify('รหัสทั้งสองช่องไม่ตรงกัน', 'warn')
      return savePin(pinA)
    },
    setupNext() {
      if (mode !== 'setup') return
      if (setupStep === 1) {
        if (enteredPin.length < MIN_PIN_LENGTH || enteredPin.length > MAX_PIN_LENGTH) return
        setupFirst = enteredPin
        enteredPin = ''
        setupStep = 2
        return renderSetupCalm()
      }
      if (enteredPin !== setupFirst) {
        enteredPin = ''
        return renderSetupCalm({ error: true })
      }
      const pin = setupFirst
      setupFirst = ''
      enteredPin = ''
      return savePin(pin, { kind: setupKind })
    },
    setupBack() {
      if (mode === 'setup' && setupStep === 2) {
        setupStep = 1
        setupFirst = ''
        enteredPin = ''
        return renderSetupCalm()
      }
      setupFirst = ''
      enteredPin = ''
      if (setupKind === 'reset') resetVerifiedAt = 0
      mode = 'settings'
      MTAppLock.closeSettings()
    },
    forgotPin() {
      if (!isCalm() || !resetOwner() || mode !== 'unlock') return
      resetState = { phase: 'ask' }
      renderUnlock('', { auto: false })
    },
    closeForgot() {
      if (resetState?.phase === 'verifying') return
      resetState = null
      if (mode === 'unlock') renderUnlock('', { auto: false })
    },
    async startReset() {
      if (!resetOwner() || typeof window.MTAuthSync?.startLockReset !== 'function') return
      resetState = { phase: 'verifying' }
      renderUnlock('', { auto: false })
      try {
        await window.MTAuthSync.startLockReset()
      } catch (err) {
        resetState = { phase: 'error', message: err?.message || '' }
        if (mode === 'unlock') renderUnlock('', { auto: false })
      }
    },
    // Called by auth_sync.js once the Google sign-in started from "forgot PIN" is checked.
    completeReset(result = {}) {
      clearTimeout(resetFailsafe)
      if (!isCalm() || !readConfig()?.enabled || unlocked) {
        resetState = null
        return
      }
      if (result.ok) {
        resetState = null
        resetVerifiedAt = now()
        startSetupCalm('reset')
        return
      }
      resetState = result.reason === 'cancelled' ? null : { phase: result.reason === 'mismatch' ? 'mismatch' : 'error', other: result.email || '' }
      if (mode === 'unlock') renderUnlock('', { auto: false })
    },
    verifyCurrent() {
      if (mode !== 'current' || enteredPin.length < MIN_PIN_LENGTH) return false
      return verifyCurrentPin()
    },
    async toggleBiometric() {
      const config = readConfig()
      if (!config?.enabled) return notify('กรุณาเปิด App Lock ด้วย PIN ก่อน', 'warn')
      const enabled = !!(config.biometric?.enabled && config.biometric?.credentialId)
      if (enabled) {
        writeConfig({ ...config, biometric: { enabled: false, disabledAt: new Date().toISOString() } })
        notify('ปิด Face ID / Touch ID แล้ว', 'success')
        renderSettings()
        try { if (typeof App !== 'undefined') App.renderMore?.() } catch (_) {}
        return
      }
      try {
        const biometric = await createBiometricCredential(config)
        writeConfig({ ...config, biometric })
        notify('เปิด Face ID / Touch ID แล้ว', 'success')
        renderSettings()
        try { if (typeof App !== 'undefined') App.renderMore?.() } catch (_) {}
      } catch (err) {
        notify(err?.message || 'เปิด biometric ไม่สำเร็จ', 'error')
      }
    },
    async unlockWithBiometric() {
      const config = readConfig()
      try {
        await verifyBiometricCredential(config)
        const nextConfig = {
          ...config,
          biometric: {
            ...(config?.biometric || {}),
            lastUsedAt: new Date().toISOString(),
          },
        }
        return unlockSuccess(nextConfig, 'biometric')
      } catch (err) {
        const message = err?.name === 'NotAllowedError'
          ? 'ใช้รหัสแทนได้'
          : (err?.message || 'ใช้ biometric ไม่สำเร็จ')
        renderUnlock(message, { auto: false })
        return false
      }
    },
    _consumeFastTap(event) {
      event?.preventDefault?.()
      event?.stopPropagation?.()
    },
    pressFromPointer(event, value) {
      MTAppLock._consumeFastTap(event)
      MTAppLock.press(value)
    },
    backspaceFromPointer(event) {
      MTAppLock._consumeFastTap(event)
      MTAppLock.backspace()
    },
    cancelFromPointer(event) {
      MTAppLock._consumeFastTap(event)
      MTAppLock.cancel()
    },
    press(value) {
      if (isCalm() && ['unlock', 'setup', 'current'].includes(mode)) return calmPress(String(value))
      if (!readConfig()?.enabled) return
      if (enteredPin.length >= MAX_PIN_LENGTH) return
      enteredPin += String(value)
      refreshKeypad()
      // PIN length is user-configurable (6–12), so verification is explicit.
      // Auto-submitting at six digits would reject every longer PIN.
    },
    backspace() {
      if (calmVerifying) return
      enteredPin = enteredPin.slice(0, -1)
      refreshKeypad()
    },
    verify() {
      const configuredLength = Number(readConfig()?.pinLength || 0)
      if (enteredPin.length < MIN_PIN_LENGTH || enteredPin.length > MAX_PIN_LENGTH) return false
      if (configuredLength > 0 && enteredPin.length !== configuredLength) return false
      return verifyEnteredPin()
    },
    cancel() {
      if (mode === 'unlock' && readConfig()?.enabled) return
      setOverlay(false)
    },
    lockNow() {
      lockForPrivacy()
      if (readConfig()?.enabled) unlocked = false
      renderUnlock()
    },
    changePin() {
      if (isCalm() && readConfig()?.enabled) return renderCurrentPinCalm()
      renderSetup()
    },
    disable() {
      const config = readConfig()
      if (!config?.enabled) return renderSettings()
      const ask = window.App?.askConfirm
      if (typeof ask !== 'function') return
      ask({ title: 'ปิด App Lock?', body: 'เปิดแอปได้ทันทีโดยไม่ต้องใส่รหัส', confirmLabel: 'ปิด', danger: true, icon: 'lock' }).then(ok => {
        if (!ok || !readConfig()?.enabled) return
        writeConfig({ ...readConfig(), enabled: false, failureCount: 0, lockedUntil: 0 })
        unlocked = true
        notify('ปิด App Lock แล้ว', 'success')
        renderSettings()
        try { if (typeof App !== 'undefined') App.renderMore?.() } catch (_) {}
      })
    },
    toggleBackgroundLock() {
      const config = readConfig() || {}
      writeConfig({ ...config, lockOnBackground: config.lockOnBackground === false })
      renderSettings()
      try { if (typeof App !== 'undefined') App.renderMore?.() } catch (_) {}
    },
  }
})()
