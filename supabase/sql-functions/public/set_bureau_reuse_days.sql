CREATE OR REPLACE FUNCTION public.set_bureau_reuse_days(p_days integer) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('settings')) then raise exception 'admin required' using errcode = '42501'; end if;
  if p_days is null or p_days not between 0 and 90 then raise exception 'invalid days' using errcode = '22023'; end if;
  update public.platform_settings set bureau_reuse_days = p_days where singleton;
  insert into public.security_events (actor_id, event_type, details)
  values ((select auth.uid()), 'settings.changed', jsonb_build_object('area', 'bureau_reuse_days', 'days', p_days));
end; $$;
