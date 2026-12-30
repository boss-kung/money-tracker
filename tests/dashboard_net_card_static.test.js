const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const app = fs.readFileSync(path.join(root, 'app_v2.js'), 'utf8')
const css = fs.readFileSync(path.join(root, 'style_v2.css'), 'utf8')

test('dashboard net card exposes approved finance-card regions', () => {
  const requiredAppTokens = [
    'home-net',
    'home-net-value mt-net-value',
    'home-split',
    'home-usable',
    'home-stats',
    'home-health',
    'สินทรัพย์สุทธิ',
    'เงินพร้อมใช้',
    'สุขภาพการเงิน',
    'รายรับ',
    'รายจ่าย',
    'หนี้สิน',
    'กันไว้จ่ายบิล',
  ]

  for (const token of requiredAppTokens) {
    assert.ok(app.includes(token), `missing app token: ${token}`)
  }
})

test('dashboard net card background does not use grid-line texture', () => {
  assert.equal(css.includes('repeating-linear-gradient'), false)
})
