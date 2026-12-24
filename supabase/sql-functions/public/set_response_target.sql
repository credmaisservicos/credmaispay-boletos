CREATE OR REPLACE FUNCTION public.set_response_target(p_minutes integer) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('settings')) then raise exception 'operator access required' using errcode = '42501'; end if;
  update public.platform_settings set response_target_minutes = p_minutes, updated_by = (select auth.uid()), updated_at = now() where singleton;
end; $$;
