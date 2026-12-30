// @deno-types="npm:@types/web-push@3"
import webpush from 'npm:web-push@3.6.7'

export type WebPushSubscription = {
  endpoint: string
  keys: {
    p256dh: string
    auth: string
  }
}

export type PushPayload = {
  title: string
  body: string
  icon?: string
  badge?: string
  tag?: string
  renotify?: boolean
  data?: Record<string, unknown>
  actions?: Array<{ action: string; title: string }>
}

// Push services a browser hands out subscriptions for. Any other endpoint is
// refused: the cron functions POST to it from our servers, so an endpoint
// chosen by a user would make them a request relay (SSRF).
const PUSH_SERVICE_HOSTS = ['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com']
const PUSH_SERVICE_SUFFIXES = ['.notify.windows.com', '.push.apple.com', '.push.services.mozilla.com']

export function isAllowedPushEndpoint(endpoint: unknown): boolean {
  if (typeof endpoint !== 'string' || endpoint.length > 2048) return false
  let url: URL
  try { url = new URL(endpoint) } catch { return false }
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) return false
  const host = url.hostname.toLowerCase()
  return PUSH_SERVICE_HOSTS.includes(host) || PUSH_SERVICE_SUFFIXES.some(suffix => host.endsWith(suffix))
}

export async function sendWebPush(subscription: WebPushSubscription, payload: PushPayload): Promise<void> {
  const vapidPublicKey = Deno.env.get('VAPID_PUBLIC_KEY')
  const vapidPrivateKey = Deno.env.get('VAPID_PRIVATE_KEY')
  if (!vapidPublicKey || !vapidPrivateKey) {
    throw new Error('Missing VAPID_PUBLIC_KEY or VAPID_PRIVATE_KEY secrets')
  }
  if (!subscription?.endpoint || !subscription?.keys?.p256dh || !subscription?.keys?.auth) {
    throw new Error('Invalid push subscription')
  }
  if (!isAllowedPushEndpoint(subscription.endpoint)) throw new Error('Push endpoint is not a known push service')

  const appLink = Deno.env.get('MT_APP_LINK') || ''
  let subject = 'mailto:admin@money-tracker.app'
  try {
    if (appLink) subject = new URL(appLink).origin
  } catch (_) {}

  webpush.setVapidDetails(subject, vapidPublicKey, vapidPrivateKey)
  try {
    await webpush.sendNotification(
      { endpoint: subscription.endpoint, keys: subscription.keys },
      JSON.stringify(payload),
      { TTL: 86400 },
    )
  } catch (err: unknown) {
    const code = (err as { statusCode?: number }).statusCode
    // Status code only: the response body comes from a third party and is
    // stored in mt_notification_logs, which the user can read.
    const failure = new Error(`WebPush ${code ?? 'network error'}`) as Error & { gone?: boolean }
    // 404/410: the subscription no longer exists and never will again.
    failure.gone = code === 404 || code === 410
    throw failure
  }
}
