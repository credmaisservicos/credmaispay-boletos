CREATE OR REPLACE FUNCTION public.cancel_due_channel_jobs(p_channel text, p_reason text) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
