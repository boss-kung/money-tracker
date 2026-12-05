// Use functions so date stays correct if app is open past midnight
function _localDateStr(d) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}
function _localMonthStr(d) { return _localDateStr(d).slice(0, 7) }

// These are still constants for backward-compat (seeding default data only).
// App logic should call getTODAY() / getTHISMONTH() for runtime dates.
const TODAY      = _localDateStr(new Date())
const THIS_MONTH = _localMonthStr(new Date())
const LAST_MONTH = (() => {
  const d = new Date(); d.setMonth(d.getMonth() - 1)
  return _localMonthStr(d)
})()
const TOMORROW = (() => {
  const d = new Date(); d.setDate(d.getDate() + 1)
  return _localDateStr(d)
})()
const IN_THREE_DAYS = (() => {
  const d = new Date(); d.setDate(d.getDate() + 3)
  return _localDateStr(d)
})()
const TWO_DAYS_AGO = (() => {
  const d = new Date(); d.setDate(d.getDate() - 2)
  return _localDateStr(d)
})()
// Day `day` of the month `offset` months from now, clamped to that month's
// length. Starts from the 1st so the 31st never rolls into the next month.
function _sampleDateInMonth(offset, day) {
  const now = new Date()
  const d = new Date(now.getFullYear(), now.getMonth() + offset, 1)
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
  d.setDate(Math.min(day, last))
  return _localDateStr(d)
}

function getTODAY()     { return _localDateStr(new Date()) }
function getTHISMONTH() { return _localMonthStr(new Date()) }

const DEFAULT_CATEGORIES = {
  expense: [
    { id: 'food',          label: 'อาหาร',     icon: '🍔', color: '#EF4444' },
    { id: 'transport',     label: 'เดินทาง',    icon: '🚗', color: '#F59E0B' },
    { id: 'shopping',      label: 'ช้อปปิ้ง',   icon: '🛍', color: '#8B5CF6' },
    { id: 'health',        label: 'สุขภาพ',     icon: '💊', color: '#10B981' },
    { id: 'entertainment', label: 'บันเทิง',    icon: '🎬', color: '#3B82F6' },
    { id: 'utility',       label: 'ค่าบริการ',  icon: '💡', color: '#6366F1' },
    { id: 'education',     label: 'การศึกษา',   icon: '📚', color: '#EC4899' },
    { id: 'other_expense', label: 'อื่นๆ',      icon: '📦', color: '#6B7280' },
  ],
  income: [
    { id: 'salary',       label: 'เงินเดือน',  icon: '💼', color: '#10B981' },
    { id: 'freelance',    label: 'ฟรีแลนซ์',   icon: '💻', color: '#3B82F6' },
    { id: 'investment',   label: 'ลงทุน',      icon: '📈', color: '#F59E0B' },
    { id: 'other_income', label: 'อื่นๆ',      icon: '💰', color: '#6B7280' },
  ],
}

const DEFAULT_WALLETS = [
  { id: 'w1', name: 'ธ.ไทยพาณิชย์', type: 'bank',    icon: '🏦', color: '#6D28D9', balance: 28500 },
  { id: 'w2', name: 'เงินสด',        type: 'cash',    icon: '💵', color: '#059669', balance: 3200  },
  { id: 'w3', name: 'TrueMoney',      type: 'ewallet', icon: '📱', color: '#F59E0B', balance: 1800  },
  // The card's debt is only what its sample rows below charge (openingBalance 0).
  // The first reconcile derives balance from them; -6,299 is the balance once
  // this month's rows are posted.
  { id: 'w4', name: 'KTC Cashback',   type: 'credit',  icon: '💳', color: '#DC2626', openingBalance: 0, balance: -6299, limit: 50000, dueDay: 5, cycleDay: 25, dueAfterCycleDays: 10, rewardAccountId: 'reward_ktc_default' },
  // Investment balances are units × price (manualPrice when there is no market
  // price yet); a balance without units is reset to 0 by the first reconcile.
  { id: 'w5', name: 'ทองคำ',         type: 'gold',    icon: '🥇', color: '#D97706', balance: 15000, units: 0.4, openingUnits: 0.4, manualPrice: 37500, symbol: 'XAU' },
  { id: 'w6', name: 'Bitcoin',       type: 'crypto',  icon: '₿', color: '#F59E0B', balance: 12000, units: 0.005, openingUnits: 0.005, manualPrice: 2400000, symbol: 'BTC' },
  { id: 'w7', name: 'FCD USD',       type: 'fcd',     icon: '💱', color: '#0891B2', balance: 10800, units: 300, openingUnits: 300, manualPrice: 36, symbol: 'USD', currency: 'USD' },
]

const DEFAULT_TRANSACTIONS = [
  { id: 't1', type: 'expense',    amount: 85,    walletId: 'w2', categoryId: 'food',          merchant: 'ข้าวแกง',  note: '',              date: TODAY },
  { id: 't2', type: 'expense',    amount: 45,    walletId: 'w2', categoryId: 'transport',      merchant: 'Grab',     note: '',              date: TODAY },
  { id: 't3', type: 'income',     amount: 35000, walletId: 'w1', categoryId: 'salary',         merchant: '',         note: 'เงินเดือนเม.ย.',date: THIS_MONTH + '-25' },
  { id: 't4', type: 'expense',    amount: 599,   walletId: 'w4', categoryId: 'entertainment',  merchant: 'Netflix',  note: '',              date: THIS_MONTH + '-01' },
  // Credit card cycle samples, relative to today (KTC closes on the 25th, due
  // 10 days later): last month's Lotus bill is paid in full on the 28th, after
  // it closed and before it is due, so the card is never overdue; Shopee today
  // is always in the open cycle.
  { id: 'tx_cc_prev_cycle_food', type: 'expense', amount: 3200, walletId: 'w4', categoryId: 'food', merchant: 'Lotus', note: 'รอบก่อนหน้า', date: _sampleDateInMonth(-1, 10), rewardRuleIds: [] },
  { id: 'tx_cc_prev_cycle_pay', type: 'cc_payment', amount: 3200, walletId: 'w1', toWalletId: 'w4', note: 'จ่ายบิลรอบก่อนหน้าเต็มจำนวน', date: _sampleDateInMonth(-1, 28), statementId: `w4:${_sampleDateInMonth(-2, 26)}:${_sampleDateInMonth(-1, 25)}` },
  { id: 'tx_cc_current_cycle_online', type: 'expense', amount: 4500, walletId: 'w4', categoryId: 'shopping', merchant: 'Shopee', channel: 'online', note: 'รอบปัจจุบัน ยังไม่ควรเตือนจ่าย', date: TODAY, rewardRuleIds: [] },
  { id: 't5', type: 'expense',    amount: 1200,  walletId: 'w4', categoryId: 'shopping',       merchant: 'Shopee',   note: '',              date: THIS_MONTH + '-10' },
  { id: 't6', type: 'expense',    amount: 350,   walletId: 'w1', categoryId: 'utility',        merchant: 'ค่าไฟ',   note: '',              date: THIS_MONTH + '-05' },
  { id: 't7', type: 'transfer',   amount: 3000,  walletId: 'w1', toWalletId: 'w2',             merchant: '',         note: 'เติมเงินสด',   date: THIS_MONTH + '-15' },
  { id: 't8', type: 'expense',    amount: 250,   walletId: 'w2', categoryId: 'food',           merchant: 'สุกี้',   note: '',              date: THIS_MONTH + '-20' },
  { id: 't9', type: 'expense',    amount: 120,   walletId: 'w3', categoryId: 'food',           merchant: 'Grab Food',note: '',              date: LAST_MONTH + '-28' },
  { id: 't10',type: 'income',     amount: 35000, walletId: 'w1', categoryId: 'salary',         merchant: '',         note: 'เงินเดือนมี.ค.',date: LAST_MONTH + '-25' },
]

const DEFAULT_BUDGETS = [
  { categoryId: 'food',          monthlyLimit: 4000  },
  { categoryId: 'transport',     monthlyLimit: 2000  },
  { categoryId: 'entertainment', monthlyLimit: 1500  },
  { categoryId: 'shopping',      monthlyLimit: 3000  },
]

const DEFAULT_SETTINGS = {
  darkMode: false,
  accentColor: '#2563EB',
}

const DEFAULT_RECURRING = []

const DEFAULT_UPCOMING_BILLS = [
  {
    id: 'bill_sample_electric',
    title: 'ค่าไฟ',
    amount: 1250,
    amountType: 'fixed',
    dueDate: IN_THREE_DAYS,
    categoryId: 'utility',
    walletId: 'w1',
    merchantId: null,
    merchant: 'MEA',
    status: 'pending',
    reminderDaysBefore: [7, 3, 1],
    note: 'บิลเดือนล่าสุด',
    source: 'manual',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    paidAt: null,
    transactionId: null,
  },
  {
    id: 'bill_sample_rent',
    title: 'ค่าเช่าห้อง',
    amount: 8500,
    amountType: 'fixed',
    dueDate: TOMORROW,
    categoryId: 'other_expense',
    walletId: null,
    merchantId: null,
    merchant: '',
    status: 'pending',
    reminderDaysBefore: [3, 1],
    note: 'ยังไม่เลือกกระเป๋า',
    source: 'manual',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    paidAt: null,
    transactionId: null,
  },
  {
    id: 'bill_sample_phone',
    title: 'ค่าโทรศัพท์',
    amount: 699,
    amountType: 'estimated',
    dueDate: TWO_DAYS_AGO,
    categoryId: 'utility',
    walletId: 'w3',
    merchantId: null,
    merchant: 'True Move H',
    status: 'pending',
    reminderDaysBefore: [1],
    note: '',
    source: 'manual',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    paidAt: null,
    transactionId: null,
  },
]

const DEFAULT_MERCHANTS = [
  { id: 'ms1', name: 'Grab',         emoji: '🚗', color: '#10B981' },
  { id: 'ms2', name: 'Shopee',        emoji: '🛍', color: '#F97316' },
  { id: 'ms3', name: 'Netflix',       emoji: '🎬', color: '#DC2626' },
  { id: 'ms4', name: 'LINE Man',      emoji: '🍔', color: '#06B6D4' },
  { id: 'ms5', name: 'True Move H',   emoji: '📱', color: '#6366F1' },
]


const DEFAULT_CC_BENEFITS = {
  w4: {
    enabled: true,
    points: {
      bahtPerPoint: 25,
      pointPerBahtEvery: 0,
      multiplier: 1,
      maxPerTxn: 0,
      maxPerCycle: 0,
    },
    cashback: {
      percent: 1,
      minSpend: 0,
      tierThreshold: 0,
      everyBaht: 1,
      maxPerTxn: 0,
      maxPerCycle: 500,
    },
  },
}

const DEFAULT_REWARD_ACCOUNTS = [
  {
    id: 'reward_ktc_default',
    name: 'KTC Forever Points',
    issuer: 'KTC',
    type: 'points',
    openingBalance: 0,
    pointsValue: {
      avgPoints: 1000,
      avgBaht: 100,
    },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
]

const DEFAULT_INCOME_BUDGETS = [
  { categoryId: 'salary', monthlyLimit: 35000 },
]

const DEFAULT_CRYPTO_PRESETS = [
  { symbol: 'BTC',  name: 'Bitcoin',          coinGeckoId: 'bitcoin',           type: 'coin',  network: 'Bitcoin',  decimals: 8,  icon: '₿',  color: '#F7931A' },
  { symbol: 'ETH',  name: 'Ethereum',         coinGeckoId: 'ethereum',          type: 'coin',  network: 'Ethereum', decimals: 8,  icon: 'Ξ',  color: '#627EEA' },
  { symbol: 'BNB',  name: 'BNB',              coinGeckoId: 'binancecoin',       type: 'coin',  network: 'BNB',      decimals: 8,  icon: 'BNB', color: '#F3BA2F' },
  { symbol: 'SOL',  name: 'Solana',           coinGeckoId: 'solana',            type: 'coin',  network: 'Solana',   decimals: 8,  icon: 'SOL', color: '#14F195' },
  { symbol: 'XRP',  name: 'XRP',              coinGeckoId: 'ripple',            type: 'coin',  network: 'XRP',      decimals: 6,  icon: 'XRP', color: '#23292F' },
  { symbol: 'ADA',  name: 'Cardano',          coinGeckoId: 'cardano',           type: 'coin',  network: 'Cardano',  decimals: 6,  icon: 'ADA', color: '#0033AD' },
  { symbol: 'DOGE', name: 'Dogecoin',         coinGeckoId: 'dogecoin',          type: 'coin',  network: 'Dogecoin', decimals: 4,  icon: 'Ð',  color: '#C2A633' },
  { symbol: 'USDT', name: 'Tether',           coinGeckoId: 'tether',            type: 'token', network: 'Ethereum', decimals: 2,  icon: '₮',  color: '#26A17B' },
  { symbol: 'USDC', name: 'USD Coin',         coinGeckoId: 'usd-coin',          type: 'token', network: 'Ethereum', decimals: 2,  icon: 'USDC', color: '#2775CA' },
  { symbol: 'TON',  name: 'Toncoin',          coinGeckoId: 'the-open-network',  type: 'coin',  network: 'TON',      decimals: 6,  icon: 'TON', color: '#0098EA' },
  { symbol: 'AVAX', name: 'Avalanche',        coinGeckoId: 'avalanche-2',       type: 'coin',  network: 'Avalanche',decimals: 6,  icon: 'AVAX', color: '#E84142' },
  { symbol: 'DOT',  name: 'Polkadot',         coinGeckoId: 'polkadot',          type: 'coin',  network: 'Polkadot', decimals: 6,  icon: 'DOT', color: '#E6007A' },
  { symbol: 'LINK', name: 'Chainlink',        coinGeckoId: 'chainlink',         type: 'token', network: 'Ethereum', decimals: 6,  icon: 'LINK', color: '#2A5ADA' },
  { symbol: 'POL',  name: 'Polygon Ecosystem',coinGeckoId: 'polygon-ecosystem-token', type: 'token', network: 'Polygon', decimals: 6, icon: 'POL', color: '#8247E5' },
  { symbol: 'MATIC',name: 'Polygon',          coinGeckoId: 'matic-network',     type: 'token', network: 'Polygon',  decimals: 6,  icon: 'MATIC', color: '#8247E5' },
]

const DEFAULT_CRYPTO_ASSETS = []
const DEFAULT_CRYPTO_HOLDINGS = []
const DEFAULT_CRYPTO_TRANSACTIONS = []
const DEFAULT_GOALS = []
const DEFAULT_PRIVILEGES = [
  {
    id: 'priv_shopee_payday10',
    title: 'Shopee ส่วนลด 100 บาท',
    source: 'shopee',
    type: 'discount_code',
    code: 'PAYDAY100',
    description: 'ใช้ได้กับร้านที่ร่วมรายการ ตลอดปี',
    expiryDate: IN_THREE_DAYS,
    quantity: 1,
    usedQuantity: 0,
    estimatedValue: 100,
    actualSavedAmount: 0,
    usedAt: null,
    note: 'ใช้กับร้านที่ร่วมรายการเท่านั้น',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'priv_lineman_delivery40',
    title: 'LINE MAN ลดค่าส่ง 40 บาท',
    source: 'line',
    type: 'voucher',
    code: 'LM40',
    description: 'ลดค่าส่งอาหาร ช่วง 17:00-23:00',
    expiryDate: TOMORROW,
    quantity: 2,
    usedQuantity: 0,
    estimatedValue: 40,
    actualSavedAmount: 0,
    usedAt: null,
    note: 'ใช้ได้ 2 ครั้ง',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'priv_lazada_voucherl80',
    title: 'Lazada ส่วนลด 80 บาท',
    source: 'lazada',
    type: 'voucher',
    code: 'LAZ80',
    description: 'ใช้กับสินค้าทั่วไป ยอดการซื้อตั้งแต่ 699 บาท',
    expiryDate: `${THIS_MONTH}-28`,
    quantity: 1,
    usedQuantity: 0,
    estimatedValue: 80,
    actualSavedAmount: 0,
    usedAt: null,
    note: '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'priv_cafe_bogo_used',
    title: 'Cafe Amazon ซื้อ 1 แถม 1',
    source: 'brand',
    type: 'free_item',
    code: '',
    description: 'ซื้อเมนูครึ่งราคา แถมเครื่องดื่มฟรี',
    expiryDate: TWO_DAYS_AGO,
    quantity: 1,
    usedQuantity: 1,
    estimatedValue: 65,
    actualSavedAmount: 70,
    usedAt: TWO_DAYS_AGO,
    note: 'ใช้สิทธิ์ผ่านแอปสมาชิก',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'priv_ccb_cashback5',
    title: 'บัตรเครดิต ชำระโลกมติ ต้องจ่ายเงินคืน 5%',
    source: 'credit_card',
    type: 'cashback',
    code: 'AUTOMATIC',
    description: 'เงินคืน 5% ตั้งแต่ 5,000 บาท ขึ้นไป',
    expiryDate: `${THIS_MONTH}-30`,
    quantity: 1,
    usedQuantity: 0,
    estimatedValue: 250,
    actualSavedAmount: 0,
    usedAt: null,
    note: '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
]
const DEFAULT_MIGRATIONS = {
  cryptoCentralizedV1: false,
}
