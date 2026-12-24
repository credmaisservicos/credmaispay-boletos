CREATE OR REPLACE FUNCTION public.set_auto_assign(p_enabled boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode = '42501'; end if;
  update public.platform_settings set auto_assign_enabled = coalesce(p_enabled, false), updated_by = (select auth.uid()), updated_at = now() where singleton;
end$$;
