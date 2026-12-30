/* ============================================================
   Capture suggestions: category guesses and fuzzy merchant matching for
   Shortcut review and statement import. The old free-text parser that
   nothing called was removed (UX audit r257 P3-9).
   Loads after app_v2.js. Relies on globals: S.
   ============================================================ */
;(function () {
  'use strict'

  // ── Category keyword groups ──────────────────────
  // ids[] = candidate category ids / label substrings, in priority order
  const CAT_GROUPS = [
    { ids: ['food','อาหาร','eatery','restaurant','meal','กินดื่ม'],
      words: ['กาแฟ','ชา','ข้าว','อาหาร','ก๋วยเตี๋ยว','ส้มตำ','ผัดไทย','ต้มยำ','ข้าวมัน',
              'ราดหน้า','มาม่า','สเต็ก','พิซซ่า','เบอร์เกอร์','ซูชิ','ชาบู','บุฟเฟต์',
              'โจ๊ก','ขนม','เค้ก','ไอศกรีม','ก๋วยจั๊บ','ลาบ','แกง','แกงส้ม','แกงเขียวหวาน','แกงจืด','ต้มจืด','หมูปิ้ง','หมูทอด','ไก่ทอด','ไก่ย่าง','ปลาเผา','ปลาทู','กะเพรา','ผัด',
              'ต้ม','ย่าง','ปลา','หมู','ไก่','กุ้ง','ซีฟู้ด','บะหมี่','สลัด',
              'แซนวิช','คาเฟ่','cafe','coffee','milk tea','ชานม','ร้านอาหาร'] },
    { ids: ['transport','การเดินทาง','travel','commute','เดินทาง'],
      words: ['grab','bolt','lineman','แท็กซี่','แกร็บ','taxi','bts','mrt','รถไฟ',
              'รถเมล์','แอร์พอร์ต','ค่าน้ำมัน','จอดรถ','ที่จอดรถ','uber','indriver',
              'ค่าทาง','วิน','มอเตอร์ไซค์','สายการบิน','ตั๋วเครื่องบิน','airasia',
              'thaiairways','lion','scoot','nok','bangkokair'] },
    { ids: ['entertainment','บันเทิง','leisure','สันทนาการ'],
      words: ['netflix','spotify','youtube','disney','hbo','prime','ดูหนัง','โรงหนัง',
              'เกม','steam','concert','คอนเสิร์ต','cinema','major','sf','game',
              'playstation','xbox','nintendo','twitch','karaoke','คาราโอเกะ'] },
    { ids: ['utilities','utility','ค่าสาธารณูปโภค','bill','สาธารณูปโภค'],
      words: ['ค่าไฟ','ค่าน้ำ','การไฟฟ้า','การประปา','ทรูมูฟ','truemove','3bb','ค่าอินเทอร์เน็ต','internet','ais','dtac','true','nt',
              'ค่าโทรศัพท์','ค่าโทร','ค่าเน็ต','wifi','electricity','water','pea','mea','pwa'] },
    { ids: ['health','สุขภาพ','medical','ยารักษาโรค'],
      words: ['ร้านยา','ค่ายา','ซื้อยา','หมอ','โรงพยาบาล','คลินิก','ฟัน','ทำฟัน','ทันตกรรม','ทันตแพทย์','แว่น','วิตามิน','ออกกำลัง',
              'ฟิตเนส','gym','hospital','pharmacy','เภสัช','พยาบาล','ตรวจสุขภาพ','นวด','spa'] },
    { ids: ['shopping','ช้อปปิ้ง','retail','การช้อปปิ้ง'],
      words: ['shopee','lazada','amazon','ห้าง','central','สยาม','มาบุญครอง','mbk',
              'terminal21','เสื้อผ้า','รองเท้า','กระเป๋า','นาฬิกา','ช้อปปิ้ง',
              'robinson','bigc','big c','lotus','tops','makro','ikea','uniqlo','zara','h&m'] },
  ]

  function wordMatches(lower, word) {
    const w = String(word || '').toLowerCase()
    if (!w) return false
    // Use word boundaries for ASCII words so short tokens like 'nt'/'sf'/'ais'/'spa'
    // never match inside unrelated words like 'central', 'payment', or 'transfer'.
    if (/^[a-z0-9 &]+$/.test(w)) {
      const escaped = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`).test(lower)
    }
    if (w.length > SHORT_THAI) return lower.includes(w)
    return thaiWordIn(lower, w)
  }

  // Thai has no spaces, so a short word turns up inside others: "ชา" in
  // "ที่ชาร์จ", "ปลา" in "ปลายทาง", "หมอ" in "หมอน". Up to this many letters it
  // must stand on the word breaks the browser finds.
  const SHORT_THAI = 5
  let thaiWords
  function thaiWordIn(text, word) {
    if (thaiWords === undefined) {
      try { thaiWords = new Intl.Segmenter('th', { granularity: 'word' }) } catch (_) { thaiWords = null }
    }
    if (!text.includes(word)) return false
    if (!thaiWords) return true
    const breaks = new Set([text.length])
    for (const part of thaiWords.segment(text)) breaks.add(part.index)
    for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1)) {
      if (breaks.has(at) && breaks.has(at + word.length)) return true
    }
    return false
  }

  function inferCategoryId(text, type) {
    // "True Money" is how something was paid, not the phone bill.
    const lower = String(text || '').toLowerCase().replace(/true\s*money/g, ' ')
    if (!lower.trim()) return ''
    const cats  = (type === 'income' ? S.categories?.income : S.categories?.expense) || []

    for (const g of CAT_GROUPS) {
      if (!g.words.some(w => wordMatches(lower, w))) continue
      for (const k of g.ids) {
        const kLower = k.toLowerCase()
        const c = cats.find(c => {
          const label = String(c?.label || '').trim().toLowerCase()
          return c?.id === k || (label && (label.includes(kLower) || kLower.includes(label)))
        })
        if (c) return c.id
      }
    }
    return ''
  }

  // What this shop was filed under last time beats any keyword.
  function suggestCategoryId({ merchant = '', description = '' } = {}, type = 'expense') {
    const kind = type === 'income' ? 'income' : 'expense'
    const name = String(merchant || '').trim().toLowerCase()
    if (name) {
      const known = new Set((S.categories?.[kind] || []).map(c => c.id))
      let last = null
      for (const t of S.transactions || []) {
        if (t?.type !== kind || !known.has(t.categoryId) || String(t.merchant || '').trim().toLowerCase() !== name) continue
        if (!last || String(t.date) >= String(last.date)) last = t
      }
      if (last) return last.categoryId
    }
    return inferCategoryId(`${merchant || ''} ${description || ''}`, type)
  }

  // Shared suggestions for Shortcut review; merchant lookup reads the current catalog.
  globalThis.MTQuickCapture = Object.freeze({
    inferCategoryId,
    matchMerchant: (text, merchants = S.merchants || []) => _buildMerchantLookup(merchants)(text),
    suggestCategoryId,
  })

  // ── Phonetic helpers for Tier 4 matching ─────────────────
  // Thai char → approximate Latin phoneme (character map)
  const _THAI_MAP = {
    'ก':'k','ข':'k','ค':'k','ฆ':'k',
    'ง':'n',
    'จ':'j','ช':'ch','ฉ':'ch',
    'ซ':'s','ส':'s','ศ':'s','ษ':'s',
    'ญ':'y','ณ':'n','น':'n',
    'ด':'d','ฎ':'d',
    'ต':'t','ฏ':'t','ถ':'t','ท':'t','ธ':'t','ฐ':'t',
    'บ':'b','ป':'p','ผ':'p','พ':'p','ภ':'p',
    'ฝ':'f','ฟ':'f',
    'ม':'m','ย':'y','ร':'r','ล':'l','ฬ':'l','ว':'w','ห':'h','ฮ':'h',
    'อ':'',
    // Vowels → keep for romanize step (stripped later in _phoneticKey)
    'า':'a','ั':'a','ะ':'a','็':'e',
    'ิ':'i','ี':'i','ึ':'u','ื':'u','ุ':'u','ู':'u',
    'เ':'e','แ':'a','โ':'o','ไ':'a','ใ':'a',
    // Tone marks + silent marker → strip
    '่':'','้':'','๊':'','๋':'','์':'','ํ':'',
    ' ':' ',
  }

  function _thaiRomanize(text) {
    return text.split('').map(c => (_THAI_MAP[c] !== undefined ? _THAI_MAP[c] : c)).join('')
  }

  // Latin text → consonant skeleton (strips vowels + normalises digraphs)
  function _phoneticKey(text) {
    return text.toLowerCase()
      .replace(/ng/g,  'n') // ng → n before other digraph rules
      .replace(/wh/g,  'w')
      .replace(/ph/g,  'f')
      .replace(/ck/g,  'k')
      .replace(/ght/g, 't')
      .replace(/gh/g,  'g')
      .replace(/tch/g, 'c')
      .replace(/ch/g,  'c')
      .replace(/sh/g,  's')
      .replace(/th/g,  't')
      .replace(/[^a-z]/g,   '')  // strip non-alpha
      .replace(/(.)\1+/g,  '$1') // collapse repeated chars
      .replace(/[aeiou]/g,  '')  // strip vowels → consonant skeleton
  }

  // Levenshtein edit distance (space-efficient DP)
  function _editDist(a, b) {
    if (!a.length) return b.length
    if (!b.length) return a.length
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
    for (let i = 1; i <= a.length; i++) {
      const curr = [i]
      for (let j = 1; j <= b.length; j++) {
        curr[j] = a[i - 1] === b[j - 1]
          ? prev[j - 1]
          : 1 + Math.min(prev[j], curr[j - 1], prev[j - 1])
      }
      prev = curr
    }
    return prev[b.length]
  }

  // ── Dynamic merchant lookup (fuzzy) ──────────────────────
  // Returns a function: query → best-matching merchant object (or null)
  function _buildMerchantLookup(merchants) {
    if (!merchants || !merchants.length) return () => null

    const STRIP_PREFIX = /^(?:(?:ร้านอาหาร|ร้านกาแฟ|ร้านขนม|ร้าน)\s*|(?:restaurant|the)\s+)/i
    const LEGAL_SUFFIXES = new Set([
      'co', 'company', 'ltd', 'limited', 'inc', 'incorporated',
      'corp', 'corporation', 'plc', 'pte', 'llc',
      'thailand', 'ประเทศไทย', 'จำกัด', 'มหาชน',
    ])

    function merchantParts(value) {
      const original = String(value || '').normalize('NFKC').toLowerCase().trim()
      let comparable = original
        .replace(/[\(\[\{][^\)\]\}]{1,80}[\)\]\}]/g, ' ')
        .replace(STRIP_PREFIX, '')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim()

      let tokens = comparable.split(' ').filter(Boolean)
      if (tokens[0] === 'บริษัท') tokens.shift()
      while (tokens.length > 1 && LEGAL_SUFFIXES.has(tokens[tokens.length - 1])) tokens.pop()
      if (!tokens.length) tokens = original.split(/[^\p{L}\p{N}]+/gu).filter(Boolean)

      comparable = tokens.join(' ')
      return {
        original,
        comparable,
        compact: tokens.join(''),
        tokens: tokens.filter(t => t.length >= 2),
      }
    }

    function tokenOverlap(a, b) {
      if (!a.length || !b.length) return 0
      const bSet = new Set(b)
      const hits = a.filter(token => token.length >= 3 && bSet.has(token)).length
      return hits / Math.max(a.length, b.length)
    }

    function isSubsequence(shorter, longer) {
      if (shorter.length < 2) return false
      let si = 0
      for (let li = 0; li < longer.length && si < shorter.length; li++) {
        if (longer[li] === shorter[si]) si++
      }
      return si === shorter.length && shorter.length / longer.length >= 0.5
    }

    function isCrossScript(a, b) {
      const aThai = /[ก-๛]/.test(a)
      const bThai = /[ก-๛]/.test(b)
      const aLatin = /[a-z]/.test(a)
      const bLatin = /[a-z]/.test(b)
      return (aThai && bLatin) || (aLatin && bThai)
    }

    const entries = (merchants || [])
      .filter(m => (m.name || '').length >= 2)
      .map(m => {
        const parts = merchantParts(m.name)
        const pKey = _phoneticKey(_thaiRomanize(parts.comparable) || parts.comparable)
        return { m, ...parts, pKey, lexical: parts.original }
      })

    return function fuzzyFind(query) {
      if (!query || query.length < 2) return null
      const q = merchantParts(query)
      if (q.compact.length < 2) return null
      const qKey = _phoneticKey(_thaiRomanize(q.comparable) || q.comparable)
      const matches = []

      for (const e of entries) {
        if (!e.compact) continue
        let score = 0
        let tier = ''

        // Exact normalized spelling always wins over broader containment.
        if (q.comparable === e.comparable || q.compact === e.compact) {
          score = 100
          tier = 'exact'
        }

        // Bank descriptions often contain multiple merchant components separated by
        // punctuation. Prefer the longest exact component, not the first merchant.
        else if (e.compact.length >= 4 && q.tokens.includes(e.compact)) {
          score = 94
          tier = 'component'
        }

        // Safe subset matching: require a meaningful shorter name and at least half
        // coverage, so tiny generic fragments cannot hijack an imported merchant.
        else {
          const shorter = q.compact.length <= e.compact.length ? q.compact : e.compact
          const longer = q.compact.length <= e.compact.length ? e.compact : q.compact
          const coverage = shorter.length / longer.length
          if (shorter.length >= 4 && coverage >= 0.5 && longer.includes(shorter)) {
            score = 82
            tier = 'containment'
          }
        }

        if (score === 0) {
          const overlap = tokenOverlap(q.tokens, e.tokens)
          if (overlap >= 0.5) {
            score = 74 + overlap * 6
            tier = 'tokens'
          }
        }

        // A clear one-character misspelling such as Starbuks → Starbucks.
        if (score === 0 && q.compact.length >= 5 && e.compact.length >= 5) {
          const dist = _editDist(q.compact, e.compact)
          const similarity = 1 - dist / Math.max(q.compact.length, e.compact.length)
          if (similarity >= 0.82 && dist <= 2) {
            score = 68 + similarity * 6
            tier = 'edit'
          }
        }

        // Thai phonetic skeleton (e.g. "ไว้สตอรี่" = "white story").
        if (score === 0 && isCrossScript(q.comparable, e.comparable) && qKey.length >= 2 && e.pKey.length >= 2) {
          const dist = _editDist(qKey, e.pKey)
          const similarity = 1 - dist / Math.max(qKey.length, e.pKey.length)
          const shorter = qKey.length <= e.pKey.length ? qKey : e.pKey
          const longer = qKey.length <= e.pKey.length ? e.pKey : qKey
          if (similarity >= 0.65 || isSubsequence(shorter, longer)) {
            score = 64 + Math.max(similarity, 0.65) * 6
            tier = 'phonetic'
          }
        }

        if (score > 0) {
          matches.push({
            merchant: e.m,
            score,
            tier,
            specificity: e.compact.length,
            lexical: e.lexical,
          })
        }
      }

      matches.sort((a, b) =>
        b.score - a.score ||
        b.specificity - a.specificity ||
        a.lexical.localeCompare(b.lexical)
      )

      const best = matches[0]
      const runnerUp = matches[1]
      if (!best) return null

      // A single generic fragment shared by multiple stores is not enough evidence.
      // Multi-component imports may use specificity (SHOPEEFOOD over SHOPEE), but
      // equal-specificity components and close fuzzy results remain unmodified.
      if (runnerUp) {
        const sameTier = runnerUp.tier === best.tier
        if (best.tier === 'component' && sameTier && best.specificity === runnerUp.specificity) return null
        if (q.tokens.length === 1 && sameTier && ['containment', 'tokens'].includes(best.tier)) return null
        if (['edit', 'phonetic'].includes(best.tier) && best.score - runnerUp.score < 3) return null
      }

      return best.merchant
    }
  }


})()
