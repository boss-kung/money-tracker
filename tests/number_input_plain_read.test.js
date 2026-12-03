const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

// Number fields show a thousands comma after blur. Save handlers across the
// app read them with parseFloat(el.value) / Number(el.value), which breaks on
// a comma: parseFloat('4,500') is 4 (a budget of 4,500 saved as 4) and
// Number('4,500') is NaN (bill and recurring amounts refused). A formatted
// field must read back as the plain number while still showing the comma.
const app = fs.readFileSync(path.join(__dirname, '..', 'app_v2.js'), 'utf8')

function extract (start, end) {
  const a = app.indexOf(start)
  const b = app.indexOf(end, a)
  assert.ok(a >= 0 && b > a, `${start} … ${end}`)
  return app.slice(a, b)
}

const source = [
  extract('function stripNumberCommas(value) {', 'function formatNumberInputValue(value) {'),
  extract('function formatNumberInputValue(value) {', '// The thousands comma is for display only'),
  extract('// The thousands comma is for display only', 'function stripFormattedNumberInputs('),
].join('\n')

function harness () {
  // A stand-in for the DOM input: the prototype accessor holds what is shown.
  class HTMLInputElement {
    constructor (value) {
      this._shown = value
      this.type = 'number'
      this.dataset = {}
      this.handlers = {}
      this.inputMode = ''
    }
    getAttribute (name) { return name === 'type' ? 'number' : name === 'inputmode' ? 'decimal' : null }
    addEventListener (type, fn) { this.handlers[type] = fn }
  }
  Object.defineProperty(HTMLInputElement.prototype, 'value', {
    get () { return this._shown },
    set (v) { this._shown = String(v) },
    configurable: true,
  })
  const input = new HTMLInputElement('6500')
  const context = vm.createContext({
    HTMLInputElement,
    document: { activeElement: null, querySelectorAll: () => [input] },
  })
  vm.runInContext(`${source}\nthis.formatNumberInputsIn = formatNumberInputsIn`, context)
  return { input, context }
}

test('a formatted number field shows the comma but reads back plain', () => {
  const { input, context } = harness()
  context.formatNumberInputsIn()
  assert.equal(input._shown, '6,500', 'display keeps the thousands comma')
  assert.equal(input.value, '6500', 'reads return the plain number')
  assert.equal(parseFloat(input.value), 6500)
  assert.equal(Number(input.value), 6500)
})

test('edit then blur (the order of a real tap on Save) still reads the new number', () => {
  const { input, context } = harness()
  context.formatNumberInputsIn()
  input.handlers.focus()
  assert.equal(input._shown, '6500', 'focus removes the comma for editing')
  input.value = '4500'
  input.handlers.input()
  input.handlers.blur()
  assert.equal(input._shown, '4,500')
  assert.equal(parseFloat(input.value), 4500, 'not 4')
  assert.equal(Number(input.value), 4500, 'not NaN')
})

test('formatting twice does not stack accessors or change the value', () => {
  const { input, context } = harness()
  context.formatNumberInputsIn()
  context.formatNumberInputsIn()
  assert.equal(input._shown, '6,500')
  assert.equal(input.value, '6500')
  input.value = '1234567.5'
  assert.equal(input.value, '1234567.5')
})

test('the formatter installs the plain read before any value is formatted', () => {
  const fmt = extract('function formatNumberInputsIn(scope = document) {', 'function stripFormattedNumberInputs(')
  assert.match(fmt, /input\.type = 'text'\n\s*plainNumberValueOnRead\(input\)\n\s*input\.inputMode/)
  assert.match(source, /Object\.prototype\.hasOwnProperty\.call\(input, 'value'\)\) return/)
})
