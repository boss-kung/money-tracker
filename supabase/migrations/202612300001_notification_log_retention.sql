-- Delivery logs hold the title and text of each notification and were never
-- removed. They are only needed to avoid sending the same one twice, and no
-- dedupe key is reused after a month, so 90 days is enough.
create index if not exists mt_notification_logs_sent_at_idx on public.mt_notification_logs (sent_at);

do $$
begin
  if exists (select 1 from cron.job where jobname = 'mt_notification_log_retention') then
    perform cron.unschedule('mt_notification_log_retention');
  end if;
end $$;

select cron.schedule(
  'mt_notification_log_retention',
  '17 20 * * *',
  $$ delete from public.mt_notification_logs where sent_at < now() - interval '90 days' $$
);
