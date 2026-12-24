CREATE OR REPLACE FUNCTION public.set_operator_alert_phones(p_phones text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_clean text := regexp_replace(coalesce(p_phones, ''), '[^0-9,]', '', 'g');
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if length(v_clean) > 200 then raise exception 'too many phones' using errcode = '22023'; end if;
  update public.platform_settings set operator_alert_phones = v_clean, updated_by = (select auth.uid()), updated_at = now() where singleton;
end;
$$;
