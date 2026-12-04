// Dead lines (legacy ranges + dead functions) grouped by enclosing App method / top-level function,
// bucketed into clean-up areas by name.
const fs = require('fs')
const acorn = require('acorn')
const walk = require('acorn-walk')
const { repo, OUT } = require('./paths')
const fx = require(OUT + 'fixpoint.json')
const AREAS = [
  ['security', /lock|Lock|auth|Auth|Gate|gate|Vault|vault|Recovery|recovery|DeleteAccount|signIn|SignIn|Pin\b|forgotPin|keypad/],
  ['bills+recurring', /Upcoming|upcoming|Bill|bill|Recurring|recurring|reminder/],
  ['assistant+planning', /finance|Finance|Ask|ask|Scenario|scenario|LifePlan|Coaching|coach|Recommendation|Insight|insight|Review|Memory|Feature|Goal(?:Rebalance)|Shared|shared|Brief|Labs|Audit/],
  ['card-benefits', /ccbr|CCBenefit|Benefit|benefit|Privilege|privilege|Reward|reward|Installment|installment|LimitGroup|RuleTransactions/],
  ['budget+goals', /Budget|budget|Goal|goal/],
  ['crypto+invest', /Crypto|crypto|Holding|holding|Invest|invest|Market|market|Gold|gold/],
  ['wallets+cc', /Wallet|wallet|CCDetail|CCPay|CCCycle|_renderCC|CC\b|openCC|Repair|repair|Card|card/],
  ['transactions+add', /Tx|tx|AddTx|addTx|Numpad|numpad|Cat|cat|Merchant|merchant|Channel|channel|Emoji|emoji|DaySheet|Day|Capture|capture/],
  ['home+reports', /Dashboard|dashboard|Report|report|Net|net|Spark|Ring|Metric|Summary|summary|compare|Calendar|Month|month/],
  ['data+system', /Import|import|Storage|storage|Health|health|Diagnostics|Backup|backup|Export|export/],
  ['notifications', /Notif|notif/],
  ['shortcut', /Shortcut|shortcut|Token|token|Profile|profile/],
  ['split', /Split|split|_sb|sb[A-Z]|person|Person/],
  ['loans', /Loan|loan|Repayment/],
  ['onboarding', /onboard|Onboard|step/],
  ['shell+dialogs', /toast|Confirm|confirm|Chrome|header|Header|empty|Empty|Overlay|overlay|SubScreen|More|more|Theme|theme|nav|Nav/],
]
const fileArea = { 'app_lock.js': 'security', 'auth_sync.js': 'security', 'loans_v2.js': 'loans', 'split_bill.js': 'split', 'bnpl.js': 'bnpl', 'notifications_v2.js': 'notifications', 'onboarding.js': 'onboarding', 'shortcut_capture.js': 'shortcut', 'shortcut_profiles.js': 'shortcut' }
const out = {}
const fnRows = []
for (const [f, ranges] of Object.entries(fx.dead)) {
  if (!ranges.length) continue
  const s = fs.readFileSync(repo + f, 'utf8')
  const ast = acorn.parse(s, { ecmaVersion: 'latest', allowReturnOutsideFunction: true, locations: true })
  const tops = []
  walk.ancestor(ast, {
    ExpressionStatement(n) { const e = n.expression; if (e.type === 'AssignmentExpression' && /Function/.test(e.right.type)) tops.push({ name: s.slice(e.left.start, e.left.end), a: n.start, b: n.end }) },
    FunctionDeclaration(n) { tops.push({ name: n.id.name, a: n.start, b: n.end }) },
    VariableDeclarator(n) { if (n.init && /Function/.test(n.init.type)) tops.push({ name: n.id.name, a: n.start, b: n.end }) },
    Property(n) { if (n.value && /Function/.test(n.value.type)) tops.push({ name: (n.key.name || n.key.value), a: n.start, b: n.end }) },
  })
  const lineOf = off => s.slice(0, off).split('\n').length
  for (const [a, b] of ranges) {
    // outermost function containing the range start that is not itself inside the range
    const enc = tops.filter(t => a >= t.a && a < t.b).sort((x, y) => (y.b - y.a) - (x.b - x.a))
    const t = enc.find(t => /^App\./.test(t.name)) || enc[enc.length - 1] || { name: '(top)' }
    const lines = lineOf(b) - lineOf(a) + 1
    const area = fileArea[f] || (AREAS.find(([, re]) => re.test(t.name)) || ['other'])[0]
    fnRows.push({ f, fn: t.name, lines, area, line: lineOf(a) })
    out[area] = (out[area] || 0) + lines
  }
}
const byFn = {}
for (const r of fnRows) { const k = `${r.area}\t${r.f}\t${r.fn}`; byFn[k] = (byFn[k] || 0) + r.lines }
console.log(Object.entries(out).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}: ${v}`).join('\n'))
fs.writeFileSync(OUT + 'by_fn.tsv', Object.entries(byFn).sort().map(([k, v]) => `${k}\t${v}`).join('\n'))
