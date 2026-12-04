// Clean-up areas: which functions belong together (same buckets as by_fn.js), used to split the
// clean-up into commits. Order matters: the first matching bucket wins.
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
const FILE_AREA = { 'app_lock.js': 'security', 'auth_sync.js': 'security', 'loans_v2.js': 'loans', 'split_bill.js': 'split', 'bnpl.js': 'bnpl', 'notifications_v2.js': 'notifications', 'onboarding.js': 'onboarding', 'shortcut_capture.js': 'shortcut', 'shortcut_profiles.js': 'shortcut' }
function areaOf (file, fnName) { return FILE_AREA[file] || (AREAS.find(([, re]) => re.test(fnName)) || ['other'])[0] }
module.exports = { AREAS, FILE_AREA, areaOf }
