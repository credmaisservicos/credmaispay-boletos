CREATE OR REPLACE FUNCTION public.finish_operator_alert(p_alert_id uuid, p_sent boolean, p_error_code text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  update public.operator_whatsapp_alerts
  set status = case when p_sent then 'sent' else 'failed' end, sent_at = case when p_sent then now() else null end,
      last_error_code = case when p_sent then null else left(coalesce(p_error_code, 'send_failed'), 80) end
  where id = p_alert_id and status = 'sending';
end;
$$;
