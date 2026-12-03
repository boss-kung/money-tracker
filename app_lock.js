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
  function setOverlay(open, privacyOnly = false) {
    const overlay = ensureOverlay()
    clearTimeout(overlayCloseTimer)
    if (open) {
      overlay.classList.remove('unlocking', 'unlocked')
      overlay.classList.add('open', 'locking')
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
    const panel = ensureOverlay().querySelector('.mt-lock-panel')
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
    mode = 'setup'
    const panel = ensureOverlay().querySelector('.mt-lock-panel')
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
    const config = readConfig()
    const enabled = !!config?.enabled
    const biometricEnabled = !!(config?.biometric?.enabled && config?.biometric?.credentialId)
    const biometricSupported = hasWebAuthn()
    const panel = ensureOverlay().querySelector('.mt-lock-panel')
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
    const panel = ensureOverlay().querySelector('.mt-lock-panel')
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

  window.MTAppLock = {
    start(callback) {
      bootCallback = callback
      setupLifecyclePrivacy()
      if (!readConfig()?.enabled) {
        unlocked = true
        appStarted = true
        callback()
        return
      }
      renderUnlock()
      if (!appStarted && typeof callback === 'function') {
        appStarted = true
        callback()
      }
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
      try {
        const salt = randomSalt()
        const hash = await deriveHash(pinA, salt, ITERATIONS)
        writeConfig({
          enabled: true,
          salt,
          hash,
          iterations: ITERATIONS,
          lockOnBackground: true,
          lockTimeoutMs: 0,
          pinLength: pinA.length,
          failureCount: 0,
          lockedUntil: 0,
          createdAt: new Date().toISOString(),
        })
        unlocked = true
        notify('เปิด App Lock แล้ว', 'success')
        renderSettings()
        try { if (typeof App !== 'undefined') App.renderMore?.() } catch (_) {}
      } catch (err) {
        notify(err?.message || 'เปิด App Lock ไม่สำเร็จ', 'error')
      }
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
      if (!readConfig()?.enabled) return
      if (enteredPin.length >= MAX_PIN_LENGTH) return
      enteredPin += String(value)
      refreshKeypad()
      // PIN length is user-configurable (6–12), so verification is explicit.
      // Auto-submitting at six digits would reject every longer PIN.
    },
    backspace() {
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
      renderUnlock()
    },
    changePin() {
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
