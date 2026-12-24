CREATE OR REPLACE FUNCTION private.set_auto_approval(p_enabled boolean, p_max_cents bigint, p_min_paid integer) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('settings')) then
    raise exception 'admin access required' using errcode = '42501';
  end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  update public.platform_settings
  set auto_approve_enabled = p_enabled, auto_approve_max_cents = p_max_cents, auto_approve_min_paid = p_min_paid,
      updated_by = (select auth.uid()), updated_at = now()
  where singleton;
  insert into public.security_events (actor_id, event_type, details)
  values ((select auth.uid()), 'settings.changed', jsonb_build_object('auto_approve_enabled', p_enabled,
    'auto_approve_max_cents', p_max_cents, 'auto_approve_min_paid', p_min_paid));
end;
$$;
