const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

// P1 (bug hunt 2026-12-07): push_subscription.endpoint was never checked, so a
// signed-in user could make the cron senders POST to any URL (SSRF) and read
// the response body back from mt_notification_logs.error.
const root = path.join(__dirname, '..', 'supabase')
const webpush = fs.readFileSync(path.join(root, 'functions/_shared/webpush.ts'), 'utf8')
const register = fs.readFileSync(path.join(root, 'functions/register-notification-device/index.ts'), 'utf8')
const migration = fs.readFileSync(path.join(root, 'migrations/202612080001_push_endpoint_allowlist.sql'), 'utf8')

// Run the real TypeScript helper with its type annotations stripped.
const start = webpush.indexOf('const PUSH_SERVICE_HOSTS')
const end = webpush.indexOf('export async function sendWebPush')
const js = webpush.slice(start, end)
  .replace(/^export /gm, '')
  .replace(/\(endpoint: unknown\): boolean/, '(endpoint)')
  .replace(/let url: URL/, 'let url')
const ctx = { URL }
vm.runInNewContext(`${js}\nthis.isAllowed = isAllowedPushEndpoint`, ctx)

test('real push service endpoints are accepted', () => {
  for (const url of [
    'https://fcm.googleapis.com/fcm/send/abc:def',
    'https://updates.push.services.mozilla.com/wpush/v2/gAAA',
    'https://web.push.apple.com/QGx',
    'https://wns2-sg2p.notify.windows.com/w/?token=x',
  ]) assert.equal(ctx.isAllowed(url), true, url)
})

test('other endpoints are refused', () => {
  for (const url of [
    'http://fcm.googleapis.com/fcm/send/a',
    'https://example.com/hook',
    'https://fcm.googleapis.com.evil.test/x',
    'https://evilpush.apple.com.attacker.test/',
    'https://user:pw@fcm.googleapis.com/x',
    'https://fcm.googleapis.com:8443/x',
    'https://169.254.169.254/latest',
    'not a url', null, 42,
  ]) assert.equal(ctx.isAllowed(url), false, String(url))
})

test('sender refuses unknown endpoints and stores only the status code', () => {
  assert.match(webpush, /if \(!isAllowedPushEndpoint\(subscription\.endpoint\)\) throw/)
  assert.match(webpush, /throw new Error\(`WebPush \$\{code \?\? 'network error'\}`\)/)
  assert.doesNotMatch(webpush, /\.body\b/)
})

test('registration refuses unknown endpoints', () => {
  assert.match(register, /pushSubscription && !isAllowedPushEndpoint\(pushSubscription\.endpoint\)/)
})

test('database refuses unknown endpoints and direct client writes', () => {
  assert.match(migration, /add constraint mt_notification_devices_push_endpoint_allowed[\s\S]*not valid/)
  assert.match(migration, /revoke insert, update on public\.mt_notification_devices from anon, authenticated/)
  const re = new RegExp(migration.match(/p_endpoint ~\* '([^']+)'/)[1], 'i')
  assert.ok(re.test('https://fcm.googleapis.com/fcm/send/a'))
  assert.ok(re.test('https://wns2-sg2p.notify.windows.com/w/'))
  assert.ok(!re.test('https://fcm.googleapis.com.evil.test/x'))
  assert.ok(!re.test('https://example.com/'))
})
