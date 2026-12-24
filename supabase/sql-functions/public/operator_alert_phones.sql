CREATE OR REPLACE FUNCTION public.operator_alert_phones() RETURNS text
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.is_operator()) and (select auth.role()) <> 'service_role' then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  return (select s.operator_alert_phones from public.platform_settings s where s.singleton);
end;
$$;
