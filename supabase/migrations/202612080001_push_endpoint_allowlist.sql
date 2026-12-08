-- Web Push endpoints must point at a real push service. The cron functions POST
-- to the stored endpoint from Supabase, so an arbitrary URL made them a request
-- relay (SSRF) and the stored error exposed the response body.
-- Mirrors isAllowedPushEndpoint in functions/_shared/webpush.ts.

create or replace function public.mt_is_allowed_push_endpoint(p_endpoint text)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
  select p_endpoint is not null
    and length(p_endpoint) <= 2048
    and p_endpoint ~* '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com|[a-z0-9.-]+\.push\.apple\.com|[a-z0-9.-]+\.push\.services\.mozilla\.com)(:443)?/'
$$;

-- NOT VALID: rows already stored are left for the senders to refuse; every new
-- or changed row is checked.
alter table public.mt_notification_devices
  drop constraint if exists mt_notification_devices_push_endpoint_allowed;
alter table public.mt_notification_devices
  add constraint mt_notification_devices_push_endpoint_allowed
  check (push_subscription is null or public.mt_is_allowed_push_endpoint(push_subscription->>'endpoint'))
  not valid;

-- Devices are registered through register-notification-device (service_role).
-- Clients keep read and delete on their own rows; writes go through the function.
revoke insert, update on public.mt_notification_devices from anon, authenticated;

-- Stored errors used to carry the remote response body; drop it from old rows.
update public.mt_notification_logs
set error = regexp_replace(error, '^(WebPush [^:]*):.*$', '\1')
where error like 'WebPush %:%';
