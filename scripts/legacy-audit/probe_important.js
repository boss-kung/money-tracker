// crawl.js --probe expression: for every ui_v2.css rule with !important declarations, turns each one into a
// normal declaration in turn and checks whether any element the rule matches computes a different value.
// Returns { [selector#nth]: { [property]: 'needed' | 'same' } } for the rules that match something on this screen.
// Rules inside an @media that does not match are skipped. A property that is 'same' on every screen and state
// wins by cascade order and specificity anyway, so its !important can go.
(() => {
  const off = document.createElement('style')
  off.textContent = '*, *::before, *::after { transition: none !important; animation: none !important; }'
  document.head.appendChild(off)
  const out = {}
  const seen = {}
  const splitList = s => { const r = []; let d = 0, cur = ''; for (const ch of s) { if (ch === '(') d++; if (ch === ')') d--; if (ch === ',' && !d) { r.push(cur); cur = '' } else cur += ch } r.push(cur); return r.map(x => x.trim()) }
  const targets = sel => {
    const res = []
    for (const part of splitList(sel)) {
      const m = part.match(/::?(before|after|placeholder|-webkit-[\w-]+|selection|marker)$/)
      const base = m ? part.slice(0, m.index) || '*' : part
      try { for (const el of [...document.querySelectorAll(base)].slice(0, 40)) res.push([el, m ? '::' + m[1] : null]) } catch (_) {}
    }
    return res
  }
  const visit = (rules, active) => {
    for (const r of rules) {
      if (r instanceof CSSStyleRule) {
        const key = r.selectorText.replace(/\s+/g, '')
        const nth = seen[key] = (seen[key] || 0) + 1
        const props = [...r.style].filter(p => r.style.getPropertyPriority(p) === 'important')
        if (!props.length || !active) continue
        const els = targets(r.selectorText)
        if (!els.length) continue
        const res = {}
        for (const p of props) {
          const v = r.style.getPropertyValue(p)
          const before = els.map(([el, ps]) => getComputedStyle(el, ps).getPropertyValue(p))
          r.style.setProperty(p, v, '')
          const after = els.map(([el, ps]) => getComputedStyle(el, ps).getPropertyValue(p))
          r.style.setProperty(p, v, 'important')
          res[p] = before.some((b, i) => b !== after[i]) ? 'needed' : 'same'
        }
        out[key + '#' + nth] = res
      } else if (r.cssRules && !(r instanceof CSSKeyframesRule)) visit(r.cssRules, active && (!(r instanceof CSSMediaRule) || matchMedia(r.conditionText || r.media.mediaText).matches))
    }
  }
  for (const sh of document.styleSheets) if (/\/ui_v2\.css/.test(sh.href || '')) visit(sh.cssRules, true)
  off.remove()
  return out
})()
