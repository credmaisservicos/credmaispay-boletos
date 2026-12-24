CREATE OR REPLACE FUNCTION public.expire_operator_alerts(p_max_age interval DEFAULT '02:00:00'::interval) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
