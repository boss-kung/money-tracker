-- Record the last ingest outcome per Shortcut token so the app can show whether
-- notifications are arriving and what happened to the latest one.
-- Only an outcome code and timestamps are stored: never notification text,
-- hashes of it, amounts or merchants.

alter table public.mt_shortcut_tokens
  add column if not exists last_queued_at timestamptz,
  add column if not exists last_outcome text,
  add column if not exists last_outcome_at timestamptz;

alter table public.mt_shortcut_tokens
  drop constraint if exists mt_shortcut_tokens_last_outcome_check;

alter table public.mt_shortcut_tokens
  add constraint mt_shortcut_tokens_last_outcome_check check (
    last_outcome is null or last_outcome in (
      'queued',
      'needs_review',
      'duplicate',
      'ignored_otp',
      'ignored_promotion',
      'ignored_not_financial',
      'ignored_empty',
      'ignored_profile_rule',
      'unreadable',
      'invalid_capture',
      'rate_limited',
      'server_error'
    )
  );

create or replace function public.mt_shortcut_record_outcome(
  p_token_id uuid,
  p_outcome text,
  p_now timestamptz
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.mt_shortcut_tokens
  set
    last_outcome = p_outcome,
    last_outcome_at = coalesce(p_now, now()),
    last_queued_at = case
      when p_outcome in ('queued', 'needs_review') then coalesce(p_now, now())
      else last_queued_at
    end
  where id = p_token_id and revoked_at is null;
end;
$$;

revoke all on function public.mt_shortcut_record_outcome(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.mt_shortcut_record_outcome(uuid, text, timestamptz) to service_role;
