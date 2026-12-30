import { disableDeadEndpoint, isGoneError } from './notification_dead_endpoint.ts'

function equal(a: unknown, b: unknown) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} != ${JSON.stringify(b)}`) }

Deno.test('only a gone subscription is switched off', () => {
  equal(isGoneError(Object.assign(new Error('WebPush 410'), { gone: true })), true)
  equal(isGoneError(Object.assign(new Error('WebPush 500'), { gone: false })), false)
  equal(isGoneError(new Error('network')), false)
})

Deno.test('the row is matched by install and by the endpoint that failed', async () => {
  const calls: unknown[] = []
  const query = {
    update(values: unknown) { calls.push(['update', values]); return query },
    eq(column: string, value: string) { calls.push([column, value]); return query },
    then(resolve: (value: { error: null }) => void) { resolve({ error: null }) },
  }
  await disableDeadEndpoint({ from: table => { calls.push(table); return query } }, 'i1', 'https://web.push.apple.com/x')
  equal(calls, ['mt_notification_devices', ['update', { enabled: false }], ['install_id', 'i1'], ['push_subscription->>endpoint', 'https://web.push.apple.com/x']])
})
