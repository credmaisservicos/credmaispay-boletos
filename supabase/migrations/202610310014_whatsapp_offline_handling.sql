-- WhatsApp is optional and may stay disconnected for a while (user, 2026-10-31: "ainda não vou
-- colocar WhatsApp"). While it is offline, due WhatsApp reminders are cancelled and operator alerts
-- expire, so connecting the number later does not send a burst of old messages. E-mail is unaffected.

create function public.cancel_due_channel_jobs(p_channel text, p_reason text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_channel not in ('email', 'whatsapp') then raise exception 'invalid channel' using errcode = '22023'; end if;
  update public.notification_jobs
  set status = 'cancelled', last_error_code = left(coalesce(p_reason, 'channel_offline'), 80), updated_at = now()
  where channel = p_channel and status = 'scheduled'
    and scheduled_on <= (now() at time zone 'America/Sao_Paulo')::date;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Pending operator alerts older than p_max_age are not sent anymore.
create function public.expire_operator_alerts(p_max_age interval default interval '2 hours')
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  update public.operator_whatsapp_alerts set status = 'failed', last_error_code = 'expired'
  where status = 'pending' and created_at < now() - coalesce(p_max_age, interval '2 hours');
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.cancel_due_channel_jobs(text, text) from public, anon, authenticated;
revoke all on function public.expire_operator_alerts(interval) from public, anon, authenticated;
grant execute on function public.cancel_due_channel_jobs(text, text) to service_role;
grant execute on function public.expire_operator_alerts(interval) to service_role;
