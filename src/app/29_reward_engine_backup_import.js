/* ============================================================
   Final Integration Layer
   Reward-rule engine, credit-card due logic, backup/import, viewport sync
   ============================================================ */

/* ============================================================
   Backup / credit due logic / viewport sync
   Reward rules, due selection, import/export, app-height sync
   ============================================================ */
;(function(){
  const today = () => getTODAY()
  const esc = MTSafeRender.escapeHtml
  const money = n => (typeof moneyFmt === 'function' ? moneyFmt(Number(n) || 0) : Calc.fmt(Number(n) || 0))
  const notify = (msg, type = 'info') => { try { App.showToast?.(msg, type) || toast(msg, type) } catch (_) {} }
  const walletById = App.utils.walletById
  const genId = () => (typeof Calc?.genId === 'function' ? Calc.genId() : (Date.now().toString(36) + Math.random().toString(36).slice(2)))
  const nowISO = () => new Date().toISOString()
  const TH_MONTHS_SHORT = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.']
  const isStandaloneMode = () => !!(
    window.navigator?.standalone === true ||
    window.matchMedia?.('(display-mode: standalone)')?.matches
  )
  let stableViewportHeight = Math.round(window.innerHeight || document.documentElement.clientHeight || window.visualViewport?.height || 0)

  function clampCycleDay(day) {
    return Math.max(1, Math.min(31, Number(day) || 25))
  }

  function clampDueAfter(days) {
    return Math.max(1, Math.min(30, Number(days) || 10))
  }

  function thaiDate(dateStr) {
    const [y, m, d] = String(dateStr || '').split('-').map(Number)
    if (!y || !m || !d) return esc(dateStr || '-')
    return `${d} ${TH_MONTHS_SHORT[m - 1]} ${String((y + 543) % 100).padStart(2, '0')}`
  }

  function statementRewardRecorded(statementId) {
    return (S.rewardLedger || []).some(r =>
      r.statementId === statementId &&
      (r.type === 'cashback_received' || r.type === 'points_earned' || r.type === 'cashback_statement_credit' || r.type === 'history_only')
    )
  }

  function deriveDueAfterCycleDays(cycleDay, dueDay, refDate = today()) {
    const [y, m] = String(refDate || today()).split('-').map(Number)
    const year = y || new Date().getFullYear()
    const monthIndex = (m || 1) - 1
    const end = new Date(year, monthIndex, Calc.clampDay(year, monthIndex, clampCycleDay(cycleDay)))
    // Use the actual clamped end day (not raw cycleDay) to decide if due falls in same or next month.
    // Raw cycleDay can be 31 while the effective end is 28 (February), causing wrong month assignment.
    const effectiveCycleDay = end.getDate()
    const dueMonthIndex = Number(dueDay || 1) > effectiveCycleDay ? monthIndex : monthIndex + 1
    const dueYear = new Date(year, dueMonthIndex, 1).getFullYear()
    const dueMonth = new Date(year, dueMonthIndex, 1).getMonth()
    const due = new Date(dueYear, dueMonth, Calc.clampDay(dueYear, dueMonth, Number(dueDay || 1)))
    const diff = Math.round((due - end) / 86400000)
    return clampDueAfter(diff > 0 ? diff : 10)
  }

  function buildNextDueDateFromCycle(card, refDate = today()) {
    if (!card) return ''
    const cycleDay = clampCycleDay(card.cycleDay || 25)
    const ref = String(refDate || today())
    const [ry, rm] = ref.split('-').map(Number)
    const baseYear = ry || new Date().getFullYear()
    const baseMonthIndex = (rm || 1) - 1
    const buildEndStr = (year, monthIndex) => {
      const day = Calc.clampDay(year, monthIndex, cycleDay)
      return `${year}-${String(monthIndex + 1).padStart(2,'0')}-${String(day).padStart(2,'0')}`
    }
    // Check prev/current/next cycle ends and return the earliest due date >= today
    const candidates = [-1, 0, 1].map(offset => {
      const d = new Date(baseYear, baseMonthIndex + offset, 1)
      return resolveCardDueDate(card, buildEndStr(d.getFullYear(), d.getMonth()), ref)
    }).filter(d => d && String(d) >= ref).sort()
    return candidates[0] || ''
  }

  function shiftDateStr(dateStr, dayDelta = 0) {
    const [y, m, d] = String(dateStr || '').split('-').map(Number)
    if (!y || !m || !d) return ''
    const next = new Date(y, m - 1, d)
    next.setDate(next.getDate() + Number(dayDelta || 0))
    return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2,'0')}-${String(next.getDate()).padStart(2,'0')}`
  }

  // ── Fixed-day due-date + bank-holiday shift (new optional logic) ──
  // Default Thai bank holidays as MM-DD recurring entries. User can override
  // / extend per card via card.customHolidays.
  const DEFAULT_THAI_BANK_HOLIDAYS_MMDD = [
    '01-01', // วันขึ้นปีใหม่
    '04-06', // วันจักรี
    '04-13', '04-14', '04-15', // สงกรานต์
    '05-01', // วันแรงงาน
    '05-04', // วันฉัตรมงคล
    '06-03', // วันเฉลิมพระชนมพรรษาสมเด็จพระราชินี
    '07-28', // วันเฉลิมพระชนมพรรษา ร.10
    '08-12', // วันแม่
    '10-13', // วันคล้ายวันสวรรคต ร.9
    '10-23', // วันปิยมหาราช
    '12-05', // วันพ่อ
    '12-10', // วันรัฐธรรมนูญ
    '12-31', // วันสิ้นปี
  ]

  function clampFixedDueDay(day) {
    return Math.max(1, Math.min(31, Number(day) || 23))
  }

  function isWeekendDateStr(dateStr) {
    const [y, m, d] = String(dateStr || '').split('-').map(Number)
    if (!y || !m || !d) return false
    const dow = new Date(y, m - 1, d).getDay()
    return dow === 0 || dow === 6
  }

  function normalizeHolidayEntries(input) {
    const list = Array.isArray(input)
      ? input
      : String(input || '').split(/[\n,;]+/)
    return [...new Set(list
      .map(v => String(v || '').trim())
      .filter(Boolean)
      .map(v => {
        // YYYY-MM-DD
        const m1 = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
        if (m1) return `${m1[1]}-${String(m1[2]).padStart(2,'0')}-${String(m1[3]).padStart(2,'0')}`
        // MM-DD
        const m2 = v.match(/^(\d{1,2})-(\d{1,2})$/)
        if (m2) return `${String(m2[1]).padStart(2,'0')}-${String(m2[2]).padStart(2,'0')}`
        // DD/MM[/YYYY]
        const m3 = v.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/)
        if (m3) {
          if (m3[3]) {
            let yr = Number(m3[3])
            if (yr < 100) yr += 2000
            return `${yr}-${String(m3[2]).padStart(2,'0')}-${String(m3[1]).padStart(2,'0')}`
          }
          return `${String(m3[2]).padStart(2,'0')}-${String(m3[1]).padStart(2,'0')}`
        }
        return null
      })
      .filter(Boolean)
    )]
  }

  function isHolidayDateStr(dateStr, customHolidays = [], includeDefaults = true) {
    if (!dateStr) return false
    // 1) Bundled curated dataset (authoritative when year is covered)
    try {
      if (includeDefaults && typeof window !== 'undefined' && window.ThaiBankHolidays?.has?.(dateStr)) {
        return true
      }
    } catch (_) {}
    // 2) User-supplied customHolidays (always honoured)
    const norm = normalizeHolidayEntries(customHolidays)
    const mmdd = String(dateStr).slice(5)
    const pool = new Set(norm)
    // 3) Hardcoded MM-DD fallback, only for years outside the bundled dataset:
    // in a covered year it would add days that are not holidays.
    let yearCovered = false
    try { yearCovered = typeof window !== 'undefined' && window.ThaiBankHolidays?.yearCovered?.(String(dateStr).slice(0, 4)) === true } catch (_) {}
    if (includeDefaults && !yearCovered) DEFAULT_THAI_BANK_HOLIDAYS_MMDD.forEach(d => pool.add(d))
    return pool.has(dateStr) || pool.has(mmdd)
  }

  // Public surface — used by the wallet-form preview to render the data
  // version + coverage hint without reaching into the dataset directly.
  App._getThaiHolidayMeta = function() {
    try {
      const d = (typeof window !== 'undefined') ? window.ThaiBankHolidays : null
      if (!d) return null
      return {
        version: d.version || '',
        coverageFull: d.coverageFull || [],
        coverageFixedOnly: d.coverageFixedOnly || [],
      }
    } catch (_) { return null }
  }

  // Years after the full dataset only have fixed-date holidays: Buddhist
  // lunar holidays must be added per card, so the hint says which years.
  App._thaiHolidayCoverageText = function(meta) {
    const span = years => years.length ? (years.length > 1 ? `${years[0] + 543}–${years[years.length - 1] + 543}` : `${years[0] + 543}`) : ''
    const full = span(meta?.coverageFull || [])
    const fixed = span(meta?.coverageFixedOnly || [])
    return `อ้างอิงประกาศ ธปท. · ครบทุกวัน พ.ศ. ${full}${fixed ? ` · พ.ศ. ${fixed} มีเฉพาะวันหยุดวันที่ตายตัว ใส่วันพระเพิ่มในวันหยุดเพิ่มเติม` : ''}`
  }

  function shiftBackwardsToBusinessDay(dateStr, opts = {}) {
    const {
      customHolidays = [],
      includeDefaultHolidays = true,
      maxIterations = 20,
    } = opts
    let cursor = dateStr
    for (let i = 0; i < maxIterations; i++) {
      if (!isWeekendDateStr(cursor) && !isHolidayDateStr(cursor, customHolidays, includeDefaultHolidays)) {
        return cursor
      }
      const prev = shiftDateStr(cursor, -1)
      if (!prev || prev === cursor) break
      cursor = prev
    }
    return cursor
  }

  // Given the cycle-end date (YYYY-MM-DD), produce the calendar date for the
  // configured fixed payment day. If fixedDay <= cycleDay we roll into the
  // next month (e.g. cycle 31 → due 23 of next month).
  function buildFixedDueDateForCycleEnd(endStr, cycleDay, fixedDueDay) {
    const [y, m] = String(endStr || '').split('-').map(Number)
    if (!y || !m) return ''
    const fixedDay = clampFixedDueDay(fixedDueDay)
    const cycle = clampCycleDay(cycleDay)
    const monthOffset = fixedDay <= cycle ? 1 : 0
    const ref = new Date(y, (m - 1) + monthOffset, 1)
    const dueY = ref.getFullYear()
    const dueM = ref.getMonth()
    const clamped = Calc.clampDay(dueY, dueM, fixedDay)
    return `${dueY}-${String(dueM + 1).padStart(2,'0')}-${String(clamped).padStart(2,'0')}`
  }

  // Single resolver that returns the *effective* due date for a card given
  // a cycle-end date. Honours both legacy "afterCycle" mode and the new
  // "fixedDay + holiday shift" mode.
  function resolveCardDueDate(card, endStr, refDate = today()) {
    if (!card || !endStr) return ''
    const mode = String(card.dueDateMode || 'afterCycle')
    if (mode === 'fixedDay') {
      if (typeof CreditCardCycles !== 'undefined' && typeof CreditCardCycles.resolveDueDate === 'function') {
        return CreditCardCycles.resolveDueDate(card, endStr)
      }
      const cycleDay = clampCycleDay(card.cycleDay || 25)
      const fixedDay = clampFixedDueDay(card.fixedDueDay || card.dueDay || 23)
      const raw = buildFixedDueDateForCycleEnd(endStr, cycleDay, fixedDay)
      if (!raw) return ''
      if (card.holidayShiftEnabled === false) return raw
      return shiftBackwardsToBusinessDay(raw, {
        customHolidays: card.customHolidays || [],
        includeDefaultHolidays: card.includeDefaultHolidays !== false,
      })
    }
    // Legacy after-cycle behaviour preserved verbatim
    const dueAfterCycleDays = clampDueAfter(
      card.dueAfterCycleDays || deriveDueAfterCycleDays(clampCycleDay(card.cycleDay || 25), card.dueDay || 5, refDate)
    )
    return Calc.getCreditCardDueDate(endStr, dueAfterCycleDays)
  }
  App._buildNextDueDateFromCycle = (card, refDate) => buildNextDueDateFromCycle(card, refDate)

  function normalizeCreditCardWallets() {
    let changed = false
    ;(S.wallets || []).forEach(w => {
      if (w.type !== 'credit') return
      const cycleDay = clampCycleDay(w.cycleDay || 25)
      const dueAfterCycleDays = w.dueAfterCycleDays
        ? clampDueAfter(w.dueAfterCycleDays)
        : deriveDueAfterCycleDays(cycleDay, w.dueDay || 5, today())
      if (w.cycleDay !== cycleDay) { w.cycleDay = cycleDay; changed = true }
      if (w.dueAfterCycleDays !== dueAfterCycleDays) { w.dueAfterCycleDays = dueAfterCycleDays; changed = true }
      if (!Number(w.dueDay)) {
        const nextDue = Calc.getCreditCardDueDate(`${new Date().getFullYear()}-${String(new Date().getMonth()+1).padStart(2,'0')}-${String(Calc.clampDay(new Date().getFullYear(), new Date().getMonth(), cycleDay)).padStart(2,'0')}`, dueAfterCycleDays)
        const legacyDueDay = Number(String(nextDue).slice(-2)) || 5
        if (w.dueDay !== legacyDueDay) { w.dueDay = legacyDueDay; changed = true }
      }
      // New fixed-day fields — only set defaults, don't override existing
      if (!('dueDateMode' in w) || (w.dueDateMode !== 'afterCycle' && w.dueDateMode !== 'fixedDay')) {
        w.dueDateMode = 'afterCycle'
        changed = true
      }
      if (w.dueDateMode === 'fixedDay') {
        const fd = clampFixedDueDay(w.fixedDueDay || 23)
        if (w.fixedDueDay !== fd) { w.fixedDueDay = fd; changed = true }
        if (typeof w.holidayShiftEnabled !== 'boolean') {
          w.holidayShiftEnabled = true; changed = true
        }
        if (typeof w.includeDefaultHolidays !== 'boolean') {
          w.includeDefaultHolidays = true; changed = true
        }
        if (!Array.isArray(w.customHolidays)) {
          w.customHolidays = []; changed = true
        }
      }
    })
    return changed
  }

  function splitRuleListInput(value = '') {
    return [...new Set(String(value || '')
      .split(',')
      .map(v => String(v || '').trim())
      .filter(Boolean))]
  }
  App.splitRuleListInput = splitRuleListInput

  function parseRuleNumber(value, fallback = null) {
    const n = Number(value)
    return Number.isFinite(n) && n > 0 ? n : fallback
  }

  function normalizeCompareText(value = '') {
    return String(value || '')
      .toLowerCase()
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
  }

  function canonicalMerchantText(value = '') {
    return normalizeCompareText(value)
      .replace(/\b(co|company|ltd|limited|plc|public company limited|inc|corporation|corp|thailand|thai)\b/g, ' ')
      .replace(/[()'".,\/\\\-_:;&+]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  }

  function merchantAliasVariants(value = '') {
    const normalized = canonicalMerchantText(value)
    if (!normalized) return []
    const compact = normalized.replace(/\s+/g, '')
    const variants = new Set([normalized, compact])
    const aliasPairs = [
      ['7 11', '7 eleven'],
      ['7eleven', '7 eleven'],
      ['grabfood', 'grab food'],
      ['grabmart', 'grab mart'],
      ['lineman', 'line man'],
      ['food panda', 'foodpanda'],
      ['shopeefood', 'shopee food'],
      ['lazada', 'lazada thailand'],
    ]
    aliasPairs.forEach(([a, b]) => {
      const aNorm = canonicalMerchantText(a)
      const bNorm = canonicalMerchantText(b)
      if (normalized === aNorm || compact === aNorm.replace(/\s+/g, '')) variants.add(bNorm)
      if (normalized === bNorm || compact === bNorm.replace(/\s+/g, '')) variants.add(aNorm)
    })
    return [...variants].filter(Boolean)
  }

  function merchantTextsMatch(left = '', right = '') {
    const leftVariants = merchantAliasVariants(left)
    const rightVariants = merchantAliasVariants(right)
    if (!leftVariants.length || !rightVariants.length) return false
    return leftVariants.some(lv => rightVariants.some(rv => {
      if (lv === rv) return true
      const lvCompact = lv.replace(/\s+/g, '')
      const rvCompact = rv.replace(/\s+/g, '')
      if (lvCompact === rvCompact) return true
      return false
    }))
  }

  function expandRuleSubsets(rules = []) {
    const list = (rules || []).filter(Boolean)
    const maxRules = 12
    const bounded = list.slice(0, maxRules)
    const subsets = []
    const total = 1 << bounded.length
    for (let mask = 1; mask < total; mask++) {
      const subset = []
      for (let idx = 0; idx < bounded.length; idx++) {
        if (mask & (1 << idx)) subset.push(bounded[idx])
      }
      subsets.push(subset)
    }
    return subsets
  }

  function getStackingWarnings(rules = []) {
    const activeRules = (rules || []).filter(Boolean)
    if (activeRules.length <= 1) return []
    const exclusiveRules = activeRules.filter(rule => rule.allowStacking === false)
    if (!exclusiveRules.length) return []
    if (exclusiveRules.length === 1) {
      return [`${exclusiveRules[0].name}: โปรดตรวจสอบว่าใช้ร่วมกับสิทธิ์อื่นได้จริง`]
    }
    return [`มี ${exclusiveRules.length} สิทธิ์ที่ระบุว่าไม่ใช้ร่วมกัน โปรดตรวจสอบเงื่อนไขอีกครั้ง`]
  }

  function normalizeSelectedBenefitRules(rules = [], preferredRuleId = '') {
    const selected = (rules || []).filter(Boolean)
    if (selected.length <= 1) return selected
    const preferred = preferredRuleId
      ? selected.find(rule => String(rule.id || '') === String(preferredRuleId || ''))
      : null
    if (preferred) {
      if (preferred.allowStacking === false) return [preferred]
      return selected.filter(rule => rule.allowStacking !== false)
    }
    const exclusive = selected
      .filter(rule => rule.allowStacking === false)
      .sort((a, b) => Number(b.priority || 0) - Number(a.priority || 0) || String(a.id || '').localeCompare(String(b.id || '')))[0]
    return exclusive ? [exclusive] : selected
  }

  function inferCategoryIdsFromText(text = '') {
    const hay = normalizeCompareText(text)
    if (!hay) return []
    return (S.categories?.expense || [])
      .filter(cat => {
        const label = normalizeCompareText(cat?.label || '')
        return label && hay.includes(label)
      })
      .map(cat => cat.id)
  }

  function categoryConditionMatches(ruleCategory = '', txCategoryId = '') {
    const ruleValue = normalizeCompareText(ruleCategory)
    const txValue = normalizeCompareText(txCategoryId)
    if (!ruleValue) return false
    if (ruleValue === txValue) return true
    const txCat = (S.categories?.expense || []).find(cat => String(cat.id || '') === String(txCategoryId || ''))
    const txLabel = normalizeCompareText(txCat?.label || '')
    if (txLabel && ruleValue === txLabel) return true
    const ruleCat = (S.categories?.expense || []).find(cat =>
      normalizeCompareText(cat?.id || '') === ruleValue ||
      normalizeCompareText(cat?.label || '') === ruleValue
    )
    return !!ruleCat && String(ruleCat.id || '') === String(txCategoryId || '')
  }

  function inferChannelsFromText(text = '') {
    const hay = normalizeCompareText(text)
    const channels = []
    if (/(online|ออนไลน์|app|application|website|web site|e-commerce|ช้อปออนไลน์|ผ่านแอป|ผ่านเว็บไซต์)/.test(hay)) channels.push('online')
    if (/(truemoney|true money|ทรูมันนี่|wallet|วอลเล็ต)/.test(hay)) channels.push('truemoney')
    if (/(line pay|ไลน์เพย์)/.test(hay)) channels.push('line_pay')
    if (/(shopeepay|shopee pay|ช้อปปี้เพย์)/.test(hay)) channels.push('shopeepay')
    if (/(rabbit line pay|แรบบิท)/.test(hay)) channels.push('rabbit_line_pay')
    if (/(qr|scan to pay|สแกน|พร้อมเพย์)/.test(hay)) channels.push('qr_payment')
    if (/(offline|หน้าร้าน|สาขา|in-store|in store|onsite|ออฟไลน์)/.test(hay)) channels.push('offline')
    return [...new Set(channels)]
  }

  function resolveBenefitTxChannel(tx = {}) {
    const direct = String(tx?.channel || '').trim()
    if (direct) return direct
    const inferred = inferChannelsFromText(`${tx?.merchant || ''} ${tx?.note || ''}`)
    return inferred[0] || ''
  }
  App._resolveBenefitTxChannel = resolveBenefitTxChannel

  function resolveBenefitTxDate(tx = {}) {
    const override = String(tx?.benefitDateOverride || '').trim()
    const raw = override || String(tx?.date || '').trim()
    if (!raw) return ''
    const isoDate = raw.match(/^(\d{4}-\d{2}-\d{2})/)
    if (isoDate?.[1]) return isoDate[1]
    const parsed = parseDateToISO(raw)
    return parsed || raw.slice(0, 10)
  }
  App._resolveBenefitTxDate = resolveBenefitTxDate

  const ONLINE_CHANNEL_ALIASES = new Set(['online', 'truemoney', 'line_pay', 'shopeepay', 'rabbit_line_pay', 'qr_payment'])
  function channelMatches(ruleChannel = '', txChannel = '') {
    const ruleValue = normalizeCompareText(ruleChannel)
    const txValue = normalizeCompareText(txChannel)
    if (!ruleValue || ruleValue === 'any') return true
    if (!txValue) return false
    if (ruleValue === txValue) return true
    const opts = App.getBenefitChannelOptions?.() || []
    const ruleOpt = opts.find(([value, label]) =>
      normalizeCompareText(value) === ruleValue || normalizeCompareText(label) === ruleValue
    )
    const txOpt = opts.find(([value, label]) =>
      normalizeCompareText(value) === txValue || normalizeCompareText(label) === txValue
    )
    if (ruleOpt && txOpt && String(ruleOpt[0]) === String(txOpt[0])) return true
    if (ruleValue === 'online' && ONLINE_CHANNEL_ALIASES.has(txValue)) return true
    if (ruleOpt && ruleOpt[0] === 'online' && ONLINE_CHANNEL_ALIASES.has(txOpt?.[0] || txValue)) return true
    return false
  }
  App._channelMatches = channelMatches

  function normalizeTrackChannels(trigger = {}, rule = {}) {
    const legacyChannel = trigger.trackChannel || rule.unlockCondition?.channel || ''
    const raw = Array.isArray(trigger.trackChannels) ? trigger.trackChannels : (legacyChannel ? [legacyChannel] : [])
    return [...new Set(raw.map(v => String(v || '').trim()).filter(Boolean))]
  }

  function getTriggerTrackChannels(trigger = {}) {
    return normalizeTrackChannels(trigger)
  }

  function channelMatchesAny(ruleChannels = [], txChannel = '') {
    const channels = Array.isArray(ruleChannels) ? ruleChannels.filter(Boolean) : []
    if (!channels.length) return true
    return channels.some(value => channelMatches(value, txChannel))
  }

  function formatTrackChannelLabel(channels = []) {
    const values = Array.isArray(channels) ? channels.filter(Boolean) : []
    if (!values.length) return ''
    const opts = App.getBenefitChannelOptions?.() || []
    return values.map(value => opts.find(([v]) => v === value)?.[1] || value).join(', ')
  }

  function parseDateToISO(raw = '', fallbackYear = new Date().getFullYear()) {
    const value = String(raw || '').trim()
    if (!value) return ''
    let match = value.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/)
    if (match) {
      const year = Number(match[1])
      const month = Number(match[2])
      const day = Number(match[3])
      if (year && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        return `${String(year).padStart(4,'0')}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`
      }
    }
    match = value.match(/(\d{1,2})[-/.](\d{1,2})(?:[-/.](\d{2,4}))?/)
    if (match) {
      const day = Number(match[1])
      const month = Number(match[2])
      let year = match[3] ? Number(match[3]) : Number(fallbackYear)
      if (year > 2400) year -= 543
      if (year < 100) year += 2000
      if (year && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        return `${String(year).padStart(4,'0')}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`
      }
    }
    return ''
  }

  function getRuleEligibility(txDraft = {}, rule = {}) {
    const cond = rule.suggestedConditions || {}
    const categories = Array.isArray(cond.categories) ? cond.categories : []
    const merchants = Array.isArray(cond.merchants) ? cond.merchants : []
    const excludedMerchants = Array.isArray(cond.excludedMerchants) ? cond.excludedMerchants : []
    const channels = Array.isArray(cond.channels) ? cond.channels : []
    const amount = benefitCalculationAmount(txDraft)
    const categoryId = String(txDraft.categoryId || '').trim()
    const merchant = normalizeCompareText(txDraft.merchant || '')
    const channel = normalizeCompareText(String(txDraft.channel || '').trim() || resolveBenefitTxChannel(txDraft))
    const date = resolveBenefitTxDate(txDraft) || today()
    const categoryMatch = !categories.length || categories.some(value => categoryConditionMatches(value, categoryId))
    const merchantConditionMatch = merchants.length > 0 && merchants.some(v => merchantTextsMatch(v, merchant))
    const merchantMatch = !merchants.length || merchantConditionMatch
    const excludedMatch = excludedMerchants.length > 0 && !!merchant
      && excludedMerchants.some(v => merchantTextsMatch(v, merchant))
    // When called from the card-picker suggestion context with no channel selected yet,
    // treat channel conditions as satisfied (channel = "not yet chosen") so channel-specific
    // rules still appear in estimates. Actual saving always has a concrete channel value.
    const channelMatch = !channels.length
      || (txDraft._forSuggestion && !channel && merchants.length === 0)
      || channels.some(value => channelMatches(value, channel))
    const channelConditionMatch = channels.length > 0 && channelMatch
    const matchMode = cond.merchantChannelMatchMode === 'any' ? 'any' : 'all'
    const hasBothMerchantAndChannelConditions = merchants.length > 0 && channels.length > 0
    // Existing rules keep intersection semantics. Rules explicitly configured as "any"
    // accept either dimension; when both match, channel scope wins for cap accounting.
    const merchantChannelMatch = !excludedMatch && (matchMode === 'any' && hasBothMerchantAndChannelConditions
      ? merchantConditionMatch || channelConditionMatch
      : merchantMatch && channelMatch)
    const capScopes = matchMode === 'any' && hasBothMerchantAndChannelConditions
      ? channelConditionMatch ? ['channel'] : merchantConditionMatch ? ['merchant'] : []
      : ['merchant', 'channel']
    const minSpend = Number(cond.minSpend || 0)
    const minSpendMatch = !minSpend || amount >= minSpend
    const timeMatch = ruleIsInActiveWindow(rule, date)
    const reasons = []
    if (!timeMatch) reasons.push('อยู่นอกช่วงวันที่ของกฎนี้')
    if (!categoryMatch) reasons.push('หมวดหมู่ไม่ตรงเงื่อนไข')
    if (excludedMatch) reasons.push('ร้านค้านี้ถูกยกเว้นจากกฎ')
    else if (!merchantChannelMatch) reasons.push('ร้านค้าหรือช่องทางไม่ตรงเงื่อนไข')
    if (!minSpendMatch) reasons.push(`ไม่ถึงยอดขั้นต่ำ ${money(minSpend)}`)
    return {
      matched: timeMatch && categoryMatch && merchantChannelMatch && minSpendMatch,
      reasons,
      categoryMatch,
      merchantMatch,
      merchantConditionMatch,
      excludedMatch,
      channelMatch,
      channelConditionMatch,
      matchMode,
      capScopes,
      capScope: capScopes.length === 1 ? capScopes[0] : capScopes.length ? 'both' : '',
      minSpendMatch,
      timeMatch,
    }
  }

  function getBenefitCapScopes(rule = {}, eligibility = {}) {
    if (Array.isArray(eligibility.capScopes) && eligibility.capScopes.length) return eligibility.capScopes
    if (eligibility.capScope === 'merchant' || eligibility.capScope === 'channel') return [eligibility.capScope]
    return ['merchant', 'channel']
  }

  function txExplicitRewardRuleIds(tx = {}) {
    return Array.isArray(tx?.rewardRuleIds)
      ? tx.rewardRuleIds.map(id => String(id || '')).filter(Boolean)
      : null
  }

  function txShouldCountForRule(tx = {}, rule = {}, ruleId = '') {
    const explicitIds = txExplicitRewardRuleIds(tx)
    // Once rewardRuleIds exists it is the user's authoritative selection.
    // An empty array means "no benefit rules", not "fall back to auto matching".
    if (explicitIds) return explicitIds.includes(String(ruleId || rule.id || ''))
    const rows = Array.isArray(tx?.rewardEstimate?.rules) ? tx.rewardEstimate.rules : []
    if (rows.some(row => String(row.ruleId || '') === String(ruleId || rule.id || ''))) return true
    if (!rule || (!rule.id && !rule.suggestedConditions && !rule.rewardTrigger)) return false
    return getRuleEligibility(tx, rule).matched
  }

  function benefitCalculationAmount(tx = {}) {
    if (typeof App.getBenefitCalculationAmount === 'function') return App.getBenefitCalculationAmount(tx)
    const base = Number(tx?.benefitBaseAmount)
    if (Number.isFinite(base) && base > 0) return Math.round(base * 100) / 100
    return Math.round(Number(tx?.amount || 0) * 100) / 100
  }

  function normalizeBenefitRule(rule = {}, cardId = '') {
    const suggestedConditions = rule.suggestedConditions || {}
    const cashback = rule.cashback || {}
    const discount = rule.discount || {}
    const points = rule.points || {}
    const limits = rule.limits || {}
    const validity = rule.validity || {}
    const rewardTrigger = rule.rewardTrigger || {}
    const trackChannels = normalizeTrackChannels(rewardTrigger, rule)
    const hasExistingCycleHint = !!(validity.statementCycleHint || rule.cycleMode || limits.cycleMode)
    const hasCycleRewardCap = Number(limits.maxRewardAmountPerCycle || 0) > 0
    const cycleHintText = normalizeCompareText(`${rule.name || ''} ${rule.description || ''}`)
    const cycleHint = validity.statementCycleHint === 'calendar_month'
      || rule.cycleMode === 'calendar_month'
      || limits.cycleMode === 'calendar_month'
      // The name only stands in for a choice nobody made.
      || (!hasExistingCycleHint && /(เดือนปฏิทิน|ต่อเดือน|\/เดือน|รอบเดือน|calendar month|per month|monthly)/i.test(cycleHintText))
      || (!hasExistingCycleHint && hasCycleRewardCap && rule.isBaseRule !== true && rule.source !== 'legacy')
      ? 'calendar_month'
      : 'statement_cycle'
    return {
      id: String(rule.id || genId()),
      cardId: String(rule.cardId || cardId || ''),
      name: String(rule.name || 'New rule').trim(),
      active: rule.active !== false,
      type: ['cashback', 'points', 'both', 'discount'].includes(rule.type) ? rule.type : 'cashback',
      description: String(rule.description || '').trim(),
      suggestedConditions: {
        categories:        Array.isArray(suggestedConditions.categories) ? suggestedConditions.categories.filter(Boolean) : [],
        merchants:         Array.isArray(suggestedConditions.merchants) ? suggestedConditions.merchants.filter(Boolean) : [],
        excludedMerchants: Array.isArray(suggestedConditions.excludedMerchants) ? suggestedConditions.excludedMerchants.filter(Boolean) : [],
        channels:          Array.isArray(suggestedConditions.channels) ? suggestedConditions.channels.filter(Boolean) : [],
        merchantChannelMatchMode: suggestedConditions.merchantChannelMatchMode === 'any' ? 'any' : 'all',
        minSpend:          parseRuleNumber(suggestedConditions.minSpend, null),
      },
      validity: {
        mode: validity.mode === 'range' ? 'range' : 'always',
        startDate: String(validity.startDate || '').trim(),
        endDate: String(validity.endDate || '').trim(),
        statementCycleHint: cycleHint,
      },
      cashback: {
        mode: cashback.mode === 'fixed' ? 'fixed' : 'percent',
        rate: parseRuleNumber(cashback.rate, null),
        fixedAmount: parseRuleNumber(cashback.fixedAmount, null),
        everyBaht: parseRuleNumber(cashback.everyBaht, null),
      },
      discount: {
        mode: discount.mode === 'fixed' ? 'fixed' : 'percent',
        rate: parseRuleNumber(discount.rate, null),
        fixedAmount: parseRuleNumber(discount.fixedAmount, null),
      },
      points: {
        bahtPerPoint: parseRuleNumber(points.bahtPerPoint, null),
        multiplier: parseRuleNumber(points.multiplier, 1) || 1,
        multiplierMode: points.multiplierMode === 'total' ? 'total' : 'total',
      },
      limits: {
        maxEligibleSpendPerTx: parseRuleNumber(limits.maxEligibleSpendPerTx, null),
        maxEligibleSpendPerCycle: parseRuleNumber(limits.maxEligibleSpendPerCycle, null),
        maxRewardAmountPerTx: parseRuleNumber(limits.maxRewardAmountPerTx, null),
        maxRewardAmountPerCycle: parseRuleNumber(limits.maxRewardAmountPerCycle, null),
        maxEligibleSpendPerMerchantPerCycle: parseRuleNumber(limits.maxEligibleSpendPerMerchantPerCycle, null),
        maxRewardAmountPerMerchantPerCycle: parseRuleNumber(limits.maxRewardAmountPerMerchantPerCycle, null),
        maxEligibleSpendPerChannelPerCycle: parseRuleNumber(limits.maxEligibleSpendPerChannelPerCycle, null),
        maxRewardAmountPerChannelPerCycle: parseRuleNumber(limits.maxRewardAmountPerChannelPerCycle, null),
      },
      rewardTrigger: {
        mode: rewardTrigger.mode === 'cycle_spend_threshold' ? 'cycle_spend_threshold' : 'none',
        thresholdAmount: parseRuleNumber(rewardTrigger.thresholdAmount, null),
        grantMode: rewardTrigger.grantMode === 'every_threshold' ? 'every_threshold' : 'once_per_cycle',
        trackChannels,
        trackChannel: trackChannels[0] || '',
      },
      allowStacking: rule.allowStacking !== false,
      isBaseRule: !!rule.isBaseRule,
      priority: Number.isFinite(Number(rule.priority)) ? Number(rule.priority) : 0,
      source: String(rule.source || '').trim(),
    }
  }
  App.normalizeBenefitRule = normalizeBenefitRule

  function validateBenefitRule(rule = {}) {
    const validity = rule.validity || {}
    if (validity.mode === 'range' && validity.startDate && validity.endDate && validity.startDate > validity.endDate) {
      return 'วันเริ่มสิทธิ์ต้องไม่อยู่หลังวันสิ้นสุด'
    }
    if (rule.active === false) return ''
    const cashbackValid = Number(rule.cashback?.[rule.cashback?.mode === 'fixed' ? 'fixedAmount' : 'rate'] || 0) > 0
    const discountValid = Number(rule.discount?.[rule.discount?.mode === 'fixed' ? 'fixedAmount' : 'rate'] || 0) > 0
    const pointsValid = Number(rule.points?.bahtPerPoint || 0) > 0 && Number(rule.points?.multiplier || 0) > 0
    if (rule.type === 'cashback' && !cashbackValid) return 'กรุณาระบุอัตราหรือยอดเงินคืนให้มากกว่า 0'
    if (rule.type === 'discount' && !discountValid) return 'กรุณาระบุอัตราหรือยอดส่วนลดให้มากกว่า 0'
    if (rule.type === 'points' && !pointsValid) return 'กรุณาระบุจำนวนบาทต่อคะแนนให้มากกว่า 0'
    if (rule.type === 'both' && !cashbackValid && !discountValid && !pointsValid) return 'กรุณาระบุรางวัลอย่างน้อย 1 ประเภท'
    if (rule.rewardTrigger?.mode === 'cycle_spend_threshold' && !(Number(rule.rewardTrigger?.thresholdAmount || 0) > 0)) {
      return 'กรุณาระบุยอดสะสม threshold ให้มากกว่า 0'
    }
    return ''
  }
  App.validateBenefitRule = validateBenefitRule

  function buildLegacyBenefitRules(cardId, legacy = {}) {
    const rules = []
    const p = legacy.points || {}
    const c = legacy.cashback || {}
    const legacyEnabled = legacy.enabled !== false
    if (legacyEnabled && p.enabled !== false && (p.enabled || Number(p.bahtPerPoint || 0) > 0)) {
      rules.push(normalizeBenefitRule({
        id: `legacy-points-${cardId}`,
        cardId,
        name: 'Base points',
        active: true,
        type: 'points',
        description: '',
        suggestedConditions: { minSpend: null },
        points: {
          bahtPerPoint: Number(p.bahtPerPoint || 0) || null,
          multiplier: Number(p.multiplier || 1) || 1,
          multiplierMode: 'total',
        },
        limits: {
          maxRewardAmountPerTx: Number(p.maxPerTxn || 0) || null,
          maxRewardAmountPerCycle: Number(p.maxPerCycle || 0) || null,
        },
        allowStacking: true,
        isBaseRule: true,
        priority: 10,
        source: 'legacy',
      }, cardId))
    }
    if (legacyEnabled && c.enabled !== false && (c.enabled || Number(c.percent || 0) > 0)) {
      rules.push(normalizeBenefitRule({
        id: `legacy-cashback-${cardId}`,
        cardId,
        name: 'Base cashback',
        active: true,
        type: 'cashback',
        description: '',
        suggestedConditions: { minSpend: Number(c.minSpend || 0) || null },
        cashback: {
          mode: 'percent',
          rate: Number(c.percent || 0) || null,
          fixedAmount: null,
          everyBaht: Number(c.everyBaht || 0) || null,
        },
        limits: {
          maxRewardAmountPerTx: Number(c.maxPerTxn || 0) || null,
          maxRewardAmountPerCycle: Number(c.maxPerCycle || 0) || null,
        },
        allowStacking: false,
        isBaseRule: true,
        priority: 5,
        source: 'legacy',
      }, cardId))
    }
    return rules
  }

  function ensureCCBenefitRulesState() {
    S.ccBenefits ||= {}
    S.ccBenefitRules ||= []
    S.migrations ||= {}
    const next = []
    const existingIds = new Set()
    ;(S.ccBenefitRules || []).forEach(rule => {
      if (rule?.type === 'note' || rule?.type === 'exclusion') return
      const normalized = normalizeBenefitRule(rule, rule.cardId || '')
      const legacyCashback = S.ccBenefits?.[normalized.cardId]?.cashback || {}
      // Older migrations dropped everyBaht from the generated legacy rule. Repair
      // that persisted rule from the legacy source instead of losing the block size.
      if (normalized.source === 'legacy' && normalized.type === 'cashback'
        && !(Number(normalized.cashback?.everyBaht) > 0)
        && Number(legacyCashback.everyBaht || 0) > 0) {
        normalized.cashback.everyBaht = Number(legacyCashback.everyBaht)
      }
      next.push(normalized)
      if (normalized.id) existingIds.add(String(normalized.id))
    })
    Object.keys(S.ccBenefits || {}).forEach(cardId => {
      buildLegacyBenefitRules(cardId, S.ccBenefits?.[cardId] || {}).forEach(rule => {
        if (existingIds.has(String(rule.id)) || S.migrations[`benefitRuleRemoved:${rule.id}`]) return
        next.push(rule)
        existingIds.add(String(rule.id))
      })
    })
    S.ccBenefitRules = next
    if (typeof S.migrations.ccBenefitRulesV1 !== 'boolean') S.migrations.ccBenefitRulesV1 = true
  }
  App.ensureCCBenefitRulesState = ensureCCBenefitRulesState
  App.getCyclePeriodForDate = function(cardId, refDate, rule) {
    return getCyclePeriodForDate(cardId, refDate || today(), rule || null)
  }
  App.getBenefitRuleSheetCyclePeriod = function(cardId, refDate, rule) {
    const safeRefDate = String(refDate || today()).slice(0, 10)
    const cycleHint = String(rule?.validity?.statementCycleHint || 'statement_cycle').trim()
    if (cycleHint === 'calendar_month') {
      const [year, month] = safeRefDate.split('-').map(Number)
      const safeYear = year || new Date().getFullYear()
      const safeMonth = month || 1
      const lastDay = new Date(safeYear, safeMonth, 0).getDate()
      return {
        start: `${String(safeYear).padStart(4, '0')}-${String(safeMonth).padStart(2, '0')}-01`,
        end: `${String(safeYear).padStart(4, '0')}-${String(safeMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
        statementId: '',
      }
    }
    return getCyclePeriodForDate(cardId, safeRefDate, rule || null)
  }
  App.getOpenCyclePeriodForDate = function(cardId, refDate, rule) {
    return getOpenCyclePeriodForDate(cardId, refDate || today(), rule || null)
  }
  function resolveBenefitShiftRule(txDraft = {}) {
    const cardId = String(txDraft.walletId || '')
    if (!cardId) return null
    ensureCCBenefitRulesState()
    const rules = (S.ccBenefitRules || []).filter(rule => String(rule.cardId || '') === cardId && rule.active !== false)
    const byId = new Map(rules.map(rule => [String(rule.id || ''), rule]))
    const selectedIds = Array.isArray(txDraft.rewardRuleIds) ? txDraft.rewardRuleIds.map(id => String(id || '')).filter(Boolean) : []
    for (const id of selectedIds) {
      const rule = byId.get(id)
      if (rule) return rule
    }
    return (App.getSuggestedBenefitRules?.(txDraft) || []).find(rule => rule.suggested && rule.active !== false) || null
  }
  App.getBenefitCycleShiftOption = function(txDraft = {}) {
    const cardId = String(txDraft.walletId || '')
    const card = walletById(cardId)
    const txDate = String(txDraft.date || today()).slice(0, 10)
    if (!card || card.type !== 'credit' || txDraft.type !== 'expense' || !txDate) return { available: false }
    const rule = resolveBenefitShiftRule(txDraft)
    const cycle = getOpenCyclePeriodForDate(cardId, txDate, rule)
    const nextCycleStart = shiftDateStr(cycle.end, 1)
    const windowStart = shiftDateStr(nextCycleStart, -5)
    const windowEnd = shiftDateStr(nextCycleStart, -1)
    const nextCycle = getOpenCyclePeriodForDate(cardId, nextCycleStart, rule)
    const available = txDate >= windowStart && txDate <= windowEnd
    return {
      available,
      active: String(txDraft.benefitDateOverride || '') === nextCycleStart,
      nextCycleStart,
      nextCycleEnd: nextCycle.end,
      windowStart,
      windowEnd,
      label: `นับสิทธิ์ในรอบ ${thaiDate(nextCycle.start)} - ${thaiDate(nextCycle.end)}`,
      spendDateLabel: thaiDate(txDate),
      benefitDateLabel: thaiDate(nextCycleStart),
    }
  }
  App.setBenefitCycleShiftNext = function(enabled) {
    S.tx ||= {}
    if (enabled) {
      const option = App.getBenefitCycleShiftOption?.(S.tx)
      if (option?.available && option.nextCycleStart) S.tx.benefitDateOverride = option.nextCycleStart
    } else {
      delete S.tx.benefitDateOverride
    }
    S.tx.rewardEstimate = null
    App._renderAddTxDetail?.()
  }
  function injectBenefitCycleShiftControl() {
    try {
      if (!S.tx || S.tx.type !== 'expense') return
      const option = App.getBenefitCycleShiftOption?.(S.tx)
      const box = document.getElementById('add-tx-content')
      if (!box) return
      box.querySelector('.benefit-cycle-shift-panel')?.remove()
      if (!option?.available) return
      const active = String(S.tx.benefitDateOverride || '') === String(option.nextCycleStart || '')
      const panel = document.createElement('div')
      panel.className = 'benefit-cycle-shift-panel'
      // Calm (r215): a switch row like the form's others; the sub-line says
      // which cycle the benefit lands in once it is on.
      panel.innerHTML = `<div class="cm-card benefit-cycle-shift-calm"><div class="cm-row"><span class="cm-row-main"><span class="cm-row-title" id="benefit-cycle-shift-label">${esc(option.label || 'นับสิทธิ์ในรอบบิลถัดไป')}</span><span class="cm-row-sub">${active ? `ใช้จ่าย ${esc(option.spendDateLabel)} · นับสิทธิ์ ${esc(option.benefitDateLabel)}` : 'ใช้เมื่อรายการใกล้วันตัดรอบและธนาคารอาจโพสต์เข้ารอบถัดไป'}</span></span><button type="button" class="cm-toggle" role="switch" aria-checked="${active ? 'true' : 'false'}" aria-labelledby="benefit-cycle-shift-label" onclick="App.setBenefitCycleShiftNext(${active ? 'false' : 'true'})"></button></div></div>`
      box.querySelector('.form-split-row')?.insertAdjacentElement('afterend', panel)
      return
    } catch (err) {
      console.warn('[Benefits] inject cycle shift toggle failed', err)
    }
  }
  MTScreenHooks.register('addTransactionDetail', 'benefits.cycle-shift', function () {
    injectBenefitCycleShiftControl()
  }, { priority: 40 })
  const prevBenefitShiftTxField = App._txField?.bind(App)
  App._txField = function(key, value) {
    prevBenefitShiftTxField?.(key, value)
    if (S.tx && (key === 'date' || key === 'walletId' || key === 'type')) {
      const option = App.getBenefitCycleShiftOption?.(S.tx)
      if (!option?.available || (S.tx.benefitDateOverride && S.tx.benefitDateOverride !== option.nextCycleStart)) {
        delete S.tx.benefitDateOverride
      }
    }
  }
  App._getRuleEligibility = function(tx, rule) { return getRuleEligibility(tx, rule) }
  App._normalizeCompareText = normalizeCompareText
  App._inferCategoryIdsFromText = inferCategoryIdsFromText
  App._txShouldCountForRule = function(tx, rule, ruleId) { return txShouldCountForRule(tx, rule, ruleId) }

  function getCyclePeriodForDate(cardId, refDate = today(), rule = null) {
    const cycleHint = String(rule?.validity?.statementCycleHint || 'statement_cycle').trim()
    if (cycleHint === 'calendar_month') {
      const [year, month] = String(refDate || today()).split('-').map(Number)
      const lastDay = new Date(year, month, 0).getDate()
      return {
        start: `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01`,
        end: `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
        statementId: '',
      }
    }
    return getOpenCyclePeriodForDate(cardId, refDate, rule)
  }

  function getOpenCyclePeriodForDate(cardId, refDate = today(), rule = null) {
    const cycleHint = String(rule?.validity?.statementCycleHint || 'statement_cycle').trim()
    if (cycleHint === 'calendar_month') {
      const [year, month] = String(refDate || today()).split('-').map(Number)
      const lastDay = new Date(year, month, 0).getDate()
      return {
        start: `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01`,
        end: `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
        statementId: '',
      }
    }
    const card = walletById(cardId) || {}
    const cycleDay = clampCycleDay(card.cycleDay || 25)
    const [ry, rm, rd] = String(refDate || today()).split('-').map(Number)
    const refYear = ry || new Date().getFullYear()
    const refMonthIndex = (rm || 1) - 1
    const refDay = rd || 1
    const currentEndDay = Calc.clampDay(refYear, refMonthIndex, cycleDay)
    const endBase = refDay > currentEndDay
      ? new Date(refYear, refMonthIndex + 1, 1)
      : new Date(refYear, refMonthIndex, 1)
    const endDay = Calc.clampDay(endBase.getFullYear(), endBase.getMonth(), cycleDay)
    const end = new Date(endBase.getFullYear(), endBase.getMonth(), endDay)
    const prevEndBase = new Date(end.getFullYear(), end.getMonth() - 1, 1)
    const prevEndDay = Calc.clampDay(prevEndBase.getFullYear(), prevEndBase.getMonth(), cycleDay)
    const start = new Date(prevEndBase.getFullYear(), prevEndBase.getMonth(), prevEndDay + 1)
    const dateStr = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    const startStr = dateStr(start)
    const endStr = dateStr(end)
    return { start: startStr, end: endStr, statementId: `${cardId || ''}:${startStr}:${endStr}` }
  }

  function rewardTotalForRuleResult(result = {}, rule = {}) {
    if (rule.type === 'points') return Number(result.points || 0)
    if (rule.type === 'cashback') return Number(result.cashback || 0)
    if (rule.type === 'discount') return Number(result.discount || 0)
    return Number(result.cashback || 0) + Number(result.points || 0) + Number(result.discount || 0)
  }

  const DEFAULT_POINT_VALUE_POINTS = 1000
  const DEFAULT_POINT_VALUE_BAHT = 100
  App.DEFAULT_POINT_VALUE_POINTS = DEFAULT_POINT_VALUE_POINTS
  App.DEFAULT_POINT_VALUE_BAHT = DEFAULT_POINT_VALUE_BAHT

  function normalizePointValueConfig(raw = null) {
    const avgPoints = Number(raw?.avgPoints || 0)
    const avgBaht = Number(raw?.avgBaht || 0)
    if (!(avgPoints > 0) || !(avgBaht > 0)) return null
    return {
      avgPoints: Math.round(avgPoints * 100) / 100,
      avgBaht: Math.round(avgBaht * 100) / 100,
    }
  }
  App.normalizePointValueConfig = normalizePointValueConfig

  App.getCardPointValueConfig = function(cardId, options = {}) {
    const useFallback = options?.useFallback !== false
    const rewardAccount = App.getRewardAccountForCard?.(cardId)
    const accountValue = normalizePointValueConfig(rewardAccount?.pointsValue || null)
    if (accountValue) return { ...accountValue, source: 'reward_account', accountId: rewardAccount.id }
    const benefit = App._benefit?.(cardId) || S.ccBenefits?.[cardId] || {}
    const legacyValue = normalizePointValueConfig(benefit?.pointsValue || null)
    if (legacyValue) return { ...legacyValue, source: 'legacy_card' }
    if (!useFallback) return null
    return {
      avgPoints: DEFAULT_POINT_VALUE_POINTS,
      avgBaht: DEFAULT_POINT_VALUE_BAHT,
      source: 'fallback',
    }
  }

  App.getCardPointValueTHB = function(cardId, options = {}) {
    const cfg = App.getCardPointValueConfig?.(cardId, options)
    if (!cfg) return 0
    return Number(cfg.avgBaht || 0) / Math.max(1, Number(cfg.avgPoints || 0))
  }

  App.pointsToEstimatedBaht = function(cardId, points = 0, options = {}) {
    const pointValueTHB = App.getCardPointValueTHB?.(cardId, options) || 0
    return Math.round(Number(points || 0) * pointValueTHB * 100) / 100
  }

  App.formatPointsWithEstimatedValue = function(cardId, points = 0, options = {}) {
    const totalPoints = Math.floor(Number(points || 0))
    if (!(totalPoints > 0)) return ''
    const estimatedBaht = App.pointsToEstimatedBaht?.(cardId, totalPoints, options) || 0
    if (!(estimatedBaht > 0)) return `${totalPoints.toLocaleString('en-US')} คะแนน`
    return `${totalPoints.toLocaleString('en-US')} คะแนน (~${money(estimatedBaht)})`
  }

  App.decorateRewardEstimateValues = function(cardId, estimate = null) {
    if (!estimate) return estimate
    const rewardNowValue = rewardTotalForRanking({
      cashback: estimate.cashback,
      discount: estimate.discount,
      points: estimate.points,
    }, cardId)
    const rewardPotentialValue = rewardTotalForRanking({
      cashback: estimate.potentialCashback ?? estimate.cashback,
      discount: estimate.potentialDiscount ?? estimate.discount,
      points: estimate.potentialPoints ?? estimate.points,
    }, cardId)
    return {
      ...estimate,
      rewardNowValue: Math.round(rewardNowValue * 100) / 100,
      rewardPotentialValue: Math.round(rewardPotentialValue * 100) / 100,
    }
  }

  function rewardTotalForRanking(result = {}, cardId = '') {
    const pointValueTHB = App.getCardPointValueTHB?.(cardId) || 0
    return Number(result.cashback || 0) + Number(result.discount || 0) + (Number(result.points || 0) * pointValueTHB)
  }

  function clamp01(value) {
    return Math.max(0, Math.min(1, Number(value || 0)))
  }

  function isoDayDiff(startDate = '', endDate = '') {
    const start = new Date(`${String(startDate || '').slice(0, 10)}T00:00:00`)
    const end = new Date(`${String(endDate || '').slice(0, 10)}T00:00:00`)
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) return null
    return Math.round((end.getTime() - start.getTime()) / 86400000)
  }

  function summarizeUnlockConfidence(row = {}, cardId = '') {
    const rewardNowValue = rewardTotalForRanking({ cashback: row.cashback, discount: row.discount, points: row.points }, cardId)
    const rewardPotentialValue = rewardTotalForRanking({ cashback: row.potentialCashback, discount: row.potentialDiscount, points: row.potentialPoints }, cardId)
    if (!row.rewardPending || rewardPotentialValue <= rewardNowValue) {
      return {
        unlockConfidence: 1,
        rewardNowValue,
        rewardPotentialValue,
        weightedRewardValue: rewardNowValue,
        confidenceReason: 'reward available now',
      }
    }
    const threshold = Math.max(0, Number(row.triggerThresholdAmount || 0))
    const progressBefore = Math.max(0, Number(row.triggerChannelSpendBefore || 0))
    const progressAfter = Math.max(0, Number(row.triggerChannelSpendAfter || 0))
    const currentContribution = Math.max(0, progressAfter - progressBefore)
    const remainingBefore = Math.max(0, threshold - progressBefore)
    const lacking = Math.max(0, threshold - progressAfter)
    const gapScore = threshold > 0 ? clamp01(1 - (lacking / threshold)) : 1
    const cycleLength = Math.max(1, (isoDayDiff(row.cycleStart, row.cycleEnd) ?? 29) + 1)
    const daysLeft = Math.max(0, (isoDayDiff(row.effectiveDate || today(), row.cycleEnd) ?? 0) + 1)
    const timeScore = clamp01(daysLeft / cycleLength)
    const unlockConfidence = Math.round(((gapScore * 0.7) + (timeScore * 0.3)) * 1000) / 1000
    const pendingDelta = Math.max(0, rewardPotentialValue - rewardNowValue)
    // For threshold-locked rewards, only let the current transaction compete with
    // the portion of the remaining unlock gap it meaningfully closes. If the
    // purchase is reward-eligible but does not advance the tracking channel,
    // give it plan value only when the remaining unlock work is small enough.
    const unlockPlanLimit = threshold > 0 ? Math.min(threshold * 0.5, 1000) : 0
    const canUseUnlockPlan = currentContribution <= 0 && remainingBefore > 0 && remainingBefore <= unlockPlanLimit
    const unlockImpact = remainingBefore <= 0 || (threshold > 0 && progressAfter >= threshold)
      ? 1
      : currentContribution > 0
        ? clamp01(currentContribution / remainingBefore)
        : canUseUnlockPlan
          ? clamp01(1 - (remainingBefore / threshold))
          : 0
    const attributableRatio = threshold > 0 ? unlockImpact : 1
    const attributablePendingDelta = pendingDelta * attributableRatio
    const weightedRewardValue = rewardNowValue + (canUseUnlockPlan ? attributablePendingDelta : (attributablePendingDelta * unlockConfidence))
    const confidenceReason = threshold > 0
      ? `ขาดอีก ${money(lacking)} · เหลือ ${daysLeft}/${cycleLength} วัน`
      : `เหลือ ${daysLeft}/${cycleLength} วันในรอบ`
    return {
      unlockConfidence,
      rewardNowValue,
      rewardPotentialValue,
      attributablePendingValue: Math.round((rewardNowValue + attributablePendingDelta) * 1000) / 1000,
      weightedRewardValue: Math.round(weightedRewardValue * 1000) / 1000,
      confidenceReason,
    }
  }

  function formatBenefitCapValue(ruleType = '', amount = 0) {
    if (ruleType === 'points') return `${Math.floor(Number(amount || 0)).toLocaleString('en-US')} คะแนน`
    return money(Number(amount || 0))
  }

  function normalizeBenefitCompareValue(ruleType = '', value = 0) {
    return ruleType === 'points'
      ? Math.floor(Number(value || 0))
      : Math.round(Number(value || 0) * 100) / 100
  }
  App._normalizeBenefitCompareValue = normalizeBenefitCompareValue

  function benefitValueAtOrAboveCap(ruleType = '', value = 0, cap = 0) {
    return normalizeBenefitCompareValue(ruleType, value) >= normalizeBenefitCompareValue(ruleType, cap)
  }

  function buildBenefitCapAppliedText(row = {}) {
    const remainingBefore = row.cycleRewardRemainingBefore
    const rawValue = Number(row.rawReward || 0)
    const finalValue = Number(row.finalReward || 0)
    const comparableRawValue = normalizeBenefitCompareValue(row.type, rawValue)
    const comparableFinalValue = normalizeBenefitCompareValue(row.type, finalValue)
    const diffValue = Math.max(0, comparableRawValue - comparableFinalValue)
    const cycleLabel = row.cycleMode === 'calendar_month' ? 'เดือนนี้' : 'รอบบิลนี้'
    const parts = []
    if (row.triggerMode === 'cycle_spend_threshold' && Number(row.triggerThresholdAmount || 0) > 0) {
      const threshold = Number(row.triggerThresholdAmount || 0)
      const chLabel = formatTrackChannelLabel(row.triggerTrackChannels || (row.triggerTrackChannel ? [row.triggerTrackChannel] : []))
      const after = Number(row.triggerChannelSpendAfter || 0)
      const comparableAfter = normalizeBenefitCompareValue('', after)
      const comparableThreshold = normalizeBenefitCompareValue('', threshold)
      const spendLabel = chLabel ? `สะสมผ่าน${chLabel}` : 'สะสม'
      if (Number(row.triggerCount || 0) > 0) {
        const grantLabel = row.triggerGrantMode === 'every_threshold' ? `ปลดสิทธิ์ ${Number(row.triggerCount || 0)} ครั้ง` : 'ปลดล็อกสิทธิ์แล้ว'
        parts.push(`${spendLabel} ${formatBenefitCapValue('', comparableAfter)} / ${formatBenefitCapValue('', comparableThreshold)} ${cycleLabel} · ${grantLabel}`)
      } else if (comparableAfter < comparableThreshold) {
        const lacking = comparableThreshold - comparableAfter
        parts.push(`${spendLabel} ${formatBenefitCapValue('', comparableAfter)} / ${formatBenefitCapValue('', comparableThreshold)} ${cycleLabel} · ยังขาดอีก ${formatBenefitCapValue('', lacking)}`)
      } else {
        parts.push(`ปลดสิทธิ์${cycleLabel}แล้ว`)
      }
      const comparablePotentialReward = normalizeBenefitCompareValue(row.type, row.potentialReward)
      if (row.rewardPending && comparablePotentialReward > 0) {
        parts.push(`คาดว่าจะได้รับ ${formatBenefitCapValue(row.type, comparablePotentialReward)} หลังปลดล็อก`)
      }
    }
    if (remainingBefore != null) {
      const comparableRemaining = normalizeBenefitCompareValue(row.type, remainingBefore)
      if (comparableRemaining <= 0) parts.push(`ครบแล้ว${cycleLabel}`)
      else parts.push(`เหลือสิทธิ์ทั้งหมดอีก ${formatBenefitCapValue(row.type, comparableRemaining)} ใน${cycleLabel}`)
    }
    const merchantCashbackRem = row.merchantCashbackRemainingBefore
    const merchantEligibleRem = row.merchantEligibleSpendRemainingBefore
    if (merchantCashbackRem != null) {
      const comparableMerchantCashbackRem = normalizeBenefitCompareValue(row.type, merchantCashbackRem)
      if (comparableMerchantCashbackRem <= 0) parts.push('ร้านนี้รับสิทธิ์ครบแล้ว')
      else parts.push(`จากร้านนี้เหลืออีก ${formatBenefitCapValue(row.type, comparableMerchantCashbackRem)}`)
    } else if (merchantEligibleRem != null) {
      const comparableMerchantEligibleRem = normalizeBenefitCompareValue('', merchantEligibleRem)
      if (comparableMerchantEligibleRem <= 0) parts.push('ยอดร้านนี้เต็มแล้ว')
      else parts.push(`ยอดร้านนี้เหลืออีก ${formatBenefitCapValue('', comparableMerchantEligibleRem)}`)
    }
    const channelCashbackRem = row.channelCashbackRemainingBefore
    const channelEligibleRem = row.channelEligibleSpendRemainingBefore
    if (channelCashbackRem != null) {
      const comparableChannelCashbackRem = normalizeBenefitCompareValue(row.type, channelCashbackRem)
      if (comparableChannelCashbackRem <= 0) parts.push('ช่องทางนี้ครบแล้ว')
      else parts.push(`จากช่องทางนี้เหลืออีก ${formatBenefitCapValue(row.type, comparableChannelCashbackRem)}`)
    } else if (channelEligibleRem != null) {
      const comparableChannelEligibleRem = normalizeBenefitCompareValue('', channelEligibleRem)
      if (comparableChannelEligibleRem <= 0) parts.push('ยอดช่องทางนี้เต็มแล้ว')
      else parts.push(`ยอดช่องทางนี้เหลืออีก ${formatBenefitCapValue('', comparableChannelEligibleRem)}`)
    }
    if (diffValue > 0) {
      parts.push(`ได้สิทธิ์แค่ ${formatBenefitCapValue(row.type, comparableFinalValue)} (จาก ${formatBenefitCapValue(row.type, comparableRawValue)})`)
    }
    return parts.join(' · ')
  }
  App.buildBenefitCapAppliedText = buildBenefitCapAppliedText

  function ruleIsInActiveWindow(rule = {}, refDate = today()) {
    const validity = rule.validity || {}
    if (validity.mode !== 'range') return true
    const startDate = String(validity.startDate || '')
    const endDate = String(validity.endDate || '')
    if (startDate && String(refDate || '') < startDate) return false
    if (endDate && String(refDate || '') > endDate) return false
    return true
  }

  App.getCreditCardBenefitRules = function(cardId) {
    ensureCCBenefitRulesState()
    return (S.ccBenefitRules || [])
      .filter(rule => String(rule.cardId || '') === String(cardId || ''))
      .sort((a, b) => Number(b.active) - Number(a.active) || Number(b.priority || 0) - Number(a.priority || 0) || String(a.name || '').localeCompare(String(b.name || '')))
  }

  function rewardUsedForRuleType(rule = {}, usage = {}) {
    if (rule.type === 'points') return Number(usage.pointsUsedBefore || 0)
    if (rule.type === 'discount') return Number(usage.discountUsedBefore || 0)
    return Number(usage.cashbackUsedBefore || 0)
  }

  function rewardUsedForRuleScope(rule = {}, usage = {}, scope = 'Merchant') {
    const kind = rule.type === 'points' ? 'points' : rule.type === 'discount' ? 'discount' : 'cashback'
    return Number(usage[`${kind}UsedBy${scope}Before`] || 0)
  }

  function getFullyUsedReasonForRule(rule = {}, txDraft = {}, eligibility = {}, cycleUsage = {}) {
    if (!eligibility.matched) return ''
    const limits = rule.limits || {}
    const capScopes = getBenefitCapScopes(rule, eligibility)
    const cycleLabel = String(rule?.validity?.statementCycleHint || 'statement_cycle') === 'calendar_month' ? 'เดือนนี้' : 'รอบบิลนี้'
    if (Number(limits.maxRewardAmountPerCycle || 0) > 0 && benefitValueAtOrAboveCap(rule.type, rewardUsedForRuleType(rule, cycleUsage), limits.maxRewardAmountPerCycle)) {
      return `สิทธิประโยชน์ครบแล้ว${cycleLabel}`
    }
    if (Number(limits.maxEligibleSpendPerCycle || 0) > 0 && benefitValueAtOrAboveCap('', cycleUsage.eligibleSpendUsedBefore, limits.maxEligibleSpendPerCycle)) {
      return `ยอดใช้จ่ายครบแล้ว${cycleLabel}`
    }
    if (capScopes.includes('merchant') && eligibility.merchantMatch && Number(limits.maxRewardAmountPerMerchantPerCycle || 0) > 0 && benefitValueAtOrAboveCap(rule.type, rewardUsedForRuleScope(rule, cycleUsage, 'Merchant'), limits.maxRewardAmountPerMerchantPerCycle)) {
      return 'ร้านนี้ครบแล้ว'
    }
    if (capScopes.includes('merchant') && eligibility.merchantMatch && Number(limits.maxEligibleSpendPerMerchantPerCycle || 0) > 0 && benefitValueAtOrAboveCap('', cycleUsage.eligibleSpendUsedByMerchantBefore, limits.maxEligibleSpendPerMerchantPerCycle)) {
      return 'ยอดร้านนี้เต็มแล้ว'
    }
    if (capScopes.includes('channel') && txDraft.channel && eligibility.channelMatch && Number(limits.maxRewardAmountPerChannelPerCycle || 0) > 0 && benefitValueAtOrAboveCap(rule.type, rewardUsedForRuleScope(rule, cycleUsage, 'Channel'), limits.maxRewardAmountPerChannelPerCycle)) {
      return 'ช่องทางนี้ครบแล้ว'
    }
    if (capScopes.includes('channel') && txDraft.channel && eligibility.channelMatch && Number(limits.maxEligibleSpendPerChannelPerCycle || 0) > 0 && benefitValueAtOrAboveCap('', cycleUsage.eligibleSpendUsedByChannelBefore, limits.maxEligibleSpendPerChannelPerCycle)) {
      return 'ยอดช่องทางนี้เต็มแล้ว'
    }
    return ''
  }

  App.getSuggestedBenefitRules = function(txDraft = {}) {
    ensureCCBenefitRulesState()
    const cardId = String(txDraft.walletId || '')
    return App.getCreditCardBenefitRules(cardId)
      .filter(rule => rule.active !== false)
      .map(rule => {
        const eligibility = getRuleEligibility(txDraft, rule)
        const specificity = (rule.suggestedConditions?.categories?.length || 0)
          + (rule.suggestedConditions?.merchants?.length || 0)
          + (rule.suggestedConditions?.channels?.length || 0)
          + (rule.suggestedConditions?.minSpend ? 1 : 0)
          + (rule.rewardTrigger?.mode === 'cycle_spend_threshold' ? 1 : 0)
        // ถ้ากฎมี trackChannel + threshold ให้คำนวณว่ายังไม่ถึงยอดหรือยัง เพื่อแสดง hint
        let trackLocked = false
        let trackRemaining = 0
        let trackChannelLabel = ''
        const trig = rule.rewardTrigger || {}
        if (trig.mode === 'cycle_spend_threshold' && Number(trig.thresholdAmount || 0) > 0) {
          const trackChannels = getTriggerTrackChannels(trig)
          const cycle = getCyclePeriodForDate(cardId, resolveBenefitTxDate(txDraft) || today(), rule)
          const usage = App.getRuleCycleUsage(rule.id, cardId, cycle.start, cycle.end, txDraft.id || '', trackChannels, '', '', rule, resolveBenefitTxDate(txDraft) || txDraft.date || today())
          const spent = Number(usage.trackChannelSpendBefore || 0)
          const comparableSpent = normalizeBenefitCompareValue('', spent)
          const comparableThreshold = normalizeBenefitCompareValue('', trig.thresholdAmount)
          trackLocked = trig.grantMode !== 'every_threshold' && comparableSpent >= comparableThreshold
            ? false  // once_per_cycle ที่ปลดไปแล้ว ก็ถือว่าไม่ locked
            : comparableSpent < comparableThreshold
          trackRemaining = Math.max(0, comparableThreshold - comparableSpent)
          trackChannelLabel = formatTrackChannelLabel(trackChannels) || 'ทุกช่องทาง'
        }
        let merchantCashbackRemaining = null
        let merchantEligibleRemaining = null
        let channelCashbackRemaining = null
        let channelEligibleRemaining = null
        const ruleLimits = rule.limits || {}
        const capScopes = getBenefitCapScopes(rule, eligibility)
        const hasMerchantCap = Number(ruleLimits.maxRewardAmountPerMerchantPerCycle || 0) > 0 || Number(ruleLimits.maxEligibleSpendPerMerchantPerCycle || 0) > 0
        const hasChannelCap = Number(ruleLimits.maxRewardAmountPerChannelPerCycle || 0) > 0 || Number(ruleLimits.maxEligibleSpendPerChannelPerCycle || 0) > 0
        const cycleForRule = getCyclePeriodForDate(cardId, resolveBenefitTxDate(txDraft) || today(), rule)
        const cycleUsage = App.getRuleCycleUsage(rule.id, cardId, cycleForRule.start, cycleForRule.end, txDraft.id || '', getTriggerTrackChannels(rule.rewardTrigger || {}), txDraft.merchant || '', txDraft.channel || '', rule, resolveBenefitTxDate(txDraft) || txDraft.date || today())
        if (eligibility.matched && (hasMerchantCap || hasChannelCap)) {
          // Only show merchant cap hint when the merchant field itself matched (not just channel)
          if (capScopes.includes('merchant') && eligibility.merchantMatch && Number(ruleLimits.maxRewardAmountPerMerchantPerCycle || 0) > 0) {
            merchantCashbackRemaining = Math.max(0, Number(ruleLimits.maxRewardAmountPerMerchantPerCycle) - rewardUsedForRuleScope(rule, cycleUsage, 'Merchant'))
          }
          if (capScopes.includes('merchant') && eligibility.merchantMatch && Number(ruleLimits.maxEligibleSpendPerMerchantPerCycle || 0) > 0) {
            merchantEligibleRemaining = Math.max(0, Number(ruleLimits.maxEligibleSpendPerMerchantPerCycle) - Number(cycleUsage.eligibleSpendUsedByMerchantBefore || 0))
          }
          // Only show channel cap hint when a channel is selected and the channel field matched
          if (capScopes.includes('channel') && txDraft.channel && eligibility.channelMatch && Number(ruleLimits.maxRewardAmountPerChannelPerCycle || 0) > 0) {
            channelCashbackRemaining = Math.max(0, Number(ruleLimits.maxRewardAmountPerChannelPerCycle) - rewardUsedForRuleScope(rule, cycleUsage, 'Channel'))
          }
          if (capScopes.includes('channel') && txDraft.channel && eligibility.channelMatch && Number(ruleLimits.maxEligibleSpendPerChannelPerCycle || 0) > 0) {
            channelEligibleRemaining = Math.max(0, Number(ruleLimits.maxEligibleSpendPerChannelPerCycle) - Number(cycleUsage.eligibleSpendUsedByChannelBefore || 0))
          }
        }
        const fullyUsedReason = getFullyUsedReasonForRule(rule, txDraft, eligibility, cycleUsage)
        const fullyUsed = !!fullyUsedReason
        const suggested = eligibility.matched && !fullyUsed
        const score = (suggested ? 100 : 0) + (rule.isBaseRule ? 15 : 0) + (specificity * 3) + Number(rule.priority || 0)
        return { ...rule, suggested, timeMatch: eligibility.timeMatch, eligibility, suggestionScore: score, trackLocked, trackRemaining, trackChannelLabel, merchantCashbackRemaining, merchantEligibleRemaining, channelCashbackRemaining, channelEligibleRemaining, fullyUsed, fullyUsedReason }
      })
      .sort((a, b) => Number(b.suggested) - Number(a.suggested) || Number(b.suggestionScore || 0) - Number(a.suggestionScore || 0) || String(a.name || '').localeCompare(String(b.name || '')))
  }

  App.getRuleCycleUsage = function(ruleId, cardId, cycleStart, cycleEnd, excludeTxId = '', trackChannels = [], txMerchant = '', txChannel = '', rule = null, refDate = '', skipMemo = false) {
    if (!skipMemo) {
      const memoKey = JSON.stringify([ruleId, cardId, cycleStart, cycleEnd, excludeTxId, trackChannels, txMerchant, txChannel, refDate, rule])
      return MT_DERIVED_MEMO.memoize('rule-cycle-usage', memoKey, () =>
        App.getRuleCycleUsage(ruleId, cardId, cycleStart, cycleEnd, excludeTxId, trackChannels, txMerchant, txChannel, rule, refDate, true)
      )
    }
    let eligibleSpendUsed = 0
    let cashbackUsed = 0
    let discountUsed = 0
    let pointsUsed = 0
    let triggerCountUsed = 0
    let trackChannelSpend = 0
    let thresholdUnlocked = true
    let eligibleSpendUsedByMerchant = 0
    let cashbackUsedByMerchant = 0
    let discountUsedByMerchant = 0
    let pointsUsedByMerchant = 0
    let eligibleSpendUsedByChannel = 0
    let cashbackUsedByChannel = 0
    let discountUsedByChannel = 0
    let pointsUsedByChannel = 0
    const normalizedTxMerchant = normalizeCompareText(txMerchant || '')
    const normalizedTxChannel = String(txChannel || '').trim().toLowerCase()
    const normalizedTrackChannels = Array.isArray(trackChannels) ? trackChannels : [trackChannels].filter(Boolean)
    const txHasRule = tx => txShouldCountForRule(tx, rule, ruleId)

    // When a rule object is provided, recompute eligibility and rewards on-the-fly
    // (in date order with proper caps) to avoid relying on potentially stale stored estimates.
    if (rule) {
      const limits = rule.limits || {}
      const cashbackCfg = rule.cashback || {}
      const discountCfg = rule.discount || {}
      const pointsCfg = rule.points || {}
      const isThresholdMode = rule.rewardTrigger?.mode === 'cycle_spend_threshold' && Number(rule.rewardTrigger?.thresholdAmount || 0) > 0
      const cycleCashbackCap  = Number(limits.maxRewardAmountPerCycle || 0)
      const cycleEligibleCap  = Number(limits.maxEligibleSpendPerCycle || 0)
      const perMerchantRewCap = Number(limits.maxRewardAmountPerMerchantPerCycle || 0)
      const perMerchantElgCap = Number(limits.maxEligibleSpendPerMerchantPerCycle || 0)
      const perChannelRewCap  = Number(limits.maxRewardAmountPerChannelPerCycle || 0)
      const perChannelElgCap  = Number(limits.maxEligibleSpendPerChannelPerCycle || 0)
      const cashbackEveryBaht = Number(cashbackCfg.everyBaht || 0)
      const cashbackBaseAmount = value => cashbackEveryBaht > 0
        ? Math.floor(Number(value || 0) / cashbackEveryBaht) * cashbackEveryBaht
        : Number(value || 0)
      const merchantRewAccum  = {}
      const merchantElgAccum  = {}
      const channelRewAccum   = {}
      const channelElgAccum   = {}
      // "Usage before" must only count transactions that occurred strictly earlier than the
      // reference transaction (excludeTxId), otherwise two same-block transactions each see the
      // other as "before" them and both independently claim the threshold-crossing reward.
      const ensureCreation = typeof ensureTransactionCreationSequence === 'function'
        ? ensureTransactionCreationSequence
        : () => {
          const txs = Array.isArray(S.transactions) ? S.transactions : []
          let next = txs.reduce((highest, tx) => Math.max(highest, Number(tx?.createdSequence) || 0), 0) + 1
          for (let i = txs.length - 1; i >= 0; i--) {
            if (txs[i] && !Number.isFinite(Number(txs[i].createdSequence))) txs[i].createdSequence = next++
          }
        }
      ensureCreation()
      const allCardTxs = S.transactions || []
      const indexById = new Map(allCardTxs.map((tx, i) => [String(tx.id || ''), i]))
      const durableOrder = tx => {
        const sequence = Number(tx?.createdSequence)
        if (Number.isFinite(sequence)) return sequence
        const created = Date.parse(String(tx?.createdAt || ''))
        return Number.isFinite(created) ? created : (indexById.get(String(tx?.id || '')) ?? 0)
      }
      const excludeIndex = excludeTxId ? (indexById.has(String(excludeTxId)) ? indexById.get(String(excludeTxId)) : -1) : -1
      const excludeOrder = excludeIndex >= 0 ? durableOrder(allCardTxs[excludeIndex]) : null
      const effectiveRefDate = refDate || (excludeIndex > -1 ? resolveBenefitTxDate(allCardTxs[excludeIndex]) : '')
      const isBeforeRef = tx => {
        if (!effectiveRefDate) return true
        const d = resolveBenefitTxDate(tx)
        if (d < effectiveRefDate) return true
        if (d > effectiveRefDate) return false
        if (excludeIndex === -1) return true // new/unsaved draft: same-day existing txs count as prior
        const idx = indexById.get(String(tx.id || ''))
        const order = durableOrder(tx)
        if (excludeOrder == null && idx != null && idx < excludeIndex) return true
        return idx != null && (excludeOrder != null ? order < excludeOrder : idx < excludeIndex)
      }
      const txsInCycle = allCardTxs
        .filter(tx => {
          if (String(tx.id || '') === String(excludeTxId || '')) return false
          if (tx.type !== 'expense' || String(tx.walletId || '') !== String(cardId || '')) return false
          if (typeof App._isPostedTx === 'function' && !App._isPostedTx(tx)) return false
          const d = resolveBenefitTxDate(tx)
          if (d < cycleStart || d > cycleEnd) return false
          return isBeforeRef(tx)
        })
        .sort((a, b) => String(resolveBenefitTxDate(a) || '').localeCompare(String(resolveBenefitTxDate(b) || '')) || durableOrder(a) - durableOrder(b) || String(a.id || '').localeCompare(String(b.id || '')))
      // Threshold rewards must be replayed transaction-by-transaction below. Treating every
      // eligible transaction as rewarded after the cycle total unlocks over-counts fixed
      // rewards (for example two purchases crossing only one threshold block paid twice).
      txsInCycle.forEach(tx => {
        const txCh = resolveBenefitTxChannel(tx)
        const txTrackContribution = channelMatchesAny(normalizedTrackChannels, txCh) ? benefitCalculationAmount(tx) : 0
        if (isThresholdMode) {
          const trackBefore = trackChannelSpend
          const trackAfter = Math.round((trackBefore + txTrackContribution) * 100) / 100
          const thresholdAmount = Number(rule.rewardTrigger?.thresholdAmount || 0)
          let triggerCount = 0
          if (thresholdAmount > 0) {
            triggerCount = rule.rewardTrigger?.grantMode === 'every_threshold'
              ? Math.max(0, Math.floor(trackAfter / thresholdAmount) - Math.floor(trackBefore / thresholdAmount))
              : (trackBefore < thresholdAmount && trackAfter >= thresholdAmount ? 1 : 0)
          }
          trackChannelSpend = trackAfter
          triggerCountUsed += triggerCount
          // Track spend is the real card spend in the configured channels. Rewards/caps below
          // still apply only to transactions that belong to this rule.
          if (!txHasRule(tx)) return
          if (triggerCount <= 0) return
          const eligibility = getRuleEligibility(tx, rule)
          if (!eligibility.matched) return
          const txCapScopes = getBenefitCapScopes(rule, eligibility)
          const txUsesMerchantCap = txCapScopes.includes('merchant')
          const txUsesChannelCap = txCapScopes.includes('channel')
          const txMerchKey = normalizeCompareText(tx.merchant || '')
          const txChKey = txCh.toLowerCase()
          const isSameMerchant = !!normalizedTxMerchant && merchantTextsMatch(normalizedTxMerchant, txMerchKey)
          const isSameChannel = !!normalizedTxChannel && txChKey === normalizedTxChannel
          let eligible = Math.max(0, benefitCalculationAmount(tx))
          if (limits.maxEligibleSpendPerTx > 0 && eligible > limits.maxEligibleSpendPerTx) eligible = Number(limits.maxEligibleSpendPerTx)
          if (cycleEligibleCap > 0)  eligible = Math.min(eligible, Math.max(0, cycleEligibleCap  - eligibleSpendUsed))
          if (txUsesMerchantCap && perMerchantElgCap > 0) eligible = Math.min(eligible, Math.max(0, perMerchantElgCap - (merchantElgAccum[txMerchKey] || 0)))
          if (txUsesChannelCap  && perChannelElgCap  > 0) eligible = Math.min(eligible, Math.max(0, perChannelElgCap  - (channelElgAccum[txChKey]    || 0)))
          eligible = Math.round(eligible * 100) / 100
          eligibleSpendUsed += eligible
          if (txUsesMerchantCap && txMerchKey) merchantElgAccum[txMerchKey] = (merchantElgAccum[txMerchKey] || 0) + eligible
          if (txUsesChannelCap && txChKey)    channelElgAccum[txChKey]     = (channelElgAccum[txChKey]     || 0) + eligible
          if (txUsesMerchantCap && isSameMerchant) eligibleSpendUsedByMerchant += eligible
          if (txUsesChannelCap && isSameChannel)  eligibleSpendUsedByChannel  += eligible
          let txCashback = 0
          let txDiscount = 0
          let txPoints = 0
          if (rule.type === 'cashback' || rule.type === 'both') {
            txCashback = cashbackCfg.mode === 'fixed'
              ? Number(cashbackCfg.fixedAmount || 0) * triggerCount
              : cashbackBaseAmount(eligible) * (Number(cashbackCfg.rate || 0) / 100)
            if (limits.maxRewardAmountPerTx > 0 && txCashback > limits.maxRewardAmountPerTx) txCashback = Number(limits.maxRewardAmountPerTx)
            if (cycleCashbackCap  > 0) txCashback = Math.min(txCashback, Math.max(0, cycleCashbackCap  - cashbackUsed))
            if (txUsesMerchantCap && perMerchantRewCap > 0) txCashback = Math.min(txCashback, Math.max(0, perMerchantRewCap - (merchantRewAccum[txMerchKey] || 0)))
            if (txUsesChannelCap  && perChannelRewCap  > 0) txCashback = Math.min(txCashback, Math.max(0, perChannelRewCap  - (channelRewAccum[txChKey]    || 0)))
            txCashback = Math.round(txCashback * 100) / 100
          }
          if (rule.type === 'points' || rule.type === 'both') {
            const bahtPer = Number(pointsCfg.bahtPerPoint || 0)
            txPoints = bahtPer > 0 ? Math.floor(eligible / bahtPer) * Number(pointsCfg.multiplier || 1) : 0
            if (rule.type === 'points') {
              if (limits.maxRewardAmountPerTx > 0) txPoints = Math.min(txPoints, Number(limits.maxRewardAmountPerTx))
              if (cycleCashbackCap > 0) txPoints = Math.min(txPoints, Math.max(0, cycleCashbackCap - pointsUsed))
              if (txUsesMerchantCap && perMerchantRewCap > 0) txPoints = Math.min(txPoints, Math.max(0, perMerchantRewCap - (merchantRewAccum[txMerchKey] || 0)))
              if (txUsesChannelCap && perChannelRewCap > 0) txPoints = Math.min(txPoints, Math.max(0, perChannelRewCap - (channelRewAccum[txChKey] || 0)))
              txPoints = Math.floor(txPoints)
            }
          }
          if (rule.type === 'discount') {
            txDiscount = discountCfg.mode === 'fixed' ? Number(discountCfg.fixedAmount || 0) : eligible * (Number(discountCfg.rate || 0) / 100)
            if (limits.maxRewardAmountPerTx > 0 && txDiscount > limits.maxRewardAmountPerTx) txDiscount = Number(limits.maxRewardAmountPerTx)
            if (cycleCashbackCap > 0) txDiscount = Math.min(txDiscount, Math.max(0, cycleCashbackCap - discountUsed))
            if (txUsesMerchantCap && perMerchantRewCap > 0) txDiscount = Math.min(txDiscount, Math.max(0, perMerchantRewCap - (merchantRewAccum[txMerchKey] || 0)))
            if (txUsesChannelCap && perChannelRewCap > 0) txDiscount = Math.min(txDiscount, Math.max(0, perChannelRewCap - (channelRewAccum[txChKey] || 0)))
            txDiscount = Math.round(txDiscount * 100) / 100
          }
          cashbackUsed += txCashback
          discountUsed += txDiscount
          pointsUsed += txPoints
          const scopedReward = rule.type === 'points' ? txPoints : rule.type === 'discount' ? txDiscount : txCashback
          if (txUsesMerchantCap && txMerchKey) merchantRewAccum[txMerchKey] = (merchantRewAccum[txMerchKey] || 0) + scopedReward
          if (txUsesChannelCap && txChKey)    channelRewAccum[txChKey]     = (channelRewAccum[txChKey]     || 0) + scopedReward
          if (txUsesMerchantCap && isSameMerchant) {
            cashbackUsedByMerchant += txCashback
            discountUsedByMerchant += txDiscount
            pointsUsedByMerchant += txPoints
          }
          if (txUsesChannelCap && isSameChannel) {
            cashbackUsedByChannel += txCashback
            discountUsedByChannel += txDiscount
            pointsUsedByChannel += txPoints
          }
          return
        }
        trackChannelSpend += txTrackContribution
        // Only count reward usage where the transaction belongs to this rule.
        if (!txHasRule(tx)) return
        const eligibility = getRuleEligibility(tx, rule)
        if (!eligibility.matched) return
        const txCapScopes = getBenefitCapScopes(rule, eligibility)
        const txUsesMerchantCap = txCapScopes.includes('merchant')
        const txUsesChannelCap = txCapScopes.includes('channel')
        const txMerchKey = normalizeCompareText(tx.merchant || '')
        const txChKey    = txCh.toLowerCase()
        const isSameMerchant = !!normalizedTxMerchant && merchantTextsMatch(normalizedTxMerchant, txMerchKey)
        const isSameChannel  = !!normalizedTxChannel  && txChKey === normalizedTxChannel
        let eligible = Math.max(0, benefitCalculationAmount(tx))
        if (limits.maxEligibleSpendPerTx > 0 && eligible > limits.maxEligibleSpendPerTx) eligible = Number(limits.maxEligibleSpendPerTx)
        if (cycleEligibleCap > 0)  eligible = Math.min(eligible, Math.max(0, cycleEligibleCap  - eligibleSpendUsed))
        if (txUsesMerchantCap && perMerchantElgCap > 0) eligible = Math.min(eligible, Math.max(0, perMerchantElgCap - (merchantElgAccum[txMerchKey] || 0)))
        if (txUsesChannelCap  && perChannelElgCap  > 0) eligible = Math.min(eligible, Math.max(0, perChannelElgCap  - (channelElgAccum[txChKey]    || 0)))
        eligible = Math.round(eligible * 100) / 100
        eligibleSpendUsed += eligible
        if (txUsesMerchantCap && txMerchKey) merchantElgAccum[txMerchKey] = (merchantElgAccum[txMerchKey] || 0) + eligible
        if (txUsesChannelCap && txChKey)    channelElgAccum[txChKey]     = (channelElgAccum[txChKey]     || 0) + eligible
        if (txUsesMerchantCap && isSameMerchant) eligibleSpendUsedByMerchant += eligible
        if (txUsesChannelCap && isSameChannel)  eligibleSpendUsedByChannel  += eligible
        let txCashback = 0
        let txDiscount = 0
        let txPoints   = 0
        if (rule.type === 'cashback' || rule.type === 'both') {
          txCashback = cashbackCfg.mode === 'fixed'
            ? Number(cashbackCfg.fixedAmount || 0)
            : cashbackBaseAmount(eligible) * (Number(cashbackCfg.rate || 0) / 100)
          if (limits.maxRewardAmountPerTx > 0 && txCashback > limits.maxRewardAmountPerTx) txCashback = Number(limits.maxRewardAmountPerTx)
          if (cycleCashbackCap  > 0) txCashback = Math.min(txCashback, Math.max(0, cycleCashbackCap  - cashbackUsed))
          if (txUsesMerchantCap && perMerchantRewCap > 0) txCashback = Math.min(txCashback, Math.max(0, perMerchantRewCap - (merchantRewAccum[txMerchKey] || 0)))
          if (txUsesChannelCap  && perChannelRewCap  > 0) txCashback = Math.min(txCashback, Math.max(0, perChannelRewCap  - (channelRewAccum[txChKey]    || 0)))
          txCashback = Math.round(txCashback * 100) / 100
        }
        if (rule.type === 'discount') {
          txDiscount = discountCfg.mode === 'fixed' ? Number(discountCfg.fixedAmount || 0) : eligible * (Number(discountCfg.rate || 0) / 100)
          if (limits.maxRewardAmountPerTx > 0 && txDiscount > limits.maxRewardAmountPerTx) txDiscount = Number(limits.maxRewardAmountPerTx)
          if (cycleCashbackCap > 0) txDiscount = Math.min(txDiscount, Math.max(0, cycleCashbackCap - discountUsed))
          if (txUsesMerchantCap && perMerchantRewCap > 0) txDiscount = Math.min(txDiscount, Math.max(0, perMerchantRewCap - (merchantRewAccum[txMerchKey] || 0)))
          if (txUsesChannelCap && perChannelRewCap > 0) txDiscount = Math.min(txDiscount, Math.max(0, perChannelRewCap - (channelRewAccum[txChKey] || 0)))
          txDiscount = Math.round(txDiscount * 100) / 100
        }
        if (rule.type === 'points' || rule.type === 'both') {
          const bahtPer = Number(pointsCfg.bahtPerPoint || 0)
          txPoints = bahtPer > 0 ? Math.floor(eligible / bahtPer) * Number(pointsCfg.multiplier || 1) : 0
          if (rule.type === 'points') {
            if (limits.maxRewardAmountPerTx > 0) txPoints = Math.min(txPoints, Number(limits.maxRewardAmountPerTx))
            if (cycleCashbackCap > 0) txPoints = Math.min(txPoints, Math.max(0, cycleCashbackCap - pointsUsed))
            if (txUsesMerchantCap && perMerchantRewCap > 0) txPoints = Math.min(txPoints, Math.max(0, perMerchantRewCap - (merchantRewAccum[txMerchKey] || 0)))
            if (txUsesChannelCap && perChannelRewCap > 0) txPoints = Math.min(txPoints, Math.max(0, perChannelRewCap - (channelRewAccum[txChKey] || 0)))
            txPoints = Math.floor(txPoints)
          }
        }
        cashbackUsed += txCashback
        discountUsed += txDiscount
        pointsUsed   += txPoints
        const scopedReward = rule.type === 'points' ? txPoints : rule.type === 'discount' ? txDiscount : txCashback
        if (txUsesMerchantCap && txMerchKey) merchantRewAccum[txMerchKey] = (merchantRewAccum[txMerchKey] || 0) + scopedReward
        if (txUsesChannelCap && txChKey)    channelRewAccum[txChKey]     = (channelRewAccum[txChKey]     || 0) + scopedReward
        if (txUsesMerchantCap && isSameMerchant) {
          cashbackUsedByMerchant += txCashback
          discountUsedByMerchant += txDiscount
          pointsUsedByMerchant += txPoints
        }
        if (txUsesChannelCap && isSameChannel) {
          cashbackUsedByChannel += txCashback
          discountUsedByChannel += txDiscount
          pointsUsedByChannel += txPoints
        }
      })
      thresholdUnlocked = !isThresholdMode || trackChannelSpend >= Number(rule.rewardTrigger?.thresholdAmount || 0)
    } else {
      // Legacy path: read from stored rewardEstimate
      ;(S.transactions || []).forEach(tx => {
        if (String(tx.id || '') === String(excludeTxId || '')) return
        if (tx.type !== 'expense' || String(tx.walletId || '') !== String(cardId || '')) return
        if (typeof App._isPostedTx === 'function' && !App._isPostedTx(tx)) return
        const date = resolveBenefitTxDate(tx)
        if (date < cycleStart || date > cycleEnd) return
        const txCh = resolveBenefitTxChannel(tx)
        const isSameMerchant = !!normalizedTxMerchant && merchantTextsMatch(normalizedTxMerchant, normalizeCompareText(tx.merchant || ''))
        const isSameChannel = !!normalizedTxChannel && txCh.toLowerCase() === normalizedTxChannel
        if (!txHasRule(tx)) return
        const rows = Array.isArray(tx.rewardEstimate?.rules) ? tx.rewardEstimate.rules : []
        const matchingRows = rows.filter(row => String(row.ruleId || '') === String(ruleId || ''))
        if (channelMatchesAny(normalizedTrackChannels, txCh)) trackChannelSpend += benefitCalculationAmount(tx)
        matchingRows.forEach(row => {
          eligibleSpendUsed += Number(row.eligibleAmount || 0)
          cashbackUsed += Number(row.cashback || row.finalCashback || 0)
          discountUsed += Number(row.discount || row.finalDiscount || 0)
          pointsUsed += Number(row.points || row.finalPoints || 0)
          triggerCountUsed += Number(row.triggerCount || 0)
          if (isSameMerchant) {
            eligibleSpendUsedByMerchant += Number(row.eligibleAmount || 0)
            cashbackUsedByMerchant += Number(row.cashback || row.finalCashback || 0)
            discountUsedByMerchant += Number(row.discount || row.finalDiscount || 0)
            pointsUsedByMerchant += Number(row.points || row.finalPoints || 0)
          }
          if (isSameChannel) {
            eligibleSpendUsedByChannel += Number(row.eligibleAmount || 0)
            cashbackUsedByChannel += Number(row.cashback || row.finalCashback || 0)
            discountUsedByChannel += Number(row.discount || row.finalDiscount || 0)
            pointsUsedByChannel += Number(row.points || row.finalPoints || 0)
          }
        })
      })
    }
    return {
      eligibleSpendUsedBefore: Math.round(eligibleSpendUsed * 100) / 100,
      cashbackUsedBefore: Math.round(cashbackUsed * 100) / 100,
      discountUsedBefore: Math.round(discountUsed * 100) / 100,
      pointsUsedBefore: Math.round(pointsUsed * 100) / 100,
      triggerCountUsedBefore: Math.floor(triggerCountUsed),
      trackChannelSpendBefore: Math.round(trackChannelSpend * 100) / 100,
      eligibleSpendUsedByMerchantBefore: Math.round(eligibleSpendUsedByMerchant * 100) / 100,
      cashbackUsedByMerchantBefore: Math.round(cashbackUsedByMerchant * 100) / 100,
      discountUsedByMerchantBefore: Math.round(discountUsedByMerchant * 100) / 100,
      pointsUsedByMerchantBefore: Math.floor(pointsUsedByMerchant),
      eligibleSpendUsedByChannelBefore: Math.round(eligibleSpendUsedByChannel * 100) / 100,
      cashbackUsedByChannelBefore: Math.round(cashbackUsedByChannel * 100) / 100,
      discountUsedByChannelBefore: Math.round(discountUsedByChannel * 100) / 100,
      pointsUsedByChannelBefore: Math.floor(pointsUsedByChannel),
      potentialEligibleSpendUsedBefore: Math.round(eligibleSpendUsed * 100) / 100,
      potentialCashbackUsedBefore: Math.round(cashbackUsed * 100) / 100,
      potentialDiscountUsedBefore: Math.round(discountUsed * 100) / 100,
      potentialPointsUsedBefore: Math.round(pointsUsed * 100) / 100,
      potentialEligibleSpendUsedByMerchantBefore: Math.round(eligibleSpendUsedByMerchant * 100) / 100,
      potentialCashbackUsedByMerchantBefore: Math.round(cashbackUsedByMerchant * 100) / 100,
      potentialDiscountUsedByMerchantBefore: Math.round(discountUsedByMerchant * 100) / 100,
      potentialPointsUsedByMerchantBefore: Math.floor(pointsUsedByMerchant),
      potentialEligibleSpendUsedByChannelBefore: Math.round(eligibleSpendUsedByChannel * 100) / 100,
      potentialCashbackUsedByChannelBefore: Math.round(cashbackUsedByChannel * 100) / 100,
      potentialDiscountUsedByChannelBefore: Math.round(discountUsedByChannel * 100) / 100,
      potentialPointsUsedByChannelBefore: Math.floor(pointsUsedByChannel),
      thresholdUnlocked,
    }
  }

  // Returns per-merchant and per-channel cashback/eligible aggregates for a rule in a cycle.
  // Keys for merchant map = rule condition merchant name (matched by merchantTextsMatch).
  // Keys for channel map  = raw channel value (lowercase).
  App.getBenefitCapBreakdown = function(ruleId, cardId, cycleStart, cycleEnd, ruleMerchants = [], ruleChannels = []) {
    const merchantCashback  = {}
    const merchantEligible  = {}
    const channelCashback   = {}
    const channelEligible   = {}
    const rule = (S.ccBenefitRules || []).find(r => r.id === ruleId)
    if (!rule) return { merchantCashback, merchantEligible, channelCashback, channelEligible }
    const ruleChannelKeys = ruleChannels.map(ch => String(ch || '').trim().toLowerCase()).filter(Boolean)
    const txHasRule = tx => txShouldCountForRule(tx, rule, ruleId)
    const txsInCycle = (S.transactions || [])
      .filter(tx => {
        if (tx.type !== 'expense' || String(tx.walletId || '') !== String(cardId || '')) return false
        if (typeof App._isPostedTx === 'function' && !App._isPostedTx(tx)) return false
        const date = resolveBenefitTxDate(tx)
        return date >= cycleStart && date <= cycleEnd
      })
      .sort((a, b) => String(resolveBenefitTxDate(a) || '').localeCompare(String(resolveBenefitTxDate(b) || '')))
    txsInCycle
      .forEach(tx => {
      const eligibility = getRuleEligibility(tx, rule)
      if (!txHasRule(tx)) return
      if (!eligibility.matched) return
      const capScopes = getBenefitCapScopes(rule, eligibility)
      const txMerchantNorm = normalizeCompareText(tx.merchant || '')
      const txChannelKey   = resolveBenefitTxChannel(tx).trim().toLowerCase()
      const usage = App.getRuleCycleUsage(
        ruleId, cardId, cycleStart, cycleEnd, tx.id || '',
        getTriggerTrackChannels(rule.rewardTrigger || {}), tx.merchant || '', txChannelKey, rule,
        resolveBenefitTxDate(tx),
      )
      const applied = App.applyBenefitRule(tx, rule, usage) || {}
      const eligible = Math.round(Number(applied.eligibleAmount || 0) * 100) / 100
      const reward = rule.type === 'points'
        ? Math.floor(Number(applied.points || 0))
        : rule.type === 'discount'
          ? Math.round(Number(applied.discount || 0) * 100) / 100
          : Math.round(Number(applied.cashback || 0) * 100) / 100
      // When no explicit merchant/channel list exists, caps still apply per
      // observed merchant/channel. Use the transaction value as the breakdown key.
      const matchedMerchant = ruleMerchants.length
        ? ruleMerchants.find(m => merchantTextsMatch(m, txMerchantNorm))
        : String(tx.merchant || '').trim()
      if (matchedMerchant && capScopes.includes('merchant')) {
        merchantCashback[matchedMerchant] = (merchantCashback[matchedMerchant] || 0) + reward
        merchantEligible[matchedMerchant] = (merchantEligible[matchedMerchant] || 0) + eligible
      }
      // Group by tx channel, restricted only when the rule explicitly lists channels.
      if (capScopes.includes('channel') && txChannelKey && (!ruleChannelKeys.length || ruleChannelKeys.includes(txChannelKey))) {
        channelCashback[txChannelKey] = (channelCashback[txChannelKey] || 0) + reward
        channelEligible[txChannelKey] = (channelEligible[txChannelKey] || 0) + eligible
      }
    })
    return { merchantCashback, merchantEligible, channelCashback, channelEligible }
  }

  App.applyBenefitRule = function(txDraft, rule, cycleUsage = {}) {
    const amount = Math.max(0, benefitCalculationAmount(txDraft))
    const limits = rule.limits || {}
    const cashbackCfg = rule.cashback || {}
    const pointsCfg = rule.points || {}
    const trigger = rule.rewardTrigger || {}
    const trackChannels = getTriggerTrackChannels(trigger)
    const eligibility = getRuleEligibility(txDraft, rule)
    const capScopes = getBenefitCapScopes(rule, eligibility)
    const usesMerchantCap = capScopes.includes('merchant')
    const usesChannelCap = capScopes.includes('channel')
    let eligibleAmount = amount
    let capApplied = false
    const capReasons = []
    const warnings = [...(eligibility.reasons || [])]
    if (!eligibility.matched) {
      eligibleAmount = 0
    }
    if (limits.maxEligibleSpendPerTx > 0 && eligibleAmount > limits.maxEligibleSpendPerTx) {
      eligibleAmount = limits.maxEligibleSpendPerTx
      capApplied = true
      capReasons.push('maxEligibleSpendPerTx')
    }
    const triggerMode = trigger.mode === 'cycle_spend_threshold' && Number(trigger.thresholdAmount || 0) > 0 ? 'cycle_spend_threshold' : 'none'
    const pendingUsagePrefix = triggerMode === 'cycle_spend_threshold' ? 'potential' : ''
    const cycleEligibleUsedBefore = Number((pendingUsagePrefix ? cycleUsage.potentialEligibleSpendUsedBefore : cycleUsage.eligibleSpendUsedBefore) ?? cycleUsage.eligibleSpendUsedBefore ?? 0)
    const merchantEligibleUsedBefore = Number((pendingUsagePrefix ? cycleUsage.potentialEligibleSpendUsedByMerchantBefore : cycleUsage.eligibleSpendUsedByMerchantBefore) ?? cycleUsage.eligibleSpendUsedByMerchantBefore ?? 0)
    const channelEligibleUsedBefore = Number((pendingUsagePrefix ? cycleUsage.potentialEligibleSpendUsedByChannelBefore : cycleUsage.eligibleSpendUsedByChannelBefore) ?? cycleUsage.eligibleSpendUsedByChannelBefore ?? 0)
    let cycleEligibleRemaining = null
    if (limits.maxEligibleSpendPerCycle > 0) {
      cycleEligibleRemaining = Math.max(0, Number(limits.maxEligibleSpendPerCycle || 0) - cycleEligibleUsedBefore)
      if (eligibleAmount > cycleEligibleRemaining) {
        eligibleAmount = cycleEligibleRemaining
        capApplied = true
        capReasons.push('maxEligibleSpendPerCycle')
      }
    }
    if (usesMerchantCap && limits.maxEligibleSpendPerMerchantPerCycle > 0) {
      const merchantEligibleRemaining = Math.max(0, Number(limits.maxEligibleSpendPerMerchantPerCycle || 0) - merchantEligibleUsedBefore)
      if (eligibleAmount > merchantEligibleRemaining) {
        eligibleAmount = merchantEligibleRemaining
        capApplied = true
        capReasons.push('maxEligibleSpendPerMerchantPerCycle')
      }
    }
    if (usesChannelCap && limits.maxEligibleSpendPerChannelPerCycle > 0) {
      const channelEligibleRemaining = Math.max(0, Number(limits.maxEligibleSpendPerChannelPerCycle || 0) - channelEligibleUsedBefore)
      if (eligibleAmount > channelEligibleRemaining) {
        eligibleAmount = channelEligibleRemaining
        capApplied = true
        capReasons.push('maxEligibleSpendPerChannelPerCycle')
      }
    }
    eligibleAmount = Math.max(0, Math.round(eligibleAmount * 100) / 100)

    const thresholdAmount = Number(trigger.thresholdAmount || 0)
    // นับยอดสะสมจาก tx จริงบนบัตรที่ตรงช่องทางสะสมในรอบบิล
    // ไม่จำกัดเฉพาะรายการที่เลือกรับเงินคืนจากกฎนี้
    const cycleSpendBefore = Math.round(Number(cycleUsage.trackChannelSpendBefore || 0) * 100) / 100
    const currentTxContribution = channelMatchesAny(trackChannels, String(txDraft.channel || '').trim()) ? amount : 0
    const cycleSpendAfter = Math.round((cycleSpendBefore + currentTxContribution) * 100) / 100
    let triggerCount = 0
    // A once-per-cycle reward already given has nothing left to wait for.
    const alreadyGranted = triggerMode === 'cycle_spend_threshold' && trigger.grantMode !== 'every_threshold' && thresholdAmount > 0 && cycleSpendBefore >= thresholdAmount
    if (triggerMode === 'cycle_spend_threshold') {
      if (trigger.grantMode === 'every_threshold') {
        triggerCount = Math.max(0, Math.floor(cycleSpendAfter / thresholdAmount) - Math.floor(cycleSpendBefore / thresholdAmount))
      } else {
        triggerCount = (cycleSpendBefore < thresholdAmount && cycleSpendAfter >= thresholdAmount) ? 1 : 0
      }
      if (triggerCount <= 0) {
        const remaining = normalizeBenefitCompareValue('', Math.max(0, thresholdAmount - cycleSpendAfter))
        if (remaining > 0) {
          const chLabel = formatTrackChannelLabel(trackChannels)
          warnings.push(chLabel ? `ต้องสะสมผ่าน${chLabel}อีก ${money(remaining)} ในรอบนี้` : `ยอดสะสมยังขาด ${money(remaining)} จึงยังไม่ปลดสิทธิ์`)
        }
      }
    }

    let rawCashback = 0
    let rawDiscount = 0
    let rawPoints = 0
    let potentialCashback = 0
    let potentialDiscount = 0
    let potentialPoints = 0
    if (eligibleAmount > 0 && (rule.type === 'cashback' || rule.type === 'both')) {
      if (triggerMode === 'cycle_spend_threshold') {
        potentialCashback = cashbackCfg.mode === 'fixed' ? Number(cashbackCfg.fixedAmount || 0) * Math.max(triggerCount, 1) : eligibleAmount * (Number(cashbackCfg.rate || 0) / 100)
        if (triggerCount > 0) rawCashback = cashbackCfg.mode === 'fixed' ? Number(cashbackCfg.fixedAmount || 0) * triggerCount : potentialCashback
      } else if (cashbackCfg.mode === 'fixed') rawCashback = Number(cashbackCfg.fixedAmount || 0)
      else {
        const cashbackEveryBaht = Number(cashbackCfg.everyBaht || 0)
        const cashbackBaseAmount = cashbackEveryBaht > 0 ? Math.floor(eligibleAmount / cashbackEveryBaht) * cashbackEveryBaht : eligibleAmount
        rawCashback = cashbackBaseAmount * (Number(cashbackCfg.rate || 0) / 100)
      }
    }
    if (eligibleAmount > 0 && rule.type === 'discount') {
      const raw = rule.discount?.mode === 'fixed' ? Number(rule.discount.fixedAmount || 0) : eligibleAmount * (Number(rule.discount?.rate || 0) / 100)
      if (triggerMode === 'cycle_spend_threshold') {
        potentialDiscount = raw
        if (triggerCount > 0) rawDiscount = raw
      } else {
        rawDiscount = raw
      }
    }
    if (eligibleAmount > 0 && (rule.type === 'points' || rule.type === 'both')) {
      const basePoints = Number(pointsCfg.bahtPerPoint || 0) > 0 ? Math.floor(eligibleAmount / Number(pointsCfg.bahtPerPoint || 1)) : 0
      const raw = basePoints * Number(pointsCfg.multiplier || 1)
      if (triggerMode === 'cycle_spend_threshold') {
        potentialPoints = raw
        if (triggerCount > 0) rawPoints = raw
      } else {
        rawPoints = raw
      }
    }

    let cashback = Math.round(rawCashback * 100) / 100
    let discount = Math.round(rawDiscount * 100) / 100
    let points = Math.floor(rawPoints)
    potentialCashback = Math.round((triggerMode === 'cycle_spend_threshold' ? potentialCashback : rawCashback) * 100) / 100
    potentialDiscount = Math.round((triggerMode === 'cycle_spend_threshold' ? potentialDiscount : rawDiscount) * 100) / 100
    potentialPoints = Math.floor(triggerMode === 'cycle_spend_threshold' ? potentialPoints : rawPoints)
    const rewardUsedForCap = triggerMode === 'cycle_spend_threshold'
      ? (rule.type === 'points'
        ? Number(cycleUsage.potentialPointsUsedBefore ?? cycleUsage.pointsUsedBefore ?? 0)
        : rule.type === 'discount'
          ? Number(cycleUsage.potentialDiscountUsedBefore ?? cycleUsage.discountUsedBefore ?? 0)
          : Number(cycleUsage.potentialCashbackUsedBefore ?? cycleUsage.cashbackUsedBefore ?? 0))
      : (rule.type === 'points'
        ? Number(cycleUsage.pointsUsedBefore || 0)
        : rule.type === 'discount'
          ? Number(cycleUsage.discountUsedBefore || 0)
          : Number(cycleUsage.cashbackUsedBefore || 0))
    const rewardUsageKind = rule.type === 'points' ? 'points' : rule.type === 'discount' ? 'discount' : 'cashback'
    const usageForScope = scope => {
      const title = rewardUsageKind[0].toUpperCase() + rewardUsageKind.slice(1)
      const actualKey = `${rewardUsageKind}UsedBy${scope}Before`
      const potentialKey = `potential${title}UsedBy${scope}Before`
      return triggerMode === 'cycle_spend_threshold'
        ? Number(cycleUsage[potentialKey] ?? cycleUsage[actualKey] ?? 0)
        : Number(cycleUsage[actualKey] || 0)
    }
    const merchantRewardUsedForCap = usageForScope('Merchant')
    const channelRewardUsedForCap = usageForScope('Channel')
    if (limits.maxRewardAmountPerTx > 0 && cashback > limits.maxRewardAmountPerTx) {
      cashback = Number(limits.maxRewardAmountPerTx || 0)
      capApplied = true
      capReasons.push('maxRewardAmountPerTx')
    }
    if (limits.maxRewardAmountPerTx > 0 && potentialCashback > limits.maxRewardAmountPerTx) {
      potentialCashback = Number(limits.maxRewardAmountPerTx || 0)
    }
    if (limits.maxRewardAmountPerCycle > 0) {
      const remaining = Math.max(0, Number(limits.maxRewardAmountPerCycle || 0) - rewardUsedForCap)
      if (cashback > remaining) {
        cashback = remaining
        capApplied = true
        capReasons.push('maxRewardAmountPerCycle')
      }
      if (potentialCashback > remaining) potentialCashback = remaining
    }
    if (usesMerchantCap && limits.maxRewardAmountPerMerchantPerCycle > 0) {
      const remaining = Math.max(0, Number(limits.maxRewardAmountPerMerchantPerCycle || 0) - merchantRewardUsedForCap)
      if (cashback > remaining) {
        cashback = remaining
        capApplied = true
        capReasons.push('maxRewardAmountPerMerchantPerCycle')
      }
      if (potentialCashback > remaining) potentialCashback = remaining
    }
    if (usesChannelCap && limits.maxRewardAmountPerChannelPerCycle > 0) {
      const remaining = Math.max(0, Number(limits.maxRewardAmountPerChannelPerCycle || 0) - channelRewardUsedForCap)
      if (cashback > remaining) {
        cashback = remaining
        capApplied = true
        capReasons.push('maxRewardAmountPerChannelPerCycle')
      }
      if (potentialCashback > remaining) potentialCashback = remaining
    }
    if (limits.maxRewardAmountPerTx > 0 && discount > limits.maxRewardAmountPerTx) {
      discount = Number(limits.maxRewardAmountPerTx || 0)
      capApplied = true
      capReasons.push('maxRewardAmountPerTx')
    }
    if (limits.maxRewardAmountPerTx > 0 && potentialDiscount > limits.maxRewardAmountPerTx) potentialDiscount = Number(limits.maxRewardAmountPerTx || 0)
    if (limits.maxRewardAmountPerCycle > 0) {
      const remaining = Math.max(0, Number(limits.maxRewardAmountPerCycle || 0) - rewardUsedForCap)
      if (discount > remaining) {
        discount = remaining
        capApplied = true
        capReasons.push('maxRewardAmountPerCycle')
      }
      if (potentialDiscount > remaining) potentialDiscount = remaining
    }
    if (usesMerchantCap && limits.maxRewardAmountPerMerchantPerCycle > 0) {
      const remaining = Math.max(0, Number(limits.maxRewardAmountPerMerchantPerCycle || 0) - merchantRewardUsedForCap)
      if (discount > remaining) {
        discount = remaining
        capApplied = true
        capReasons.push('maxRewardAmountPerMerchantPerCycle')
      }
      if (potentialDiscount > remaining) potentialDiscount = remaining
    }
    if (usesChannelCap && limits.maxRewardAmountPerChannelPerCycle > 0) {
      const remaining = Math.max(0, Number(limits.maxRewardAmountPerChannelPerCycle || 0) - channelRewardUsedForCap)
      if (discount > remaining) {
        discount = remaining
        capApplied = true
        capReasons.push('maxRewardAmountPerChannelPerCycle')
      }
      if (potentialDiscount > remaining) potentialDiscount = remaining
    }
    // A mixed rule can emit Baht cashback and points at the same time. Its generic
    // reward caps are monetary, so only a points-only rule may apply them to points.
    if (rule.type === 'points' && limits.maxRewardAmountPerTx > 0 && points > limits.maxRewardAmountPerTx) {
      points = Math.floor(Number(limits.maxRewardAmountPerTx || 0))
      capApplied = true
      capReasons.push('maxRewardAmountPerTx')
    }
    if (rule.type === 'points' && limits.maxRewardAmountPerTx > 0 && potentialPoints > limits.maxRewardAmountPerTx) potentialPoints = Math.floor(Number(limits.maxRewardAmountPerTx || 0))
    if (rule.type === 'points' && limits.maxRewardAmountPerCycle > 0) {
      const remaining = Math.max(0, Number(limits.maxRewardAmountPerCycle || 0) - rewardUsedForCap)
      if (points > remaining) {
        points = Math.floor(remaining)
        capApplied = true
        capReasons.push('maxRewardAmountPerCycle')
      }
      if (potentialPoints > remaining) potentialPoints = Math.floor(remaining)
    }
    if (rule.type === 'points' && usesMerchantCap && limits.maxRewardAmountPerMerchantPerCycle > 0) {
      const remaining = Math.max(0, Number(limits.maxRewardAmountPerMerchantPerCycle || 0) - merchantRewardUsedForCap)
      if (points > remaining) {
        points = Math.floor(remaining)
        capApplied = true
        capReasons.push('maxRewardAmountPerMerchantPerCycle')
      }
      if (potentialPoints > remaining) potentialPoints = Math.floor(remaining)
    }
    if (rule.type === 'points' && usesChannelCap && limits.maxRewardAmountPerChannelPerCycle > 0) {
      const remaining = Math.max(0, Number(limits.maxRewardAmountPerChannelPerCycle || 0) - channelRewardUsedForCap)
      if (points > remaining) {
        points = Math.floor(remaining)
        capApplied = true
        capReasons.push('maxRewardAmountPerChannelPerCycle')
      }
      if (potentialPoints > remaining) potentialPoints = Math.floor(remaining)
    }
    const capReason = [...new Set(capReasons)].join(', ')
    return {
      ruleId: rule.id,
      ruleName: rule.name,
      type: rule.type,
      originalAmount: amount,
      eligibleAmount,
      rawReward: rewardTotalForRuleResult({ cashback: rawCashback, discount: rawDiscount, points: rawPoints }, rule),
      finalReward: rewardTotalForRuleResult({ cashback, discount, points }, rule),
      cashback,
      discount,
      points,
      rawCashback: Math.round(rawCashback * 100) / 100,
      rawDiscount: Math.round(rawDiscount * 100) / 100,
      rawPoints: Math.floor(rawPoints),
      finalCashback: cashback,
      finalDiscount: discount,
      finalPoints: points,
      potentialCashback,
      potentialDiscount,
      potentialPoints,
      potentialReward: rewardTotalForRuleResult({ cashback: potentialCashback, discount: potentialDiscount, points: potentialPoints }, rule),
      rewardPending: triggerMode === 'cycle_spend_threshold' && !alreadyGranted && triggerCount <= 0 && rewardTotalForRuleResult({ cashback: potentialCashback, discount: potentialDiscount, points: potentialPoints }, rule) > 0,
      capApplied,
      capReason,
      effectiveDate: resolveBenefitTxDate(txDraft) || today(),
      cycleEligibleSpendUsedBefore: Math.round(cycleEligibleUsedBefore * 100) / 100,
      cycleEligibleSpendRemainingBefore: limits.maxEligibleSpendPerCycle > 0 ? Math.max(0, Number(limits.maxEligibleSpendPerCycle || 0) - cycleEligibleUsedBefore) : null,
      cycleEligibleSpendAfter: cycleSpendAfter,
      cycleRewardUsedBefore: rule.type === 'points' ? Math.floor(Number(cycleUsage.pointsUsedBefore || 0)) : rule.type === 'discount' ? Math.round(Number(cycleUsage.discountUsedBefore || 0) * 100) / 100 : Math.round(Number(cycleUsage.cashbackUsedBefore || 0) * 100) / 100,
      cycleRewardRemainingBefore: limits.maxRewardAmountPerCycle > 0
        ? Math.max(0, Number(limits.maxRewardAmountPerCycle || 0) - Number(rule.type === 'points' ? cycleUsage.pointsUsedBefore : rule.type === 'discount' ? cycleUsage.discountUsedBefore : cycleUsage.cashbackUsedBefore || 0))
        : null,
      merchantEligibleSpendUsedBefore: Math.round(merchantEligibleUsedBefore * 100) / 100,
      merchantEligibleSpendRemainingBefore: (usesMerchantCap && eligibility.merchantMatch && limits.maxEligibleSpendPerMerchantPerCycle > 0) ? Math.max(0, Number(limits.maxEligibleSpendPerMerchantPerCycle || 0) - merchantEligibleUsedBefore) : null,
      merchantCashbackUsedBefore: Math.round(merchantRewardUsedForCap * 100) / 100,
      merchantRewardUsedBefore: Math.round(merchantRewardUsedForCap * 100) / 100,
      merchantCashbackRemainingBefore: (usesMerchantCap && eligibility.merchantMatch && limits.maxRewardAmountPerMerchantPerCycle > 0) ? Math.max(0, Number(limits.maxRewardAmountPerMerchantPerCycle || 0) - merchantRewardUsedForCap) : null,
      channelEligibleSpendUsedBefore: Math.round(channelEligibleUsedBefore * 100) / 100,
      channelEligibleSpendRemainingBefore: (usesChannelCap && eligibility.channelMatch && limits.maxEligibleSpendPerChannelPerCycle > 0) ? Math.max(0, Number(limits.maxEligibleSpendPerChannelPerCycle || 0) - channelEligibleUsedBefore) : null,
      channelCashbackUsedBefore: Math.round(channelRewardUsedForCap * 100) / 100,
      channelRewardUsedBefore: Math.round(channelRewardUsedForCap * 100) / 100,
      channelCashbackRemainingBefore: (usesChannelCap && eligibility.channelMatch && limits.maxRewardAmountPerChannelPerCycle > 0) ? Math.max(0, Number(limits.maxRewardAmountPerChannelPerCycle || 0) - channelRewardUsedForCap) : null,
      triggerMode,
      triggerThresholdAmount: triggerMode === 'cycle_spend_threshold' ? thresholdAmount : null,
      triggerGrantMode: trigger.grantMode === 'every_threshold' ? 'every_threshold' : 'once_per_cycle',
      triggerTrackChannels: trackChannels,
      triggerTrackChannel: trackChannels[0] || null,
      triggerChannelSpendBefore: cycleSpendBefore,
      triggerChannelSpendAfter: cycleSpendAfter,
      triggerCount,
      triggerCountUsedBefore: Math.floor(Number(cycleUsage.triggerCountUsedBefore || 0)),
      warnings,
      matched: eligibility.matched,
    }
  }

  App.getOptimalBenefitSelection = function(txDraft = {}) {
    ensureCCBenefitRulesState()
    const card = walletById(txDraft.walletId)
    if (!card || card.type !== 'credit' || txDraft.type !== 'expense') {
      return { selectedRuleIds: [], estimate: { cashback: 0, discount: 0, points: 0, rules: [], warnings: [] }, applicableRules: [], rankingScore: 0 }
    }
    const applicableRules = (App.getSuggestedBenefitRules(txDraft) || []).filter(rule => rule.suggested)
    if (!applicableRules.length) {
      return { selectedRuleIds: [], estimate: { cashback: 0, discount: 0, points: 0, rules: [], warnings: [] }, applicableRules: [], rankingScore: 0 }
    }
    const estimateFor = ids => App.calculateSelectedRewardEstimate?.(txDraft, ids) || { cashback: 0, discount: 0, points: 0, rules: [], warnings: [] }
    const scoreFor = estimate => Number((estimate?.rankingScore ?? rewardTotalForRanking(estimate || {}, card.id)) || 0)

    const candidates = expandRuleSubsets(applicableRules)
      // An exclusive rule may stand alone, but it must never be combined with
      // another reward rule. Two stackable rules may still be selected together.
      .filter(subset => subset.length === 1 || subset.every(r => r.allowStacking !== false))
      .map(subset => {
        const ids = subset.map(rule => rule.id)
        return { ids, estimate: estimateFor(ids) }
      })
    const best = candidates
      .map(candidate => ({ ...candidate, score: scoreFor(candidate.estimate) }))
      .sort((a, b) =>
        Number(b.score || 0) - Number(a.score || 0)
        || Number(b.estimate?.rewardPotentialValue || 0) - Number(a.estimate?.rewardPotentialValue || 0)
        || b.ids.length - a.ids.length
      )[0]
    return {
      selectedRuleIds: best?.ids || [],
      estimate: best?.estimate || { cashback: 0, discount: 0, points: 0, rules: [], warnings: [] },
      applicableRules,
      rankingScore: Number(best?.score || 0),
    }
  }

  App.applyRecommendedCardSelection = function(cardId, ruleIds = []) {
    S.tx ||= {}
    S.tx.walletId = cardId
    S.tx.rewardRuleIds = Array.isArray(ruleIds) ? [...ruleIds] : []
    const draft = {
      id: S.editingTxId || '',
      type: 'expense',
      amount: Number(S.tx.amount || 0),
      walletId: cardId || '',
      categoryId: S.tx.categoryId || '',
      merchant: S.tx.merchant || '',
      note: S.tx.note || '',
      date: S.tx.date || today(),
      benefitDateOverride: S.tx.benefitDateOverride || '',
      channel: S.tx.channel || '',
    }
    S.tx.rewardEstimate = App.calculateSelectedRewardEstimate?.(draft, S.tx.rewardRuleIds) || null
    App._renderAddTxDetail?.()
  }

  App.calculateSelectedRewardEstimate = function(txDraft = {}, selectedRuleIds = []) {
    ensureCCBenefitRulesState()
    const card = walletById(txDraft.walletId)
    if (!card || card.type !== 'credit' || txDraft.type !== 'expense') return null
    const normalizedIds = [...new Set((selectedRuleIds || []).map(v => String(v || '')).filter(Boolean))]
    const requestedRules = App.getCreditCardBenefitRules(card.id).filter(rule => rule.active !== false && normalizedIds.includes(rule.id))
    const rules = normalizeSelectedBenefitRules(requestedRules)
    const results = []
    const warnings = []
    let cashback = 0
    let discount = 0
    let points = 0
    let potentialCashback = 0
    let potentialDiscount = 0
    let potentialPoints = 0
    let rankingScore = 0
    let rewardNowValue = 0
    let rewardPotentialValue = 0
    let unlockWeightedDelta = 0
    let unlockDeltaTotal = 0
    const confidenceReasons = []
    if (rules.length < requestedRules.length) warnings.push('ตัดสิทธิ์ที่ใช้ร่วมกันไม่ได้ออกจากการคำนวณแล้ว')
    rules.forEach(rule => {
      const cycle = getCyclePeriodForDate(card.id, resolveBenefitTxDate(txDraft) || today(), rule)
      const usage = App.getRuleCycleUsage(rule.id, card.id, cycle.start, cycle.end, txDraft.id || txDraft.editingTxId || '', getTriggerTrackChannels(rule.rewardTrigger || {}), txDraft.merchant || '', txDraft.channel || '', rule, resolveBenefitTxDate(txDraft) || txDraft.date || today())
      const result = App.applyBenefitRule(txDraft, rule, usage)
      result.cycleStart = cycle.start
      result.cycleEnd = cycle.end
      result.cycleMode = String(rule?.validity?.statementCycleHint || 'statement_cycle')
      const confidence = summarizeUnlockConfidence(result, card.id)
      result.unlockConfidence = confidence.unlockConfidence
      result.weightedRewardValue = confidence.weightedRewardValue
      result.rewardNowValue = confidence.rewardNowValue
      result.rewardPotentialValue = confidence.rewardPotentialValue
      result.confidenceReason = confidence.confidenceReason
      results.push(result)
      cashback += Number(result.cashback || 0)
      discount += Number(result.discount || 0)
      points += Number(result.points || 0)
      potentialCashback += Number(result.potentialCashback ?? result.cashback ?? 0)
      potentialDiscount += Number(result.potentialDiscount ?? result.discount ?? 0)
      potentialPoints += Number(result.potentialPoints ?? result.points ?? 0)
      rankingScore += Number(result.weightedRewardValue || 0)
      rewardNowValue += Number(result.rewardNowValue || 0)
      rewardPotentialValue += Number(result.rewardPotentialValue || 0)
      const delta = Math.max(0, Number(result.rewardPotentialValue || 0) - Number(result.rewardNowValue || 0))
      unlockDeltaTotal += delta
      unlockWeightedDelta += delta * Number(result.unlockConfidence || 0)
      if (result.rewardPending && result.confidenceReason) confidenceReasons.push(`${rule.name}: ${result.confidenceReason}`)
      ;(result.warnings || []).forEach(msg => warnings.push(`${rule.name}: ${msg}`))
    })
    const stackingWarnings = getStackingWarnings(rules)
    stackingWarnings.forEach(msg => warnings.push(msg))
    const aggregatedUnlockConfidence = unlockDeltaTotal > 0 ? (unlockWeightedDelta / unlockDeltaTotal) : 1
    return {
      cashback: Math.round(cashback * 100) / 100,
      discount: Math.round(discount * 100) / 100,
      points: Math.floor(points),
      potentialCashback: Math.round(potentialCashback * 100) / 100,
      potentialDiscount: Math.round(potentialDiscount * 100) / 100,
      potentialPoints: Math.floor(potentialPoints),
      rewardNowValue: Math.round(rewardNowValue * 1000) / 1000,
      rewardPotentialValue: Math.round(rewardPotentialValue * 1000) / 1000,
      rankingScore: Math.round(rankingScore * 1000) / 1000,
      unlockConfidence: Math.round(aggregatedUnlockConfidence * 1000) / 1000,
      rewardPending: results.some(row => row.rewardPending),
      rules: results,
      warnings,
      stackingWarnings,
      confidenceReasons,
      calculatedAt: new Date().toISOString(),
      source: 'manual-selected-rules',
    }
  }

  App.getTransactionRewardEstimate = function(tx = {}, skipMemo = false) {
    if (!skipMemo) {
      const memoKey = JSON.stringify(tx)
      return MT_DERIVED_MEMO.memoize('transaction-reward', memoKey, () => App.getTransactionRewardEstimate(tx, true))
    }
    if (Array.isArray(tx?.rewardRuleIds) && tx.rewardRuleIds.length && App.calculateSelectedRewardEstimate) {
      const live = App.calculateSelectedRewardEstimate({ ...tx, amount: benefitCalculationAmount(tx) }, tx.rewardRuleIds)
      if (live) return live
    }
    if (tx?.rewardEstimate?.source === 'manual-selected-rules' || Array.isArray(tx?.rewardRuleIds)) return tx.rewardEstimate || { cashback: 0, discount: 0, points: 0, rules: [], warnings: [] }
    const legacy = App._benefit?.(tx.walletId) || S.ccBenefits?.[tx.walletId] || {}
    const reward = Calc.getCardRewards ? Calc.getCardRewards([{ ...tx, amount: benefitCalculationAmount(tx) }], legacy) : { points: 0, cashback: 0 }
    return App.decorateRewardEstimateValues?.(tx.walletId, {
      cashback: Math.round(Number(reward.cashback || 0) * 100) / 100,
      discount: 0,
      points: Number(reward.points || 0),
      rules: [],
      warnings: [],
      source: 'legacy',
    }) || { cashback: 0, discount: 0, points: 0, rules: [], warnings: [], source: 'legacy' }
  }

  App._toggleTxRewardRule = function(ruleId) {
    S.tx ||= {}
    const draftForRule = {
      id: S.editingTxId || '',
      type: S.tx.type || 'expense',
      amount: Number(S.tx.amount || 0),
      walletId: S.tx.walletId || '',
      categoryId: S.tx.categoryId || '',
      merchant: S.tx.merchant || '',
      note: S.tx.note || '',
      date: S.tx.date || today(),
      benefitDateOverride: S.tx.benefitDateOverride || '',
      channel: S.tx.channel || '',
    }
    const availableRules = App.getSuggestedBenefitRules?.(draftForRule) || []
    const ruleState = availableRules.find(rule => String(rule.id || '') === String(ruleId || ''))
    if (ruleState?.fullyUsed) {
      notify(ruleState.fullyUsedReason || 'สิทธิ์นี้ครบแล้ว', 'warn')
      S.tx.rewardRuleIds = (S.tx.rewardRuleIds || []).filter(id => String(id || '') !== String(ruleId || ''))
      App._renderAddTxDetail?.()
      return
    }
    const selected = new Set(Array.isArray(S.tx.rewardRuleIds) ? S.tx.rewardRuleIds : [])
    if (selected.has(ruleId)) selected.delete(ruleId)
    else selected.add(ruleId)
    const selectedRules = availableRules.filter(rule => selected.has(rule.id))
    S.tx.rewardRuleIds = normalizeSelectedBenefitRules(selectedRules, selected.has(ruleId) ? ruleId : '').map(rule => rule.id)
    S.tx.rewardRulesTouched = true
    const _scrollEl = document.querySelector('.add-detail-scroll')
    const _scrollTop = _scrollEl ? _scrollEl.scrollTop : 0
    S.tx.rewardEstimate = App.calculateSelectedRewardEstimate?.(draftForRule, S.tx.rewardRuleIds) || null
    App._renderAddTxDetail?.()
    requestAnimationFrame(() => {
      const el = document.querySelector('.add-detail-scroll')
      if (el) el.scrollTop = _scrollTop
    })
  }

  App._creditCycleOptions = function(card, refDate = today()) {
    return {
      card,
      transactions: S.transactions || [],
      refDate,
      rewardForTx: tx => (typeof MT_BOOT_FAST_LEDGER !== 'undefined' && MT_BOOT_FAST_LEDGER)
        ? (tx.rewardEstimate || { points:0, cashback:0, discount:0 })
        : (App.getTransactionRewardEstimate?.(tx) || { points:0, cashback:0, discount:0 }),
      amountForTx: tx => typeof App._expectedLedgerAmountForTx === 'function'
        ? ((typeof MT_BOOT_FAST_LEDGER !== 'undefined' && MT_BOOT_FAST_LEDGER) ? window.MTLedger.getLedgerAmountForTx(tx, { wallets: S.wallets || [], preferStored: true }) : App._expectedLedgerAmountForTx(tx))
        : (App.getLedgerAmountForTx?.(tx) || tx.amount || 0),
      isPostedTx: tx => !tx.date || String(tx.date) <= String(refDate),
    }
  }

  App.getCreditCardBillingState = function(card, refDate = today(), count = 6) {
    if (!card || typeof CreditCardCycles === 'undefined') return null
    const memoKey = JSON.stringify([refDate, card, count])
    return MT_DERIVED_MEMO.memoize('credit-card-billing', memoKey, () =>
      CreditCardCycles.buildCardBillingState({ ...App._creditCycleOptions(card,refDate), count })
    )
  }
  App.getCreditCardPayableStatements = function(card, refDate = today()) {
    return App.getCreditCardBillingState(card,refDate).payableStatements
  }
  App.getCreditCardAlertRows = function(cards = S.wallets || []) {
    return cards.filter(card=>card.type==='credit').flatMap(card=>App.getCreditCardPayableStatements(card)
      .filter(st=>st.balanceDue>0 && st.daysLeft<=3)
      .map(st=>({...card,used:st.balanceDue,due:{statementId:st.id,dateStr:st.dueDate,dueStr:st.dueDate,daysLeft:st.daysLeft,statement:st}})))
      .sort((a,b)=>a.due.daysLeft-b.due.daysLeft)
  }

  App.getCreditCardDueInfo = function(card, refDate = today()) {
    if (!card || typeof CreditCardCycles === 'undefined') return null
    const statement = App.getCreditCardBillingState(card, refDate)?.payableStatements?.[0]
    const info = statement ? { daysLeft:statement.daysLeft, dueStr:statement.dueDate, dateStr:statement.dueDate, statementId:statement.id, amount:statement.balanceDue, statement } : null
    if (!info?.dateStr || typeof Calc?.getDaysUntilDate !== 'function') return info
    return { ...info, ...Calc.getDaysUntilDate(info.dateStr, refDate), statementId: info.statementId, amount: info.amount, statement: info.statement }
  }

  App.getCardStatement = function(cardId, refDate = today()) {
    const card = walletById(cardId)
    if (!card || typeof CreditCardCycles === 'undefined') return null
    const period = CreditCardCycles.getStatementPeriod(card, refDate, { includeOpen:false })
    return period ? App.getCreditCardBillingState(card, refDate)?.statements?.find(row => row.end === period.end) || null : null
  }

  App._getCCDetailCycleOffset = function(cardId) {
    S.ccDetailCycleOffsets ||= {}
    return Math.max(0, Number(S.ccDetailCycleOffsets[cardId] || 0))
  }

  // The oldest cycle a card has: swiping or ‹ stops there (P2-10).
  App._ccOldestCycleOffset = function(cardId) {
    const card = walletById(cardId)
    const count = (card && App.getCreditCardBillingState?.(card)?.statements?.length) || 0
    return Math.max(0, count - 1)
  }

  App._setCCDetailCycleOffset = function(cardId, offset, direction = '') {
    S.ccDetailCycleOffsets ||= {}
    const next = Math.min(App._ccOldestCycleOffset(cardId), Math.max(0, Number(offset || 0)))
    if (direction && next === App._getCCDetailCycleOffset(cardId)) return
    S.ccDetailCycleOffsets[cardId] = next
    const zone = document.querySelector(`.cc-cycle-swipe-zone[data-card-id="${window.CSS?.escape ? CSS.escape(String(cardId)) : String(cardId).replace(/["\\]/g, '\\$&')}"]`)
    if (!zone) {
      App.openCCDetail(cardId)
      return
    }
    zone.innerHTML = App._renderCCCycleContent(cardId)
    zone.classList.remove('cc-cycle-fade-left', 'cc-cycle-fade-right')
    void zone.offsetWidth
    zone.classList.add(direction === 'newer' ? 'cc-cycle-fade-right' : 'cc-cycle-fade-left')
  }

  App._getCCDetailStatementAtOffset = function(card, offset = 0) {
    if (!card || typeof CreditCardCycles === 'undefined') return null
    const refDate = today()
    const period = CreditCardCycles.getStatementPeriod(card, refDate, { includeOpen:true })
    const rows = period
      ? (App.getCreditCardBillingState(card, refDate, Math.max(6, Number(offset || 0) + 2))?.statements || []).filter(row => row.end <= period.end).slice(0, Math.max(6, Number(offset || 0) + 2))
      : []
    return rows[Math.max(0, Number(offset || 0))] || null
  }

  // Carry-forward relocates a closed statement's remainder into the next statement.
  // Total card debt and the ledger never change; only the bill it belongs to does.
  App._getCreditCarryTarget = function(cardId, statementId) {
    const card = walletById(cardId)
    if (!card?.ccBilling) return null
    const rows = App.getCreditCardBillingState(card)?.statements || []
    const from = rows.find(r=>r.id===statementId)
    if (!from) return null
    // Skip later bills that are already past due so the carried amount is not instantly overdue again.
    return rows.filter(r=>r.end>from.end && (r.status==='open' || r.daysLeft>=0)).sort((a,b)=>a.end.localeCompare(b.end))[0] || null
  }
  App.carryForwardCreditStatement = function(cardId, statementId) {
    const card = walletById(cardId)
    const from = (App.getCreditCardBillingState(card)?.statements || []).find(r=>r.id===statementId)
    const target = App._getCreditCarryTarget(cardId, statementId)
    if (!card?.ccBilling || !from || !(from.balanceDue > 0) || !target) return
    App.showConfirm({
      title:'ยกยอดค้างไปรอบถัดไป',
      body:`ยอดค้าง ${money(from.balanceDue)} ของรอบ ${thaiDate(from.start)} – ${thaiDate(from.end)} จะย้ายไปรวมกับรอบ ${thaiDate(target.start)} – ${thaiDate(target.end)} (กำหนดชำระ ${thaiDate(target.dueDate)}) ยอดหนี้บัตรรวมไม่เปลี่ยน`,
      confirmLabel:'ยกยอด',
      onConfirm() {
        const previous = card.ccBilling
        const id = typeof Calc?.genId === 'function' ? Calc.genId() : Date.now().toString(36) + Math.random().toString(36).slice(2)
        const carryover = {id:`co_${id}`,fromStatementId:from.id,toStatementId:target.id,amount:from.balanceDue,date:today(),createdAt:new Date().toISOString()}
        card.ccBilling = {...previous,carryovers:[...(previous.carryovers || []),carryover]}
        if (!persist('credit-carryover')) {card.ccBilling=previous;return}
        toast('ยกยอดไปรอบถัดไปแล้ว','success')
        // Re-render in place: reopening the sub screen here gets closed by the confirm sheet's back-layer pop.
        App._setCCDetailCycleOffset(cardId, App._getCCDetailCycleOffset(cardId))
      },
    })
  }
  App.undoCreditCarryForward = function(cardId, statementId) {
    const card = walletById(cardId)
    if (!card?.ccBilling?.carryovers?.some(c=>c.fromStatementId===statementId)) return
    App.showConfirm({
      title:'ยกเลิกการยกยอด',
      body:'ยอดที่ยกไปจะกลับมาค้างในรอบนี้ตามเดิม ยอดหนี้บัตรรวมไม่เปลี่ยน',
      confirmLabel:'ยกเลิกการยกยอด',
      onConfirm() {
        const previous = card.ccBilling
        const carryovers = previous.carryovers.filter(c=>c.fromStatementId!==statementId)
        card.ccBilling = {...previous,carryovers}
        if (!carryovers.length) delete card.ccBilling.carryovers
        if (!persist('credit-carryover-undo')) {card.ccBilling=previous;return}
        toast('ยกเลิกการยกยอดแล้ว','success')
        App._setCCDetailCycleOffset(cardId, App._getCCDetailCycleOffset(cardId))
      },
    })
  }

  // Opening debt editor: which statement the starting debt belongs to, that bill's
  // due date, and the starting amount itself (the only field that changes total debt).
  App.openCreditOpeningForm = function(cardId) {
    const card = walletById(cardId)
    const opening = card?.ccBilling?.opening
    if (!opening) return
    const rows = (App.getCreditCardBillingState(card)?.statements || []).slice().sort((a,b)=>a.end.localeCompare(b.end))
    if (!rows.some(r=>r.id===opening.statementId)) rows.unshift({id:opening.statementId,start:opening.start,end:opening.end,dueDate:opening.dueDate,status:''})
    const options = rows.map(r=>`<option value="${esc(r.id)}" data-due="${esc(r.id===opening.statementId?opening.dueDate:r.dueDate)}" ${r.id===opening.statementId?'selected':''}>${esc(`${thaiDate(r.start)} – ${thaiDate(r.end)}${r.status==='open'?' (รอบปัจจุบัน)':''}`)}</option>`).join('')
    const debt = Math.round(-Number(card.openingBalance || 0) * 100) / 100
    App.openDynamicSheet('cc-opening-date', 'แก้หนี้ตั้งต้น', `
      <div class="form-group"><label class="form-label">ยอดหนี้ตั้งต้น (฿)</label><input id="cc-opening-amount" class="form-input" type="number" inputmode="decimal" step="0.01" value="${esc(debt)}" oninput="App._previewCreditOpening(${MTSafeRender.jsArg(cardId)})"><div class="form-hint">ใส่ติดลบถ้าเริ่มต้นมีเครดิตเหลือในบัตร</div><div class="form-hint" id="cc-opening-preview"></div></div>
      <div class="form-group"><label class="form-label">หนี้ตั้งต้นอยู่ในรอบบิล</label><select id="cc-opening-statement" class="form-input" onchange="const o=this.selectedOptions[0];document.getElementById('cc-opening-due').value=o?.dataset.due||''">${options}</select><div class="form-hint">เลือกรอบที่ยอดนี้ถูกเรียกเก็บจริงตามใบแจ้งยอด</div>${card.ccBilling.carryovers?.length?'<div class="form-hint">บัตรนี้มีการยกยอดค้างอยู่ ถ้าย้ายรอบ ยอดที่ยกไว้อาจเปลี่ยน ควรตรวจรอบบิลอีกครั้งหลังบันทึก</div>':''}</div>
      <div class="form-group"><label class="form-label">วันครบกำหนดตามใบแจ้งยอด</label><input id="cc-opening-due" class="form-input" type="date" value="${esc(opening.dueDate)}"></div>`,
      `<button class="cm-btn" onclick="App.saveCreditOpening(${MTSafeRender.jsArg(cardId)})">บันทึก</button>`)
    App._previewCreditOpening(cardId)
  }
  App._previewCreditOpening = function(cardId) {
    const card = walletById(cardId), el = document.getElementById('cc-opening-preview')
    if (!card || !el) return
    const nextDebt = Number(stripNumberCommas(document.getElementById('cc-opening-amount')?.value).trim() || NaN)
    if (!Number.isFinite(nextDebt)) { el.textContent = ''; return }
    const delta = Math.round((nextDebt + Number(card.openingBalance || 0)) * 100) / 100
    const current = Math.round(-Number(card.balance || 0) * 100) / 100
    el.textContent = delta ? `ยอดหนี้บัตรปัจจุบันจะเปลี่ยนจาก ${money(current)} เป็น ${money(current + delta)}` : 'ยอดหนี้บัตรปัจจุบันไม่เปลี่ยน'
  }
  App.saveCreditOpening = function(cardId) {
    const card = walletById(cardId)
    const statementId = document.getElementById('cc-opening-statement')?.value
    const dueDate = document.getElementById('cc-opening-due')?.value
    const amountRaw = document.getElementById('cc-opening-amount')?.value
    const nextDebt = Number(stripNumberCommas(amountRaw).trim() || NaN)
    if (!card?.ccBilling) return
    const parts = String(statementId || '').startsWith(`${card.id}:`) ? String(statementId).slice(card.id.length + 1).split(':') : []
    if (parts.length !== 2 || !/^\d{4}-\d{2}-\d{2}$/.test(parts[0]) || !/^\d{4}-\d{2}-\d{2}$/.test(parts[1])) return toast('รอบบิลไม่ถูกต้อง', 'error')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate || '') || !Number.isFinite(new Date(`${dueDate}T00:00:00`).getTime()) || dueDate < parts[1]) return toast('วันครบกำหนดต้องไม่ก่อนวันตัดรอบ', 'error')
    if (!Number.isFinite(nextDebt)) return toast('กรุณาระบุยอดหนี้ตั้งต้น', 'error')
    const previous = {ccBilling:card.ccBilling, openingBalance:card.openingBalance, balance:card.balance}
    const opening = {statementId,start:parts[0],end:parts[1],dueDate,provenance:'explicit'}
    const periods = previous.ccBilling.periods.some(p=>p.id===statementId)
      ? previous.ccBilling.periods.map(p=>p.id===statementId?{...p,dueDate}:p)
      : [...previous.ccBilling.periods,{id:statementId,start:opening.start,end:opening.end,dueDate}].sort((a,b)=>a.end.localeCompare(b.end)||a.id.localeCompare(b.id))
    card.ccBilling = {...previous.ccBilling,opening,periods}
    const nextOpeningBalance = Math.round(-nextDebt * 100) / 100
    const amountChanged = Math.abs(nextOpeningBalance - Number(previous.openingBalance || 0)) > 0.004
    if (amountChanged) {
      card.openingBalance = nextOpeningBalance
      App.recalculateWalletBalances?.({ save:false, recordSnapshot:true })
    }
    if (!persist('credit-opening')) {
      Object.assign(card, previous)
      return
    }
    toast('บันทึกหนี้ตั้งต้นแล้ว', 'success')
    App.closeDynamicSheet('cc-opening-date');App.openCCDetail(cardId)
  }

  // Calm Minimal cycle section (credit card detail, under the flag): the pager is
  // the summary card's header so the date range shows once; totals are a stat
  // row; carry-forward / undo / opening debt live in one "จัดการรอบนี้" menu;
  // benefits are list rows (only non-zero kinds) with the reward account as a
  // row into the reward ledger. "ชำระบัตร" above stays the screen's one primary.
  const ccDaysUntil = iso => Math.round((new Date(`${iso}T00:00:00`) - new Date(`${today()}T00:00:00`)) / 864e5)
  const ccRange = (start, end) => {
    const a = thaiDate(start), b = thaiDate(end)
    const ya = a.split(' ').pop(), yb = b.split(' ').pop()
    return ya === yb ? `${a.slice(0, -ya.length - 1)} – ${b}` : `${a} – ${b}`
  }
  App._ccRangeLabel = ccRange

  App._ccCycleActions = function(cardId, st) {
    const card = walletById(cardId)
    if (!card || !st) return []
    const actions = []
    if (st.status !== 'open' && Number(st.balanceDue || 0) > 0) {
      const target = App._getCreditCarryTarget(cardId, st.id)
      if (target) actions.push({ label: 'ยกยอดค้างไปรอบถัดไป', icon: 'swap', sub: `ย้ายไปรอบ ${ccRange(target.start, target.end)}`, run: () => App.carryForwardCreditStatement(cardId, st.id) })
    }
    if (st.carriedOut > 0 && card.ccBilling?.carryovers?.some(c => c.fromStatementId === st.id)) actions.push({ label: 'ยกเลิกการยกยอด', icon: 'refresh', run: () => App.undoCreditCarryForward(cardId, st.id) })
    if (card.ccBilling?.opening?.statementId === st.id) actions.push({ label: 'แก้หนี้ตั้งต้น', icon: 'edit', run: () => App.openCreditOpeningForm(cardId) })
    return actions
  }

  App._openCCCycleActions = function(cardId, statementId) {
    const card = walletById(cardId)
    const st = (App.getCreditCardBillingState(card)?.statements || []).find(row => row.id === statementId)
    const actions = App._ccCycleActions(cardId, st)
    if (!actions.length) return
    App.openActionSheet({
      title: 'จัดการรอบนี้',
      sub: `${ccRange(st.start, st.end)}${Number(st.balanceDue || 0) > 0 ? ` · ค้างชำระ ${money(st.balanceDue)}` : ''}`,
      actions: actions.map(({ label, icon, sub, run }) => ({ label, icon, sub, run })),
    })
  }

  App._renderCCCycleCalm = function(cardId, offset, st) {
    const I = window.MTIcons
    const card = walletById(cardId)
    const arg = MTSafeRender.jsArg
    const newer = Math.max(0, offset - 1)
    let badge = '', meta = ''
    if (st) {
      const dueLabel = `ครบกำหนด ${thaiDate(st.dueDate)}`
      const left = Number(st.daysLeft)
      const status = ({
        open: ['', 'กำลังสะสม'],
        unpaid: ['amber', 'รอชำระ'],
        partial: ['amber', 'ชำระบางส่วน'],
        overdue: ['expense', `เลยกำหนด ${Math.max(1, -left)} วัน`],
        paid: ['income', 'ชำระครบแล้ว'],
        carried: ['', 'ยกยอดแล้ว'],
      })[st.status] || ['', 'ไม่มียอดต้องจ่าย']
      badge = `<span class="cm-badge${status[0] ? ` ${status[0]}` : ''}">${status[1]}</span>`
      if (st.status === 'open') {
        const toEnd = ccDaysUntil(st.end)
        meta = toEnd > 0 ? `ตัดรอบอีก ${toEnd} วัน` : 'ตัดรอบวันนี้'
      } else if ((st.status === 'unpaid' || st.status === 'partial') && left >= 0) {
        meta = `${dueLabel} · ${left === 0 ? 'วันนี้' : `อีก ${left} วัน`}`
      } else {
        meta = dueLabel
      }
      if (offset === 0) meta = `รอบล่าสุด · ${meta}`
    }
    const head = `<div class="cc-cycle-head" role="group" aria-label="เลือกรอบบัตรเครดิต">
      <button type="button" class="cc-cycle-nav" ${st && offset < (App._ccOldestCycleOffset ? App._ccOldestCycleOffset(cardId) : Infinity) ? '' : 'disabled'} onclick="App._setCCDetailCycleOffset(${arg(cardId)}, ${offset + 1}, 'older')" aria-label="รอบเก่ากว่า">${I.glyph('chevL', 22)}</button>
      <div class="cc-cycle-mid"><b class="cc-cycle-range">${st ? ccRange(st.start, st.end) : 'ยังไม่มีรอบบิล'}</b>${st ? `<div class="cc-cycle-meta">${badge}<span>${meta}</span></div>` : ''}</div>
      <button type="button" class="cc-cycle-nav" ${offset <= 0 ? 'disabled' : ''} onclick="App._setCCDetailCycleOffset(${arg(cardId)}, ${newer}, 'newer')" aria-label="รอบใหม่กว่า">${I.glyph('chevR', 22)}</button>
    </div>`
    if (!st) {
      return `<div class="cm-label"><span>รอบบิล</span></div>
      <div class="cm-card cc-cycle-card">${head}${App._emptyState('calendar', 'ยังไม่มีข้อมูลรอบบิล', offset > 0 ? 'ไม่มีรอบที่เก่ากว่านี้' : 'ตั้งวันตัดรอบและวันครบกำหนดของบัตรในแก้ไขบัตร')}</div>
      ${App._renderCCBenefitCalm(cardId, null)}`
    }
    const dueTone = st.status === 'overdue' ? ' is-expense' : (st.status === 'unpaid' || st.status === 'partial') ? ' is-amber' : Number(st.balanceDue || 0) <= 0 ? ' is-dim' : ''
    const lines = []
    const opening = card?.ccBilling?.opening
    if (opening?.statementId === st.id) {
      const inferred = opening.provenance === 'inferred' ? ' · วันครบกำหนดประมาณการ' : ''
      lines.push(st.openingDebt > 0 ? [`หนี้ตั้งต้นตอนเริ่มใช้แอป${inferred}`, money(st.openingDebt)] : [`รอบเริ่มต้นของบัตร${inferred}`, ''])
    }
    if (st.carriedIn > 0) lines.push(['ยอดยกมาจากรอบก่อน', money(st.carriedIn)])
    if (st.carriedOut > 0) {
      const toId = card?.ccBilling?.carryovers?.find(c => c.fromStatementId === st.id)?.toStatementId
      const to = toId && (App.getCreditCardBillingState(card)?.statements || []).find(row => row.id === toId)
      lines.push([to ? `ยกไปรอบ ${ccRange(to.start, to.end)}` : 'ยกไปรอบถัดไป', money(st.carriedOut)])
    }
    if (st.balanceAdjustment) lines.push(['ปรับยอดหนี้รอบนี้', `${st.balanceAdjustment > 0 ? '+' : '−'}${money(Math.abs(st.balanceAdjustment))}`])
    const actions = App._ccCycleActions(cardId, st)
    return `<div class="cm-label"><span>รอบบิล</span></div>
    <div class="cm-card cc-cycle-card" data-status="${esc(st.status || '')}">
      ${head}
      <div class="cm-stats cc-cycle-stats">
        <div class="cm-stat"><span class="cm-stat-label">ยอดใช้ในรอบ</span><b class="cm-num">${money(st.purchaseTotal)}</b></div>
        <div class="cm-stat"><span class="cm-stat-label">ชำระแล้ว</span><b class="cm-num">${money(st.paidTotal)}</b></div>
        <div class="cm-stat"><span class="cm-stat-label">ค้างชำระ</span><b class="cm-num cc-cycle-due${dueTone}">${money(st.balanceDue)}</b></div>
      </div>
      ${lines.length ? `<div class="cc-cycle-lines">${lines.map(([label, value]) => `<div class="cc-cycle-line"><span>${esc(label)}</span>${value ? `<b class="cm-num">${value}</b>` : ''}</div>`).join('')}</div>` : ''}
      ${actions.length ? `<div class="cm-row cc-cycle-manage" role="button" tabindex="0" onclick="App._openCCCycleActions(${arg(cardId)}, ${arg(st.id)})"><div class="cm-row-main"><span class="cm-row-title">จัดการรอบนี้</span><span class="cm-row-sub">${esc(actions.map(a => a.label).join(' · '))}</span></div><span class="cm-chev">${I.glyph('chevR', 18)}</span></div>` : ''}
    </div>
    ${App._renderCCBenefitCalm(cardId, st)}`
  }

  App._renderCCBenefitCalm = function(cardId, st) {
    const I = window.MTIcons
    const arg = MTSafeRender.jsArg
    const rewards = st?.reward || { points: 0, cashback: 0, discount: 0 }
    const points = Number(rewards.points || 0), cashback = Number(rewards.cashback || 0), discount = Number(rewards.discount || 0)
    const kinds = [
      cashback > 0 && ['cashback', 'เงินคืน', 'ประมาณจากกติกาบัตร', money(cashback), ' cm-in'],
      points > 0 && ['coins', 'คะแนน', 'ได้ในรอบนี้', `${points.toLocaleString('en-US')} คะแนน`, ''],
      discount > 0 && ['tag', 'ส่วนลดทันที', 'หักไปแล้วตอนจ่าย', money(discount), ''],
    ].filter(Boolean)
    const rows = kinds.length
      ? kinds.map(([icon, title, sub, value, tone]) => `<div class="cm-row cc-benefit-row">${I.tile(icon)}<div class="cm-row-main"><span class="cm-row-title">${title}</span><span class="cm-row-sub">${sub}</span></div><span class="cm-row-value cc-benefit-value${tone}">${value}</span></div>`).join('')
      : `<p class="cm-caption cc-benefit-none">ยังไม่มีสิทธิประโยชน์ในรอบนี้</p>`
    const acct = App.getRewardAccountForCard(cardId)
    const acctRow = `<div class="cm-row cc-benefit-acct" role="button" tabindex="0" onclick="App.openRewardLedgerScreen(${arg(cardId)})">${I.tile('star')}<div class="cm-row-main"><span class="cm-row-title">${esc(acct ? acct.name : 'บัญชีคะแนนบัตรเครดิต')}</span><span class="cm-row-sub">${acct ? 'คะแนนสะสม · ดูบัญชีคะแนน' : 'ประวัติคะแนนและเงินคืน'}</span></div>${acct ? `<span class="cm-row-value">${App.getRewardAccountBalance(acct.id).toLocaleString('en-US')}</span>` : ''}<span class="cm-chev">${I.glyph('chevR', 18)}</span></div>`
    // recordActualRewards records points and cashback only.
    let foot = ''
    if (st && (points > 0 || cashback > 0)) {
      const recorded = (S.rewardLedger || []).filter(r => r.statementId === st.id && ['cashback_received', 'points_earned', 'cashback_statement_credit', 'points_received', 'history_only'].includes(r.type))
      if (recorded.length && statementRewardRecorded(st.id)) {
        const gotCash = recorded.reduce((sum, r) => sum + (String(r.type).startsWith('cashback') ? Number(r.amount || 0) : 0), 0)
        const gotPoints = recorded.reduce((sum, r) => sum + Number(r.points || 0), 0)
        const last = recorded.map(r => r.date).filter(Boolean).sort().pop()
        const parts = [gotCash > 0 && money(gotCash), gotPoints > 0 && `${gotPoints.toLocaleString('en-US')} คะแนน`, last && thaiDate(last)].filter(Boolean)
        foot = `<div class="cm-row cc-benefit-recorded">${I.tile('success', { size: 'sm' })}<div class="cm-row-main"><span class="cm-row-title">บันทึกแล้ว</span>${parts.length ? `<span class="cm-row-sub">${parts.join(' · ')}</span>` : ''}</div><button type="button" class="cm-btn text sm" onclick="App.recordActualRewards(${arg(cardId)})">เพิ่มอีกรายการ</button></div>`
      } else {
        foot = `<div class="cc-benefit-foot"><button type="button" class="cm-btn outline v5-record-btn" onclick="App.recordActualRewards(${arg(cardId)})">บันทึกยอดที่ได้จริง</button></div>`
      }
    }
    return `<div class="cm-label"><span>สิทธิประโยชน์รอบนี้</span><button type="button" class="cm-btn text sm" onclick="App.openCCBenefitScreen(${arg(cardId)})">ตั้งค่า</button></div>
    <div class="cm-card cc-benefit-card">${rows}${acctRow}${foot}</div>`
  }

  App._renderCCCycleContent = function(cardId) {
    const card = walletById(cardId)
    const offset = App._getCCDetailCycleOffset(cardId)
    const st = App._getCCDetailStatementAtOffset(card, offset)
    return App._renderCCCycleCalm(cardId, offset, st)
  }

  App._bindCCCycleSwipe = function(cardId, opts = {}) {
    const safeCardId = window.CSS?.escape ? CSS.escape(String(cardId)) : String(cardId).replace(/["\\]/g, '\\$&')
    const zone = document.querySelector(`.cc-cycle-swipe-zone[data-card-id="${safeCardId}"]`)
    if (!zone || (zone.dataset.swipeBound === '1' && !opts.force)) return
    if (opts.force) zone.dataset.swipeBound = ''
    zone.dataset.swipeBound = '1'
    let startX = 0
    let startY = 0
    zone.addEventListener('touchstart', e => {
      const t = e.touches?.[0]
      startX = Number(t?.clientX || 0)
      startY = Number(t?.clientY || 0)
    }, { passive: true })
    zone.addEventListener('touchend', e => {
      const t = e.changedTouches?.[0]
      const dx = Number(t?.clientX || 0) - startX
      const dy = Number(t?.clientY || 0) - startY
      if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.4) return
      const offset = App._getCCDetailCycleOffset(cardId)
      // Swipe right shows the older cycle on the left, like the ‹ button (P2-10).
      App._setCCDetailCycleOffset(cardId, dx > 0 ? offset + 1 : Math.max(0, offset - 1), dx > 0 ? 'older' : 'newer')
    }, { passive: true })
  }

  App.openCCDetail = function(cardId) {
    const card = walletById(cardId)
    if (!card) return
    const jsArg = typeof MTSafeRender !== 'undefined' && MTSafeRender.jsArg
      ? MTSafeRender.jsArg
      : value => JSON.stringify(String(value ?? ''))
    const offset = App._getCCDetailCycleOffset(cardId)
    const st = App._getCCDetailStatementAtOffset(card, offset)
    const txns = (S.transactions||[]).filter(t => t.walletId===cardId || (t.type==='cc_payment' && t.toWalletId===cardId)).sort((a,b) => String(b.date||'').localeCompare(String(a.date||''))).slice(0,20)
    // postedOwed = what's on the current statement (ledger balance)
    // committedInstallments = every future installment month not yet posted (debt).
    // limitHold = the part of it the card's installment limit mode holds against
    //   the credit limit ('full': all of it, 'due': this cycle's installments).
    const postedOwed = creditDebtBalance(card)
    const committedInstallments = App._getUnpostedInstallmentDebt ? App._getUnpostedInstallmentDebt(cardId) : 0
    const installmentDueMode = App.getInstallmentLimitMode(card) === 'due'
    const limitHold = App.getInstallmentLimitHold(card)
    const owed = postedOwed + limitHold   // credit limit usage
    const limit = App.getCreditLimitForCard(card)
    const usedPct = limit ? Math.min((owed/limit)*100, 100) : 0
    const due = App.getCreditCardDueInfo(card)
    const installments = (App.getInstallmentGroups?.() || []).filter(g => g.walletId===cardId).slice(0,3)
    const statementText = card.dueDateMode === 'fixedDay'
      ? `${card.cycleDay||25} · ชำระวันที่ ${clampFixedDueDay(card.fixedDueDay || card.dueDay || 23)} ของรอบถัดไป`
      : `${card.cycleDay||25} · ชำระหลังตัดยอด ${clampDueAfter(card.dueAfterCycleDays || 10)} วัน`
    const cycleContentHtml = App._renderCCCycleContent(cardId)
    // Hero section: show total owed (posted + committed installments).
    // When there are committed installments, show a sub-line with breakdown.
    // Calm Minimal credit card detail (spec §4.6): ink card (due date, status
    // badge, statement amount, 7-day strip, pay) → credit usage meter →
    // statement cycles → installments → recent transactions. Keeps
    // .cc-detail-screen and .cc-cycle-swipe-zone for the swipe pager,
    // reward animation and tx-row bindings.
    const I = window.MTIcons
    const hide = Boolean(S.settings?.hideMoney)
    const dueAmount = Math.max(0, Number(due?.amount || 0))
    const days = Number(due?.daysLeft)
    const paid = !due || dueAmount <= 0
    const status = paid ? { cls: 'income', text: 'ชำระครบแล้ว' }
      : days < 0 ? { cls: 'expense', text: `เลยกำหนด ${-days} วัน` }
      : days === 0 ? { cls: 'amber', text: 'ครบกำหนดวันนี้' }
      : { cls: days <= 3 ? 'amber' : '', text: `อีก ${days} วัน` }
    const todayIso = today()
    const dayCell = offsetDays => {
      const [y, m, d] = todayIso.split('-').map(Number)
      const dt = new Date(y, m - 1, d + offsetDays)
      const iso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
      const isDue = !paid && iso === due?.dateStr
      const cls = `${offsetDays === 0 ? ' is-today' : ''}${isDue ? ' is-due' : ''}`
      return `<li class="cc-day${cls}"${isDue ? ' aria-label="วันครบกำหนด"' : ''}><span>${dt.toLocaleDateString('th-TH', { weekday: 'narrow' })}</span><b>${dt.getDate()}</b></li>`
    }
    // The week strip only means something when the due day falls inside it
    // (P1-16); overdue or further out, the badge already says it.
    const strip = paid || !(days >= 0 && days <= 6) ? '' : `<ol class="cc-day-strip" aria-hidden="true">${[0, 1, 2, 3, 4, 5, 6].map(dayCell).join('')}</ol>`
    const r2 = n => Math.round((Number(n) || 0) * 100) / 100
    // P1-17: past the limit the ring stops at 100% and "คงเหลือ" at ฿0, so say by how much.
    const overLimit = limit > 0 ? r2(owed - limit) : 0
    const overBadge = overLimit > 0 ? `<span class="cm-badge expense cc-over-limit">เกินวงเงิน ${money(overLimit)}</span>` : ''
    // P1-15: one total that explains the other figures on the card and in the
    // wallet list: statements still owed + this cycle so far + installments
    // not yet billed.
    const billingState = App.getCreditCardBillingState?.(card)
    const owedStatements = (billingState?.payableStatements || []).filter(row => Number(row.balanceDue || 0) > 0)
    const statementDebt = r2(owedStatements.reduce((sum, row) => sum + Number(row.balanceDue || 0), 0))
    const cycleDebt = r2(Math.max(0, postedOwed - statementDebt))
    const totalDebt = r2(Math.max(0, postedOwed) + committedInstallments)
    const debtPart = (label, value, sub = '') => `<div class="cc-debt-part"><span class="cc-debt-label">${label}${sub ? `<small>${sub}</small>` : ''}</span><b class="cm-num">${money(value)}</b></div>`
    const debtBreakdown = totalDebt > 0 ? `<details class="${limit ? '' : 'cm-card '}cc-debt">
        <summary class="cm-row"><span class="cm-row-main"><span class="cc-debt-hint">${limit && Math.abs(totalDebt - owed) < 0.005 ? 'ที่มาของยอดที่ใช้ไป' : `หนี้บัตรทั้งหมด <b class="cm-num">${money(totalDebt)}</b>`}</span></span><span class="cm-chev cc-debt-chev">${I.glyph('chevD', 18)}</span></summary>
        <div class="cc-debt-body">
          ${debtPart('ใบแจ้งยอดที่ยังค้าง', statementDebt, 'ยอดที่ต้องชำระตามรอบที่ตัดแล้ว')}
          ${debtPart('ใช้จ่ายรอบนี้', cycleDebt, 'ยังไม่ตัดรอบ จะรวมในใบแจ้งยอดถัดไป')}
          ${committedInstallments > 0 ? debtPart('ผ่อนที่ยังไม่เรียกเก็บ', committedInstallments, 'งวดในเดือนถัดๆ ไป') : ''}
          <div class="cc-debt-part cc-debt-total"><span class="cc-debt-label">รวม</span><b class="cm-num">${money(totalDebt)}</b></div>
        </div>
      </details>` : ''
    const meterCls = usedPct > 80 ? 'over' : usedPct > 50 ? 'warn' : 'ok'
    const usage = limit
      ? `<div class="cc-usage"><div class="cc-usage-head">${App._cmRing(hide ? 0 : usedPct, { size: 64, stroke: 6, label: hide ? '*****' : `${usedPct.toFixed(0)}%`, aria: hide ? 'ใช้วงเงิน' : `ใช้วงเงิน ${usedPct.toFixed(0)}%`, tone: { over: 'expense', warn: 'amber', ok: 'primary' }[meterCls], key: `cc-usage:${cardId}:${usedPct.toFixed(0)}` })}<span class="cm-caption">ใช้วงเงิน</span>${overBadge}</div><div class="cm-stats"><div class="cm-stat"><span class="cm-stat-label">ใช้ไป</span><b class="cm-num">${money(owed)}</b></div><div class="cm-stat"><span class="cm-stat-label">คงเหลือ</span><b class="cm-num">${money(Math.max(0, limit - owed))}</b></div></div>${committedInstallments > 0 ? `<p class="cm-caption cc-usage-note">${installmentDueMode
        ? `${limitHold > 0 ? `รวมงวดผ่อนรอบบิลนี้ ${money(limitHold)} · ` : ''}ผ่อนที่เหลือทั้งหมด ${money(committedInstallments)} นับในยอดหนี้`
        : `รวมผ่อนที่กันวงเงิน ${money(committedInstallments)}`}</p>` : ''}</div>`
      : ''
    const instRows = installments.length
      ? installments.map(g => `<div class="cm-row cc-inst-row" role="button" tabindex="0" onclick="App.openEditInstallmentGroup(${jsArg(g.id)}, ${jsArg(cardId)})"><div class="cm-row-main"><span class="cm-row-title">${esc(g.merchant)}</span><span class="cm-row-sub">${g.next ? `งวด ${g.next.installmentNo}/${g.next.installmentMonths} · ${thaiDate(g.next.date)}` : 'ครบแล้ว'}</span></div><b class="cm-num">${money(g.remaining || 0)}</b></div>`).join('')
      : ''
    App.openSubScreen(`<div class="sub-header cm-subhead"><button type="button" class="btn-icon" aria-label="กลับ" onclick="App.closeSubScreen()">${I.glyph('chevL', 22)}</button><h2>${esc(card.name)}</h2><button type="button" class="cm-btn text sm" onclick="App.openWalletForm(${jsArg(cardId)})">แก้ไข</button></div>
      <div class="sub-scroll cc-detail-screen cc-detail-calm" data-card-id="${esc(cardId)}">
        <section class="cc-ink" aria-label="ยอดที่ต้องชำระ">
          <div class="cc-ink-top"><span>${paid ? 'ไม่มียอดต้องชำระ' : `ครบกำหนด ${esc(thaiDate(due.dateStr))}`}</span><span class="cm-badge ${status.cls}">${status.text}</span></div>
          <span class="cc-ink-label">ยอดใบแจ้งยอด</span>
          <div class="cm-hero md cc-ink-amount">${money(dueAmount)}</div>
          ${owedStatements.length > 1 ? `<span class="cc-ink-all">รวมค้างทุกรอบ ${money(statementDebt)} · ${owedStatements.length} รอบ</span>` : ''}
          ${strip}
          <button type="button" class="cm-btn cc-ink-pay" onclick="App.openCCPay(${jsArg(cardId)}, '', ${jsArg(due?.statementId || '')})">ชำระบัตร</button>
          <span class="cc-ink-cycle">ตัดรอบวันที่ ${esc(statementText)}</span>
        </section>
        ${limit ? `<div class="cm-card cc-limit">${usage}${debtBreakdown}</div>` : debtBreakdown}
        <div class="cc-cycle-swipe-zone" data-card-id="${esc(cardId)}">${cycleContentHtml}</div>
        ${instRows ? `<div class="cm-label"><span>ผ่อนชำระ</span><button type="button" class="cm-btn text sm" onclick="App.openInstallmentCenter(${jsArg(cardId)})">ดูทั้งหมด</button></div>
        <div class="cm-card cc-inst">${instRows}</div>` : `<button type="button" class="cm-card cm-row cc-inst-none" onclick="App.openInstallmentCenter(${jsArg(cardId)})">${I.tile('installment', { size: 'sm' })}<span class="cm-row-main"><span class="cm-row-title">ผ่อนชำระ</span><span class="cm-row-sub">ยังไม่มีรายการผ่อน</span></span><span class="cm-chev">${I.glyph('chevR', 18)}</span></button>`}
        <div class="cm-label"><span>รายการล่าสุด</span><span>${txns.length} รายการ</span></div>
        <div class="cm-card wallet-detail-history"><div class="wallet-detail-history-inner">${txns.length ? txns.map(tx => App._txRow(tx, { showDate: true })).join('') : App._emptyState('clipboard', 'ยังไม่มีรายการ', '')}</div></div>
      </div>`)
    setTimeout(() => { App._bindTxRows?.('sub-screen'); App._bindCCCycleSwipe?.(cardId) }, 0)
  }

  App.getMarketFreshnessText = function(kind) {
    const staleMs = 24 * 60 * 60 * 1000
    const now = Date.now()
    const ageLabel = iso => {
      const ts = iso ? new Date(iso).getTime() : 0
      if (!ts) return { stale: true, label: '' }
      return { stale: now - ts > staleMs, label: new Date(ts).toLocaleString('th-TH', { dateStyle:'short', timeStyle:'short' }) }
    }
    if (kind === 'crypto') {
      const last = S.cryptoSyncMeta?.lastSuccessAt || Object.values(S.marketPrices?.crypto || {}).map(row => row?.fetchedAt || row?.lastUpdatedAt).filter(Boolean).sort().pop()
      const age = ageLabel(last)
      if (!last) return 'Crypto ใช้ราคาสำรอง/manual หรือยังไม่เคย sync'
      return `${age.stale ? 'ราคา Crypto เก่า' : 'ราคา Crypto ล่าสุด'} · ${age.label}`
    }
    if (kind === 'gold') {
      const row = S.marketPrices?.thaiGold || S.marketPrices?.auroraGold
      const age = ageLabel(row?.fetchedAt || row?.updatedAt)
      if (!row?.jewelryBuy) return 'ทองบางรายการอาจใช้ราคาสำรอง'
      return `${age.stale ? 'ราคาทองเก่า' : 'ราคาทองล่าสุด'}${age.label ? ` · ${age.label}` : ''}`
    }
    if (kind === 'fcd') {
      const row = S.marketPrices?.fx || {}
      const age = ageLabel(row?.fetchedAt || row?.updatedAt || S.marketPrices?.updatedAt)
      if (!row?.rates?.THB) return 'FCD บางรายการอาจใช้ราคาสำรอง'
      return `${age.stale ? 'อัตราแลกเปลี่ยนเก่า' : 'อัตราแลกเปลี่ยนล่าสุด'}${age.label ? ` · ${age.label}` : ''}`
    }
    return ''
  }

  App._applyBackupPayload = function(data) {
    const normalized = Storage.normalizeBackupPayload(data)
    const recoveryWrite = !!Storage.hydrationStatus?.recoveryMode
    if (recoveryWrite && !Storage.beginRecoveryWrite()) {
      toast('โหมดกู้คืนยังไม่พร้อมรับข้อมูลสำรอง', 'error')
      return null
    }
    const restoreDataState = captureDataState()
    // Collections outside S are written only after S is safely stored.
    const pendingCollectionWrites = []
    let saved = false
    let failure = null
    try {
      const deletedBefore = S.deletedRows
      BACKUP_SCHEMA_KEYS.forEach(key => {
        if (key === 'settings') S.settings = { ...(S.settings || {}), ...(normalized.settings || {}) }
        else if (!Storage.isStateCollection?.(key)) {
          pendingCollectionWrites.push([key, normalized[key]])
        } else {
          S[key] = normalized[key]
        }
      })
      // A restore replaces the data: rows that are not in the backup were not
      // deleted by the user, so they get no tombstone. Rows it brings back stay
      // back even when merged with a copy that still has their old deletion.
      S.deletedRows = window.MTTombstones?.restore?.(deletedBefore, normalized.deletedRows, S) || {}
      resetDeletionBaseline()
      App.ensurePrivilegesState?.()
      S.cryptoSyncMeta ||= {}
      if (normalizeCreditCardWallets()) {}
      App.ensureCryptoState?.()
      App.migrateLegacyCryptoWallets?.()
      // A backup's openingBalance is its Ledger truth; only wallets saved before
      // openingBalance existed get one derived from their balance. Forcing it
      // would absorb transactions dated after the backup into the baseline.
      App.ensureLedgerBaselines?.(false)
      App.repairSharedExpenseData?.({ save:false })
      App.recalculateWalletBalances?.({ save:false, recordSnapshot:true })
      saved = persist()
    } catch (error) { failure = error }
    if (!saved) {
      if (failure) console.error('[MoneyTracker] restore failed', failure)
      restoreDataState()
      if (recoveryWrite) Storage.endRecoveryWrite(false)
      App.showStorageRecoveryNotice?.()
      toast('กู้คืนไม่สำเร็จ — ข้อมูลต้นฉบับยังถูกเก็บไว้', 'error')
      return null
    }
    pendingCollectionWrites.forEach(([key, value]) => {
      if (key === 'aiInsightStore') {
        try { if (typeof InsightEngine !== 'undefined') InsightEngine.saveStore(value) } catch (_) {}
      } else {
        Storage.saveCollection?.(key, value)
      }
    })
    if (recoveryWrite) Storage.endRecoveryWrite(true)
    applyTheme?.()
    App.render?.()
    return normalized
  }

  App._cloudState = function() {
    return S
  }

  App._cloudBuildPayload = function() {
    normalizeCreditCardWallets()
    App.ensurePrivilegesState?.()
    return Storage.buildExportPayload(S)
  }

  App._cloudApplyPayload = function(data) {
    try { Storage.createLocalBackup?.(S, 'before-cloud-restore') } catch (_) {}
    return App._applyBackupPayload(data)
  }

  // Sync conflict "merge both": the cloud copy joins this device's data the
  // same way a Merge import does (new ids are added, this device wins on the
  // same id), then the merged state is pushed over that cloud revision.
  App._cloudMergePayload = function(data) {
    try { Storage.createLocalBackup?.(S, 'before-cloud-merge') } catch (_) {}
    const normalized = Storage.normalizeBackupPayload ? Storage.normalizeBackupPayload(data) : data
    return App._applyImportMergePayload(normalized)
  }

  App.exportData = async function() {
    normalizeCreditCardWallets()
    App.ensurePrivilegesState?.()
    const saved = persist()
    const verification = saved
      ? (Storage.verifyState?.(S, ['transactions', 'wallets', 'settings', 'upcomingBills', 'goals', 'privileges']) || { ok: true, failures: [] })
      : { ok: false, failures: ['local storage'] }
    // Export the current in-memory snapshot even when local persistence is
    // unavailable. This is the emergency recovery path for quota/write errors.
    // Nothing is awaited before this call: iOS opens the share sheet only
    // straight from the tap.
    const outcome = await Storage.exportJSON(S, `backup-${today()}.json`, { preferState: true })
    if (outcome === 'cancelled') {
      toast('ยังไม่ได้เก็บไฟล์สำรอง', 'warn', { action: { label: 'ลองใหม่', run: () => App.exportData() } })
      return false
    }
    if (outcome !== 'saved') {
      notify('ส่งออกข้อมูลไม่สำเร็จบนอุปกรณ์นี้', 'error')
      return false
    }
    // Only a file that was really kept counts as the latest backup.
    S.settings ||= {}
    S.settings.storageMeta ||= {}
    S.settings.storageMeta.lastExportedAt = new Date().toISOString()
    const exportMetaSaved = saved && verification.ok ? persist() : false
    App.renderMore?.()
    notify(exportMetaSaved
      ? 'ส่งออกข้อมูลสำเร็จ'
      : 'ส่งออกข้อมูลสำเร็จจากข้อมูลในหน่วยความจำ แต่ยังบันทึกลงเครื่องไม่สมบูรณ์', exportMetaSaved ? 'success' : 'warn')
    return true
  }

  App.resetAppCache = function() {
    App.showConfirm?.({
      title:'ล้างแคชแอป',
      confirmLabel:'ล้างแคช',
      body:'ล้างเฉพาะไฟล์แอปและ service worker เพื่อดึงเวอร์ชันล่าสุด ข้อมูลการเงินในเครื่องจะไม่ถูกลบ',
      onConfirm: () => App.forceResetAppCache?.(),
    })
  }

  App.forceResetAppCache = async function({ quiet = false } = {}) {
    try {
      // The cache is the only copy of the app on this device: never delete it
      // before the server is known to answer.
      if (!(await App._fetchLatestReleaseId())) {
        if (!quiet) toast('ล้างแคชไม่ได้ตอนนี้ เพราะต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่เมื่อมีอินเทอร์เน็ต', 'warn')
        else location.replace(new URL('rescue.html', location.href).href)
        return
      }
      const keys = 'caches' in window ? await caches.keys() : []
      await Promise.all(keys.filter(key => key.startsWith('money-tracker')).map(key => caches.delete(key)))
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations()
        const appDir = location.href.replace(/[^/]*$/, '')
        await Promise.all(regs
          .filter(reg => String(reg.scope || '').startsWith(appDir) || String(reg.active?.scriptURL || reg.waiting?.scriptURL || reg.installing?.scriptURL || '').includes('service-worker_v2.js'))
          .map(reg => reg.unregister()))
      }
      if (!quiet) toast('ล้างแคชแล้ว กำลังโหลดไฟล์ล่าสุด', 'success')
      setTimeout(() => {
        const url = new URL(location.href)
        url.searchParams.set('mt_cache_bust', String(Date.now()))
        location.replace(url.href)
      }, 500)
    } catch (_) {
      if (!quiet) toast('ล้างแคชไม่สำเร็จ กรุณาปิดและเปิดแอปใหม่', 'error')
      else location.replace(new URL('rescue.html', location.href).href)
    }
  }

  /* ============================================================
     Phase 5 Priority A
     Goals / upcoming commitments / safer import / CSV export
     ============================================================ */

  function fmtHidden(n) { return S.settings?.hideMoney ? '฿*****' : money(Number(n) || 0) }
  function dateDiffDays(a, b) {
    const [ay, am, ad] = String(a || today()).split('-').map(Number)
    const [by, bm, bd] = String(b || today()).split('-').map(Number)
    return Math.ceil((new Date(ay, (am || 1) - 1, ad || 1) - new Date(by, (bm || 1) - 1, bd || 1)) / 86400000)
  }
  function addMonthsLocal(dateStr, months) {
    const [y, m, d] = String(dateStr || today()).split('-').map(Number)
    const next = new Date(y || new Date().getFullYear(), (m || 1) - 1 + Number(months || 0), 1)
    const last = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()
    return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2,'0')}-${String(Math.min(d || 1, last)).padStart(2,'0')}`
  }
  function normalizeGoal(goal = {}) {
    const now = nowISO()
    const mode = goal.mode === 'linked' || goal.linkedWalletId ? 'linked' : 'manual'
    return {
      id: String(goal.id || genId()),
      name: String(goal.name || 'เป้าหมายใหม่').trim(),
      icon: String(goal.icon || '🎯').trim() || '🎯',
      mode,
      targetAmount: Math.max(0, Number(goal.targetAmount || 0)),
      currentAmount: Math.max(0, Number(goal.currentAmount || 0)),
      targetDate: String(goal.targetDate || '').trim(),
      linkedWalletId: String(goal.linkedWalletId || '').trim(),
      monthlyContribution: Math.max(0, Number(goal.monthlyContribution || 0)),
      status: ['active', 'completed', 'archived'].includes(goal.status) ? goal.status : 'active',
      createdAt: goal.createdAt || now,
      updatedAt: now,
    }
  }
  function ensureGoalsState() {
    S.goals = Array.isArray(S.goals) ? S.goals.map(normalizeGoal) : []
  }
  // Several goals may read one wallet (one savings account for many plans).
  // Its money is shared out in goal order instead of counted in full for each:
  // earlier goals take up to their target, the next goal gets what is left, and
  // the last goal on that wallet keeps any surplus.
  App.getGoalCurrentAmount = function(goal = {}) {
    if (goal.mode === 'linked' && goal.linkedWalletId) {
      const w = walletById(goal.linkedWalletId)
      if (!w) return 0
      const value = Math.max(0, Number((App._walletValueTHB ? App._walletValueTHB(w) : Number(w.balance || 0)) || 0))
      const sharing = (S.goals || []).filter(g => g && g.status !== 'archived' && g.mode === 'linked' && g.linkedWalletId === goal.linkedWalletId)
      const own = sharing.findIndex(g => g.id === goal.id)
      const before = own >= 0 ? sharing.slice(0, own) : sharing.filter(g => g.id !== goal.id)
      const after = own >= 0 ? sharing.slice(own + 1) : []
      const taken = before.reduce((sum, g) => {
        const target = Math.max(0, Number(g.targetAmount || 0))
        return sum + Math.min(Math.max(0, value - sum), target > 0 ? target : Infinity)
      }, 0)
      const left = Math.max(0, value - taken)
      const target = Math.max(0, Number(goal.targetAmount || 0))
      return after.length && target > 0 ? Math.min(left, target) : left
    }
    return Math.max(0, Number(goal.currentAmount || 0))
  }
  App.getGoalProgress = function(goal = {}) {
    const target = Math.max(0, Number(goal.targetAmount || 0))
    const current = App.getGoalCurrentAmount(goal)
    const remaining = Math.max(0, target - current)
    const pct = target > 0 ? Math.min(100, Math.round((current / target) * 1000) / 10) : 0
    const daysLeft = goal.targetDate ? dateDiffDays(goal.targetDate, today()) : null
    const monthsLeft = daysLeft !== null && daysLeft > 0 ? Math.max(1, Math.ceil(daysLeft / 30.4375)) : null
    const suggestedMonthly = monthsLeft ? Math.ceil(remaining / monthsLeft) : 0
    const estimatedCompletionDate = remaining > 0 && Number(goal.monthlyContribution || 0) > 0
      ? addMonthsLocal(today(), Math.ceil(remaining / Number(goal.monthlyContribution || 0)))
      : ''
    return { target, current, remaining, pct, daysLeft, suggestedMonthly, estimatedCompletionDate }
  }

  // ── Calm Minimal goals (atlas "เป้าหมาย" / "แก้ไขเป้าหมาย" / "เทียบการจัดสรร") ──
  // Goal cards (tap = edit), a form sheet with a 2.5D icon picker that still
  // stores an emoji (so flag-off screens keep showing it), and the allocation
  // compare: today's monthly saving vs a plan, with "ใช้แบบแนะนำ".
  const GOAL_ICON_CHOICES = [['🎯', 'เป้าหมาย'], ['🛡️', 'เงินสำรอง'], ['✈️', 'ท่องเที่ยว'], ['🏠', 'บ้าน'], ['🚗', 'รถ'], ['🎓', 'การศึกษา'], ['🎁', 'ของขวัญ'], ['💻', 'อุปกรณ์'], ['🏥', 'สุขภาพ'], ['💰', 'เงินออม']]
  const GOAL_TH_MONTH = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.']
  const goalTileCalm = (g, opts) => window.MTIcons.tile(window.MTIcons.iconFor({ icon: g.icon }, 'target'), opts)

  function goalMonthYear(dateStr) {
    const [y, m] = String(dateStr || '').split('-').map(Number)
    return y && m ? `${GOAL_TH_MONTH[m - 1]} ${y + 543}` : ''
  }

  // Months later than the target date at a given monthly saving (0 = on time,
  // Infinity = nothing saved per month). Goals without a date are never late.
  function goalLateMonths(goal, p, monthly) {
    if (!goal.targetDate || !(p.remaining > 0)) return 0
    if (!(monthly > 0)) return Infinity
    const monthsLeft = p.daysLeft > 0 ? Math.ceil(p.daysLeft / 30.4375) : 0
    return Math.max(0, Math.ceil(p.remaining / monthly) - monthsLeft)
  }

  function goalPaceCalm(g, p) {
    const monthly = Number(g.monthlyContribution || 0)
    if (g.status === 'completed' || p.remaining <= 0) return { text: 'ครบเป้าแล้ว', tone: 'ok' }
    if (g.targetDate && p.daysLeft !== null && p.daysLeft < 0) return { text: 'เลยวันเป้าหมายแล้ว', tone: 'over' }
    if (g.targetDate) {
      return monthly > 0 && monthly >= p.suggestedMonthly
        ? { text: `ออมเดือนละ ${money(monthly)} ทันเป้า`, tone: 'ok' }
        : { text: `ออมเดือนละ ${money(p.suggestedMonthly)} เพื่อให้ทัน`, tone: '' }
    }
    if (monthly > 0 && p.estimatedCompletionDate) return { text: `ออมเดือนละ ${money(monthly)} · คาดว่าครบ ${goalMonthYear(p.estimatedCompletionDate)}`, tone: '' }
    return { text: 'ยังไม่ตั้งวันเป้าหมาย', tone: '' }
  }

  function goalCardCalm(g) {
    const p = App.getGoalProgress(g)
    const pace = goalPaceCalm(g, p)
    const wallet = g.mode === 'linked' && g.linkedWalletId ? walletById(g.linkedWalletId) : null
    const sub = [`เป้า ${fmtHidden(p.target)}`, g.targetDate ? `ภายใน ${goalMonthYear(g.targetDate)}` : '', g.mode === 'linked' ? `ผูกกับ ${wallet?.name || 'กระเป๋าที่ไม่พบ'}` : ''].filter(Boolean).join(' · ')
    const pct = Math.max(0, Math.min(100, p.pct))
    return `<div class="cm-card goal-calm-card" role="button" tabindex="0" data-goal-id="${esc(g.id)}" aria-label="แก้ไข ${esc(g.name)}" onclick="App.openGoalForm(${MTSafeRender.jsArg(g.id)})">
      <div class="goal-calm-head">${goalTileCalm(g)}<div><b>${esc(g.name)}</b><span class="cm-caption">${esc(sub)}</span></div></div>
      <div class="goal-calm-figures"><b class="cm-num">${fmtHidden(p.current)}</b>${App._cmRing(pct, { size: 52, label: `${p.pct.toFixed(p.pct % 1 ? 1 : 0)}%`, aria: `${g.name} ${Math.round(p.pct)}% ของเป้า`, tone: pace.tone === 'ok' && pct >= 100 ? 'income' : pace.tone === 'over' ? 'expense' : 'primary', key: `goal:${g.id}:${Math.round(pct)}` })}</div>
      <p class="cm-caption goal-calm-pace${pace.tone === 'over' ? ' cm-out' : ''}">${esc(pace.text)}</p>
    </div>`
  }

  function openGoalsScreenCalm(showArchived, animate) {
    const I = window.MTIcons
    const goals = S.goals || []
    const activeCount = goals.filter(g => g.status !== 'archived').length
    const archivedCount = goals.length - activeCount
    const rows = goals.filter(g => showArchived ? g.status === 'archived' : g.status !== 'archived')
    const canCompare = !showArchived && goals.some(g => g.status === 'active')
    const empty = showArchived
      ? `<div class="cm-empty">${I.tile('target', { size: 'lg' })}<b>ยังไม่มีเป้าหมายที่เก็บถาวร</b></div>`
      : `<div class="cm-empty">${I.tile('target', { size: 'xl' })}<b>ยังไม่มีเป้าหมาย</b><p>ตั้งเป้า เช่น เงินสำรอง 6 เดือน แล้วแอปจะบอกว่าต้องออมเดือนละเท่าไร</p><button type="button" class="cm-btn sm" onclick="App.openGoalForm()">ตั้งเป้าหมายแรก</button></div>`
    App.openSubScreen(`<div class="sub-header cm-subhead">
        <button type="button" class="btn-icon" aria-label="กลับ" onclick="App.closeSubScreen()">${I.glyph('chevL', 22)}</button>
        <h2>เป้าหมาย</h2>
        <button type="button" class="btn-icon" aria-label="เพิ่มเป้าหมาย" onclick="App.openGoalForm()">${I.glyph('plus', 22)}</button>
      </div>
      <div class="sub-scroll goals-calm">
        ${goals.length ? `<div class="cm-seg goals-calm-seg" role="group" aria-label="สถานะเป้าหมาย">
          <button type="button" aria-pressed="${!showArchived}" onclick="App.openGoalsScreen(false, false)">กำลังทำ${activeCount ? ` ${activeCount}` : ''}</button>
          <button type="button" aria-pressed="${showArchived}" onclick="App.openGoalsScreen(true, false)">เก็บถาวร${archivedCount ? ` ${archivedCount}` : ''}</button>
        </div>` : ''}
        ${rows.length ? `<div class="goals-calm-list">${rows.map(goalCardCalm).join('')}</div>` : empty}
        ${canCompare ? `<button type="button" class="cm-btn ghost goals-calm-compare" onclick="App.openGoalRebalanceCompare()">${I.glyph('list', 18)}เทียบการจัดสรรเงินออม</button>` : ''}
      </div>`, { animate })
  }

  App._goalIconPick = function(btn, icon) {
    const input = document.getElementById('goal-icon')
    if (input) input.value = icon
    btn?.parentElement?.querySelectorAll('[role="radio"]').forEach(b => b.setAttribute('aria-checked', b === btn ? 'true' : 'false'))
  }

  App._goalSegCalm = function(btn, field, value) {
    const input = document.getElementById(field)
    if (input) input.value = value
    btn?.parentElement?.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'))
    if (field === 'goal-mode') App._syncGoalFormMode()
    App._goalCalmHint()
  }

  // Live "how much per month" line under ออมต่อเดือน.
  App._goalCalmHint = function() {
    const hint = document.getElementById('goal-monthly-hint')
    if (!hint) return
    const mode = document.getElementById('goal-mode')?.value === 'linked' ? 'linked' : 'manual'
    const draft = {
      id: document.getElementById('goal-id')?.value || '',
      mode,
      targetAmount: readNumberInput('goal-target', 0),
      currentAmount: readNumberInput('goal-current', 0),
      linkedWalletId: document.getElementById('goal-wallet')?.value || '',
      targetDate: document.getElementById('goal-target-date')?.value || '',
      monthlyContribution: readNumberInput('goal-monthly', 0),
    }
    const p = App.getGoalProgress(draft)
    goalWakeSync(draft, p)
    hint.classList.remove('cm-in', 'cm-out')
    if (!(p.target > 0)) { hint.textContent = ''; return }
    if (p.remaining <= 0) { hint.textContent = 'ยอดตอนนี้ครบเป้าแล้ว'; hint.classList.add('cm-in'); return }
    if (!draft.targetDate) { hint.textContent = 'ใส่วันที่อยากให้ครบ แล้วแอปจะคำนวณยอดออมต่อเดือนให้'; return }
    if (!(p.daysLeft > 0)) { hint.textContent = 'วันที่นี้ผ่านไปแล้ว'; hint.classList.add('cm-out'); return }
    const enough = draft.monthlyContribution > 0 && draft.monthlyContribution >= p.suggestedMonthly
    hint.textContent = `ต้องออมอย่างน้อย ${money(p.suggestedMonthly)}/เดือน จึงทัน${enough ? ' · ยอดนี้ทันเป้า' : ''}`
    if (enough) hint.classList.add('cm-in')
  }

  // ── Goal wake slider (spec §6.1) ──────────────────────────────
  // ออมต่อเดือน as 48 bars: the bars up to the value are ink, and the bars a
  // drag sweeps over rise and settle. Under it, when the goal would be met
  // and a ring of what is saved so far; a dashed button glides to the
  // suggested amount. The typed #goal-monthly input stays the saved value.
  // Each frame reads the clock itself and the loop runs until every bar has
  // settled, so no bar is left standing on an old timestamp.
  const WAKE_N = 48
  const WAKE_MS = 600
  const WAKE_STEPS = [50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000]
  const wake = { at: new Float64Array(WAKE_N), raf: 0, glide: 0, driving: false, min: 0, max: 0, step: 100, v: 0, key: '' }
  const wakeCalm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  const wakeEl = () => document.querySelector('#goal-form-overlay .goal-wake')

  function wakeRange(p, v) {
    const base = Math.max(1000, (p.remaining || 0) / 6, (p.suggestedMonthly || 0) * 1.6, v * 1.25)
    const step = WAKE_STEPS.find(s => base / s <= 60) || 50000
    return { min: 0, max: Math.ceil(base / step) * step, step }
  }
  const wakeFrac = v => (wake.max > wake.min ? Math.max(0, Math.min(1, (v - wake.min) / (wake.max - wake.min))) : 0)

  function wakePaint() {
    const el = wakeEl()
    if (!el) { cancelAnimationFrame(wake.raf); wake.raf = 0; return }
    const now = performance.now()
    const f = wakeFrac(wake.v)
    let moving = false
    el.querySelectorAll('.goal-wake-bars > i').forEach((bar, i) => {
      const age = now - wake.at[i]
      const w = age < WAKE_MS ? Math.pow(1 - age / WAKE_MS, 2) : 0
      if (w > 0) moving = true
      bar.classList.toggle('is-on', i / (WAKE_N - 1) <= f + 1e-9)
      bar.style.setProperty('--w', w.toFixed(3))
    })
    wake.raf = moving ? requestAnimationFrame(wakePaint) : 0
  }

  // Sets the value from the slider: rounds to the step, writes the input,
  // wakes the bars between the old and new value, refreshes the read-out.
  function wakeSet(v, mark = true) {
    v = Math.max(wake.min, Math.min(wake.max, Math.round(v / wake.step) * wake.step))
    if (mark && !wakeCalm()) {
      const a = Math.round(wakeFrac(wake.v) * (WAKE_N - 1))
      const b = Math.round(wakeFrac(v) * (WAKE_N - 1))
      const now = performance.now()
      for (let i = Math.min(a, b); i <= Math.max(a, b); i++) wake.at[i] = now
    }
    const changed = v !== wake.v
    wake.v = v
    const input = document.getElementById('goal-monthly')
    if (input && changed) input.value = v ? String(v) : ''
    wake.driving = true
    App._goalCalmHint()
    wake.driving = false
    if (changed) window.MTSound?.play('tick')
    if (!wake.raf) wake.raf = requestAnimationFrame(wakePaint)
  }

  function wakeGlide(to) {
    cancelAnimationFrame(wake.glide)
    if (wakeCalm()) { wakeSet(to, false); return }
    const from = wake.v
    const t0 = performance.now()
    const tick = now => {
      // The sheet closed mid-glide: stop, no more frames or tick sounds.
      if (!wakeEl()?.isConnected) { wake.glide = 0; return }
      const k = Math.min(1, (now - t0) / 520)
      wakeSet(from + (to - from) * (1 - Math.pow(1 - k, 3)))
      if (k < 1) wake.glide = requestAnimationFrame(tick)
    }
    wake.glide = requestAnimationFrame(tick)
  }

  const shortMonthYear = iso => { const d = new Date(`${iso}T00:00:00`); return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('th-TH', { month: 'short', year: 'numeric' }) }

  // Called from _goalCalmHint on every change in the sheet.
  function goalWakeSync(draft, p) {
    const el = wakeEl()
    if (!el) return
    // A goal that is already reached needs no monthly saving.
    const reached = p.target > 0 && p.remaining <= 0
    el.hidden = reached
    const finishCard = document.querySelector('#goal-form-overlay .goal-finish')
    if (finishCard) finishCard.hidden = reached
    const typed = Number(draft.monthlyContribution) || 0
    // The scale only moves when the goal itself changes or a typed value
    // falls outside it, never under the finger.
    const key = `${p.target}|${p.remaining}|${draft.targetDate}`
    if (!wake.driving && (key !== wake.key || typed > wake.max)) {
      Object.assign(wake, wakeRange(p, typed), { key })
      el.querySelector('.goal-wake-max').textContent = money(wake.max)
      const track = el.querySelector('.goal-wake-bars')
      track.setAttribute('aria-valuemax', String(wake.max))
    }
    if (!wake.driving) { wake.v = Math.min(wake.max, typed); wakePaint() }
    const months = p.remaining > 0 && typed > 0 ? Math.ceil(p.remaining / typed) : 0
    const end = months ? addMonthsLocal(today(), months) : ''
    const deadline = draft.targetDate ? shortMonthYear(draft.targetDate) : ''
    const onTime = end && draft.targetDate ? end.slice(0, 7) <= draft.targetDate.slice(0, 7) : null
    const finish = p.remaining <= 0 ? 'ครบเป้าแล้ว' : months ? shortMonthYear(end) : 'ใส่ยอดออมต่อเดือน'
    const sub = p.remaining <= 0 ? '' : months ? `อีก ${months} เดือน${onTime === null ? '' : ` · ${onTime ? 'ทันกำหนด' : 'ช้ากว่ากำหนด'} ${deadline}`}` : `ยังขาด ${money(p.remaining)}`
    el.querySelector('.goal-wake-amt').textContent = money(typed)
    const track = el.querySelector('.goal-wake-bars')
    track.setAttribute('aria-valuenow', String(typed))
    track.setAttribute('aria-valuetext', `${money(typed)} ต่อเดือน${months ? ` ครบเป้า ${finish}` : ''}`)
    const card = document.querySelector('#goal-form-overlay .goal-finish')
    if (card) {
      card.querySelector('.goal-finish-when').textContent = finish
      const subEl = card.querySelector('.goal-finish-sub')
      subEl.textContent = sub
      subEl.classList.toggle('cm-out', onTime === false)
      card.querySelector('.goal-finish-ring').style.setProperty('--p', String(Math.max(0, Math.min(1, (p.pct || 0) / 100))))
    }
    const tip = document.querySelector('#goal-form-overlay .goal-suggest')
    if (tip) {
      // Only while the typed saving is below what the date needs; once it is
      // enough (for example after tapping this) the button goes away. The
      // slider moves in steps, so the amount is rounded up to one and the
      // button says that, matching "ต้องออมอย่างน้อย …" under it.
      const v = p.suggestedMonthly > 0 ? Math.ceil(p.suggestedMonthly / wake.step) * wake.step : 0
      const show = p.remaining > 0 && p.suggestedMonthly > 0 && p.daysLeft > 0 && typed < p.suggestedMonthly && Math.abs(v - typed) >= 1
      tip.hidden = !show
      if (show) {
        tip.dataset.v = String(v)
        tip.textContent = `ใช้แบบแนะนำ: ${money(v)} ต่อเดือน${v > p.suggestedMonthly ? ` (ขั้นต่ำ ${money(p.suggestedMonthly)})` : ''} · ทันก่อน ${deadline}`
      }
    }
  }

  App._goalSuggest = function(btn) {
    const v = Number(btn?.dataset.v) || 0
    // A suggestion above the scale widens it first, so the glide can land.
    if (v > wake.max) {
      wake.max = Math.ceil(v * 1.25 / wake.step) * wake.step
      const el = wakeEl()
      if (el) { el.querySelector('.goal-wake-max').textContent = money(wake.max); el.querySelector('.goal-wake-bars').setAttribute('aria-valuemax', String(wake.max)) }
    }
    wakeGlide(v)
  }

  if (!App._goalWakeBound) {
    App._goalWakeBound = true
    let drag = null
    const fromX = (track, x) => { const r = track.getBoundingClientRect(); return wake.min + Math.max(0, Math.min(1, (x - r.left) / r.width)) * (wake.max - wake.min) }
    document.addEventListener('pointerdown', e => {
      const track = e.target.closest?.('.goal-wake-bars')
      if (!track) return
      cancelAnimationFrame(wake.glide)
      drag = { track, id: e.pointerId }
      try { track.setPointerCapture(e.pointerId) } catch (_) {}
      wakeSet(fromX(track, e.clientX))
    })
    document.addEventListener('pointermove', e => { if (drag && e.pointerId === drag.id) wakeSet(fromX(drag.track, e.clientX)) })
    const end = e => { if (drag && e.pointerId === drag.id) drag = null }
    document.addEventListener('pointerup', end)
    document.addEventListener('pointercancel', end)
    document.addEventListener('keydown', e => {
      if (!e.target.closest?.('.goal-wake-bars')) return
      const big = Math.max(wake.step, Math.round((wake.max - wake.min) / 10 / wake.step) * wake.step)
      const to = { ArrowRight: wake.v + wake.step, ArrowUp: wake.v + wake.step, ArrowLeft: wake.v - wake.step, ArrowDown: wake.v - wake.step, PageUp: wake.v + big, PageDown: wake.v - big, Home: wake.min, End: wake.max }[e.key]
      if (to === undefined) return
      e.preventDefault()
      wakeGlide(Math.max(wake.min, Math.min(wake.max, to)))
    })
  }

  function goalWakeHtml() {
    wake.key = ''
    wake.at.fill(0)
    return `<div class="goal-wake">
        <div class="goal-wake-head"><span class="form-label" id="goal-wake-label">ปรับยอดออมต่อเดือน</span><b class="cm-num goal-wake-amt"></b></div>
        <div class="goal-wake-bars" role="slider" tabindex="0" aria-labelledby="goal-wake-label" aria-valuemin="0" aria-valuemax="0" aria-valuenow="0">${'<i></i>'.repeat(WAKE_N)}</div>
        <div class="goal-wake-axis" aria-hidden="true"><span>${money(0)}</span><span class="goal-wake-max"></span></div>
      </div>
      <div class="goal-finish" aria-live="polite">
        <svg class="goal-finish-ring" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="18" pathLength="1"/><circle class="goal-finish-arc" cx="22" cy="22" r="18" pathLength="1"/></svg>
        <div class="goal-finish-text"><span class="cm-caption">ครบเป้าประมาณ</span><b class="goal-finish-when"></b><span class="goal-finish-sub"></span></div>
      </div>
      <button type="button" class="goal-suggest" hidden onclick="App._goalSuggest(this)"></button>`
  }

  function openGoalFormCalm(goalId, g, goal) {
    const I = window.MTIcons
    const choices = GOAL_ICON_CHOICES.some(([e]) => e === goal.icon) ? GOAL_ICON_CHOICES : [[goal.icon, 'ไอคอนเดิม'], ...GOAL_ICON_CHOICES]
    const icons = choices.map(([emoji, label]) => `<button type="button" role="radio" aria-checked="${emoji === goal.icon}" aria-label="${esc(label)}" onclick="App._goalIconPick(this, ${MTSafeRender.jsArg(emoji)})">${I.tile(I.iconFor({ icon: emoji }, 'target'))}</button>`).join('')
    const seg = (field, items, current) => items.map(([value, label]) => `<button type="button" aria-pressed="${current === value}" onclick="App._goalSegCalm(this, '${field}', '${value}')">${label}</button>`).join('')
    const wallets = (S.wallets || []).filter(w => w.type !== 'credit' && (!w.archived || w.id === goal.linkedWalletId))
    const sync = 'oninput="App._goalCalmHint()"'
    App.openDynamicSheet('goal-form-overlay', g ? 'แก้ไขเป้าหมาย' : 'เพิ่มเป้าหมาย', `<div class="goal-form-calm">
        <input type="hidden" id="goal-id" value="${esc(goalId || '')}">
        <input type="hidden" id="goal-icon" value="${esc(goal.icon)}">
        <input type="hidden" id="goal-mode" value="${goal.mode === 'linked' ? 'linked' : 'manual'}">
        <input type="hidden" id="goal-status" value="${esc(goal.status)}">
        <div class="form-group"><label class="form-label" for="goal-name">ชื่อเป้าหมาย</label><input class="form-input" id="goal-name" value="${esc(g?.name || '')}" placeholder="เช่น เงินสำรองฉุกเฉิน" autocomplete="off"></div>
        <div class="form-group"><span class="form-label" id="goal-icon-label">ไอคอน</span><div class="goal-icon-pick" role="radiogroup" aria-labelledby="goal-icon-label">${icons}</div></div>
        <div class="form-group"><span class="form-label" id="goal-mode-label">ยอดที่มีแล้ว</span><div class="cm-seg goal-form-seg" role="group" aria-labelledby="goal-mode-label">${seg('goal-mode', [['manual', 'กรอกเอง'], ['linked', 'ผูกกับกระเป๋า']], goal.mode === 'linked' ? 'linked' : 'manual')}</div></div>
        <div class="bill-form-pair">
          <div class="form-group"><label class="form-label" for="goal-target">เป้าหมาย (฿)</label><input class="form-input" type="number" inputmode="decimal" min="0" id="goal-target" value="${g?.targetAmount || ''}" placeholder="0" ${sync}></div>
          <div class="form-group" id="goal-manual-row"><label class="form-label" for="goal-current">มีแล้ว (฿)</label><input class="form-input" type="number" inputmode="decimal" min="0" id="goal-current" value="${g?.currentAmount || ''}" placeholder="0" ${sync}>
            ${g ? `<div class="goal-adjust" role="group" aria-label="ปรับเงินออม"><button type="button" class="cm-btn ghost sm" onclick="App.adjustGoalSaved(${MTSafeRender.jsArg(g.id)}, 1)">${I.glyph('plus', 16)}เติมเงิน</button><button type="button" class="cm-btn ghost sm" onclick="App.adjustGoalSaved(${MTSafeRender.jsArg(g.id)}, -1)">ถอนเงิน</button></div>` : ''}
          </div>
        </div>
        <div class="form-group" id="goal-linked-row"><label class="form-label" for="goal-wallet">กระเป๋าที่ผูก</label><select class="form-input" id="goal-wallet" onchange="App._goalCalmHint()"><option value="">เลือกกระเป๋า</option>${wallets.map(w => `<option value="${esc(w.id)}"${goal.linkedWalletId === w.id ? ' selected' : ''}>${esc(w.name || '')}</option>`).join('')}</select><span class="cm-hint">อ่านยอดจากกระเป๋านี้ ไม่แก้ยอดกระเป๋า ถ้าหลายเป้าหมายใช้กระเป๋าเดียวกัน ยอดจะแบ่งให้เป้าหมายที่อยู่ก่อนจนครบเป้า แล้วจึงส่งต่อ</span></div>
        <div class="bill-form-pair">
          <div class="form-group"><label class="form-label" for="goal-target-date">อยากให้ครบภายใน</label><input class="form-input" type="date" id="goal-target-date" value="${esc(g?.targetDate || '')}" onchange="App._goalCalmHint()"></div>
          <div class="form-group"><label class="form-label" for="goal-monthly">ออมต่อเดือน (฿)</label><input class="form-input" type="number" inputmode="decimal" min="0" id="goal-monthly" value="${g?.monthlyContribution || ''}" placeholder="0" ${sync}></div>
        </div>
        ${goalWakeHtml()}
        <p class="cm-hint goal-monthly-hint" id="goal-monthly-hint" aria-live="polite"></p>
        <div class="form-group"><span class="form-label" id="goal-status-label">สถานะ</span><div class="cm-seg goal-form-seg" role="group" aria-labelledby="goal-status-label">${seg('goal-status', [['active', 'กำลังทำ'], ['completed', 'สำเร็จแล้ว'], ['archived', 'เก็บถาวร']], goal.status)}</div></div>
        ${g ? `<button type="button" class="cm-btn text danger goal-form-delete" onclick="App.deleteGoal(${MTSafeRender.jsArg(g.id)})">ลบเป้าหมาย</button>` : ''}
      </div>`,
      `<button type="button" class="cm-btn sm" onclick="App.saveGoal(${MTSafeRender.jsArg(goalId)})">บันทึก</button>`)
    App._syncGoalFormMode()
    App._goalCalmHint()
  }

  App._goalRebalancePick = function(index) {
    S._goalPlanIdx = Number(index) || 0
    App.openGoalRebalanceCompare(false)
  }

  function goalPlansCalm() {
    ensureGoalsState()
    const plans = FinanceIntelligence.goalRebalanceScenarios(FinanceIntelligence.buildContext(S))
    const goals = (S.goals || []).filter(g => g.status === 'active')
    return { plans, goals }
  }

  function planColumnCalm(goals, monthlyOf, title, selected) {
    const late = goals.map(g => {
      const n = goalLateMonths(g, App.getGoalProgress(g), monthlyOf(g))
      return n === Infinity ? `${g.name} ยังไม่ได้ตั้งยอดออม` : n > 0 ? `${g.name} ช้า ${n} เดือน` : ''
    }).filter(Boolean)
    return `<div class="cm-card goal-plan-col${selected ? ' is-selected' : ''}">
      <span class="cm-caption">${esc(title)}</span>
      ${goals.map(g => `<div class="goal-plan-line"><span>${esc(g.name)}</span><b class="cm-num">${fmtHidden(monthlyOf(g))}</b></div>`).join('')}
      <p class="goal-plan-status ${late.length ? 'cm-out' : 'cm-in'}">${esc(late.length ? late.join(' · ') : 'ทันทุกเป้า')}</p>
    </div>`
  }

  App.openGoalRebalanceCompare = function(animate = true) {
    const I = window.MTIcons
    const { plans, goals } = goalPlansCalm()
    const idx = Math.max(0, Math.min(plans.length - 1, Number(S._goalPlanIdx) || 0))
    const plan = plans[idx] || { allocation: [], unallocated: 0, availableMonthly: 0 }
    const extra = new Map((plan.allocation || []).map(a => [a.goalId, Number(a.amount || 0)]))
    const current = g => Number(g.monthlyContribution || 0)
    const suggested = g => Math.round(current(g) + (extra.get(g.id) || 0))
    const added = goals.reduce((sum, g) => sum + (suggested(g) - current(g)), 0)
    const anyLate = goals.some(g => goalLateMonths(g, App.getGoalProgress(g), current(g)) > 0)
    const note = added > 0
      ? `เพิ่มยอดออมรวม ${money(added)}/เดือน จากเงินที่คาดว่าเหลือ ${money(plan.availableMonthly)}/เดือน${plan.unallocated > 0 ? ` · เหลือไม่ได้จัดสรร ${money(plan.unallocated)}` : ''}`
      : anyLate ? 'เดือนนี้ยังไม่มีเงินเหลือพอจะเพิ่มยอดออม ลองลดรายจ่ายหรือเลื่อนวันเป้าหมาย' : 'ยอดออมตอนนี้ทันทุกเป้าที่มีวันกำหนดแล้ว'
    const body = goals.length
      ? `<div class="cm-seg scroll goal-plan-seg" role="group" aria-label="แผนการจัดสรร">${plans.map((p, i) => `<button type="button" aria-pressed="${i === idx}" onclick="App._goalRebalancePick(${i})">${esc(p.name)}</button>`).join('')}</div>
        <div class="goal-plan-grid">
          ${planColumnCalm(goals, current, 'แบบปัจจุบัน', false)}
          ${planColumnCalm(goals, suggested, 'แบบแนะนำ', true)}
        </div>
        <p class="cm-caption goal-plan-note">${esc(note)}</p>
        ${added > 0 ? `<button type="button" class="cm-btn goal-plan-apply" onclick="App.applyGoalRebalance(${idx})">ใช้แบบแนะนำ</button>` : ''}`
      : `<div class="cm-empty">${I.tile('target', { size: 'xl' })}<b>ยังไม่มีเป้าหมายให้จัดสรร</b><p>เพิ่มเป้าหมายก่อน แล้วแอปจะเทียบแผนการออมให้</p><button type="button" class="cm-btn sm" onclick="App.openGoalsScreen()">ไปที่เป้าหมาย</button></div>`
    App.openSubScreen(`<div class="sub-header cm-subhead">
        <button type="button" class="btn-icon" aria-label="กลับ" onclick="App.closeSubScreen()">${I.glyph('chevL', 22)}</button>
        <h2>เทียบการจัดสรร</h2>
      </div>
      <div class="sub-scroll goal-plan-calm">${body}</div>`, { animate })
  }

  // Sets each active goal's monthly saving to the plan's suggestion, with undo.
  App.applyGoalRebalance = function(index = 0) {
    const { plans, goals } = goalPlansCalm()
    const plan = plans[Number(index) || 0]
    if (!plan) return
    const extra = new Map((plan.allocation || []).map(a => [a.goalId, Number(a.amount || 0)]))
    const changed = goals.filter(g => (extra.get(g.id) || 0) > 0)
    if (!changed.length) return
    // Restore by id: openGoalsScreen re-normalises S.goals into new objects.
    const before = changed.map(g => [g.id, g.monthlyContribution, g.updatedAt])
    changed.forEach(g => {
      g.monthlyContribution = Math.round(Number(g.monthlyContribution || 0) + extra.get(g.id))
      g.updatedAt = nowISO()
    })
    App.openGoalsScreen(false)
    const restore = () => {
      before.forEach(([id, monthly, updatedAt]) => {
        const g = (S.goals || []).find(x => x.id === id)
        if (g) { g.monthlyContribution = monthly; g.updatedAt = updatedAt }
      })
      App.openGoalsScreen(false)
    }
    App._withUndo(`ปรับยอดออม ${changed.length} เป้าหมายแล้ว`, restore, () => commitMutation({
      mutate: () => {},
      rollback: restore,
      onSuccess: () => {},
    }))
  }

  App.openGoalsScreen = function(showArchived = false, animate = true) {
    ensureGoalsState()
    return openGoalsScreenCalm(showArchived, animate)
  }

  App.openGoalForm = function(goalId = '') {
    ensureGoalsState()
    const g = goalId ? (S.goals || []).find(x => x.id === goalId) : null
    const goal = normalizeGoal(g || {})
    return openGoalFormCalm(goalId, g, goal)
  }

  App._syncGoalFormMode = function() {
    const mode = document.getElementById('goal-mode')?.value || 'manual'
    const manual = document.getElementById('goal-manual-row')
    const linked = document.getElementById('goal-linked-row')
    if (manual) manual.style.display = mode === 'manual' ? '' : 'none'
    if (linked) linked.style.display = mode === 'linked' ? '' : 'none'
  }

  App.saveGoal = function(goalId = '') {
    ensureGoalsState()
    const existing = goalId ? (S.goals || []).find(g => g.id === goalId) : null
    const mode = document.getElementById('goal-mode')?.value === 'linked' ? 'linked' : 'manual'
    const raw = {
      ...(existing || {}),
      id: goalId || undefined,
      name: document.getElementById('goal-name')?.value.trim(),
      icon: document.getElementById('goal-icon')?.value.trim() || '🎯',
      mode,
      targetAmount: Number(document.getElementById('goal-target')?.value || 0),
      currentAmount: Number(document.getElementById('goal-current')?.value || 0),
      linkedWalletId: mode === 'linked' ? document.getElementById('goal-wallet')?.value || '' : '',
      targetDate: document.getElementById('goal-target-date')?.value || '',
      monthlyContribution: Number(document.getElementById('goal-monthly')?.value || 0),
      status: document.getElementById('goal-status')?.value || 'active',
    }
    if (!raw.name) return App._showFieldError('goal-name', 'กรุณากรอกชื่อเป้าหมาย')
    const _gErr = _fieldTooLong(raw.name, FIELD_MAX.title, 'ชื่อเป้าหมาย')
    if (_gErr) return notify(_gErr, 'error')
    if (!(raw.targetAmount > 0)) return App._showFieldError('goal-target', 'กรุณาระบุยอดเป้าหมายมากกว่า 0')
    if (mode === 'linked' && !raw.linkedWalletId) return notify('กรุณาเลือกกระเป๋าที่เชื่อม', 'error')
    const normalized = normalizeGoal(raw)
    const previousGoals = (S.goals || []).map(goal => ({ ...goal }))
    const reached = g => { try { return g.status === 'completed' || App.getGoalProgress(g).remaining <= 0 } catch (_) { return false } }
    const wasReached = !!existing && reached(existing)
    commitMutation({
      mutate: () => {
        const idx = S.goals.findIndex(g => g.id === normalized.id)
        if (idx >= 0) S.goals[idx] = normalized
        else S.goals.unshift(normalized)
      },
      rollback: () => { S.goals = previousGoals },
      onSuccess: () => {
        App.closeDynamicSheet('goal-form-overlay')
        App.openGoalsScreen(normalized.status === 'archived')
        notify('บันทึกเป้าหมายแล้ว', 'success')
        // Goal reached: the one celebration this screen has (spec §6.1 Confetti).
        if (!wasReached && reached(normalized) && window.MTMotion) {
          requestAnimationFrame(() => window.MTMotion.confettiAt(document.querySelector(`#sub-screen [data-goal-id="${CSS.escape(normalized.id)}"] .cm-ring`)))
        }
      },
    })
  }

  // Top up / withdraw by the difference, instead of re-adding the total by hand.
  // Saves at once (the goal exists) and updates the open form.
  App.adjustGoalSaved = async function(goalId, dir = 1) {
    const goal = (S.goals || []).find(g => g.id === goalId)
    if (!goal || goal.mode === 'linked') return
    const add = dir > 0
    const raw = await App.askText({ title: add ? 'เติมเงินออม' : 'ถอนเงินออม', body: `${goal.name} · มีแล้ว ${money(App.getGoalCurrentAmount(goal))}`, label: 'จำนวนเงิน (฿)', placeholder: '0', confirmLabel: add ? 'เติม' : 'ถอน', icon: 'target' })
    if (raw === null) return
    const amount = Math.round((parseFloat(stripNumberCommas(raw)) || 0) * 100) / 100
    if (!(amount > 0)) return notify('ใส่จำนวนเงินมากกว่า 0', 'error')
    const before = Math.max(0, Number(goal.currentAmount || 0))
    if (!add && amount > before) return notify(`ถอนได้ไม่เกิน ${money(before)}`, 'error')
    const next = Math.round((before + (add ? amount : -amount)) * 100) / 100
    const ok = commitMutation({
      mutate: () => { goal.currentAmount = next },
      rollback: () => { goal.currentAmount = before },
    })
    if (!ok) return notify('บันทึกไม่สำเร็จ', 'error')
    const field = document.getElementById('goal-current')
    if (field) field.value = String(next)
    App._goalCalmHint?.()
    if (document.querySelector('#sub-screen.open .goals-calm')) App.openGoalsScreen(false, false)
    notify(`${add ? 'เติม' : 'ถอน'} ${money(amount)} แล้ว · มีแล้ว ${money(next)}`, 'success')
  }

  App.deleteGoal = function(goalId) {
    const idx = (S.goals || []).findIndex(x => x.id === goalId)
    if (idx < 0) return
    const removed = S.goals.splice(idx, 1)[0]
    App.closeDynamicSheet('goal-form-overlay')
    App.openGoalsScreen()
    const restoreGoal = () => {
      S.goals.splice(idx, 0, removed)
      App.openGoalsScreen()
    }
    App._withUndo(`ลบ “${removed.name}” แล้ว`, restoreGoal, () => commitMutation({
      mutate: () => {},
      rollback: restoreGoal,
      onSuccess: () => {},
    }))
  }

  App.getUpcomingItems = function(days = 60, opts = {}) {
    const t = today()
    const endDate = new Date(`${t}T00:00:00`)
    endDate.setDate(endDate.getDate() + Math.max(0, Number(days || 0)))
    const end = `${endDate.getFullYear()}-${String(endDate.getMonth()+1).padStart(2,'0')}-${String(endDate.getDate()).padStart(2,'0')}`
    const jsArg = typeof MTSafeRender !== 'undefined' && MTSafeRender.jsArg
      ? MTSafeRender.jsArg
      : value => JSON.stringify(String(value ?? ''))
    const rows = []
    ;(S.recurring || []).forEach(r => {
      if (!r || r.paused) return
      const wallet = (S.wallets || []).find(row => row.id === r.walletId)
      const cashflowKind = r.type === 'income' ? 'income' : ['credit','bnpl'].includes(wallet?.type) ? 'liability' : 'expense'
      const type = r.recurrenceType === 'monthly' || r.recurringDayOfMonth || r.durationMonths || r.totalOccurrences ? 'monthly' : 'days'
      const stepDays = Math.max(1, Number(r.everyDays || 30) || 30)
      let due = String(r.nextDueDate || r.startDate || r.date || t)
      let occurrence = Number(r.nextOccurrenceNo || 1) || 1
      const total = Number(r.totalOccurrences || r.durationMonths || 0) || 0
      let guard = 0
      while (due && due <= end && guard++ < 1000 && (!total || occurrence <= total)) {
        rows.push({ id:`rec-${r.id}:${occurrence}:${due}`, recurringId:r.id, date:due, icon:r.icon || 'recurring', title:r.name || 'รายการประจำ', amount:Number(r.amount || 0), type:'recurring', cashflowKind, walletId:r.walletId || '', status:String(due) < t ? 'overdue' : 'upcoming', action: occurrence === Number(r.nextOccurrenceNo || 1) ? `App.postRecurringNow(${jsArg(r.id)})` : '', skip: occurrence === Number(r.nextOccurrenceNo || 1) ? `App.skipRecurringNow(${jsArg(r.id)})` : '' })
        occurrence++
        if (type === 'monthly') {
          const [y,m,d] = due.split('-').map(Number)
          const next = new Date(y, (m || 1), 1)
          const preferred = Math.max(1, Math.min(31, Number(r.recurringDayOfMonth || d || 1)))
          const last = new Date(next.getFullYear(), next.getMonth()+1, 0).getDate()
          due = `${next.getFullYear()}-${String(next.getMonth()+1).padStart(2,'0')}-${String(Math.min(preferred,last)).padStart(2,'0')}`
        } else {
          const d = new Date(`${due}T00:00:00`); d.setDate(d.getDate() + stepDays)
          due = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
        }
      }
    })
    ;(S.upcomingBills || []).filter(b => b && b.status === 'pending' && b.dueDate && String(b.dueDate) <= end).forEach(b => {
      rows.push({ id:`bill-${b.id}`, date:b.dueDate, icon:'calendar', title:b.title || 'รายการรอจ่าย', amount:Number(b.amount || 0), type:'upcoming_bill', cashflowKind:'expense', walletId:b.walletId || '', status:String(b.dueDate) < t ? 'overdue' : 'upcoming', open:`App.openUpcomingBillsScreen('pending')` })
    })
    ;(S.transactions || []).forEach(tx => {
      const txDate = String(tx.date || '')
      const isPosted = typeof App._isPostedTx === 'function' ? App._isPostedTx(tx) : (!txDate || txDate <= t)
      if (isPosted || !txDate || txDate > end || tx.type === 'cc_payment') return
      const wallet = (S.wallets || []).find(row => row.id === tx.walletId)
      const cashflowKind = tx.type === 'income'
        ? 'income'
        : ['cc_payment','bnpl_payment'].includes(tx.type)
          ? 'settlement'
          : ['transfer','investment_buy','investment_sell','investment_adjust'].includes(tx.type)
            ? 'neutral'
            : ['credit','bnpl'].includes(wallet?.type) ? 'liability' : 'expense'
      const amount = tx.type === 'cc_payment' ? Number(tx.cashAmount || tx.amount || 0) : Number(tx.amount || 0)
      rows.push({ id:`tx-${tx.id}`, date:tx.date, icon:tx.installmentGroupId ? 'installment' : 'calendar', title:tx.merchant || tx.note || App._txTypeLabel?.(tx.type) || 'รายการตามแผน', amount, type:tx.installmentGroupId ? 'installment' : 'scheduled', cashflowKind, walletId:tx.walletId || '', toWalletId:tx.toWalletId || '', status:'upcoming' })
    })
    const billingStates = (S.wallets || []).filter(w=>w.type==='credit').map(card=>({...App.getCreditCardBillingState(card),card}))
    rows.push(...MTUpcomingObligations.projectCreditObligations({billingStates,transactions:S.transactions || [],refDate:t,endDate:end,includeOpen:opts.includeOpen === true}).map(row=>({...row,open:`App.openCCBillingStatement(${jsArg(row.toWalletId)},${jsArg(row.statementId || '')})`})))
    ;(S.goals || []).forEach(g => {
      if (!g.targetDate || g.status === 'archived') return
      const p = App.getGoalProgress(g)
      if (p.remaining <= 0 || g.targetDate > end) return
      rows.push({ id:`goal-${g.id}`, date:g.targetDate, icon:g.icon || 'target', title:`เป้าหมาย ${g.name}`, amount:p.remaining, type:'goal', status:String(g.targetDate) < t ? 'overdue' : 'upcoming', open:`App.openGoalForm(${jsArg(g.id)})` })
    })
    // Existing BNPL plans remain visible and payable even while creation of
    // new BNPL entries is feature-gated off.
    if (typeof BNPL !== 'undefined') {
      BNPL.store.getUpcomingInstallments(days).forEach(item => {
        rows.push({
          id: `bnpl-${item.planId}:${item.no}`,
          date: item.dueDate,
          icon: 'installment',
          title: `${item.merchant || 'BNPL'} (งวด ${item.no}/${item.installments})`,
          amount: item.amount,
          type: 'bnpl_due',
          cashflowKind: 'settlement',
          toWalletId: item.walletId,
          status: item.isOverdue ? 'overdue' : 'upcoming',
          open: `BNPL.ui.openPayModal(${jsArg(item.planId)},${jsArg(item.no)})`,
        })
      })
    }
    return rows.sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.title).localeCompare(String(b.title)))
  }

  App.getUpcomingCashRequirement = function(rows) { return MTUpcomingObligations.getUpcomingCashRequirement(rows) }
  App.openCCBillingStatement = function(cardId,statementId) {
    const card = walletById(cardId)
    const rows = App.getCreditCardBillingState(card).statements
    S.ccDetailCycleOffsets ||= {}
    S.ccDetailCycleOffsets[cardId] = Math.max(0, rows.findIndex(st=>st.id===statementId))
    App.openCCDetail(cardId)
  }

  // ── Calm Minimal bill calendar (atlas "ปฏิทินบิล") ─────────────────
  // Month grid with one dot per kind of due item, then the chosen day's rows.
  // Overdue items stay listed above the day so nothing late hides in a past
  // month. Rows keep the legacy actions: tap = open (recurring rows open their
  // menu, which holds ข้าม), one button = บันทึก.
  const UPCOMING_KIND_LABEL = { recurring: 'รายการประจำ', installment: 'ผ่อนชำระ', credit_due: 'ชำระบัตรเครดิต', scheduled: 'ตามแผน', upcoming_bill: 'รายการรอจ่าย', goal: 'เป้าหมาย', bnpl_due: 'ผ่อน BNPL' }
  const UPCOMING_KIND_TILE = { recurring: 'recurring', installment: 'installment', credit_due: 'card', scheduled: 'calendar', upcoming_bill: 'calendar', goal: 'target', bnpl_due: 'installment' }
  const TH_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม']
  const TH_DOW = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.']
  const TH_MON_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.']

  function upcomingDotKind(row) {
    if (row.cashflowKind === 'income') return 'income'
    const diff = dateDiffDays(row.date, today())
    if (row.status === 'overdue' || diff < 0) return 'overdue'
    return diff <= 3 ? 'soon' : 'planned'
  }

  function upcomingRowCalm(row, { showDate = false } = {}) {
    const I = window.MTIcons
    const tile = row.type === 'recurring' || row.type === 'goal'
      ? I.iconFor({ icon: row.icon }, UPCOMING_KIND_TILE[row.type])
      : UPCOMING_KIND_TILE[row.type] || 'calendar'
    const open = row.open || (row.recurringId ? `App.openRecurringActions(${MTSafeRender.jsArg(row.recurringId)})` : '')
    const wallet = (S.wallets || []).find(w => w.id === (row.walletId || row.toWalletId))
    const kind = upcomingDotKind(row)
    const badge = kind === 'overdue' ? '<span class="cm-badge expense">เลยกำหนด</span>' : ''
    const about = showDate
      ? [upcomingDayText(row.date), String(row.title).includes(wallet?.name) ? '' : wallet?.name]
      : [UPCOMING_KIND_LABEL[row.type], wallet?.name]
    const sub = about.filter(Boolean).join(' · ')
    const openCycle = row.type === 'credit_due' && row.openCycle ? '<div class="cm-row-sub">รอบนี้ยังไม่ปิด ยอดอาจเพิ่มขึ้น</div>' : ''
    const credit = openCycle + (row.type === 'credit_due' && row.plannedAmount > 0
      ? `<div class="cm-row-sub">ตั้งชำระแล้ว ${fmtHidden(row.plannedAmount)}${row.plannedAfterDue ? ' (หลังครบกำหนด)' : ''} · ยังไม่ได้ตั้ง ${fmtHidden(row.unplannedAmount)}</div>` : '')
    const value = `<div class="cm-row-value${row.cashflowKind === 'income' ? ' cm-in' : ''}">${row.cashflowKind === 'income' && !S.settings?.hideMoney ? '+' : ''}${fmtHidden(row.amount)}</div>`
    const action = row.action ? `<button type="button" class="cm-btn sm" onclick="event.stopPropagation();${row.action}">บันทึก</button>` : (open ? `<span class="cm-chev">${I.glyph('chevR', 18)}</span>` : '')
    return `<div class="cm-row upcoming-cal-row"${open ? ` role="button" tabindex="0" onclick="${open}"` : ''}>
      ${I.tile(tile)}
      <div class="cm-row-main"><div class="cm-row-title">${esc(row.title)}</div><div class="cm-row-sub">${badge ? `${badge} ` : ''}${esc(sub)}</div>${credit}</div>
      <div class="bill-row-end${!row.action && open ? ' is-chev' : ''}">${value}${action}</div>
    </div>`
  }

  App._upcomingCalShift = function(delta) {
    const [y, m] = String(S.upcomingCalMonth || today().slice(0, 7)).split('-').map(Number)
    const d = new Date(y, m - 1 + delta, 1)
    S.upcomingCalMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    const t = today()
    S.upcomingCalDay = t.slice(0, 7) === S.upcomingCalMonth ? t : `${S.upcomingCalMonth}-01`
    openUpcomingCalm(false)
  }

  App._upcomingCalPick = function(day) {
    S.upcomingCalDay = day
    openUpcomingCalm(false)
  }

  // P2-12: jump back to this month and today.
  App._upcomingCalToday = function() {
    S.upcomingCalMonth = today().slice(0, 7)
    S.upcomingCalDay = today()
    openUpcomingCalm(false)
  }

  // P2-12: calendar grid or a plain date-grouped list.
  App._upcomingCalView = function(view) {
    S.upcomingCalView = view === 'list' ? 'list' : 'calendar'
    openUpcomingCalm(false)
  }

  function openUpcomingCalm(animate = true) {
    const I = window.MTIcons
    const t = today()
    const month = S.upcomingCalMonth || t.slice(0, 7)
    const [y, m] = month.split('-').map(Number)
    const lastDay = new Date(y, m, 0).getDate()
    const monthEnd = `${month}-${String(lastDay).padStart(2, '0')}`
    const horizon = Math.max(90, dateDiffDays(monthEnd, t))
    // The calendar also lists each card's open cycle, so the next due date
    // shows before the statement closes.
    const rows = App.getUpcomingItems(horizon, { includeOpen: true })
    const selected = String(S.upcomingCalDay || t).slice(0, 7) === month ? String(S.upcomingCalDay || t) : (t.slice(0, 7) === month ? t : `${month}-01`)
    const byDay = rows.reduce((map, row) => { (map[row.date] ||= []).push(row); return map }, {})
    const lead = new Date(y, m - 1, 1).getDay() // Sunday first, like the report calendar
    const cells = []
    for (let i = 0; i < lead; i++) cells.push('<span class="upcoming-cal-cell is-blank" aria-hidden="true"></span>')
    for (let d = 1; d <= lastDay; d++) {
      const key = `${month}-${String(d).padStart(2, '0')}`
      const kinds = [...new Set((byDay[key] || []).map(upcomingDotKind))]
      const dots = ['overdue', 'soon', 'planned', 'income'].filter(k => kinds.includes(k)).map(k => `<i class="cm-dot upcoming-dot ${k}"></i>`).join('')
      const label = `${d} ${TH_MONTHS[m - 1]}${byDay[key]?.length ? ` · ${byDay[key].length} รายการ` : ''}`
      cells.push(`<button type="button" class="upcoming-cal-cell${key === t ? ' is-today' : ''}${key === selected ? ' is-selected' : ''}" aria-pressed="${key === selected}" aria-label="${esc(label)}" onclick="App._upcomingCalPick(${MTSafeRender.jsArg(key)})"><span>${d}</span><span class="upcoming-cal-dots">${dots}</span></button>`)
    }
    const dow = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'].map(x => `<span class="upcoming-cal-dow" aria-hidden="true">${x}</span>`).join('')
    const legend = [['overdue', 'เลยกำหนด'], ['soon', 'ใกล้ครบ'], ['planned', 'ตามนัด'], ['income', 'รายรับ']].map(([k, l]) => `<span><i class="cm-dot upcoming-dot ${k}"></i>${l}</span>`).join('')
    // The picked day lists everything due on it, overdue rows included
    // (P2-12); the overdue card above holds the other late rows.
    const dayRows = byDay[selected] || []
    const overdue = rows.filter(row => upcomingDotKind(row) === 'overdue' && row.date !== selected)
    const dayLabelOf = key => {
      const dt = new Date(`${key}T00:00:00`)
      return `${TH_DOW[dt.getDay()]} ${dt.getDate()} ${TH_MON_SHORT[dt.getMonth()]}`
    }
    const dayLabel = dayLabelOf(selected)
    const next90 = rows.filter(row => dateDiffDays(row.date, t) <= 90)
    const view = S.upcomingCalView === 'list' ? 'list' : 'calendar'
    const seg = [['calendar', 'ปฏิทิน'], ['list', 'รายการ']]
      .map(([key, label]) => `<button type="button" aria-pressed="${view === key}" onclick="App._upcomingCalView(${MTSafeRender.jsArg(key)})">${label}</button>`).join('')
    const isTodayView = month === t.slice(0, 7) && selected === t
    const todayBtn = isTodayView ? '' : '<button type="button" class="cm-chip upcoming-cal-today" onclick="App._upcomingCalToday()">วันนี้</button>'
    const monthDays = Object.keys(byDay).filter(key => key.slice(0, 7) === month && !(key < t && byDay[key].every(row => upcomingDotKind(row) === 'overdue'))).sort()
    const listBody = monthDays.length
      ? monthDays.map(key => `<div class="cm-label"><span>${esc(dayLabelOf(key))}</span><span>${byDay[key].length} รายการ</span></div><div class="cm-card">${byDay[key].map(row => upcomingRowCalm(row)).join('')}</div>`).join('')
      : '<p class="cm-caption upcoming-day-empty">ไม่มีรายการในเดือนนี้</p>'
    const overdueAll = rows.filter(row => upcomingDotKind(row) === 'overdue')
    const calendarBody = `<div class="upcoming-cal-grid" role="group" aria-label="${esc(`${TH_MONTHS[m - 1]} ${y + 543}`)}">${dow}${cells.join('')}</div>
        <div class="upcoming-cal-legend">${legend}</div>
        ${overdue.length ? `<div class="cm-label"><span>เลยกำหนด</span><span>${overdue.length} รายการ</span></div><div class="cm-card">${overdue.map(row => upcomingRowCalm(row)).join('')}</div>` : ''}
        <div class="cm-label"><span>${esc(dayLabel)}</span></div>
        ${dayRows.length ? `<div class="cm-card">${dayRows.map(row => upcomingRowCalm(row)).join('')}</div>` : '<p class="cm-caption upcoming-day-empty">ไม่มีรายการในวันนี้</p>'}`
    App.openSubScreen(`<div class="sub-header cm-subhead"><button type="button" class="btn-icon" aria-label="กลับ" onclick="App.closeSubScreen()">${I.glyph('chevL', 22)}</button><h2>ปฏิทินบิล</h2></div>
      <div class="sub-scroll upcoming-calm">
        <div class="cm-seg upcoming-cal-view" role="group" aria-label="มุมมอง">${seg}</div>
        <div class="upcoming-cal-head">
          <button type="button" class="upcoming-cal-nav" aria-label="เดือนก่อน" onclick="App._upcomingCalShift(-1)">${I.glyph('chevL', 20)}</button>
          <b>${TH_MONTHS[m - 1]} ${y + 543}</b>
          ${todayBtn}
          <button type="button" class="upcoming-cal-nav" aria-label="เดือนถัดไป" onclick="App._upcomingCalShift(1)">${I.glyph('chevR', 20)}</button>
        </div>
        ${view === 'list'
          ? `${overdueAll.length ? `<div class="cm-label"><span>เลยกำหนด</span><span>${overdueAll.length} รายการ</span></div><div class="cm-card">${overdueAll.map(row => upcomingRowCalm(row)).join('')}</div>` : ''}${listBody}`
          : calendarBody}
        <p class="cm-caption upcoming-cal-total">เงินที่ต้องเตรียมใน 90 วัน ${fmtHidden(App.getUpcomingCashRequirement(next90))}</p>
      </div>`, { animate })
  }

  App.openUpcomingScreen = function() {
    ensureGoalsState()
    S.upcomingCalMonth = today().slice(0, 7)
    S.upcomingCalDay = today()
    return openUpcomingCalm()
  }
  function upcomingDayText(date) {
    const diff = dateDiffDays(date, today())
    if (diff === 0) return 'วันนี้'
    if (diff === 1) return 'พรุ่งนี้'
    const d = new Date(`${date}T00:00:00`)
    return `${d.getDate()} ${TH_MON_SHORT[d.getMonth()]}`
  }

  // ── วางแผน tab (docs/UI_DESIGN_SPEC.md §4.8) ─────────────────────────
  // What has to be paid, then budgets, goals and the other planning tools.
  // The figure is the sum of the same rows the bill calendar lists.
  const PLAN_ROWS = 4
  const planSection = (key, title, body, action = '', onclick = '') => `<section class="plan-sec" data-plan-sec="${key}">
      <div class="home-sec-head"><h3>${esc(title)}</h3>${action ? `<button type="button" class="cm-btn text sm" onclick="${onclick}">${esc(action)}</button>` : ''}</div>
      ${body}</section>`
  const planEmpty = (text, action, onclick) => `<div class="cm-card pad plan-empty"><span class="cm-row-sub">${esc(text)}</span><button type="button" class="cm-btn ghost sm" onclick="${onclick}">${esc(action)}</button></div>`

  function planDueParts() {
    const t = today()
    const rows = App.getUpcomingItems(30, { includeOpen: true })
    const need = App.getUpcomingCashRequirement(rows)
    const late = App.getUpcomingCashRequirement(rows.filter(row => String(row.date) < t))
    const income = rows.filter(row => row.cashflowKind === 'income').reduce((sum, row) => sum + Number(row.amount || 0), 0)
    // Goals have their own section; a daily item shows once, not four times.
    const seen = new Set()
    const list = rows.filter(row => {
      if (row.type === 'goal') return false
      if (!row.recurringId) return true
      return !seen.has(row.recurringId) && seen.add(row.recurringId)
    })
    const note = [late > 0 ? `รวมที่เลยกำหนด ${fmtHidden(late)}` : '', income > 0 ? `รายรับที่จะเข้า ${fmtHidden(income)}` : ''].filter(Boolean).join(' · ')
    // Several late rows fold into one, so what is coming still shows.
    const overdue = list.filter(row => upcomingDotKind(row) === 'overdue')
    const fold = overdue.length > 1 ? { count: overdue.length, amount: late } : null
    return { need, note: note || (need > 0 ? 'รวมบิล รายการประจำ และยอดบัตร' : 'ไม่มียอดที่ต้องเตรียม'), fold, list: fold ? list.filter(row => !overdue.includes(row)) : list }
  }

  function planUpcoming({ fold, list }) {
    if (!fold && !list.length) return '<p class="cm-caption plan-none">ไม่มีรายการใน 30 วันข้างหน้า</p>'
    const late = fold ? `<button type="button" class="cm-row plan-late" onclick="App.openUpcomingScreen()">${window.MTIcons.tile('warn')}<span class="cm-row-main"><span class="cm-row-title">เลยกำหนด ${fold.count} รายการ</span><span class="cm-row-sub">แตะเพื่อดูและจ่ายทีละรายการ</span></span><span class="cm-row-value cm-out">${fmtHidden(fold.amount)}</span><span class="cm-chev">${window.MTIcons.glyph('chevR', 18)}</span></button>` : ''
    return `<div class="cm-card">${late}${list.slice(0, PLAN_ROWS).map(row => upcomingRowCalm(row, { showDate: true })).join('')}</div>`
  }

  function planBudgets() {
    const rows = Calc.getBudgetProgress(S.transactions, S.budgets, S.categories, today().slice(0, 7))
      .filter(b => Number(b.monthlyLimit) > 0)
      .sort((a, b) => Number(b.rawPct) - Number(a.rawPct))
    if (!rows.length) return planEmpty('ตั้งวงเงินต่อหมวดเพื่อดูว่าเหลือใช้เท่าไร', 'ตั้งงบ', 'App.openBudgetScreen()')
    return `<div class="cm-card pad plan-budgets">${rows.slice(0, 3).map(b => {
      const pct = Math.round(Number(b.rawPct) || 0)
      const left = Number(b.monthlyLimit) - Number(b.spent)
      return `<div class="plan-budget"><span>${esc(b.label)}</span><b class="cm-num${b.over ? ' cm-out' : ''}">${b.over ? 'เกิน' : 'เหลือ'} ${fmtHidden(Math.abs(left))}</b>
        <div class="cm-meter ${b.over ? 'over' : pct > 80 ? 'warn' : 'ok'}" role="progressbar" aria-label="${esc(b.label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(100, pct)}" aria-valuetext="ใช้ไป ${pct}% ของงบ"><i style="--v:${Math.min(100, pct)}%"></i></div></div>`
    }).join('')}</div>`
  }

  function planGoals(goals) {
    if (!goals.length) return planEmpty('ตั้งเป้าแล้วแอปจะบอกว่าต้องออมเดือนละเท่าไร', 'ตั้งเป้าหมาย', 'App.openGoalsScreen()')
    return `<div class="cm-card">${goals.slice(0, 3).map(g => {
      const p = App.getGoalProgress(g)
      const pct = Math.max(0, Math.min(100, p.pct))
      const by = g.targetDate ? `ภายใน ${goalMonthYear(g.targetDate)}` : `เหลือ ${fmtHidden(p.remaining)}`
      return `<button type="button" class="cm-row plan-goal" onclick="App.openGoalsScreen()">${goalTileCalm(g)}<span class="cm-row-main"><span class="cm-row-title">${esc(g.name)}</span><span class="cm-meter ink" aria-hidden="true"><i style="--v:${pct}%"></i></span><span class="cm-row-sub">${esc(by)}</span></span><span class="cm-row-value">${Math.round(pct)}%</span></button>`
    }).join('')}</div>`
  }

  App.renderPlan = function() {
    const content = document.getElementById('plan-content')
    if (!content) return
    ensureGoalsState()
    const due = planDueParts()
    const goals = (S.goals || []).filter(g => g.status === 'active')
    const tools = App._morePlanSections()
    const rowsCard = list => `<div class="cm-card more-card">${list.map(App._moreRowHtml).join('')}</div>`
    const dueTools = tools.find(sec => sec.key === 'due')
    content.innerHTML = `<div class="plan-calm">
      <div class="page-title-row"><h1 class="cm-title">วางแผน</h1>${App._avatarSlot()}</div>
      <div class="plan-due"><span class="cm-caption">ต้องจ่ายใน 30 วัน</span>
        <div class="cm-hero md">${fmtHidden(due.need).replace('฿', '<span class="cm-baht">฿</span>')}</div>
        <span class="cm-caption">${esc(due.note)}</span></div>
      ${planSection('upcoming', 'ที่กำลังจะถึง', `${planUpcoming(due)}${rowsCard(dueTools.rows.filter(r => !r.onPlan))}`, 'ปฏิทิน', 'App.openUpcomingScreen()')}
      ${planSection('budget', 'งบเดือนนี้', planBudgets(), 'จัดการงบ', 'App.openBudgetScreen()')}
      ${planSection('goals', 'เป้าหมาย', planGoals(goals), 'ดูทั้งหมด', 'App.openGoalsScreen()')}
      ${tools.filter(sec => sec.key !== 'due').map(sec => planSection(sec.key, sec.title, rowsCard(sec.rows))).join('')}
    </div>`
    App._headerB('page-plan', { title: 'วางแผน', figure: () => fmtHidden(planDueParts().need) })
  }

  // Repaint in place: same month, same picked day, no slide-in.
  App._refreshUpcomingScreen = function() { return openUpcomingCalm(false) }

  function previewCount(payload, key) {
    if (key === 'categories') return Number(payload?.categories?.expense?.length || 0) + Number(payload?.categories?.income?.length || 0)
    if (key === 'installments') return new Set((payload?.transactions || []).map(t => t?.installmentGroupId).filter(Boolean)).size
    const value = payload?.[key]
    if (Array.isArray(value)) return value.length
    if (value && typeof value === 'object') return Object.keys(value).length
    return 0
  }
  // Rows already on this device are always kept, even without a key or with a
  // repeated one: merging must never drop local data. Incoming rows are added
  // only when their key is new; this device wins on the same key.
  function mergeByKey(current = [], incoming = [], keyOf) {
    const rows = (Array.isArray(current) ? current : []).slice()
    const seen = new Set()
    rows.forEach(row => {
      const key = row && typeof row === 'object' ? keyOf(row) : ''
      if (key) seen.add(key)
    })
    let added = 0, skipped = 0
    ;(Array.isArray(incoming) ? incoming : []).forEach(row => {
      if (!row || typeof row !== 'object') { skipped++; return }
      const key = keyOf(row)
      if (!key || seen.has(key)) { skipped++; return }
      seen.add(key); rows.push(row); added++
    })
    return { rows, added, skipped }
  }
  function mergeById(current = [], incoming = []) {
    return mergeByKey(current, incoming, row => String(row?.id || ''))
  }
  // Collections whose rows carry no id: one budget per category, one net-worth
  // snapshot per day. Keyed by id they collapsed to a single row (P0, r264).
  const MERGE_ROW_KEYS = {
    budgets: row => String(row?.categoryId || ''),
    incomeBudgets: row => String(row?.categoryId || ''),
    netWorthSnapshots: row => String(row?.date || ''),
  }
  function mergeObjectByKey(current = {}, incoming = {}) {
    return { ...(incoming || {}), ...(current || {}) }
  }
  // Finance-assistant collections that live outside State (state:false). The
  // derived ones (insights, monthly features, feature meta) are rebuilt locally.
  const MERGE_STORED_COLLECTIONS = [
    ['financialLifePlans', (cur, inc) => mergeById(cur, inc), 100],
    ['financialMemory', (cur, inc) => mergeById(cur, inc), 100],
    ['financialActionLog', (cur, inc) => mergeById(cur, inc), 100],
    ['financialRecommendationFeedback', (cur, inc) => mergeByKey(cur, inc, row => row.id ? `${row.id}|${row.rating || ''}` : ''), 200],
  ]

  App._applyImportMergePayload = function(payload) {
    const recoveryWrite = !!Storage.hydrationStatus?.recoveryMode
    if (recoveryWrite && !Storage.beginRecoveryWrite()) {
      toast('โหมดกู้คืนยังไม่พร้อมรับข้อมูลสำรอง', 'error')
      return null
    }
    const restoreDataState = captureDataState()
    const stats = {}
    const pendingCollectionWrites = []
    let saved = false
    let failure = null
    try {
      // Deletions from both sides win over rows the other side still has.
      const tombstones = window.MTTombstones
        ? window.MTTombstones.merge(S.deletedRows, payload.deletedRows)
        : null
      S.splitBills = Storage.load?.(KEYS.splitBills) || S.splitBills || []
      S.splitPeople = Storage.load?.(KEYS.splitPeople) || S.splitPeople || []
      S.splitBillDraft = Storage.load?.(KEYS.splitBillDraft) || S.splitBillDraft || null
      ;['transactions','wallets','budgets','incomeBudgets','recurring','upcomingBills','merchants','ccBenefitRules','creditLimitGroups','rewardAccounts','rewardLedger','netWorthSnapshots','investmentSnapshots','cryptoAssets','cryptoHoldings','cryptoTransactions','goals','privileges','splitBills','splitPeople','loans','bnplPlans','creditCardPromoSearches','creditCardPromotions'].forEach(key => {
        let current = S[key] || []
        let incoming = payload[key] || []
        let deleted = 0
        if (tombstones) {
          const mine = window.MTTombstones.filterRows(key, current, tombstones)
          const theirs = window.MTTombstones.filterRows(key, incoming, tombstones)
          current = mine.rows
          incoming = theirs.rows
          deleted = mine.dropped + theirs.dropped
        }
        const result = MERGE_ROW_KEYS[key]
          ? mergeByKey(current, incoming, MERGE_ROW_KEYS[key])
          : mergeById(current, incoming)
        S[key] = result.rows
        stats[key] = { ...result, deleted }
      })
      if (tombstones) S.deletedRows = tombstones
      S.netWorthSnapshots = (S.netWorthSnapshots || []).slice().sort((a, b) => String(a?.date || '').localeCompare(String(b?.date || '')))
      // A category deleted here can still be in use on the other device. Keep it
      // then: rows without a category name are worse than one that came back.
      if (tombstones?.categories) {
        ;['transactions', 'recurring', 'upcomingBills', 'budgets', 'incomeBudgets'].forEach(key => (S[key] || []).forEach(row => { delete tombstones.categories[row?.categoryId] }))
        if (!Object.keys(tombstones.categories).length) delete tombstones.categories
      }
      const mergeCategories = type => {
        const live = rows => tombstones ? window.MTTombstones.filterRows('categories', rows, tombstones).rows : rows
        return mergeById(live(S.categories?.[type] || []), live(payload.categories?.[type] || [])).rows
      }
      S.categories = { expense: mergeCategories('expense'), income: mergeCategories('income') }
      S.ccBenefits = mergeObjectByKey(S.ccBenefits || {}, payload.ccBenefits || {})
      S.marketPrices = mergeObjectByKey(S.marketPrices || {}, payload.marketPrices || {})
      S.cryptoSyncMeta = { ...(payload.cryptoSyncMeta || {}), ...(S.cryptoSyncMeta || {}) }
      S.migrations = { ...(payload.migrations || {}), ...(S.migrations || {}) }
      if (!S.splitBillDraft && payload.splitBillDraft) {
        S.splitBillDraft = payload.splitBillDraft
        stats.splitBillDraft = { added: 1, skipped: 0 }
      } else {
        stats.splitBillDraft = { added: 0, skipped: payload.splitBillDraft ? 1 : 0 }
      }
      MERGE_STORED_COLLECTIONS.forEach(([key, merge, limit]) => {
        const current = Storage.loadCollection?.(key, [])
        const result = merge(Array.isArray(current) ? current : [], payload[key] || [])
        if (key === 'financialLifePlans' || key === 'financialMemory') stats[key] = result
        if (result.added) pendingCollectionWrites.push([key, result.rows.slice(0, limit)])
      })
      const currentProfile = Storage.loadCollection?.('financialProfile', {})
      const incomingProfile = payload.financialProfile
      if (incomingProfile && typeof incomingProfile === 'object' && !Array.isArray(incomingProfile) && Object.keys(incomingProfile).length) {
        const mergedProfile = mergeObjectByKey(currentProfile && typeof currentProfile === 'object' ? currentProfile : {}, incomingProfile)
        if (JSON.stringify(mergedProfile) !== JSON.stringify(currentProfile)) pendingCollectionWrites.push(['financialProfile', mergedProfile])
      }
      App.ensurePrivilegesState?.()
      App.ensureCryptoState?.()
      // Keep every existing wallet's openingBalance so the merged transactions
      // move its balance; a forced rebase would absorb them and leave the
      // balance where it was.
      App.ensureLedgerBaselines?.(false)
      App.repairSharedExpenseData?.({ save:false })
      App.recalculateWalletBalances?.({ save:false, recordSnapshot:true })
      saved = persist()
    } catch (error) { failure = error }
    if (!saved) {
      if (failure) console.error('[MoneyTracker] merge failed', failure)
      restoreDataState()
      if (recoveryWrite) Storage.endRecoveryWrite(false)
      App.showStorageRecoveryNotice?.()
      toast('รวมข้อมูลไม่สำเร็จ — ข้อมูลเดิมยังอยู่ครบ', 'error')
      return null
    }
    pendingCollectionWrites.forEach(([key, value]) => Storage.saveCollection?.(key, value))
    if (recoveryWrite) Storage.endRecoveryWrite(true)
    applyTheme?.(); App.render?.()
    return stats
  }

  // ── Calm Minimal import preview (atlas "ตรวจไฟล์ก่อนนำเข้า"): a sheet with
  // the file's counts, what will be skipped and why, merge/replace as a
  // segmented choice, then the same confirmImportPayload flow.
  const IMPORT_ROWS_CALM = [
    ['wallets', 'กระเป๋าเงิน', 'wallet'], ['transactions', 'รายการ', 'clipboard'], ['categories', 'หมวดหมู่', 'tag'],
    ['upcomingBills', 'รายการรอจ่าย', 'calendar'], ['recurring', 'รายการประจำ', 'recurring'], ['installments', 'ผ่อนชำระ', 'installment'],
    ['budgets', 'งบประมาณ', 'budget'], ['goals', 'เป้าหมาย', 'target'], ['merchants', 'ร้านค้า', 'store'],
    ['privileges', 'สิทธิพิเศษ', 'privilege'], ['ccBenefitRules', 'กฎสิทธิประโยชน์', 'card'], ['rewardAccounts', 'บัญชีคะแนน', 'cashback'],
    ['cryptoHoldings', 'เหรียญคริปโต', 'crypto'], ['splitBills', 'หารบิล', 'split'], ['splitPeople', 'คนหารบิล', 'people'],
    ['loans', 'เงินให้ยืม', 'loan'], ['bnplPlans', 'BNPL', 'installment'],
    ['financialLifePlans', 'แผนชีวิต', 'compass'],
  ]

  App._importModeCalm = function(btn, mode) {
    App._pendingImportMode = mode === 'replace' ? 'replace' : 'merge'
    btn?.parentElement?.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === btn)))
    const note = document.getElementById('import-mode-note')
    if (note) note.textContent = App._pendingImportMode === 'replace'
      ? 'แทนที่ข้อมูลปัจจุบันทั้งหมดด้วยไฟล์นี้ แอปจะสำรองข้อมูลเดิมไว้ในเครื่องก่อน'
      : 'เพิ่มเฉพาะข้อมูลใหม่ รายการที่มีอยู่แล้ว (id ซ้ำ) จะไม่ถูกเขียนทับ'
    const go = document.getElementById('import-go')
    if (go) go.classList.toggle('danger', App._pendingImportMode === 'replace')
  }

  function openImportPreviewCalm(payload, checked, fileName) {
    const I = window.MTIcons
    const e = MTSafeRender.escapeHtml
    const warnings = checked.warnings || []
    const groups = new Map()
    warnings.forEach(w => groups.set(w, (groups.get(w) || 0) + 1))
    const rows = IMPORT_ROWS_CALM.map(([key, label, tile]) => [key, label, tile, previewCount(payload, key)]).filter(r => r[3] > 0 || ['wallets', 'transactions', 'categories'].includes(r[0]))
    const row = ([key, label, tile, n]) => `<div class="cm-row imp-row" data-key="${key}">${I.tile(tile, { size: 'sm' })}<div class="cm-row-main"><div class="cm-row-title">${e(label)}</div>${key === 'transactions' && warnings.length ? `<div class="cm-row-badges"><span class="cm-badge amber">ข้าม ${warnings.length.toLocaleString('en-US')} รายการที่นำเข้าไม่ได้</span></div>` : ''}</div><b class="cm-row-value cm-num">${n.toLocaleString('en-US')}</b></div>`
    App._pendingImportMode = 'merge'
    App.openDynamicSheet('import-preview-sheet', 'ตรวจไฟล์ก่อนนำเข้า', `<div class="imp-calm">
        ${fileName ? `<p class="cm-caption imp-file">${e(fileName)}</p>` : ''}
        <div class="cm-card imp-list">${rows.map(row).join('')}</div>
        ${warnings.length ? `<details class="imp-why"><summary>เหตุผลที่ข้าม${checked.originalTransactionCount ? ` · จาก ${Number(checked.originalTransactionCount).toLocaleString('en-US')} รายการในไฟล์` : ''}${I.glyph('chevD', 14)}</summary><ul>${[...groups].map(([msg, n]) => `<li>${e(msg)}${n > 1 ? ` <b>×${n}</b>` : ''}</li>`).join('')}</ul></details>` : ''}
        <div class="cm-seg imp-mode" role="group" aria-label="วิธีนำเข้า"><button type="button" aria-pressed="true" onclick="App._importModeCalm(this,'merge')">รวมกับข้อมูลเดิม</button><button type="button" aria-pressed="false" onclick="App._importModeCalm(this,'replace')">แทนที่ทั้งหมด</button></div>
        <p class="cm-caption imp-note" id="import-mode-note">เพิ่มเฉพาะข้อมูลใหม่ รายการที่มีอยู่แล้ว (id ซ้ำ) จะไม่ถูกเขียนทับ</p>
        <div class="imp-actions"><button type="button" class="cm-btn ghost" onclick="App._cancelImportCalm()">ยกเลิก</button><button type="button" class="cm-btn" id="import-go" onclick="App.confirmImportPayload(App._pendingImportMode)">นำเข้า</button></div>
      </div>`, '')
  }

  App._cancelImportCalm = function() {
    App._pendingImportPayload = null
    App.closeDynamicSheet?.('import-preview-sheet')
  }

  App.openImportPreview = function(payload, checked = { warnings: [] }, input = null) {
    openImportPreviewCalm(payload, checked, input?.files?.[0]?.name || '')
    App._pendingImportPayload = payload
    if (input) input.value = ''
  }

  App.confirmImportPayload = function(mode = 'merge') {
    const payload = App._pendingImportPayload
    if (!payload) return notify('ไม่พบข้อมูลนำเข้า', 'error')
    const replace = mode === 'replace'
    App.showConfirm?.({
      title: replace ? 'แทนที่ข้อมูลทั้งหมด?' : 'รวมกับข้อมูลเดิม?',
      danger: replace,
      confirmLabel: replace ? 'แทนที่ทั้งหมด' : 'รวมกับข้อมูลเดิม',
      body: replace ? 'ข้อมูลปัจจุบันจะถูกแทนที่ทั้งหมด แอปจะสำรองข้อมูลเดิมไว้ในเครื่องก่อน' : 'จะเพิ่มเฉพาะรายการใหม่ รายการที่มีอยู่แล้วจะข้ามไป',
      onConfirm() {
        try { Storage.createLocalBackup?.(S, replace ? 'before-import-replace' : 'before-import-merge') } catch (_) {}
        // A failed write keeps the payload and the preview open, so the user
        // can try again (P2-17).
        const stats = replace ? null : App._applyImportMergePayload(payload)
        if (!replace && !stats) return
        const applied = replace ? App._applyBackupPayload(payload) : true
        if (replace && !applied) return
        App._pendingImportPayload = null
        if (document.getElementById('import-preview-sheet')) App.closeDynamicSheet?.('import-preview-sheet')
        else App.closeSubScreen?.()
        if (replace) notify('แทนที่ข้อมูลทั้งหมดสำเร็จ', 'success')
        else {
          const added = Object.values(stats || {}).reduce((s, r) => s + Number(r.added || 0), 0)
          const skipped = Object.values(stats || {}).reduce((s, r) => s + Number(r.skipped || 0), 0)
          notify(`รวมข้อมูลสำเร็จ · เพิ่ม ${added} · ข้ามซ้ำ ${skipped}`, 'success')
        }
      },
    })
  }

  App.importData = function(input) {
    const file = input?.files?.[0]
    if (!file) return
    Storage.importJSON(file, data => {
      const checked = App._validateImportPayload?.(data) || { ok:true, warnings:[], data }
      if (!checked.ok) { notify('นำเข้าไม่ได้: ' + (checked.errors || []).join(', '), 'error'); if (input) input.value = ''; return }
      const normalizationWarnings = (Storage.lastNormalizationWarnings || []).map(warning => warning.message || String(warning))
      const previewChecked = {
        ...checked,
        warnings: [...normalizationWarnings, ...(checked.warnings || [])],
      }
      App.openImportPreview(checked.data || data, previewChecked, input)
    }, err => { notify('นำเข้าล้มเหลว: ' + err, 'error'); if (input) input.value = '' })
  }

  App.exportCSV = function() {
    const headers = ['date','benefitDateOverride','type','amount','wallet','toWallet','category','merchant','note','status','budgetAmount','sharedBill','sharedPeople','myShare','reimbursed','reimbursableRemaining','reimbursesSharedExpenseTxId','incomeTreatment','reimbursementSource','reimbursementSplitBillId','fromSplitPersonId','toSplitPersonId','splitBillId','recurringId','installmentGroupId','installmentNo','installmentMonths','installmentTotalAmount','isInstallment','rewardRuleIds','createdAt']
    const csvCell = value => {
      if (typeof value === 'number') return `"${String(value)}"`
      const text = String(value ?? '')
      const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
      return `"${safe.replace(/"/g, '""')}"`
    }
    const rows = [...(S.transactions || [])]
      .sort((a,b) => String(b.date || '').localeCompare(String(a.date || '')))
      .map(t => {
        const cat = App._findCat?.(t.categoryId)
        const wallet = walletById(t.walletId)
        const toWallet = walletById(t.toWalletId || t.cashWalletId)
        const amountForExport = t.type === 'cc_payment'
          ? (App.getCCPaymentCashAmount ? App.getCCPaymentCashAmount(t) : Number(t.cashAmount || t.amount || 0))
          : Number(t.amount || 0)
        const signedAmount = (t.type === 'expense' || t.type === 'cc_payment') ? -Math.abs(amountForExport) : amountForExport
        const status = App._isPostedTx?.(t) ? 'posted' : 'scheduled'
        const receivable = t.type === 'expense' ? (App.getSharedReceivableForTx?.(t.id) || null) : null
        const shared = t.type === 'expense' && (t.sharedExpense?.enabled || t.splitBillId) ? (App._sharedExpenseFromTx?.(t) || t.sharedExpense || null) : null
        const settlement = receivable || (shared ? (App.getSharedExpenseSettlement?.(t.id) || null) : null)
        const budgetAmount = t.type === 'expense'
          ? Number(Calc.getExpenseLedgerAmount?.(t) ?? t.ledgerAmount ?? t.amount ?? 0)
          : ''
        return [
          t.date || '',
          t.benefitDateOverride || '',
          t.type || '',
          Number.isFinite(signedAmount) ? signedAmount : 0,
          wallet?.name || '',
          toWallet?.name || '',
          cat?.label || '',
          t.merchant || '',
          t.note || '',
          status,
          budgetAmount,
          shared || t.splitBillId ? 'yes' : '',
          shared?.peopleCount || '',
          settlement?.personalShare ?? shared?.myShare ?? '',
          settlement?.received ?? shared?.reimbursedAmount ?? '',
          settlement?.remaining ?? shared?.remainingReimbursableAmount ?? shared?.reimbursableAmount ?? '',
          t.reimbursesSharedExpenseTxId || '',
          App.isReimbursementTx?.(t) ? 'reimbursement' : (t.incomeTreatment || ''),
          t.reimbursementSource || '',
          t.reimbursementSplitBillId || '',
          t.fromSplitPersonId || '',
          t.toSplitPersonId || '',
          t.splitBillId || '',
          t.sourceRecurringId || t.recurringId || '',
          t.installmentGroupId || '',
          t.installmentNo || '',
          t.installmentMonths || '',
          t.installmentTotalAmount || '',
          t.isInstallment ? 'yes' : '',
          Array.isArray(t.rewardRuleIds) ? t.rewardRuleIds.join('|') : '',
          t.createdAt || '',
        ].map(csvCell).join(',')
      })
    const csv = '\ufeff' + [headers.map(csvCell).join(','), ...rows].join('\r\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    // Storage.triggerDownload shares the file on iOS and keeps the object URL
    // alive long enough; revoking it right after click() broke iOS Safari.
    return Storage.triggerDownload(blob, `money-tracker-transactions-${today()}.csv`).then(outcome => {
      if (outcome === 'cancelled') return
      notify(outcome === 'saved' ? 'ส่งออก CSV สำเร็จ' : 'ส่งออก CSV ไม่สำเร็จบนอุปกรณ์นี้', outcome === 'saved' ? 'success' : 'error')
    })
  }

  App.restorePreImportBackup = function() {
    const snapshot = Storage.getLatestLocalBackup?.(['before-import', 'before-import-merge', 'before-import-replace'])
    const backup = snapshot?.payload
    if (!backup) return notify('ยังไม่มี backup ก่อนนำเข้า', 'warn')
    App.showConfirm?.({
      title:'กู้คืน Backup ก่อนนำเข้า',
      danger:true,
      confirmLabel:'กู้คืน',
      body:`จะย้อนข้อมูลกลับไปก่อน import ล่าสุด (${backup.exportedAt ? new Date(backup.exportedAt).toLocaleString('th-TH') : 'ไม่ทราบเวลา'})`,
      onConfirm() {
        const applied = App._applyBackupPayload(backup)
        if (applied) notify('กู้คืน backup แล้ว', 'success')
      },
    })
  }

  App.syncAppViewportHeight = function() {
    const vv = window.visualViewport
    const visualHeight = Math.round(vv?.height || window.innerHeight || document.documentElement.clientHeight || stableViewportHeight || 0)
    const layoutHeight = Math.round(window.innerHeight || document.documentElement.clientHeight || visualHeight || stableViewportHeight || 0)
    const screenHeight = Math.round(window.screen?.height || 0)
    const standalone = isStandaloneMode()
    const keyboardOpen = document.body?.classList.contains('keyboard-open') || (layoutHeight - visualHeight > 120)
    const restingHeight = standalone ? Math.max(layoutHeight, visualHeight, screenHeight) : visualHeight
    if (!keyboardOpen && restingHeight > 0) stableViewportHeight = restingHeight
    const nextHeight = keyboardOpen
      ? Math.max(stableViewportHeight, layoutHeight)
      : (standalone ? Math.max(layoutHeight, stableViewportHeight, screenHeight) : restingHeight)
    if (nextHeight > 0) document.documentElement.style.setProperty('--app-height', `${nextHeight}px`)
  }

  normalizeCreditCardWallets()
  try { ensureCCBenefitRulesState() } catch (_) {}

  App.syncAppViewportHeight()
  const syncViewportSoon = () => requestAnimationFrame(() => App.syncAppViewportHeight())
  window.addEventListener('resize', syncViewportSoon, { passive:true })
  window.addEventListener('orientationchange', () => setTimeout(syncViewportSoon, 60), { passive:true })
  window.visualViewport?.addEventListener('resize', syncViewportSoon, { passive:true })
  window.visualViewport?.addEventListener('scroll', syncViewportSoon, { passive:true })
  document.addEventListener('focusin', syncViewportSoon, true)
  document.addEventListener('focusout', () => setTimeout(syncViewportSoon, 120), true)
  persist('feature-hydration')
})()

