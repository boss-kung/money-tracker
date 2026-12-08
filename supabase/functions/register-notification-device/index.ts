import { adminClient, requestErrorBody, requestErrorStatus, requireAuthenticatedUserId, requireInstallOwnership } from '../_shared/supabase.ts'
import { handleOptions, jsonResponse } from '../_shared/cors.ts'
import { ensureNotificationPreferenceDefaults } from '../_shared/notification_registration.ts'
import { isAllowedPushEndpoint } from '../_shared/webpush.ts'

type WebPushSubscription = {
  endpoint: string
  keys: { p256dh: string; auth: string }
}

Deno.serve(async req => {
  const options = handleOptions(req)
  if (options) return options
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405, req)

  try {
    const body = await req.json()
    const installId = String(body.installId || '').trim()
    if (!installId) return jsonResponse({ error: 'installId is required' }, 400, req)

    const pushSubscription = body.pushSubscription as WebPushSubscription | null
    if (body.enabled !== false && (!pushSubscription?.endpoint || !pushSubscription?.keys?.p256dh)) {
      return jsonResponse({ error: 'pushSubscription is required when enabling notifications' }, 400, req)
    }
    if (pushSubscription && !isAllowedPushEndpoint(pushSubscription.endpoint)) {
      return jsonResponse({ error: 'pushSubscription.endpoint is not a known push service' }, 400, req)
    }

    const userId = await requireAuthenticatedUserId(req)
    const supabase = adminClient()
    await requireInstallOwnership(supabase, installId, userId, {
      allowUnregistered: true,
      allowClaimAnonymous: true,
    })
    const device = {
      install_id: installId,
      user_id: userId,
      push_subscription: pushSubscription ?? null,
      platform: String(body.platform || 'unknown').slice(0, 64),
      browser: String(body.browser || 'unknown').slice(0, 64),
      timezone: String(body.timezone || 'Asia/Bangkok').slice(0, 64),
      permission: String(body.permission || 'granted').slice(0, 32),
      enabled: body.enabled !== false,
      app_version: body.appVersion ? String(body.appVersion).slice(0, 80) : null,
      user_agent: body.userAgent ? String(body.userAgent).slice(0, 512) : null,
      last_seen_at: new Date().toISOString(),
    }

    const { error } = await supabase
      .from('mt_notification_devices')
      .upsert(device, { onConflict: 'install_id' })
    if (error) throw error

    await ensureNotificationPreferenceDefaults(supabase, {
      installId,
      userId,
      timezone: device.timezone,
      hideAmounts: Boolean(body.hideAmounts),
    })

    return jsonResponse({ ok: true }, 200, req)
  } catch (error) {
    return jsonResponse(requestErrorBody(error), requestErrorStatus(error), req)
  }
})
