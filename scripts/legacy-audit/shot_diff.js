// Compares two screenshot directories from crawl.js --shots and lists the screens that differ.
// Pixel-exact by default; --tolerance N allows N differing pixels per image. Writes side-by-side
// diffs (before | after | highlight) to <OUT>/diff/ for the ones that differ. Action shots present in only
// one run are listed but do not fail the run.
// usage: node scripts/legacy-audit/shot_diff.js <before-dir> <after-dir> [--tolerance 0]
const fs = require('fs')
const { chromium } = require('playwright')
const { OUT } = require('./lib/paths')
const [A, B] = process.argv.slice(2, 4)
const tol = +(process.argv[process.argv.indexOf('--tolerance') + 1] || 0)
if (!A || !B) { console.error('usage: shot_diff.js <before-dir> <after-dir> [--tolerance N]'); process.exit(2) }
const names = new Set([...fs.readdirSync(A), ...fs.readdirSync(B)].filter(f => f.endsWith('.png')))
const data = f => 'data:image/png;base64,' + fs.readFileSync(f).toString('base64')
;(async () => {
  const b = await chromium.launch()
  const p = await b.newPage()
  fs.mkdirSync(OUT + 'diff', { recursive: true })
  const diffs = []
  const onlyOne = []
  for (const n of [...names].sort()) {
    const fa = `${A}/${n}`, fb = `${B}/${n}`
    if (!fs.existsSync(fa) || !fs.existsSync(fb)) {
      // Which buttons the crawl presses can vary a little between runs (late-rendering rows), so a missing
      // action shot is only reported; a missing screen shot (s_*) is a failure.
      const r = { n, why: fs.existsSync(fa) ? 'missing in after' : 'missing in before' }
      ;(n.startsWith('s_') ? diffs : onlyOne).push(r); continue
    }
    if (fs.readFileSync(fa).equals(fs.readFileSync(fb))) continue
    const r = await p.evaluate(async ([x, y]) => {
      const load = s => new Promise(res => { const i = new Image(); i.onload = () => res(i); i.src = s })
      const [ia, ib] = await Promise.all([load(x), load(y)])
      const w = Math.max(ia.width, ib.width), h = Math.max(ia.height, ib.height)
      const cv = c => { const e = document.createElement('canvas'); e.width = w; e.height = h; const g = e.getContext('2d'); g.drawImage(c, 0, 0); return [e, g, g.getImageData(0, 0, w, h)] }
      const [, , da] = cv(ia), [, , db] = cv(ib)
      const out = document.createElement('canvas'); out.width = w * 3; out.height = h
      const g = out.getContext('2d'); g.drawImage(ia, 0, 0); g.drawImage(ib, w, 0)
      const hi = g.createImageData(w, h)
      let n = 0
      for (let i = 0; i < da.data.length; i += 4) {
        const d = da.data[i] !== db.data[i] || da.data[i + 1] !== db.data[i + 1] || da.data[i + 2] !== db.data[i + 2] || da.data[i + 3] !== db.data[i + 3]
        if (d) { n++; hi.data[i] = 255; hi.data[i + 3] = 255 } else { hi.data[i + 3] = 0 }
      }
      g.putImageData(hi, w * 2, 0)
      return { n, sizeChanged: ia.width !== ib.width || ia.height !== ib.height, url: out.toDataURL('image/png') }
    }, [data(fa), data(fb)])
    if (r.n > tol || r.sizeChanged) {
      fs.writeFileSync(`${OUT}diff/${n}`, Buffer.from(r.url.split(',')[1], 'base64'))
      diffs.push({ n, pixels: r.n, sizeChanged: r.sizeChanged })
    }
  }
  await b.close()
  console.log(JSON.stringify({ compared: names.size, differing: diffs.length, diffs, actionShotsInOnlyOneRun: onlyOne.map(x => `${x.n} (${x.why})`) }, null, 1))
  process.exit(diffs.length ? 1 : 0)
})()
