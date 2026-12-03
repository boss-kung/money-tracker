begin;

select plan(12);

select has_column('public', 'mt_shortcut_tokens', 'last_queued_at', 'tokens record the last queued capture time');
select has_column('public', 'mt_shortcut_tokens', 'last_outcome', 'tokens record the last ingest outcome');
select has_column('public', 'mt_shortcut_tokens', 'last_outcome_at', 'tokens record when the last outcome happened');
select has_function('public', 'mt_shortcut_record_outcome', array['uuid', 'text', 'timestamp with time zone'], 'outcome RPC exists');
select function_privs_are('public', 'mt_shortcut_record_outcome', array['uuid', 'text', 'timestamp with time zone'], 'public', '{}', 'outcome RPC is not public');
select function_privs_are('public', 'mt_shortcut_record_outcome', array['uuid', 'text', 'timestamp with time zone'], 'authenticated', '{}', 'outcome RPC is not authenticated-callable');
select function_privs_are('public', 'mt_shortcut_record_outcome', array['uuid', 'text', 'timestamp with time zone'], 'service_role', array['EXECUTE'], 'outcome RPC is service-role-only');

insert into auth.users(id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('33333333-3333-4333-8333-333333333333', 'authenticated', 'authenticated', 'shortcut-outcome@example.test', '', '{}'::jsonb, '{}'::jsonb, now(), now())
on conflict (id) do nothing;

select public.mt_shortcut_create_token('33333333-3333-4333-8333-333333333333', '44444444-4444-4444-8444-444444444444', 'Outcome test', decode('00', 'hex'), 'mtst_out');

select public.mt_shortcut_record_outcome('44444444-4444-4444-8444-444444444444', 'ignored_otp', '2026-12-03T10:00:00+07:00');
select is(
  (select last_outcome || '|' || (last_queued_at is null)::text from public.mt_shortcut_tokens where id = '44444444-4444-4444-8444-444444444444'),
  'ignored_otp|true',
  'ignored outcomes do not move the last queued time'
);

select public.mt_shortcut_record_outcome('44444444-4444-4444-8444-444444444444', 'needs_review', '2026-12-03T10:05:00+07:00');
select is(
  (select last_queued_at from public.mt_shortcut_tokens where id = '44444444-4444-4444-8444-444444444444'),
  '2026-12-03T10:05:00+07:00'::timestamptz,
  'needs-review captures count as queued'
);

select public.mt_shortcut_record_outcome('44444444-4444-4444-8444-444444444444', 'duplicate', '2026-12-03T10:06:00+07:00');
select is(
  (select last_outcome || '|' || last_queued_at::text from public.mt_shortcut_tokens where id = '44444444-4444-4444-8444-444444444444'),
  'duplicate|' || '2026-12-03T10:05:00+07:00'::timestamptz::text,
  'duplicates update the outcome but keep the last queued time'
);

select throws_ok(
  $$select public.mt_shortcut_record_outcome('44444444-4444-4444-8444-444444444444', 'raw text must never be stored', now())$$,
  '23514',
  null,
  'only known outcome codes are accepted'
);

update public.mt_shortcut_tokens set revoked_at = '2026-12-03T10:07:00+07:00' where id = '44444444-4444-4444-8444-444444444444';
select public.mt_shortcut_record_outcome('44444444-4444-4444-8444-444444444444', 'queued', '2026-12-03T10:08:00+07:00');
select is(
  (select last_outcome from public.mt_shortcut_tokens where id = '44444444-4444-4444-8444-444444444444'),
  'duplicate',
  'revoked tokens are not updated'
);

select * from finish();
rollback;
