-- Fix PL/pgSQL row_count reference in mt_shortcut_cleanup.
-- In PL/pgSQL, row_count is only valid in GET DIAGNOSTICS, not as a variable.

create or replace function public.mt_shortcut_cleanup(p_now timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  now_ts timestamptz := coalesce(p_now, now());
  changed integer := 0;
  step_count integer := 0;
begin
  update public.mt_shortcut_captures
  set status = 'pending', claim_token_hash = null, claim_device_id = null,
      claim_expires_at = null, updated_at = now_ts
  where status = 'claimed' and claim_expires_at is not null
    and claim_expires_at <= now_ts;
  get diagnostics step_count = row_count;
  changed := changed + step_count;

  update public.mt_shortcut_captures
  set status = 'expired', ciphertext = null, iv = null, encryption_key_version = null,
      claim_token_hash = null, claim_device_id = null, claim_expires_at = null,
      payload_purge_at = now_ts, updated_at = now_ts
  where status in ('pending', 'claimed') and accepted_at <= now_ts - interval '30 days';
  get diagnostics step_count = row_count;
  changed := changed + step_count;

  update public.mt_shortcut_captures
  set ciphertext = null, iv = null, encryption_key_version = null,
      claim_token_hash = null, claim_device_id = null, claim_expires_at = null,
      updated_at = now_ts
  where status in ('consumed', 'dismissed') and payload_purge_at is not null
    and payload_purge_at <= now_ts;
  get diagnostics step_count = row_count;
  changed := changed + step_count;

  delete from public.mt_shortcut_captures
  where accepted_at <= now_ts - interval '180 days';
  get diagnostics step_count = row_count;
  changed := changed + step_count;
  return changed;
end;
$$;
