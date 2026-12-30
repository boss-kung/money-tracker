const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { buildApp, partNames, locate, partsDir, target } = require('../scripts/build-app.js')

test('app_v2.js is exactly the parts of src/app joined', () => {
  // Not assert.equal: a failure would print the whole file.
  assert.ok(fs.readFileSync(target, 'utf8') === buildApp(), 'app_v2.js does not match src/app. Edit the parts and run: node scripts/build-app.js')
})

test('every part is a whole script with a unique two-digit place', () => {
  const names = partNames()
  names.forEach((name, i) => {
    assert.match(name, /^\d{2}_[a-z0-9_]+\.js$/)
    assert.equal(Number(name.slice(0, 2)), i, name)
    const text = fs.readFileSync(path.join(partsDir, name), 'utf8')
    assert.doesNotThrow(() => new vm.Script(text, { filename: name }), name)
    assert.ok(text.endsWith('\n'), `${name} ends with a line break`)
  })
})

test('a line of app_v2.js leads back to its part, and parts are not published', () => {
  const lines = buildApp().split('\n')
  const at = lines.findIndex(line => line.includes("App.requestRender('features-ready')")) + 1
  const [file, line] = locate(at).split(':')
  assert.ok(fs.readFileSync(path.join(__dirname, '..', file), 'utf8').split('\n')[line - 1].includes('features-ready'))
  assert.equal(locate(1), '')
  assert.equal(require('../scripts/build-site.js').siteFiles().some(name => name.startsWith('src/')), false)
})
